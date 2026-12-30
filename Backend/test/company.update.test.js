const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");

const pool = require("../src/config/database");
const { updateCompany } = require("../src/modules/companies/company.service");

function empty(rows = []) {
  return { rows, rowCount: rows.length };
}

function stubConnect(queryHandler) {
  const originalConnect = pool.connect;
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      return queryHandler(sql, values);
    },
    release() {},
  };
  pool.connect = async () => client;
  return {
    calls,
    restore() {
      pool.connect = originalConnect;
    },
  };
}

const companyEdit = {
  companyName: "Updated Company",
  email: "other@example.com",
  phoneNumber: "+251900000000",
  address: "New address",
  country: "Ethiopia",
  businessType: "Private Limited Company (PLC)",
  tinNumber: "123456789",
  logoUrl: "https://example.com/logo.png",
  subscriptionPlan: "PROFESSIONAL",
  subscriptionStartDate: "2026-01-01",
  subscriptionExpiryDate: "2027-01-01",
  subscriptionStatus: "ACTIVE",
  companyStatus: "ACTIVE",
};

test("company edits preserve identifiers and roll back duplicate email changes", async () => {
  const stub = stubConnect((sql) => {
    if (sql.includes("SELECT id, company_code FROM companies")) {
      return empty([{ id: "21", company_code: "C021" }]);
    }
    if (sql.includes("LOWER(BTRIM(email))")) return empty([{ "?column?": 1 }]);
    return empty();
  });
  try {
    await assert.rejects(
      updateCompany("21", companyEdit, { superAdminId: "3" }),
      /company with this email already exists/,
    );
    assert.ok(stub.calls.some(call => call.sql.includes("LOCK TABLE companies")));
    assert.equal(stub.calls.some(call => call.sql.includes("UPDATE companies")), false);
    assert.equal(stub.calls.some(call => call.sql.includes("UPDATE company_licenses")), false);
    assert.ok(stub.calls.some(call => call.sql === "ROLLBACK"));
  } finally {
    stub.restore();
  }
});

test("company and subscription updates commit together and preserve immutable codes", async () => {
  const stub = stubConnect((sql) => {
    if (sql.includes("SELECT id, company_code FROM companies")) {
      return empty([{ id: "21", company_code: "C021" }]);
    }
    if (sql.includes("SELECT id, subscription_plan, subscription_start_date")) {
      return empty([{
        id: "21",
        subscription_plan: "STANDARD",
        subscription_start_date: null,
        subscription_expiry_date: null,
        subscription_status: "PENDING",
      }]);
    }
    if (sql.includes("INSERT INTO company_licenses")) return empty([{ id: "lic-1" }]);
    if (sql.includes("SELECT company.id, company.company_code")) {
      return empty([{
        id: "21",
        company_code: "C021",
        company_name: companyEdit.companyName,
        company_status: "ACTIVE",
        subscription_plan: "PROFESSIONAL",
        subscription_start_date: "2026-01-01",
        subscription_expiry_date: "2027-01-01",
        subscription_status: "ACTIVE",
      }]);
    }
    if (sql.includes("SELECT id, company_code, verification_code")) {
      return empty([{
        id: "21",
        company_code: "C021",
        verification_code: "NXR-C021",
        company_name: companyEdit.companyName,
        logo_url: companyEdit.logoUrl,
        email: companyEdit.email,
        phone_number: companyEdit.phoneNumber,
        address: companyEdit.address,
        country: companyEdit.country,
        business_type: companyEdit.businessType,
        tin_number: companyEdit.tinNumber,
        subscription_plan: companyEdit.subscriptionPlan,
        subscription_start_date: companyEdit.subscriptionStartDate,
        subscription_expiry_date: companyEdit.subscriptionExpiryDate,
        subscription_status: companyEdit.subscriptionStatus,
        company_status: companyEdit.companyStatus,
      }]);
    }
    return empty();
  });
  try {
    const updated = await updateCompany("21", companyEdit, { superAdminId: "3" });
    assert.equal(updated.companyCode, "C021");
    assert.equal(updated.verificationCode, "NXR-C021");
    assert.equal(updated.subscriptionPlan, "PROFESSIONAL");
    assert.equal(stub.calls.filter(call => call.sql.includes("INSERT INTO super_admin_audit_logs")).length, 2);
    assert.ok(stub.calls.some(call => call.sql === "COMMIT"));
    assert.equal(stub.calls.some(call => call.sql === "ROLLBACK"), false);
  } finally {
    stub.restore();
  }
});

test("company updates never accept client changes to company ID or code", () => {
  const { validateUpdateCompany } = require("../src/modules/companies/company.validation");
  assert.match(
    validateUpdateCompany({ ...companyEdit, id: "22" }),
    /read-only fields/,
  );
  assert.match(
    validateUpdateCompany({ ...companyEdit, companyCode: "C999" }),
    /read-only fields/,
  );
});
