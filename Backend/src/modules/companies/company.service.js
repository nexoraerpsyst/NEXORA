const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { createHash, randomBytes } = require("node:crypto");
const pool = require("../../config/database");
const {
  sendCompanyAdminWelcomeEmail,
  sendCompanyPasswordResetEmail,
} = require("../../config/email");
const { generateVerificationCode } = require("./companyCode");
const { recordActivityLog } = require("../activity-logs/activityLog.service");
const {
  assertPasswordPolicy,
  getCompanySecuritySettings,
  updateCompanyLicenseWithinTransaction,
} = require("../system-settings/settings.service");

const COMPANY_LIST_COLUMNS = `
  id, company_code, company_name, logo_url, email, phone_number, address,
  country, business_type, tin_number, subscription_plan,
  subscription_start_date, subscription_expiry_date, subscription_status,
  company_status, created_at, updated_at
`;

function mapCompany(row, includeVerificationCode = false) {
  return {
    id: String(row.id),
    companyCode: row.company_code,
    ...(includeVerificationCode
      ? { verificationCode: row.verification_code }
      : {}),
    companyName: row.company_name,
    logoUrl: row.logo_url,
    email: row.email,
    phoneNumber: row.phone_number,
    address: row.address,
    country: row.country,
    businessType: row.business_type,
    tinNumber: row.tin_number,
    subscriptionPlan: row.subscription_plan,
    subscriptionStartDate: row.subscription_start_date,
    subscriptionExpiryDate: row.subscription_expiry_date,
    subscriptionStatus: row.subscription_status,
    companyStatus: row.company_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function createCompany(input, audit = {}) {
  const initialPassword = input.systemAdmin.initialPassword;
  const passwordHash = await bcrypt.hash(initialPassword, 12);
  const client = await pool.connect();
  let transactionStarted = false;
  let createdCompany;
  let createdAdmin;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("LOCK TABLE companies IN SHARE ROW EXCLUSIVE MODE");

    const normalizedEmail = input.email.trim().toLowerCase();
    const duplicateEmail = await client.query(
      "SELECT 1 FROM companies WHERE LOWER(BTRIM(email)) = $1 LIMIT 1",
      [normalizedEmail],
    );
    if (duplicateEmail.rowCount > 0) {
      throw Object.assign(new Error("A company with this email already exists"), {
        statusCode: 409,
      });
    }

    const tinNumber = String(input.tinNumber || "").trim();
    if (tinNumber) {
      const duplicateTin = await client.query(
        "SELECT 1 FROM companies WHERE LOWER(BTRIM(tin_number)) = LOWER($1) LIMIT 1",
        [tinNumber],
      );
      if (duplicateTin.rowCount > 0) {
        throw Object.assign(new Error("That TIN number is already registered"), {
          statusCode: 409,
        });
      }
    }

    const codeSequence = await client.query(
      "SELECT nextval('company_code_sequence') AS next_number",
    );
    const companyCode = `C${String(codeSequence.rows[0].next_number).padStart(3, "0")}`;

    let verificationCode;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      verificationCode = generateVerificationCode(companyCode);
      const duplicate = await client.query(
        "SELECT 1 FROM companies WHERE verification_code = $1",
        [verificationCode],
      );
      if (duplicate.rowCount === 0) break;
      verificationCode = null;
    }

    if (!verificationCode) {
      throw Object.assign(new Error("Could not generate a unique verification code"), {
        statusCode: 409,
      });
    }

    const result = await client.query(
      `
        INSERT INTO companies (
          company_code, company_name, verification_code,
          logo_url, email, phone_number, address, country,
          business_type, tin_number, subscription_plan,
          subscription_start_date, subscription_expiry_date,
          subscription_status, company_status
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14, $15
        )
        RETURNING id, company_code, verification_code, company_name, logo_url,
                  email, phone_number, address, country, business_type, tin_number,
                  subscription_plan, subscription_start_date, subscription_expiry_date,
                  subscription_status, company_status, created_at, updated_at
      `,
      [
        companyCode,
        input.companyName.trim(),
        verificationCode,
        String(input.logoUrl || "").trim() || null,
        normalizedEmail,
        input.phoneNumber.trim(),
        input.address.trim(),
        input.country.trim(),
        input.businessType.trim(),
        tinNumber || null,
        input.subscriptionPlan.trim(),
        input.subscriptionStartDate || null,
        input.subscriptionExpiryDate || null,
        String(input.subscriptionStatus || "ACTIVE").trim().toUpperCase(),
        String(input.companyStatus || "ACTIVE").trim().toUpperCase(),
      ],
    );
    createdCompany = result.rows[0];

    await assertPasswordPolicy(createdCompany.id, initialPassword, client);

    const systemAdmin = input.systemAdmin;
    const adminResult = await client.query(
      `
        INSERT INTO company_admins (
          company_id, full_name, username, email, phone_number, password_hash,
          role, account_status, must_change_password, initial_password_created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'COMPANY_SYSTEM_ADMIN', 'ACTIVE', TRUE, NOW())
        RETURNING id, full_name, username, email, phone_number, role, account_status
      `,
      [
        createdCompany.id,
        systemAdmin.fullName.trim(),
        systemAdmin.username.trim(),
        systemAdmin.email.trim().toLowerCase(),
        String(systemAdmin.phoneNumber || "").trim() || null,
        passwordHash,
      ],
    );
    createdAdmin = adminResult.rows[0];

    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, company_id, action, module, description, ip_address, user_agent)
        VALUES ($1, $2, 'COMPANY_CREATED', 'COMPANY_MANAGEMENT', $3, $4, $5)
      `,
      [
        audit.superAdminId || null,
        result.rows[0].id,
        `Created company ${result.rows[0].company_code}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );

    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, company_id, action, module, description, ip_address, user_agent)
        VALUES ($1, $2, 'COMPANY_SYSTEM_ADMIN_CREATED', 'COMPANY_ADMIN_MANAGEMENT',
                $3, $4, $5)
      `,
      [
        audit.superAdminId || null,
        createdCompany.id,
        `Created the initial Company System Administrator for ${createdCompany.company_code}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );

    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
    }
    if (error.code === "23505") {
      throw Object.assign(
        new Error("A company with these details or identifiers already exists"),
        { statusCode: 409 },
      );
    }
    throw error;
  } finally {
    client.release();
  }

  let emailDelivery;
  try {
    const frontendUrl = (
      process.env.FRONTEND_URL ||
      process.env.VITE_FRONTEND_URL ||
      "http://localhost:5173"
    ).replace(/\/$/, "");
    await sendCompanyAdminWelcomeEmail({
      email: createdAdmin.email,
      fullName: createdAdmin.full_name,
      companyName: createdCompany.company_name,
      companyCode: createdCompany.company_code,
      verificationCode: createdCompany.verification_code,
      username: createdAdmin.username,
      temporaryPassword: initialPassword,
      loginUrl: `${frontendUrl}/login`,
    });
    emailDelivery = { status: "SENT" };
  } catch (error) {
    console.error("Company System Admin welcome email delivery failed", {
      code: error.code || "EMAIL_DELIVERY_FAILED",
      responseCode: error.responseCode || null,
      command: error.command || null,
      response: error.response || null,
    });
    emailDelivery = {
      status: "FAILED",
      message:
        "Account created, but the welcome email could not be delivered. Re-create the initial password to retry delivery.",
    };
  }

  return {
    ...mapCompany(createdCompany, true),
    systemAdmin: {
      id: String(createdAdmin.id),
      fullName: createdAdmin.full_name,
      username: createdAdmin.username,
      email: createdAdmin.email,
      phoneNumber: createdAdmin.phone_number,
      role: createdAdmin.role,
      status: createdAdmin.account_status,
    },
    emailDelivery,
  };
}

