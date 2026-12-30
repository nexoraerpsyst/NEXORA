const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateCreateCompany,
  validateUpdateCompany,
  validateListCompaniesQuery,
  isValidCompanyId,
  validateCompanyVerificationCode,
  validateCompanyAdminPasswordChange,
  validateCompanyAdminForgotPassword,
  validateCompanyAdminPasswordReset,
  validateCompanyAdminStatus,
} = require("../src/modules/companies/company.validation");

const validCompany = {
  companyName: "Example Company",
  email: "hello@example.com",
  phoneNumber: "+251911000000",
  address: "Addis Ababa",
  country: "Ethiopia",
  businessType: "Private Limited Company (PLC)",
  subscriptionPlan: "STANDARD",
  subscriptionStartDate: "2026-01-01",
  subscriptionExpiryDate: "2027-01-01",
  subscriptionStatus: "PENDING",
  companyStatus: "PENDING",
  systemAdmin: {
    fullName: "System Admin",
    username: "systemadmin",
    email: "admin@example.com",
    phoneNumber: "+251911000000",
    initialPassword: "1234",
    confirmInitialPassword: "1234",
  },
};

test("accepts valid company registration input", () => {
  assert.equal(validateCreateCompany(validCompany), null);
  assert.equal(
    validateCreateCompany({ ...validCompany, logoUrl: "https://res.cloudinary.com/demo/image/upload/logo.png" }),
    null,
  );
  assert.match(
    validateCreateCompany({ ...validCompany, logoUrl: "javascript:alert(1)" }),
    /HTTP or HTTPS/,
  );
});

test("validates company edit fields and keeps identifiers read-only", () => {
  const company = {
    companyName: "Example Company",
    email: "hello@example.com",
    phoneNumber: "+251911000000",
    address: "Addis Ababa",
    country: "Ethiopia",
    businessType: "Private Limited Company (PLC)",
    tinNumber: "1234567890",
    logoUrl: "https://example.com/logo.png",
    subscriptionPlan: "STANDARD",
    subscriptionStartDate: "2026-01-01",
    subscriptionExpiryDate: "2027-01-01",
    subscriptionStatus: "ACTIVE",
    companyStatus: "ACTIVE",
  };
  assert.equal(validateUpdateCompany(company), null);
  assert.match(
    validateUpdateCompany({ ...company, companyCode: "C001" }),
    /read-only fields/,
  );
  assert.match(
    validateUpdateCompany({ ...company, logoUrl: "javascript:alert(1)" }),
    /HTTP or HTTPS/,
  );
  assert.match(
    validateUpdateCompany({ ...company, subscriptionExpiryDate: "2025-12-31" }),
    /on or after/,
  );
});

test("rejects missing required fields, malformed email, and invalid date ranges", () => {
  assert.match(validateCreateCompany({ ...validCompany, email: "" }), /Email is required/);
  assert.match(validateCreateCompany({ ...validCompany, email: "not-an-email" }), /valid email/);
  assert.match(
    validateCreateCompany({
      ...validCompany,
      subscriptionStartDate: "2026-02-30",
    }),
    /valid YYYY-MM-DD date/,
  );
  assert.match(
    validateCreateCompany({
      ...validCompany,
      subscriptionExpiryDate: "2025-12-31",
    }),
    /on or after/,
  );
});

test("accepts only the supported business types", () => {
  const businessTypes = [
    "Private Limited Company (PLC)",
    "Sole Proprietorship (SP)",
    "Share Company (SC)",
    "General Partnership (GP)",
    "Non-Governmental Organization (NGO)",
  ];
  for (const businessType of businessTypes) {
    assert.equal(validateCreateCompany({ ...validCompany, businessType }), null);
  }

  assert.match(
    validateCreateCompany({ ...validCompany, businessType: "Technology" }),
    /Business type is invalid/,
  );
  assert.match(
    validateCreateCompany({ ...validCompany, businessType: " Private Limited Company (PLC) " }),
    /Business type is invalid/,
  );
  assert.match(
    validateCreateCompany({ ...validCompany, businessType: "" }),
    /Business type is required/,
  );
});

test("validates pagination and company status filters", () => {
  assert.equal(validateListCompaniesQuery({ page: "2", limit: "50" }), null);
  assert.match(validateListCompaniesQuery({ page: "0" }), /positive integer/);
  assert.match(validateListCompaniesQuery({ limit: "101" }), /100 or fewer/);
  assert.match(
    validateListCompaniesQuery({ companyStatus: "UNKNOWN" }),
    /companyStatus is invalid/,
  );
});

