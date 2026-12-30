const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
process.env.JWT_ACCESS_SECRET = "unit-test-secret";

const pool = require("../src/config/database");
const emailService = require("../src/config/email");
const deliveredWelcomeEmails = [];
emailService.sendCompanyAdminWelcomeEmail = async (message) => {
  deliveredWelcomeEmails.push(message);
};
const companyAdminService = require("../src/modules/company-admins/companyAdmin.service");
const { authenticateSuperAdmin } = require("../src/middleware/authenticate");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");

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

test("System Admin creation hashes a generated password and delivers it only through the welcome workflow", async () => {
  deliveredWelcomeEmails.length = 0;
  let insertedAdminValues;
  const stub = stubConnect((sql, values = []) => {
    if (sql.includes("FROM companies WHERE id = $1 FOR UPDATE")) {
      return empty([{
        id: "21",
        company_code: "C021",
        company_name: "Test Company",
        verification_code: "NXR-C021",
      }]);
    }
    if (sql.includes("FROM company_admins") && sql.includes("COMPANY_SYSTEM_ADMIN")) {
      return empty();
    }
    if (sql.includes("SELECT * FROM security_settings")) return empty();
    if (sql.includes("INSERT INTO company_admins")) {
      insertedAdminValues = values;
      return empty([{
        id: "31",
        company_id: "21",
        full_name: "System Admin",
        username: "sysadmin",
        email: "admin@example.com",
        phone_number: null,
        role: "COMPANY_SYSTEM_ADMIN",
        account_status: "ACTIVE",
        must_change_password: true,
      }]);
    }
    return empty();
  });
  try {
    const result = await companyAdminService.createCompanySystemAdmin("21", {
      fullName: "System Admin",
      username: "sysadmin",
      email: "admin@example.com",
    }, { superAdminId: "1" });
    assert.equal(result.admin.id, "31");
    assert.equal(result.admin.status, "ACTIVE");
    assert.equal(result.emailDelivery.status, "SENT");
    assert.equal(Object.hasOwn(result.admin, "password_hash"), false);
    assert.equal(Object.hasOwn(result.admin, "passwordHash"), false);
    assert.equal(deliveredWelcomeEmails.length, 1);
    const temporaryPassword = deliveredWelcomeEmails[0].temporaryPassword;
    assert.equal(temporaryPassword.length, 64);
    assert.notEqual(insertedAdminValues[5], temporaryPassword);
    assert.equal(await bcrypt.compare(temporaryPassword, insertedAdminValues[5]), true);
    assert.ok(stub.calls.some(call => call.sql === "COMMIT"));
    assert.ok(stub.calls.some(call => call.sql.includes("INSERT INTO super_admin_audit_logs")));
  } finally {
    stub.restore();
  }
});

test("System Admin creation refuses a second assignment while holding the company lock", async () => {
  const stub = stubConnect((sql) => {
    if (sql.includes("FROM companies WHERE id = $1 FOR UPDATE")) {
      return empty([{
        id: "21",
        company_code: "C021",
        company_name: "Test Company",
        verification_code: "NXR-C021",
      }]);
    }
    if (sql.includes("FROM company_admins") && sql.includes("COMPANY_SYSTEM_ADMIN")) {
      return empty([{ id: "9" }]);
    }
    return empty();
  });
  try {
    await assert.rejects(
      companyAdminService.createCompanySystemAdmin("21", {
        fullName: "Another Admin",
        username: "another.admin",
        email: "another@example.com",
      }),
      /already has an assigned System Admin/,
    );
    assert.equal(
      stub.calls.some(call => call.sql.includes("INSERT INTO company_admins")),
      false,
    );
    assert.ok(stub.calls.some(call => call.sql === "ROLLBACK"));
  } finally {
    stub.restore();
  }
});

