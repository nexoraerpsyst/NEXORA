const PERSON_ROLES = ["EMPLOYEE", "CUSTOMER", "SUPPLIER"];
const ORGANIZATION_ROLES = ["CUSTOMER", "SUPPLIER"];
const STATUSES = ["ACTIVE", "INACTIVE"];
const ORGANIZATION_TYPES = [
  "PRIVATE LIMITED COMPANY (PLC)",
  "SHARE COMPANY (SC)",
  "SOLE PROPRIETORSHIP",
  "GENERAL PARTNERSHIP",
  "NGO",
  "OTHER",
];
const EMPLOYMENT_STATUSES = ["ACTIVE", "ON LEAVE", "ON_LEAVE", "TERMINATED"];
const MAX_PHOTO_URL_LENGTH = 900000;
const MAX_BIGINT = 9223372036854775807n;

function validId(value) {
  const text = String(value ?? "");
  return /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= MAX_BIGINT;
}

function validateId(value) {
  return validId(value);
}

function validateStatus(body) {
  return body && typeof body.status === "string" &&
    STATUSES.includes(body.status.trim().toUpperCase())
    ? null
    : "Status must be ACTIVE or INACTIVE";
}

function validateQuery(query, allowedRoles) {
  for (const [field, defaultValue, max] of [
    ["page", 1, Number.MAX_SAFE_INTEGER],
    ["limit", 20, 100],
  ]) {
    if (query[field] === undefined || query[field] === "") continue;
    if (!/^[1-9]\d*$/.test(String(query[field]))) {
      return `${field} must be a positive integer`;
    }
    if (Number(query[field]) > max || !Number.isSafeInteger(Number(query[field]))) {
      return `${field} exceeds the allowed limit`;
    }
  }
  if (query.search !== undefined &&
      (typeof query.search !== "string" || query.search.trim().length > 100)) {
    return "Search must be 100 characters or fewer";
  }
  if (query.role && !allowedRoles.includes(String(query.role).trim().toUpperCase())) {
    return "Business role is invalid";
  }
  if (query.status && !STATUSES.includes(String(query.status).trim().toUpperCase())) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return null;
}

function validateRoleList(roles, allowedRoles, label) {
  if (!Array.isArray(roles) || roles.length === 0) {
    return `${label} must include at least one business role`;
  }
  if (roles.some(role =>
    typeof role !== "string" || !allowedRoles.includes(role.trim().toUpperCase())
  )) {
    return `${label} contains an unsupported business role`;
  }
  if (new Set(roles.map(role => role.trim().toUpperCase())).size !== roles.length) {
    return `${label} cannot contain duplicate roles`;
  }
  return null;
}

function optionalText(body, field, label, max) {
  if (body[field] === undefined || body[field] === null) return null;
  if (typeof body[field] !== "string" || body[field].trim().length > max) {
    return `${label} must be ${max} characters or fewer`;
  }
  return null;
}

function validEmail(value) {
  return value == null || value === "" ||
    (typeof value === "string" && value.length <= 150 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()));
}