async function listCompanies(options = {}) {
  const filters = [];
  const values = [];
  const addFilter = (sql, value) => {
    values.push(value);
    filters.push(sql.replace("?", `$${values.length}`));
  };

  if (options.search) {
    const search = `%${options.search.trim()}%`;
    values.push(search);
    const parameter = `$${values.length}`;
    filters.push(
      `(company_name ILIKE ${parameter} OR company_code ILIKE ${parameter} OR email ILIKE ${parameter})`,
    );
  }
  if (options.companyStatus) {
    addFilter("company_status = ?", options.companyStatus.toUpperCase());
  }
  if (options.subscriptionStatus) {
    addFilter(
      "subscription_status = ?",
      options.subscriptionStatus.toUpperCase(),
    );
  }

  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM companies ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const offset = (page - 1) * limit;
  const listValues = [...values, limit, offset];
  const result = await pool.query(
    `
      SELECT ${COMPANY_LIST_COLUMNS}
      FROM companies
      ${whereClause}
      ORDER BY created_at DESC, id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );

  const total = countResult.rows[0].total;
  return {
    companies: result.rows.map((row) => mapCompany(row)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

async function getCompanyById(companyId, queryable = pool) {
  const result = await queryable.query(
    `
      SELECT id, company_code, verification_code, company_name, logo_url,
             email, phone_number, address, country, business_type, tin_number,
             subscription_plan, subscription_start_date, subscription_expiry_date,
             subscription_status, company_status, created_at, updated_at
      FROM companies
      WHERE id = $1
    `,
    [companyId],
  );

  if (result.rowCount === 0) {
    throw Object.assign(new Error("Company not found"), { statusCode: 404 });
  }

  return mapCompany(result.rows[0], true);
}

async function updateCompany(companyId, input, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("LOCK TABLE companies IN SHARE ROW EXCLUSIVE MODE");

    const companyResult = await client.query(
      "SELECT id, company_code FROM companies WHERE id = $1 FOR UPDATE",
      [companyId],
    );
    if (companyResult.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }
    const company = companyResult.rows[0];
    const normalizedEmail = input.email.trim().toLowerCase();
    const duplicateEmail = await client.query(
      `SELECT 1 FROM companies
       WHERE id <> $1 AND LOWER(BTRIM(email)) = $2
       LIMIT 1`,
      [companyId, normalizedEmail],
    );
    if (duplicateEmail.rowCount > 0) {
      throw Object.assign(new Error("A company with this email already exists"), {
        statusCode: 409,
      });
    }

    const tinNumber = String(input.tinNumber || "").trim();
    if (tinNumber) {
      const duplicateTin = await client.query(
        `SELECT 1 FROM companies
         WHERE id <> $1 AND LOWER(BTRIM(tin_number)) = LOWER($2)
         LIMIT 1`,
        [companyId, tinNumber],
      );
      if (duplicateTin.rowCount > 0) {
        throw Object.assign(new Error("That TIN number is already registered"), {
          statusCode: 409,
        });
      }
    }

    await client.query(
      `UPDATE companies
       SET company_name = $1, email = $2, phone_number = $3, address = $4,
           country = $5, business_type = $6, tin_number = $7, logo_url = $8,
           updated_at = NOW()
       WHERE id = $9`,
      [
        input.companyName.trim(),
        normalizedEmail,
        input.phoneNumber.trim(),
        input.address.trim(),
        input.country.trim(),
        input.businessType.trim(),
        tinNumber || null,
        String(input.logoUrl || "").trim() || null,
        companyId,
      ],
    );

    await updateCompanyLicenseWithinTransaction(
      client,
      companyId,
      {
        subscriptionPlan: input.subscriptionPlan.trim(),
        activationDate: input.subscriptionStartDate || null,
        expiryDate: input.subscriptionExpiryDate || null,
        status: input.subscriptionStatus,
      },
      audit,
    );
    await client.query(
      `INSERT INTO super_admin_audit_logs
         (super_admin_id, company_id, action, module, description, ip_address, user_agent)
       VALUES ($1, $2, 'COMPANY_INFORMATION_UPDATED', 'COMPANY_MANAGEMENT',
               $3, $4, $5)`,
      [
        audit.superAdminId || null,
        companyId,
        `Updated company information for ${company.company_code}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );

    const updatedCompany = await getCompanyById(companyId, client);
    await client.query("COMMIT");
    transactionStarted = false;
    return updatedCompany;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw Object.assign(new Error("A company with these details already exists"), {
        statusCode: 409,
      });
    }
    throw error;
  } finally {
    client.release();
  }
}

