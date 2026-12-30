const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateCreateSuperAdmin,
} = require("../src/modules/super-admin/admins/admin.validation");

const validAdmin = {
  fullName: "Example Admin",
  username: "exampleadmin",
  email: "example@example.com",
  password: "A-secure-password-123",
};

test("validates a new Super Admin account", () => {
  assert.equal(validateCreateSuperAdmin(validAdmin), null);
});

test("rejects missing fields and invalid email", () => {
  assert.equal(validateCreateSuperAdmin(null), "A JSON request body is required");
  assert.equal(
    validateCreateSuperAdmin({ ...validAdmin, email: "invalid" }),
    "A valid email of 255 characters or fewer is required",
  );
  assert.equal(
    validateCreateSuperAdmin({ ...validAdmin, username: " " }),
    "username is required",
  );
});

test("rejects passwords that are too short or exceed bcrypt's byte limit", () => {
  assert.equal(
    validateCreateSuperAdmin({ ...validAdmin, password: "abc" }),
    "password must contain at least 4 characters",
  );
  assert.equal(
    validateCreateSuperAdmin({ ...validAdmin, password: "abcd" }),
    null,
  );
  assert.equal(
    validateCreateSuperAdmin({ ...validAdmin, password: "é".repeat(37) }),
    "password must not exceed 72 UTF-8 bytes",
  );
});
