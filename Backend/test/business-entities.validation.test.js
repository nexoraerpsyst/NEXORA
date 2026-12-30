const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateId,
  validateQuery,
  validatePersonInput,
  validateUserAccount,
  validateOrganizationInput,
  validateEmployeeCategoryInput,
} = require("../src/modules/business-entities/entity.validation");

const employee = {
  employeeCategoryId: "12",
  hireDate: "2026-01-15",
  departmentId: "3",
  department: "Finance",
  jobTitle: "Analyst",
  basicSalary: "12500.50",
  employmentStatus: "ACTIVE",
  notes: "",
};

test("validates person details, multiple roles, and employee information", () => {
  const person = {
    firstName: "Ada",
    middleName: "M",
    lastName: "Example",
    email: "ada@example.com",
    businessRoles: ["EMPLOYEE", "CUSTOMER"],
    employee,
  };
  assert.equal(validatePersonInput(person), null);
  assert.match(
    validatePersonInput({ ...person, businessRoles: ["CUSTOMER", "CUSTOMER"] }),
    /duplicate roles/,
  );
  assert.match(
    validatePersonInput({ ...person, employee: { ...employee, employeeCategoryId: "0" } }),
    /employee category/,
  );
  assert.match(
    validatePersonInput({ ...person, companyId: "99" }),
    /unsupported fields/,
  );
  assert.match(
    validatePersonInput({ ...person, businessEntityCategoryId: "9223372036854775808" }),
    /category ID/,
  );
  assert.match(
    validatePersonInput({ ...person, businessRoles: ["CUSTOMER"], employee }),
    /only allowed/,
  );
  assert.equal(
    validatePersonInput({ ...person, email: "", lastName: "" }),
    null,
  );
  assert.match(
    validatePersonInput({
      ...person,
      employee: { ...employee, departmentId: "0" },
    }),
    /valid department/,
  );
  assert.equal(
    validatePersonInput({
      firstName: person.firstName,
      lastName: person.lastName,
      businessRoles: ["CUSTOMER"],
      email: "",
    }),
    null,
  );
  assert.match(
    validatePersonInput({
      firstName: person.firstName,
      businessRoles: ["CUSTOMER"],
      email: "",
    }),
    /Last name is required/,
  );
});

test("validates User employee account requirements and multiple assigned roles", () => {
  const account = {
    username: "ada.user",
    initialPassword: "ValidPassword1!",
    status: "ACTIVE",
    roleIds: ["4", "9"],
  };
  assert.equal(validateUserAccount(account), null);
  assert.equal(
    validatePersonInput({
      firstName: "Ada",
      lastName: "Example",
      businessRoles: ["EMPLOYEE"],
      employee,
      userAccount: account,
    }),
    null,
  );
  assert.equal(
    validateUserAccount({ ...account, roleIds: [] }),
    "Select at least one company role for this employee.",
  );
  assert.match(
    validateUserAccount({ ...account, roleIds: ["4", "4"] }),
    /valid and unique/,
  );
  assert.match(
    validateUserAccount({ ...account, username: "ab" }),
    /Username is required/,
  );
  assert.match(
    validateUserAccount({ ...account, initialPassword: "short" + "x".repeat(70) }),
    /72 bytes or fewer/,
  );
  assert.match(
    validatePersonInput({
      firstName: "Ada",
      lastName: "Example",
      businessRoles: ["CUSTOMER"],
      userAccount: account,
    }),
    /only allowed for employees/,
  );
});

test("validates uploaded photo size and accepts a department-scoped employee", () => {
  const person = {
    firstName: "Ada",
    lastName: "Example",
    email: "ada@example.com",
    businessRoles: ["EMPLOYEE"],
    employee,
    photoUrl: `data:image/jpeg;base64,${"a".repeat(820000)}`,
  };
  assert.equal(validatePersonInput(person), null);
  assert.equal(
    validatePersonInput({
      ...person,
      employee: { ...employee, employmentStatus: "ON LEAVE" },
    }),
    null,
  );
  assert.match(
    validatePersonInput({ ...person, photoUrl: `${person.photoUrl}${"a".repeat(100000)}` }),
    /Photo must be 900000 characters or fewer/,
  );
});

test("validates organization role assignments and organization type", () => {
  const organization = {
    organizationName: "Example Trading",
    organizationType: "PRIVATE LIMITED COMPANY (PLC)",
    businessRoles: ["CUSTOMER", "SUPPLIER"],
    email: "contact@example.com",
  };
  assert.equal(validateOrganizationInput(organization), null);
  assert.match(
    validateOrganizationInput({ ...organization, businessRoles: ["EMPLOYEE"] }),
    /unsupported/,
  );
  assert.match(
    validateOrganizationInput({ ...organization, organizationCode: "CUS-C001-00001" }),
    /unsupported fields/,
  );
  assert.match(
    validateOrganizationInput({ ...organization, businessEntityCategoryId: "0" }),
    /category ID/,
  );
});

test("validates employee category inputs and company-scoped list filters", () => {
  assert.equal(
    validateEmployeeCategoryInput({
      categoryName: "Seasonal Worker",
      description: "Short term",
      status: "ACTIVE",
    }),
    null,
  );
  assert.match(
    validateEmployeeCategoryInput({ categoryName: " ", status: "ACTIVE" }),
    /Category name/,
  );
  assert.equal(validateQuery({ page: "2", limit: "100", role: "EMPLOYEE" }, ["EMPLOYEE"]), null);
  assert.match(validateQuery({ limit: "101" }, []), /limit/);
  assert.match(validateQuery({ role: "EMPLOYEE" }, []), /role/);
  assert.equal(validateId("9223372036854775807"), true);
  assert.equal(validateId("9223372036854775808"), false);
});
