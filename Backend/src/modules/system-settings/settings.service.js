const { randomBytes } = require("node:crypto");
const pool = require("../../config/database");

const DEFAULT_SECURITY_SETTINGS = Object.freeze({
  minPasswordLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumber: true,
  requireSpecialCharacter: true,
  passwordExpiryDays: 90,
  sessionTimeoutMinutes: 30,
  maxLoginAttempts: 5,
  accountLockoutMinutes: 15,
  twoFactorEnabled: false,
  passwordHistoryCount: 5,
});

const DEFAULT_COMPANY_PREFERENCES = Object.freeze({
  currency: "ETB",
  dateFormat: "DD/MM/YYYY",
  timeZone: "Africa/Addis_Ababa",
  language: "en",
  financialYearStart: null,
  decimalPrecision: 2,
  theme: "light",
  logoDisplay: true,
  notificationEnabled: true,
});

const DEFAULT_NOTIFICATION_CATEGORIES = Object.freeze({
  lowStock: true,
  expiry: true,
  pendingTasks: true,
});
const APP_VERSION = require("../../../package.json").version;

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function mapCompanySettings(row) {
  return {
    companyId: String(row.id),
    companyName: row.company_name,
    businessType: row.business_type || "",
    email: row.email || "",
    phoneNumber: row.phone_number || "",
    address: row.address || "",
    country: row.country || "",
    tinNumber: row.tin_number || "",
  };
}

function mapSecuritySettings(row = {}) {
  return {
    minPasswordLength: Number(
      row.min_password_length ?? DEFAULT_SECURITY_SETTINGS.minPasswordLength,
    ),
    requireUppercase:
      row.require_uppercase ?? DEFAULT_SECURITY_SETTINGS.requireUppercase,
    requireLowercase:
      row.require_lowercase ?? DEFAULT_SECURITY_SETTINGS.requireLowercase,
    requireNumber: row.require_number ?? DEFAULT_SECURITY_SETTINGS.requireNumber,
    requireSpecialCharacter:
      row.require_special_character ??
      DEFAULT_SECURITY_SETTINGS.requireSpecialCharacter,
    passwordExpiryDays:
      row.password_expiry_days === undefined
        ? DEFAULT_SECURITY_SETTINGS.passwordExpiryDays
        : row.password_expiry_days,
    sessionTimeoutMinutes:
      row.session_timeout_minutes ??
      DEFAULT_SECURITY_SETTINGS.sessionTimeoutMinutes,
    maxLoginAttempts:
      row.max_login_attempts ?? DEFAULT_SECURITY_SETTINGS.maxLoginAttempts,
    accountLockoutMinutes:
      row.account_lockout_minutes ??
      DEFAULT_SECURITY_SETTINGS.accountLockoutMinutes,
    twoFactorEnabled:
      row.two_factor_enabled ?? DEFAULT_SECURITY_SETTINGS.twoFactorEnabled,
    passwordHistoryCount:
      row.password_history_count ??
      DEFAULT_SECURITY_SETTINGS.passwordHistoryCount,
    unsupportedPolicies: [
      "maxLoginAttempts",
      "accountLockoutMinutes",
      "twoFactorEnabled",
      "passwordHistoryCount",
    ],
  };
}

function mapCompanyPreferences(row = {}) {
  return {
    currency: row.currency || DEFAULT_COMPANY_PREFERENCES.currency,
    dateFormat: row.date_format || DEFAULT_COMPANY_PREFERENCES.dateFormat,
    timeZone: row.time_zone || DEFAULT_COMPANY_PREFERENCES.timeZone,
    language: row.language || DEFAULT_COMPANY_PREFERENCES.language,
    financialYearStart: row.financial_year_start || null,
    decimalPrecision: Number(
      row.decimal_precision ?? DEFAULT_COMPANY_PREFERENCES.decimalPrecision,
    ),
    theme: row.theme || DEFAULT_COMPANY_PREFERENCES.theme,
    logoDisplay: row.logo_display ?? DEFAULT_COMPANY_PREFERENCES.logoDisplay,
    notificationEnabled:
      row.notification_enabled ??
      DEFAULT_COMPANY_PREFERENCES.notificationEnabled,
  };
}