test("requires valid first Company System Administrator details", () => {
  assert.match(
    validateCreateCompany({ ...validCompany, systemAdmin: undefined }),
    /System Administrator details are required/,
  );
  assert.match(
    validateCreateCompany({
      ...validCompany,
      systemAdmin: { ...validCompany.systemAdmin, email: "invalid" },
    }),
    /System Administrator email must be a valid email address/,
  );
  assert.match(
    validateCreateCompany({
      ...validCompany,
      systemAdmin: { ...validCompany.systemAdmin, phoneNumber: "x".repeat(31) },
    }),
    /phone number must be 30 characters or fewer/,
  );
  assert.match(
    validateCreateCompany({
      ...validCompany,
      systemAdmin: {
        ...validCompany.systemAdmin,
        confirmInitialPassword: "Different-Password-12",
      },
    }),
    /confirmation does not match/,
  );
  assert.equal(
    validateCreateCompany({
      ...validCompany,
      systemAdmin: {
        ...validCompany.systemAdmin,
        initialPassword: "abcd",
        confirmInitialPassword: "abcd",
      },
    }),
    null,
  );
  assert.match(
    validateCreateCompany({
      ...validCompany,
      systemAdmin: {
        ...validCompany.systemAdmin,
        initialPassword: "abc",
        confirmInitialPassword: "abc",
      },
    }),
    /at least 4 non-space characters/,
  );
});

test("accepts only positive PostgreSQL bigint company IDs", () => {
  assert.equal(isValidCompanyId("1"), true);
  assert.equal(isValidCompanyId("9223372036854775807"), true);
  assert.equal(isValidCompanyId("0"), false);
  assert.equal(isValidCompanyId("9223372036854775808"), false);
  assert.equal(isValidCompanyId("1;DROP TABLE companies"), false);
});

test("validates Company Verification Code checks", () => {
  assert.equal(
    validateCompanyVerificationCode({ verificationCode: "NXR-ABCD-EFGH-C001" }),
    null,
  );
  assert.match(validateCompanyVerificationCode(null), /Verification Code is required/);
  assert.match(
    validateCompanyVerificationCode({ verificationCode: " " }),
    /Verification Code is required/,
  );
  assert.match(
    validateCompanyVerificationCode({ verificationCode: "x".repeat(101) }),
    /100 characters or fewer/,
  );
});

test("validates Company System Admin password changes and status updates", () => {
  const validPasswordChange = {
    currentPassword: "temporary-password",
    newPassword: "1234",
    confirmPassword: "1234",
  };
  assert.equal(validateCompanyAdminPasswordChange(validPasswordChange), null);
  assert.match(
    validateCompanyAdminPasswordChange({
      ...validPasswordChange,
      newPassword: "abc",
      confirmPassword: "abc",
    }),
    /at least 4 non-space characters/,
  );
  assert.match(
    validateCompanyAdminPasswordChange({
      ...validPasswordChange,
      confirmPassword: "different-password",
    }),
    /does not match/,
  );
  assert.equal(validateCompanyAdminStatus({ status: "SUSPENDED" }), null);
  assert.match(validateCompanyAdminStatus({ status: "UNKNOWN" }), /Status must be/);
});

test("validates company password reset requests and new passwords", () => {
  const validRequest = {
    verificationCode: "NXR-ABCD-EFGH-C001",
    email: "admin@example.com",
  };
  assert.equal(validateCompanyAdminForgotPassword(validRequest), null);
  assert.match(
    validateCompanyAdminForgotPassword({ ...validRequest, email: "invalid" }),
    /valid email/,
  );
  assert.match(
    validateCompanyAdminForgotPassword({ ...validRequest, verificationCode: "" }),
    /Verification Code is required/,
  );

  assert.equal(
    validateCompanyAdminPasswordReset({ token: "reset-token", newPassword: "abcd" }),
    null,
  );
  assert.match(
    validateCompanyAdminPasswordReset({ token: "", newPassword: "abcd" }),
    /token is required/,
  );
  assert.match(
    validateCompanyAdminPasswordReset({ token: "reset-token", newPassword: "   " }),
    /at least 4 non-space characters/,
  );
  assert.match(
    validateCompanyAdminPasswordReset({
      token: "reset-token",
      newPassword: "é".repeat(37),
    }),
    /72 bytes or fewer/,
  );
});