test("System Admin profile updates are company-scoped and audited", async () => {
  const stub = stubConnect((sql) => {
    if (sql.includes("SELECT a.id, a.company_id") && sql.includes("FOR UPDATE")) {
      return empty([{ id: "7", company_id: "21" }]);
    }
    if (sql.includes("UPDATE company_admins")) {
      return empty([{
        id: "7",
        company_id: "21",
        full_name: "Updated Admin",
        username: "updated.admin",
        email: "updated@example.com",
        phone_number: "+251900000000",
        role: "COMPANY_SYSTEM_ADMIN",
        account_status: "ACTIVE",
        must_change_password: true,
      }]);
    }
    if (sql.includes("SELECT company_code, company_name")) {
      return empty([{ company_code: "C021", company_name: "Test Company" }]);
    }
    return empty();
  });
  try {
    const admin = await companyAdminService.updateCompanySystemAdminProfile("7", {
      fullName: "Updated Admin",
      username: "updated.admin",
      email: "updated@example.com",
      phoneNumber: "+251900000000",
    }, { superAdminId: "1" });
    assert.equal(admin.companyId, "21");
    assert.equal(admin.role, "COMPANY_SYSTEM_ADMIN");
    assert.equal(stub.calls.some(call => call.sql.includes("INSERT INTO super_admin_audit_logs")), true);
    assert.equal(JSON.stringify(admin).includes("password_hash"), false);
  } finally {
    stub.restore();
  }
});

test("System Admin status updates reject an administrator from another company", async () => {
  const stub = stubConnect((sql, values) => {
    if (sql.includes("UPDATE company_admins")) {
      assert.match(sql, /company_id::text = \$3/);
      assert.deepEqual(values, ["INACTIVE", "7", "99"]);
      return empty();
    }
    return empty();
  });
  try {
    await assert.rejects(
      companyAdminService.updateCompanyAdminStatus(
        "7",
        "INACTIVE",
        {},
        "99",
      ),
      /not found/,
    );
    assert.equal(stub.calls.some(call => call.sql.includes("UPDATE company_admin_sessions")), false);
    assert.ok(stub.calls.some(call => call.sql === "ROLLBACK"));
  } finally {
    stub.restore();
  }
});

test("deactivation revokes Company Admin sessions and reset tokens", async () => {
  const stub = stubConnect((sql) => {
    if (sql.includes("UPDATE company_admins")) {
      return empty([{
        id: "7",
        company_id: "21",
        full_name: "System Admin",
        username: "sysadmin",
        email: "admin@example.com",
        role: "COMPANY_SYSTEM_ADMIN",
        account_status: "INACTIVE",
      }]);
    }
    if (sql.includes("SELECT company_code, company_name")) {
      return empty([{ company_code: "C021", company_name: "Test Company" }]);
    }
    return empty();
  });
  try {
    const admin = await companyAdminService.updateCompanyAdminStatus(
      "7",
      "INACTIVE",
      { superAdminId: "1" },
    );
    assert.equal(admin.status, "INACTIVE");
    assert.ok(stub.calls.some(call => call.sql.includes("UPDATE company_admin_sessions")));
    assert.ok(stub.calls.some(call => call.sql.includes("UPDATE company_admin_password_reset_tokens")));
    assert.ok(stub.calls.some(call => call.sql.includes("INSERT INTO super_admin_audit_logs")));
  } finally {
    stub.restore();
  }
});

test("initial password recreation requires the assigned System Admin to be active", async () => {
  const stub = stubConnect((sql) => {
    if (sql.includes("FROM company_admins a") && sql.includes("FOR UPDATE OF a")) {
      return empty([{
        id: "7",
        company_id: "21",
        full_name: "System Admin",
        username: "sysadmin",
        email: "admin@example.com",
        account_status: "INACTIVE",
        role: "COMPANY_SYSTEM_ADMIN",
        company_name: "Test Company",
        company_code: "C021",
      }]);
    }
    return empty();
  });
  try {
    await assert.rejects(
      companyAdminService.recreateInitialPassword("7", "21"),
      /Activate the administrator account/,
    );
    assert.equal(stub.calls.some(call => call.sql.includes("UPDATE company_admins")), false);
    assert.ok(stub.calls.some(call => call.sql === "ROLLBACK"));
  } finally {
    stub.restore();
  }
});

test("Company Admin principals cannot authenticate to Super Admin endpoints", async () => {
  const token = jwt.sign({ principalType: "COMPANY_ADMIN" }, process.env.JWT_ACCESS_SECRET);
  const req = {
    get(name) {
      return name === "authorization" ? `Bearer ${token}` : undefined;
    },
  };
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextCalled = false;
  await authenticateSuperAdmin(req, response, () => { nextCalled = true; });
  assert.equal(response.statusCode, 403);
  assert.equal(nextCalled, false);
});
