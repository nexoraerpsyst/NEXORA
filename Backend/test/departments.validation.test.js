const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateDepartmentDefaultRoles,
  validateDepartmentId,
  validateDepartmentInput,
  validateDepartmentQuery,
  validateDepartmentStatus,
  validateEmployeeDepartmentInput,
} = require("../src/modules/departments/department.validation");

test("validates department details and rejects generated or tenant fields", () => {
  const department = {
    departmentName: "Finance",
    managerPersonId: "12",
    description: "Finance operations",
    status: "ACTIVE",
    defaultRoleIds: ["2", "5"],
  };
  assert.equal(validateDepartmentInput(department), null);
  assert.match(
    validateDepartmentInput({ ...department, departmentCode: "DEP-C001-00001" }),
    /unsupported fields/,
  );
  assert.match(
    validateDepartmentInput({ ...department, companyId: "1" }),
    /unsupported fields/,
  );
  assert.match(
    validateDepartmentInput({ ...department, defaultRoleIds: ["2", "2"] }),
    /duplicates/,
  );
  assert.match(
    validateDepartmentInput({ ...department, managerPersonId: "0" }),
    /manager ID/,
  );
  assert.equal(validateDepartmentId("9223372036854775807"), true);
  assert.equal(validateDepartmentId("9223372036854775808"), false);
});

test("validates department search, status, default roles, and employee assignments", () => {
  assert.equal(validateDepartmentQuery({ search: "Fin", status: "ACTIVE", limit: "100" }), null);
  assert.match(validateDepartmentQuery({ status: "PENDING" }), /Status/);
  assert.match(validateDepartmentQuery({ limit: "101" }), /limit/);
  assert.equal(validateDepartmentStatus({ status: "INACTIVE" }), null);
  assert.match(validateDepartmentStatus({ status: "DELETED" }), /Status/);
  assert.equal(validateDepartmentDefaultRoles({ roleIds: ["1", "3"] }), null);
  assert.match(validateDepartmentDefaultRoles({ roleIds: ["1", "1"] }), /duplicates/);
  assert.equal(validateEmployeeDepartmentInput({ departmentId: null }), null);
  assert.equal(validateEmployeeDepartmentInput({ departmentId: "9" }), null);
  assert.match(validateEmployeeDepartmentInput({ departmentId: "invalid" }), /Department ID/);
});
