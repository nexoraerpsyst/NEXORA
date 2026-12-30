const test = require("node:test");
const assert = require("node:assert/strict");
const { validateSystemAdminInput } = require("../src/modules/company-admins/companyAdmin.validation");

const validAdmin = {
  fullName: "System Administrator",
  username: "sysadmin",
  email: "admin@example.com",
  phoneNumber: "+251911000000",
};

test("validates Company System Admin profile and assignment fields", () => {
  assert.equal(validateSystemAdminInput(validAdmin), null);
  assert.match(
    validateSystemAdminInput({ ...validAdmin, email: "not-an-email" }),
    /valid email/,
  );
  assert.match(
    validateSystemAdminInput({ ...validAdmin, companyId: "999" }),
    /unsupported fields/,
  );
  assert.match(
    validateSystemAdminInput({ ...validAdmin, phoneNumber: "x".repeat(31) }),
    /30 characters or fewer/,
  );
});