async function recordSettingsAudit(
  queryable,
  {
    companyId,
    userId,
    module,
    action,
    recordId = companyId,
    oldValues = null,
    newValues = null,
    ipAddress = null,
  },
) {
  await queryable.query(
    `
      INSERT INTO settings_audit_logs
        (company_id, user_id, setting_module, action, record_id,
         old_values, new_values, ip_address)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `,
    [
      companyId,
      userId || null,
      module,
      action,
      recordId,
      oldValues,
      newValues,
      ipAddress || null,
    ],
  );
}

async function runTransaction(operation) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await operation(client);
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getCompanySettings(companyId, queryable = pool) {
  const result = await queryable.query(
    `
      SELECT id, company_name, business_type, email, phone_number,
             address, country, tin_number
      FROM companies
      WHERE id = $1
    `,
    [companyId],
  );
  if (result.rowCount === 0) throw fail("Company not found", 404);
  return mapCompanySettings(result.rows[0]);
}

async function updateCompanySettings(companyId, input, audit = {}) {
  return runTransaction(async (client) => {
    const beforeResult = await client.query(
      `
        SELECT id, company_name, business_type, email, phone_number,
               address, country, tin_number
        FROM companies
        WHERE id = $1
        FOR UPDATE
      `,
      [companyId],
    );
    if (beforeResult.rowCount === 0) throw fail("Company not found", 404);

    const before = mapCompanySettings(beforeResult.rows[0]);
    const next = { ...before };
    for (const field of [
      "companyName",
      "businessType",
      "email",
      "phoneNumber",
      "address",
      "country",
      "tinNumber",
    ]) {
      if (input[field] !== undefined) next[field] = input[field].trim();
    }
    if (!next.companyName) throw fail("Company name is required");

    const result = await client.query(
      `
        UPDATE companies
        SET company_name = $1, business_type = $2, email = $3,
            phone_number = $4, address = $5, country = $6,
            tin_number = $7, updated_at = NOW()
        WHERE id = $8
        RETURNING id, company_name, business_type, email, phone_number,
                  address, country, tin_number
      `,
      [
        next.companyName,
        next.businessType || null,
        next.email || null,
        next.phoneNumber || null,
        next.address || null,
        next.country || null,
        next.tinNumber || null,
        companyId,
      ],
    );
    const updated = mapCompanySettings(result.rows[0]);
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "GENERAL_SETTINGS",
      action: "UPDATED",
      oldValues: before,
      newValues: updated,
      ipAddress: audit.ipAddress,
    });
    return updated;
  });
}

async function getCompanySecuritySettings(companyId, queryable = pool) {
  const result = await queryable.query(
    "SELECT * FROM security_settings WHERE company_id = $1",
    [companyId],
  );
  return mapSecuritySettings(result.rows[0]);
}

async function updateCompanySecuritySettings(companyId, input, audit = {}) {
  return runTransaction(async (client) => {
    const before = await getCompanySecuritySettings(companyId, client);
    const current = {
      minPasswordLength: before.minPasswordLength,
      requireUppercase: before.requireUppercase,
      requireLowercase: before.requireLowercase,
      requireNumber: before.requireNumber,
      requireSpecialCharacter: before.requireSpecialCharacter,
      passwordExpiryDays: before.passwordExpiryDays,
      sessionTimeoutMinutes: before.sessionTimeoutMinutes,
    };
    const next = { ...current, ...input };
    const result = await client.query(
      `
        INSERT INTO security_settings (
          company_id, min_password_length, require_uppercase,
          require_lowercase, require_number, require_special_character,
          password_expiry_days, session_timeout_minutes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (company_id) DO UPDATE SET
          min_password_length = EXCLUDED.min_password_length,
          require_uppercase = EXCLUDED.require_uppercase,
          require_lowercase = EXCLUDED.require_lowercase,
          require_number = EXCLUDED.require_number,
          require_special_character = EXCLUDED.require_special_character,
          password_expiry_days = EXCLUDED.password_expiry_days,
          session_timeout_minutes = EXCLUDED.session_timeout_minutes,
          updated_at = NOW()
        RETURNING *
      `,
      [
        companyId,
        next.minPasswordLength,
        next.requireUppercase,
        next.requireLowercase,
        next.requireNumber,
        next.requireSpecialCharacter,
        next.passwordExpiryDays,
        next.sessionTimeoutMinutes,
      ],
    );
    const updated = mapSecuritySettings(result.rows[0]);
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "SECURITY_SETTINGS",
      action: "UPDATED",
      oldValues: current,
      newValues: next,
      ipAddress: audit.ipAddress,
    });
    return updated;
  });
}