async function getVerificationCode(companyId) {
  const result = await pool.query(
    `
      SELECT id, company_code, company_name, verification_code,
             company_status, subscription_status
      FROM companies
      WHERE id = $1
    `,
    [companyId],
  );

  if (result.rowCount === 0) {
    throw Object.assign(new Error("Company not found"), { statusCode: 404 });
  }

  const company = result.rows[0];
  return {
    companyId: company.id,
    companyCode: company.company_code,
    companyName: company.company_name,
    verificationCode: company.verification_code,
    verificationStatus:
      company.verification_code && company.company_status === "ACTIVE"
        ? "ACTIVE"
        : "UNAVAILABLE",
  };
}

async function regenerateVerificationCode(companyId, audit = {}) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const companyResult = await client.query(
      "SELECT id, company_code, company_name FROM companies WHERE id = $1 FOR UPDATE",
      [companyId],
    );

    if (companyResult.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }

    const company = companyResult.rows[0];
    let verificationCode;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      verificationCode = generateVerificationCode(company.company_code);
      const duplicate = await client.query(
        "SELECT 1 FROM companies WHERE verification_code = $1",
        [verificationCode],
      );
      if (duplicate.rowCount === 0) break;
      verificationCode = null;
    }

    if (!verificationCode) {
      throw Object.assign(new Error("Could not generate a unique verification code"), {
        statusCode: 409,
      });
    }

    await client.query(
      `
        UPDATE companies
          SET verification_code = $1, updated_at = NOW()
        WHERE id = $2
      `,
      [verificationCode, companyId],
    );

    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, company_id, action, module, description, ip_address, user_agent)
        VALUES ($1, $2, 'VERIFICATION_CODE_REGENERATED', 'COMPANY_MANAGEMENT',
                'Regenerated the Company Verification Code', $3, $4)
      `,
      [
        audit.superAdminId || null,
        companyId,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );

    await client.query("COMMIT");
    return getVerificationCode(companyId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function companyLogin(input, audit = {}) {
  const verificationCode = String(input.verificationCode || "").trim().toUpperCase();
  const username = String(input.username || "").trim();
  const password = String(input.password || "");

  if (!verificationCode || !username || !password) {
    throw Object.assign(
      new Error("Company Verification Code, username, and password are required"),
      { statusCode: 400 },
    );
  }

  const companyResult = await pool.query(
    `
      SELECT id, company_code, company_name, company_status, subscription_status,
             subscription_start_date, subscription_expiry_date,
             (subscription_start_date IS NOT NULL AND subscription_start_date > CURRENT_DATE) AS subscription_not_started,
             (subscription_expiry_date IS NOT NULL AND subscription_expiry_date < CURRENT_DATE) AS subscription_expired
      FROM companies
      WHERE verification_code = $1
    `,
    [verificationCode],
  );

  if (companyResult.rowCount === 0) {
    throw Object.assign(new Error("Company Verification Code not found"), {
      statusCode: 404,
    });
  }

  const company = companyResult.rows[0];
  const recordFailedLogin = (userId = null) =>
    recordActivityLog({
      companyId: company.id,
      userId,
      action: "Login Failed",
      module: "Authentication",
      entityType: "Company Admin",
      entityId: userId ? String(userId) : null,
      description: "Failed company login attempt",
      ipAddress: audit.ipAddress,
      userAgent: audit.userAgent,
    });

  if (company.company_status !== "ACTIVE") {
    await recordFailedLogin();
    throw Object.assign(new Error("This company account is inactive"), {
      statusCode: 403,
    });
  }
  if (
    company.subscription_status !== "ACTIVE" ||
    company.subscription_not_started ||
    company.subscription_expired
  ) {
    await recordFailedLogin();
    throw Object.assign(new Error("This company subscription is not active"), {
      statusCode: 403,
    });
  }

  const adminResult = await pool.query(
    `
      SELECT id, company_id, full_name, username, email, password_hash,
             role, account_status, must_change_password,
             initial_password_created_at
      FROM company_admins
      WHERE company_id = $1
        AND (LOWER(BTRIM(username)) = LOWER(BTRIM($2)) OR LOWER(BTRIM(email)) = LOWER(BTRIM($2)))
    `,
    [company.id, username],
  );
  const admin = adminResult.rows[0] || null;

  if (!admin) {
    await recordFailedLogin();
    throw Object.assign(new Error("Invalid username or password"), {
      statusCode: 401,
    });
  }
  if (admin.account_status !== "ACTIVE") {
    await recordFailedLogin(admin.id);
    throw Object.assign(new Error("This administrator account is inactive"), {
      statusCode: 403,
    });
  }

  const passwordMatches = await bcrypt.compare(password, admin.password_hash);
  if (!passwordMatches) {
    await recordFailedLogin(admin.id);
    throw Object.assign(new Error("Invalid username or password"), {
      statusCode: 401,
    });
  }

  const securitySettings = await getCompanySecuritySettings(company.id);
  const passwordExpired =
    securitySettings.passwordExpiryDays > 0 &&
    admin.initial_password_created_at &&
    Date.now() - new Date(admin.initial_password_created_at).getTime() >
      securitySettings.passwordExpiryDays * 24 * 60 * 60 * 1000;
  if (passwordExpired && !admin.must_change_password) {
    await pool.query(
      "UPDATE company_admins SET must_change_password = TRUE, updated_at = NOW() WHERE id = $1 AND company_id = $2",
      [admin.id, company.id],
    );
  }

  const session = await createCompanyAdminSession(admin.id, company.id, audit);
  let roleName = admin.role;
  if (admin.role === "COMPANY_USER") {
    const roleResult = await pool.query(
      `
        SELECT r.role_name
        FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id AND r.company_id = ur.company_id
        WHERE ur.company_id = $1 AND ur.user_id = $2
        ORDER BY r.role_name
        LIMIT 1
      `,
      [company.id, admin.id],
    );
    roleName = roleResult.rows[0]?.role_name || "Employee";
  }

  return {
    ...session,
    mustChangePassword: admin.must_change_password || passwordExpired,
    company: {
      id: company.id,
      companyCode: company.company_code,
      companyName: company.company_name,
    },
    user: {
      id: admin.id,
      fullName: admin.full_name,
      username: admin.username,
      email: admin.email,
      role: admin.role,
      roleName,
    },
  };
}

function isCompanyAvailableForLogin(company) {
  return (
    company.company_status === "ACTIVE" &&
    company.subscription_status === "ACTIVE" &&
    !company.subscription_not_started &&
    !company.subscription_expired
  );
}

async function isCompanyVerificationCodeValid(value) {
  const verificationCode = String(value || "").trim().toUpperCase();
  const result = await pool.query(
    `
      SELECT company_status, subscription_status, subscription_start_date,
             subscription_expiry_date,
             (subscription_start_date IS NOT NULL AND subscription_start_date > CURRENT_DATE) AS subscription_not_started,
             (subscription_expiry_date IS NOT NULL AND subscription_expiry_date < CURRENT_DATE) AS subscription_expired
      FROM companies
      WHERE verification_code = $1
      LIMIT 1
    `,
    [verificationCode],
  );
  return result.rowCount > 0 && isCompanyAvailableForLogin(result.rows[0]);
}

async function requestCompanyPasswordReset(input) {
  const verificationCode = input.verificationCode.trim().toUpperCase();
  const email = input.email.trim().toLowerCase();
  const result = await pool.query(
    `
      SELECT admin.id, admin.full_name, admin.email, company.company_name
      FROM companies AS company
      JOIN company_admins AS admin ON admin.company_id = company.id
      WHERE company.verification_code = $1
        AND LOWER(BTRIM(admin.email)) = $2
        AND admin.account_status = 'ACTIVE'
      LIMIT 1
    `,
    [verificationCode, email],
  );

  if (result.rowCount === 0) return;

  const admin = result.rows[0];
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query(
      `
        UPDATE company_admin_password_reset_tokens
        SET used_at = NOW()
        WHERE company_admin_id = $1 AND used_at IS NULL
      `,
      [admin.id],
    );
    await client.query(
      `
        INSERT INTO company_admin_password_reset_tokens
          (company_admin_id, token_hash, expires_at)
        VALUES ($1, $2, $3)
      `,
      [admin.id, tokenHash, expiresAt],
    );
    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
  const resetUrl = `${frontendUrl.replace(/\/$/, "")}/company/reset-password?token=${encodeURIComponent(rawToken)}`;
  try {
    await sendCompanyPasswordResetEmail(
      admin.email,
      admin.full_name,
      result.rows[0].company_name,
      resetUrl,
    );
  } catch (error) {
    try {
      await pool.query(
        `
          UPDATE company_admin_password_reset_tokens
          SET used_at = NOW()
          WHERE company_admin_id = $1 AND token_hash = $2 AND used_at IS NULL
        `,
        [admin.id, tokenHash],
      );
    } catch {
      console.error("Could not invalidate an undelivered company password reset token.");
    }
    const response = String(error.response || "")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email redacted]")
      .replace(/([?&]token=)[^&\s"'<>]+/gi, "$1[redacted]")
      .replace(/\b(password|pass|key|token)=\S+/gi, "$1=[redacted]")
      .slice(0, 300);
    console.error(
      "Company password reset email delivery failed:",
      JSON.stringify({
        code: error.code || "EMAIL_DELIVERY_ERROR",
        responseCode: error.responseCode || null,
        command: error.command || null,
        response: response || null,
      }),
    );
  }
}

async function createCompanyAdminSession(adminId, companyId, audit = {}) {
  const accessSecret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!accessSecret) {
    throw Object.assign(new Error("Authentication service is not configured"), {
      statusCode: 503,
    });
  }

  const refreshToken = randomBytes(48).toString("base64url");
  const refreshTokenHash = createHash("sha256").update(refreshToken).digest("hex");
  const securitySettings = await getCompanySecuritySettings(companyId);
  const expiresAt = new Date(
    Date.now() + securitySettings.sessionTimeoutMinutes * 60 * 1000,
  );
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const sessionResult = await client.query(
      `
        INSERT INTO company_admin_sessions (company_admin_id, refresh_token_hash, expires_at)
        VALUES ($1, $2, $3)
        RETURNING id
      `,
      [adminId, refreshTokenHash, expiresAt],
    );
    const sessionId = sessionResult.rows[0].id;
    await client.query(
      "UPDATE company_admins SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1",
      [adminId],
    );
    await recordActivityLog(
      {
        companyId,
        userId: adminId,
        action: "Login",
        module: "Authentication",
        entityType: "Company Admin",
        entityId: String(adminId),
        description: "Company administrator logged in",
        ipAddress: audit.ipAddress,
        userAgent: audit.userAgent,
      },
      client,
    );
    await client.query("COMMIT");
    transactionStarted = false;
    const accessToken = jwt.sign(
      {
        sub: adminId,
        companyId,
        sessionId,
        principalType: "COMPANY_ADMIN",
      },
      accessSecret,
      { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m" },
    );
    return { accessToken, refreshToken, sessionId };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function refreshCompanyAdminSession(refreshToken) {
  const accessSecret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!accessSecret) {
    throw Object.assign(new Error("Authentication service is not configured"), {
      statusCode: 503,
    });
  }
  const tokenHash = createHash("sha256").update(refreshToken).digest("hex");
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await client.query(
      `
        SELECT s.id AS session_id, s.company_admin_id, a.company_id,
               a.account_status, a.must_change_password, c.company_status,
               c.subscription_status, c.subscription_start_date,
               c.subscription_expiry_date,
               (c.subscription_start_date IS NOT NULL AND c.subscription_start_date > CURRENT_DATE) AS subscription_not_started,
               (c.subscription_expiry_date IS NOT NULL AND c.subscription_expiry_date < CURRENT_DATE) AS subscription_expired
        FROM company_admin_sessions s
        JOIN company_admins a ON a.id = s.company_admin_id
        JOIN companies c ON c.id = a.company_id
        WHERE s.refresh_token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > NOW()
        FOR UPDATE OF s
      `,
      [tokenHash],
    );
    if (result.rowCount === 0) {
      throw Object.assign(new Error("Invalid or expired refresh token"), {
        statusCode: 401,
      });
    }

    const session = result.rows[0];
    if (
      session.account_status !== "ACTIVE" ||
      session.company_status !== "ACTIVE" ||
      session.subscription_status !== "ACTIVE" ||
      session.subscription_not_started ||
      session.subscription_expired
    ) {
      await client.query(
        "UPDATE company_admin_sessions SET revoked_at = NOW() WHERE id = $1",
        [session.session_id],
      );
      await client.query("COMMIT");
      transactionStarted = false;
      throw Object.assign(new Error("This administrator account is unavailable"), {
        statusCode: 403,
      });
    }

    const securitySettings = await getCompanySecuritySettings(
      session.company_id,
      client,
    );
    const nextRefreshToken = randomBytes(48).toString("base64url");
    const nextRefreshHash = createHash("sha256").update(nextRefreshToken).digest("hex");
    const expiresAt = new Date(
      Date.now() + securitySettings.sessionTimeoutMinutes * 60 * 1000,
    );
    await client.query(
      `
        UPDATE company_admin_sessions
        SET refresh_token_hash = $1, expires_at = $2
        WHERE id = $3
      `,
      [nextRefreshHash, expiresAt, session.session_id],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    const accessToken = jwt.sign(
      {
        sub: session.company_admin_id,
        companyId: session.company_id,
        sessionId: session.session_id,
        principalType: "COMPANY_ADMIN",
      },
      accessSecret,
      { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m" },
    );
    return {
      accessToken,
      refreshToken: nextRefreshToken,
      sessionId: session.session_id,
      mustChangePassword: session.must_change_password,
      companyId: String(session.company_id),
    };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function changeCompanyAdminPassword(adminId, sessionId, input, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await client.query(
      "SELECT password_hash, company_id FROM company_admins WHERE id = $1 AND account_status = 'ACTIVE' FOR UPDATE",
      [adminId],
    );
    if (result.rowCount === 0) {
      throw Object.assign(new Error("Administrator account not found or inactive"), {
        statusCode: 404,
      });
    }
    const currentPasswordHash = result.rows[0].password_hash;
    if (!(await bcrypt.compare(input.currentPassword, currentPasswordHash))) {
      throw Object.assign(new Error("Current password is incorrect"), {
        statusCode: 400,
      });
    }
    await assertPasswordPolicy(
      result.rows[0].company_id,
      input.newPassword,
      client,
    );
    if (await bcrypt.compare(input.newPassword, currentPasswordHash)) {
      throw Object.assign(new Error("Choose a password different from your current password"), {
        statusCode: 400,
      });
    }
    const passwordHash = await bcrypt.hash(input.newPassword, 12);
    await client.query(
      `
        UPDATE company_admins
        SET password_hash = $1, must_change_password = FALSE,
            initial_password_created_at = NOW(), updated_at = NOW()
        WHERE id = $2
      `,
      [passwordHash, adminId],
    );
    await client.query(
      `
        UPDATE company_admin_sessions
        SET revoked_at = NOW()
        WHERE company_admin_id = $1 AND id <> $2 AND revoked_at IS NULL
      `,
      [adminId, sessionId],
    );
    await client.query(
      `
        UPDATE company_admin_password_reset_tokens
        SET used_at = NOW()
        WHERE company_admin_id = $1 AND used_at IS NULL
      `,
      [adminId],
    );
    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (company_id, action, module, description)
        SELECT company_id, 'COMPANY_SYSTEM_ADMIN_PASSWORD_CHANGED',
               'COMPANY_ADMIN_MANAGEMENT', 'Company System Administrator changed their password'
        FROM company_admins WHERE id = $1
      `,
      [adminId],
    );
    await recordActivityLog(
      {
        companyId: result.rows[0].company_id,
        userId: adminId,
        action: "Password Changed",
        module: "Authentication",
        entityType: "Company Admin",
        entityId: String(adminId),
        description: "Company administrator changed password",
        ipAddress: audit.ipAddress,
        userAgent: audit.userAgent,
      },
      client,
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { mustChangePassword: false };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function resetCompanyPassword(token, newPassword) {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await client.query(
      `
        SELECT reset_token.company_admin_id, admin.company_id
        FROM company_admin_password_reset_tokens AS reset_token
        JOIN company_admins AS admin ON admin.id = reset_token.company_admin_id
        WHERE reset_token.token_hash = $1
          AND reset_token.used_at IS NULL
          AND reset_token.expires_at > NOW()
          AND admin.account_status = 'ACTIVE'
        FOR UPDATE OF reset_token, admin
      `,
      [tokenHash],
    );
    if (result.rowCount === 0) {
      throw Object.assign(new Error("Reset token is invalid or has expired"), {
        statusCode: 400,
      });
    }

    const { company_admin_id: adminId, company_id: companyId } = result.rows[0];
    await assertPasswordPolicy(companyId, newPassword, client);
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await client.query(
      `
        UPDATE company_admin_password_reset_tokens
        SET used_at = NOW()
        WHERE company_admin_id = $1 AND used_at IS NULL
      `,
      [adminId],
    );
    await client.query(
      `
        UPDATE company_admins
        SET password_hash = $1, must_change_password = FALSE,
            initial_password_created_at = NOW(), updated_at = NOW()
        WHERE id = $2
      `,
      [passwordHash, adminId],
    );
    await client.query(
      `
        UPDATE company_admin_sessions
        SET revoked_at = NOW()
        WHERE company_admin_id = $1 AND revoked_at IS NULL
      `,
      [adminId],
    );
    await recordActivityLog(
      {
        companyId,
        userId: adminId,
        action: "Password Reset",
        module: "Authentication",
        entityType: "Company Admin",
        entityId: String(adminId),
        description: "Company administrator reset their password",
      },
      client,
    );
    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function revokeCompanyAdminSession(adminId, sessionId, companyId, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await client.query(
      `
        UPDATE company_admin_sessions
        SET revoked_at = NOW()
        WHERE company_admin_id = $1 AND id = $2 AND revoked_at IS NULL
        RETURNING id
      `,
      [adminId, sessionId],
    );
    if (result.rowCount > 0) {
      await recordActivityLog(
        {
          companyId,
          userId: adminId,
          action: "Logout",
          module: "Authentication",
          entityType: "Company Admin",
          entityId: String(adminId),
          description: "Company administrator logged out",
          ipAddress: audit.ipAddress,
          userAgent: audit.userAgent,
        },
        client,
      );
    }
    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  createCompany,
  listCompanies,
  getCompanyById,
  updateCompany,
  getVerificationCode,
  regenerateVerificationCode,
  companyLogin,
  isCompanyVerificationCodeValid,
  requestCompanyPasswordReset,
  resetCompanyPassword,
  refreshCompanyAdminSession,
  changeCompanyAdminPassword,
  revokeCompanyAdminSession,
};
