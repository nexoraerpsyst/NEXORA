const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateLogin,
  validateRefresh,
  validateForgotPassword,
  validatePasswordReset,
  validateChangePassword,
} = require("../src/modules/super-admin/auth.validation");

test("validates Super Admin login input", () => {
  assert.equal(validateLogin({ username: "admin", password: "password" }), null);
  assert.equal(validateLogin({ username: "", password: "password" }), "username is required");
});

test("requires refresh token", () => {
  assert.equal(validateRefresh({ refreshToken: "secure-token" }), null);
  assert.equal(validateRefresh({}), "refreshToken is required");
});

test("validates forgot-password email", () => {
  assert.equal(validateForgotPassword({ email: "admin@example.com" }), null);
  assert.equal(validateForgotPassword({ email: "invalid" }), "A valid email is required");
});

test("validates password reset and change password inputs", () => {
  assert.equal(
    validatePasswordReset({ token: "reset-token", newPassword: "abcd" }),
    null,
  );
  assert.match(validatePasswordReset({ token: "reset-token", newPassword: "abc" }), /4 characters/);
  assert.match(
    validatePasswordReset({ token: "reset-token", newPassword: "é".repeat(37) }),
    /72 UTF-8 bytes/,
  );
  assert.equal(
    validateChangePassword({
      currentPassword: "Old-secure-password",
      newPassword: "abcd",
    }),
    null,
  );
});