async function assertPasswordPolicy(companyId, password, queryable = pool) {
  if (typeof password !== "string" || Buffer.byteLength(password, "utf8") > 72) {
    throw fail("Password must be 72 bytes or fewer");
  }
  const settings = await getCompanySecuritySettings(companyId, queryable);
  const length = [...password].length;
  if (length < settings.minPasswordLength) {
    throw fail(`Password must contain at least ${settings.minPasswordLength} characters`);
  }
  if (settings.requireUppercase && !/[A-Z]/.test(password)) {
    throw fail("Password must contain an uppercase letter");
  }
  if (settings.requireLowercase && !/[a-z]/.test(password)) {
    throw fail("Password must contain a lowercase letter");
  }
  if (settings.requireNumber && !/\d/.test(password)) {
    throw fail("Password must contain a number");
  }
  if (settings.requireSpecialCharacter && !/[^A-Za-z0-9]/.test(password)) {
    throw fail("Password must contain a special character");
  }
  return settings;
}

async function getCompanyPreferences(companyId, queryable = pool) {
  const result = await queryable.query(
    "SELECT * FROM company_preferences WHERE company_id = $1",
    [companyId],
  );
  return mapCompanyPreferences(result.rows[0]);
}

async function updateCompanyPreferences(companyId, input, audit = {}) {
  return runTransaction(async (client) => {
    const before = await getCompanyPreferences(companyId, client);
    const next = { ...before, ...input };
    if (next.financialYearStart === "") next.financialYearStart = null;
    next.currency = next.currency.trim().toUpperCase();
    next.dateFormat = next.dateFormat.trim();
    next.timeZone = next.timeZone.trim();
    next.language = next.language.trim();
    const result = await client.query(
      `
        INSERT INTO company_preferences (
          company_id, currency, date_format, time_zone, language,
          financial_year_start, decimal_precision, theme, logo_display,
          notification_enabled
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (company_id) DO UPDATE SET
          currency = EXCLUDED.currency,
          date_format = EXCLUDED.date_format,
          time_zone = EXCLUDED.time_zone,
          language = EXCLUDED.language,
          financial_year_start = EXCLUDED.financial_year_start,
          decimal_precision = EXCLUDED.decimal_precision,
          theme = EXCLUDED.theme,
          logo_display = EXCLUDED.logo_display,
          notification_enabled = EXCLUDED.notification_enabled,
          updated_at = NOW()
        RETURNING *
      `,
      [
        companyId,
        next.currency,
        next.dateFormat,
        next.timeZone,
        next.language,
        next.financialYearStart,
        next.decimalPrecision,
        next.theme,
        next.logoDisplay,
        next.notificationEnabled,
      ],
    );
    const updated = mapCompanyPreferences(result.rows[0]);
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "COMPANY_PREFERENCES",
      action: "UPDATED",
      oldValues: before,
      newValues: updated,
      ipAddress: audit.ipAddress,
    });
    return updated;
  });
}

function parseNotificationCategories(value) {
  if (!value) return { ...DEFAULT_NOTIFICATION_CATEGORIES };
  let categories;
  try {
    categories = JSON.parse(value);
  } catch {
    throw fail("Stored notification preferences are invalid", 500);
  }
  if (
    !categories ||
    typeof categories !== "object" ||
    Array.isArray(categories) ||
    Object.keys(categories).some(
      (key) => !Object.hasOwn(DEFAULT_NOTIFICATION_CATEGORIES, key),
    ) ||
    Object.values(categories).some((enabled) => typeof enabled !== "boolean")
  ) {
    throw fail("Stored notification preferences are invalid", 500);
  }
  return { ...DEFAULT_NOTIFICATION_CATEGORIES, ...categories };
}

