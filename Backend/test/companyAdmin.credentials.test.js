const test = require("node:test");
const assert = require("node:assert/strict");
const { generateTemporaryPassword } = require("../src/modules/company-admins/credentials");

test("generates secure temporary passwords with required character groups", () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const password = generateTemporaryPassword();
    assert.equal(password.length, 32);
    assert.match(password, /[A-Z]/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[2-9]/);
    assert.match(password, /[!@#$%_-]/);
  }
});

test("supports policy-compatible temporary passwords up to the configured maximum", () => {
  const password = generateTemporaryPassword(64);
  assert.equal(password.length, 64);
  assert.match(password, /[A-Z]/);
  assert.match(password, /[a-z]/);
  assert.match(password, /[2-9]/);
  assert.match(password, /[!@#$%_-]/);
  assert.throws(() => generateTemporaryPassword(65), /from 4 to 64/);
});
