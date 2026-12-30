const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateInitialSuperAdmin,
} = require("../src/modules/super-admin/setup.validation");

const validAdmin = {
  full_name: "System Administrator",
  username: "superadmin",
  email: "admin@example.com",
  password: "A-strong-initial-password",
};

test("validates an initial Super Admin setup request", () => {
  assert.equal(validateInitialSuperAdmin(validAdmin), null);
});

test("rejects missing and malformed account fields", () => {
  assert.equal(
    validateInitialSuperAdmin(null),
    "A JSON request body is required",
  );
  assert.equal(
    validateInitialSuperAdmin({ ...validAdmin, full_name: " " }),
    "full_name is required",
  );
  assert.equal(
    validateInitialSuperAdmin({ ...validAdmin, email: "not-an-email" }),
    "A valid email of 255 characters or fewer is required",
  );
});

test("requires a strong bcrypt-compatible password", () => {
  assert.match(
    validateInitialSuperAdmin({ ...validAdmin, password: "short" }),
    /at least 14 characters/,
  );
  assert.match(
    validateInitialSuperAdmin({ ...validAdmin, password: "é".repeat(37) }),
    /72 UTF-8 bytes/,
  );
});