async function getCompanyNotificationSettings(companyId, queryable = pool) {
  const [preferenceResult, categoryResult] = await Promise.all([
    queryable.query(
      "SELECT notification_enabled FROM company_preferences WHERE company_id = $1",
      [companyId],
    ),
    queryable.query(
      `SELECT setting_value FROM company_settings
       WHERE company_id = $1 AND setting_key = $2`,
      [companyId, "notification_categories"],
    ),
  ]);
  return {
    notificationEnabled:
      preferenceResult.rows[0]?.notification_enabled ??
      DEFAULT_COMPANY_PREFERENCES.notificationEnabled,
    ...parseNotificationCategories(categoryResult.rows[0]?.setting_value),
  };
}

async function updateCompanyNotificationSettings(companyId, input, audit = {}) {
  return runTransaction(async (client) => {
    const before = await getCompanyNotificationSettings(companyId, client);
    const next = { ...before, ...input };
    const categories = Object.fromEntries(
      Object.keys(DEFAULT_NOTIFICATION_CATEGORIES).map((key) => [
        key,
        next[key],
      ]),
    );
    await client.query(
      `INSERT INTO company_settings (
         company_id, setting_key, setting_value, description
       )
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (company_id, setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           description = EXCLUDED.description,
           updated_at = NOW()`,
      [
        companyId,
        "notification_categories",
        JSON.stringify(categories),
        "Company notification category preferences",
      ],
    );
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "NOTIFICATION_SETTINGS",
      action: "UPDATED",
      oldValues: {
        lowStock: before.lowStock,
        expiry: before.expiry,
        pendingTasks: before.pendingTasks,
      },
      newValues: categories,
      ipAddress: audit.ipAddress,
    });
    return getCompanyNotificationSettings(companyId, client);
  });
}

async function getSystemInformation(queryable = pool) {
  const result = await queryable.query("SELECT NOW() AS server_time");
  let databaseType = "PostgreSQL";
  try {
    const hostname = new URL(process.env.DATABASE_URL).hostname;
    if (hostname.endsWith(".neon.tech")) databaseType = "Neon PostgreSQL";
  } catch {
    databaseType = "PostgreSQL";
  }
  const environment = ["development", "test", "production"].includes(
    process.env.NODE_ENV,
  )
    ? process.env.NODE_ENV
    : "unknown";
  return {
    application: "NEXORA",
    version: APP_VERSION,
    environment,
    backendStatus: "ok",
    databaseType,
    databaseStatus: "connected",
    serverTime: result.rows[0].server_time,
  };
}

async function getCompanyLicense(companyId, queryable = pool) {
  const result = await queryable.query(
    `
      SELECT company.id, company.company_code, company.company_name,
             company.subscription_plan, company.subscription_start_date,
             company.subscription_expiry_date, company.subscription_status,
             company.company_status, license.id AS license_id,
             license.license_code, license.subscription_plan AS license_plan,
             license.activation_date, license.expiry_date,
             license.status AS license_status
      FROM companies company
      LEFT JOIN LATERAL (
        SELECT id, license_code, subscription_plan, activation_date,
               expiry_date, status
        FROM company_licenses
        WHERE company_id = company.id
        ORDER BY id DESC
        LIMIT 1
      ) license ON TRUE
      WHERE company.id = $1
    `,
    [companyId],
  );
  if (result.rowCount === 0) throw fail("Company not found", 404);
  const row = result.rows[0];
  return {
    company: {
      id: String(row.id),
      companyCode: row.company_code,
      companyName: row.company_name,
      companyStatus: row.company_status,
      subscriptionPlan: row.subscription_plan,
      subscriptionStatus: row.subscription_status,
      subscriptionStartDate: row.subscription_start_date,
      subscriptionExpiryDate: row.subscription_expiry_date,
    },
    license: row.license_id
      ? {
          id: String(row.license_id),
          licenseCode: row.license_code,
          subscriptionPlan: row.license_plan,
          activationDate: row.activation_date,
          expiryDate: row.expiry_date,
          status: String(row.license_status).toUpperCase(),
        }
      : null,
  };
}

async function updateCompanyLicense(companyId, input, audit = {}) {
  return runTransaction((client) =>
    updateCompanyLicenseWithinTransaction(client, companyId, input, audit),
  );
}