function validDate(value) {
  return value == null || value === "" ||
    (typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
}

function validateEmployeeInfo(info) {
  if (!info || typeof info !== "object" || Array.isArray(info)) {
    return "Employee details are required when Employee is selected";
  }
  const allowed = new Set([
    "employeeCategoryId",
    "hireDate",
    "departmentId",
    "department",
    "jobTitle",
    "basicSalary",
    "employmentStatus",
    "notes",
  ]);
  if (Object.keys(info).some(key => !allowed.has(key))) {
    return "Employee details contain unsupported fields";
  }
  if (!validId(info.employeeCategoryId)) {
    return "Select a valid employee category";
  }
  if (
    info.departmentId !== undefined &&
    info.departmentId !== null &&
    info.departmentId !== "" &&
    !validId(info.departmentId)
  ) {
    return "Select a valid department";
  }
  if (!validDate(info.hireDate)) return "Hire date must be a valid date";
  for (const [field, label, max] of [
    ["department", "Department", 150],
    ["jobTitle", "Job title", 150],
    ["notes", "Employee notes", 2000],
  ]) {
    const error = optionalText(info, field, label, max);
    if (error) return error;
  }
  if (
    info.basicSalary !== undefined &&
    info.basicSalary !== null &&
    info.basicSalary !== "" &&
    (typeof info.basicSalary !== "string" ||
      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(info.basicSalary.trim()))
  ) {
    return "Basic salary must be a non-negative decimal";
  }
  if (
    info.employmentStatus !== undefined &&
    !EMPLOYMENT_STATUSES.includes(
      String(info.employmentStatus).trim().toUpperCase(),
    )
  ) {
    return "Employment status must be Active, On Leave, or Terminated";
  }
  return null;
}

function validateUserAccount(account) {
  if (!account || typeof account !== "object" || Array.isArray(account)) {
    return "User account details are required";
  }
  if (Object.keys(account).some(field =>
    !["username", "initialPassword", "status", "roleIds"].includes(field)
  )) {
    return "User account details contain unsupported fields";
  }
  if (
    typeof account.username !== "string" ||
    account.username.trim().length < 3 ||
    account.username.trim().length > 100
  ) {
    return "Username is required and must be between 3 and 100 characters";
  }
  if (
    account.initialPassword !== undefined &&
    account.initialPassword !== null &&
    (typeof account.initialPassword !== "string" ||
      account.initialPassword.length < 4 ||
      Buffer.byteLength(account.initialPassword, "utf8") > 72)
  ) {
    return "Initial password must contain at least 4 characters and be 72 bytes or fewer";
  }
  if (
    account.status !== undefined &&
    !STATUSES.includes(String(account.status).trim().toUpperCase())
  ) {
    return "Account status must be ACTIVE or INACTIVE";
  }
  if (!Array.isArray(account.roleIds) || account.roleIds.length === 0) {
    return "Select at least one company role for this employee.";
  }
  if (
    account.roleIds.length > 100 ||
    account.roleIds.some(roleId => !validId(roleId)) ||
    new Set(account.roleIds.map(String)).size !== account.roleIds.length
  ) {
    return "Assigned role IDs must be valid and unique";
  }
  return null;
}

function validatePersonInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Person details are required";
  }
  const hasEmployeeRole = Array.isArray(body.businessRoles) &&
    body.businessRoles.some(role => typeof role === "string" && role.trim().toUpperCase() === "EMPLOYEE");
  const allowed = new Set([
    "firstName", "middleName", "lastName", "gender", "dateOfBirth",
    "phone", "alternativePhone", "email", "tinNumber", "country", "region",
    "city", "subCity", "woreda", "address", "photoUrl", "businessRoles",
    "status", "notes", "employee", "businessEntityCategoryId",
    "userAccount",
  ]);
  if (Object.keys(body).some(field => !allowed.has(field))) {
    return "Person details contain unsupported fields";
  }
  if (typeof body.firstName !== "string" || !body.firstName.trim() || body.firstName.trim().length > 100) {
    return "First name is required and must be 100 characters or fewer";
  }
  if (!hasEmployeeRole &&
      (typeof body.lastName !== "string" || !body.lastName.trim() || body.lastName.trim().length > 100)) {
    return "Last name is required and must be 100 characters or fewer";
  }
  for (const [field, label, max] of [
    ["middleName", "Middle name", 100],
    ["lastName", "Last name", 100],
    ["gender", "Gender", 30],
    ["phone", "Phone number", 30],
    ["alternativePhone", "Alternative phone", 30],
    ["tinNumber", "TIN number", 100],
    ["country", "Country", 100],
    ["region", "Region", 100],
    ["city", "City", 100],
    ["subCity", "Sub city", 100],
    ["woreda", "Woreda", 100],
    ["address", "Address", 2000],
    ["notes", "Notes", 2000],
  ]) {
    const error = optionalText(body, field, label, max);
    if (error) return error;
  }
  const photoError = optionalText(body, "photoUrl", "Photo", MAX_PHOTO_URL_LENGTH);
  if (photoError) return photoError;
  if (body.email !== undefined && !validEmail(body.email)) {
    return "Email address is invalid";
  }
  if (body.dateOfBirth !== undefined && !validDate(body.dateOfBirth)) {
    return "Date of birth must be a valid date";
  }
  if (
    body.businessEntityCategoryId !== undefined &&
    body.businessEntityCategoryId !== null &&
    body.businessEntityCategoryId !== "" &&
    !validId(body.businessEntityCategoryId)
  ) {
    return "Business entity category ID is invalid";
  }
  if (
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !STATUSES.includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  const rolesError = validateRoleList(body.businessRoles, PERSON_ROLES, "Business roles");
  if (rolesError) return rolesError;
  if (hasEmployeeRole) {
    const employeeError = validateEmployeeInfo(body.employee);
    if (employeeError) return employeeError;
  } else if (body.employee !== undefined && body.employee !== null) {
    return "Employee details are only allowed when Employee is selected";
  }
  if (body.userAccount !== undefined) {
    if (!hasEmployeeRole) {
      return "User account details are only allowed for employees";
    }
    const accountError = validateUserAccount(body.userAccount);
    if (accountError) return accountError;
  }
  return null;
}

function validateOrganizationInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Organization details are required";
  }
  const allowed = new Set([
    "organizationName", "tradeName", "organizationType", "tinNumber",
    "registrationNumber", "contactPerson", "phone", "alternativePhone",
    "email", "website", "country", "region", "city", "subCity", "woreda",
    "address", "logoUrl", "businessRoles", "status", "notes",
    "businessEntityCategoryId",
  ]);
  if (Object.keys(body).some(field => !allowed.has(field))) {
    return "Organization details contain unsupported fields";
  }
  if (
    typeof body.organizationName !== "string" ||
    !body.organizationName.trim() ||
    body.organizationName.trim().length > 150
  ) {
    return "Organization name is required and must be 150 characters or fewer";
  }
  for (const [field, label, max] of [
    ["tradeName", "Trade name", 150],
    ["tinNumber", "TIN number", 100],
    ["registrationNumber", "Registration number", 100],
    ["contactPerson", "Contact person", 150],
    ["phone", "Phone number", 30],
    ["alternativePhone", "Alternative phone", 30],
    ["website", "Website", 255],
    ["country", "Country", 100],
    ["region", "Region", 100],
    ["city", "City", 100],
    ["subCity", "Sub city", 100],
    ["woreda", "Woreda", 100],
    ["address", "Address", 2000],
    ["logoUrl", "Logo URL", 2000],
    ["notes", "Notes", 2000],
  ]) {
    const error = optionalText(body, field, label, max);
    if (error) return error;
  }
  if (body.email !== undefined && !validEmail(body.email)) {
    return "Email address is invalid";
  }
  if (
    body.businessEntityCategoryId !== undefined &&
    body.businessEntityCategoryId !== null &&
    body.businessEntityCategoryId !== "" &&
    !validId(body.businessEntityCategoryId)
  ) {
    return "Business entity category ID is invalid";
  }
  if (
    body.website &&
    !/^https?:\/\/\S+$/i.test(body.website.trim())
  ) {
    return "Website must be a valid HTTP or HTTPS URL";
  }
  if (
    body.organizationType !== undefined &&
    (typeof body.organizationType !== "string" ||
      !ORGANIZATION_TYPES.includes(body.organizationType.trim().toUpperCase()))
  ) {
    return "Organization type is invalid";
  }
  if (
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !STATUSES.includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return validateRoleList(body.businessRoles, ORGANIZATION_ROLES, "Business roles");
}

function validateEmployeeCategoryInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Employee category details are required";
  }
  const allowed = new Set(["categoryName", "description", "status"]);
  if (Object.keys(body).some(field => !allowed.has(field))) {
    return "Employee category details contain unsupported fields";
  }
  if (
    typeof body.categoryName !== "string" ||
    body.categoryName.trim().length < 2 ||
    body.categoryName.trim().length > 150
  ) {
    return "Category name must contain 2 to 150 characters";
  }
  const descriptionError = optionalText(body, "description", "Description", 1000);
  if (descriptionError) return descriptionError;
  if (
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !STATUSES.includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return null;
}

module.exports = {
  PERSON_ROLES,
  ORGANIZATION_ROLES,
  STATUSES,
  ORGANIZATION_TYPES,
  validateId,
  validateStatus,
  validateQuery,
  validatePersonInput,
  validateUserAccount,
  validateOrganizationInput,
  validateEmployeeCategoryInput,
};
