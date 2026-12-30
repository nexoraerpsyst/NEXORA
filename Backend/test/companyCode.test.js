const test = require("node:test");
const assert = require("node:assert/strict");
const { generateVerificationCode } = require("../src/modules/companies/companyCode");

test("generates the professional Company Verification Code format", () => {
  const code = generateVerificationCode("C001");

  assert.match(code, /^NXR-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-C001$/);
});