async function updateCompanyLicenseWithinTransaction(
  client,
  companyId,
  input,
  audit = {},
) {
  const status = input.status.trim().toUpperCase();
  const licenseStatus = status[0] + status.slice(1).toLowerCase();
  const companyResult = await client.query(
      `
        SELECT id, subscription_plan, subscription_start_date,
               subscription_expiry_date, subscription_status
        FROM companies
        WHERE id = $1
        FOR UPDATE
      `,
      [companyId],
  );
  if (companyResult.rowCount === 0) throw fail("Company not found", 404);
  const before = companyResult.rows[0];
  const licenseResult = await client.query(
      `
        SELECT id, license_code, subscription_plan, activation_date,
               expiry_date, status
        FROM company_licenses
        WHERE company_id = $1
        ORDER BY id DESC
        LIMIT 1
        FOR UPDATE
      `,
      [companyId],
  );
  const currentLicense = licenseResult.rows[0] || {};
  const activationDate = input.activationDate === undefined
      ? currentLicense.activation_date ?? before.subscription_start_date
      : input.activationDate || null;
  const expiryDate = input.expiryDate === undefined
      ? currentLicense.expiry_date ?? before.subscription_expiry_date
      : input.expiryDate || null;
  let licenseId;
  if (licenseResult.rowCount > 0) {
    licenseId = licenseResult.rows[0].id;
    await client.query(
        `
          UPDATE company_licenses
          SET subscription_plan = $1, activation_date = $2,
              expiry_date = $3, status = $4, updated_at = NOW()
          WHERE id = $5 AND company_id = $6
        `,
        [
          input.subscriptionPlan.trim(),
          activationDate,
          expiryDate,
          licenseStatus,
          licenseId,
          companyId,
        ],
    );
  } else {
    const licenseCode = `LIC-${randomBytes(16).toString("hex").toUpperCase()}`;
    const inserted = await client.query(
        `
          INSERT INTO company_licenses (
            company_id, license_code, subscription_plan, activation_date,
            expiry_date, status
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id
        `,
        [
          companyId,
          licenseCode,
          input.subscriptionPlan.trim(),
          activationDate,
          expiryDate,
          licenseStatus,
        ],
    );
    licenseId = inserted.rows[0].id;
  }
  await client.query(
      `
        UPDATE companies
        SET subscription_plan = $1, subscription_start_date = $2,
            subscription_expiry_date = $3, subscription_status = $4,
            updated_at = NOW()
        WHERE id = $5
      `,
      [
        input.subscriptionPlan.trim(),
        activationDate,
        expiryDate,
        status,
        companyId,
      ],
  );
  await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, company_id, action, module, description,
           ip_address, user_agent)
        VALUES ($1, $2, 'COMPANY_LICENSE_UPDATED', 'SYSTEM_SETTINGS',
                $3, $4, $5)
      `,
      [
        audit.superAdminId,
        companyId,
        `Updated company license and subscription (${status})`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
  );
  await recordSettingsAudit(client, {
      companyId,
      userId: null,
      module: "SYSTEM_LICENSE",
      action: "UPDATED_BY_SUPER_ADMIN",
      recordId: licenseId,
      oldValues: {
        companySubscription: {
          subscriptionPlan: before.subscription_plan,
          subscriptionStatus: before.subscription_status,
          activationDate: before.subscription_start_date,
          expiryDate: before.subscription_expiry_date,
        },
        license: licenseResult.rowCount > 0
          ? {
              subscriptionPlan: currentLicense.subscription_plan,
              status: currentLicense.status,
              activationDate: currentLicense.activation_date,
              expiryDate: currentLicense.expiry_date,
            }
          : null,
      },
      newValues: {
        companySubscription: {
          subscriptionPlan: input.subscriptionPlan.trim(),
          subscriptionStatus: status,
          activationDate,
          expiryDate,
        },
        license: {
          subscriptionPlan: input.subscriptionPlan.trim(),
          status: licenseStatus,
          activationDate,
          expiryDate,
        },
      },
      ipAddress: audit.ipAddress,
  });
  return getCompanyLicense(companyId, client);
}

module.exports = {
  DEFAULT_SECURITY_SETTINGS,
  getCompanySettings,
  updateCompanySettings,
  getCompanySecuritySettings,
  updateCompanySecuritySettings,
  assertPasswordPolicy,
  getCompanyPreferences,
  updateCompanyPreferences,
  getCompanyNotificationSettings,
  updateCompanyNotificationSettings,
  getSystemInformation,
  getCompanyLicense,
  updateCompanyLicense,
  updateCompanyLicenseWithinTransaction,
  recordSettingsAudit,
};
