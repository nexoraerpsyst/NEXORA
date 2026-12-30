const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const {
  validateCompanyLicenseInput,
  validateCompanyNotificationSettingsInput,
  validateCompanyPreferencesInput,
  validateSecuritySettingsInput,
} = require("../src/modules/system-settings/settings.validation");
const pool = require("../src/config/database");
const {
  getCompanyNotificationSettings,
  getCompanySecuritySettings,
  getSystemInformation,
} = require("../src/modules/system-settings/settings.service");

test("validates supported company security policy fields", () => {
  assert.equal(
    validateSecuritySettingsInput({
      minPasswordLength: 12,
      requireLowercase: true,
      passwordExpiryDays: 0,
      sessionTimeoutMinutes: 45,
    }),
    null,
  );
  assert.match(
    validateSecuritySettingsInput({ maxLoginAttempts: 3 }),
    /unsupported/,
  );
});

test("preserves a stored null password-expiry setting", async () => {
  const query = pool.query;
  pool.query = async (sql, values) => {
    assert.match(sql, /WHERE company_id = \$1/);
    assert.deepEqual(values, ["42"]);
    return { rows: [{ password_expiry_days: null }] };
  };
  try {
    const settings = await getCompanySecuritySettings("42");
    assert.equal(settings.passwordExpiryDays, null);
  } finally {
    pool.query = query;
  }
});

test("validates persisted company preference fields", () => {
  assert.equal(
    validateCompanyPreferencesInput({
      currency: "ETB",
      dateFormat: "DD/MM/YYYY",
      timeZone: "Africa/Addis_Ababa",
      language: "en",
      financialYearStart: "2024-02-29",
      decimalPrecision: 2,
      theme: "light",
      logoDisplay: true,
      notificationEnabled: true,
    }),
    null,
  );
  assert.match(
    validateCompanyPreferencesInput({ financialYearStart: "2025-02-29" }),
    /valid YYYY-MM-DD/,
  );
});

test("validates notification category preferences", () => {
  assert.equal(
    validateCompanyNotificationSettingsInput({
      lowStock: false,
      expiry: true,
      pendingTasks: false,
    }),
    null,
  );
  assert.match(
    validateCompanyNotificationSettingsInput({ lowStock: "false" }),
    /boolean/,
  );
  assert.match(
    validateCompanyNotificationSettingsInput({ email: true }),
    /unsupported/,
  );
});

test("loads notification settings using the authenticated company scope", async () => {
  const queries = [];
  const queryable = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes("company_preferences")) {
        return { rows: [{ notification_enabled: false }] };
      }
      return {
        rows: [{ setting_value: JSON.stringify({ lowStock: false }) }],
      };
    },
  };

  const settings = await getCompanyNotificationSettings("42", queryable);

  assert.deepEqual(settings, {
    notificationEnabled: false,
    lowStock: false,
    expiry: true,
    pendingTasks: true,
  });
  assert.equal(queries.length, 2);
  assert.ok(queries.every(({ values }) => values[0] === "42"));
});

test("returns only safe backend and database diagnostics", async () => {
  const information = await getSystemInformation({
    query: async () => ({ rows: [{ server_time: "2026-01-01T00:00:00.000Z" }] }),
  });

  assert.deepEqual(Object.keys(information).sort(), [
    "application",
    "backendStatus",
    "databaseStatus",
    "databaseType",
    "environment",
    "serverTime",
    "version",
  ]);
  assert.equal(information.databaseStatus, "connected");
});

test("rejects impossible subscription dates and expiry before activation", () => {
  const license = {
    subscriptionPlan: "STANDARD",
    status: "ACTIVE",
    activationDate: "2025-02-28",
    expiryDate: "2026-02-28",
  };
  assert.equal(validateCompanyLicenseInput(license), null);
  assert.match(
    validateCompanyLicenseInput({ ...license, activationDate: "2025-02-31" }),
    /valid YYYY-MM-DD/,
  );
  assert.match(
    validateCompanyLicenseInput({
      ...license,
      activationDate: "2026-03-01",
      expiryDate: "2026-02-28",
    }),
    /on or after/,
  );
});
