const MAX_BIGINT = 9223372036854775807n;

function isId(value) {
  const text = String(value ?? "");
  return /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= MAX_BIGINT;
}

function validateDepartmentId(value) {
  return isId(value);
}

function validateDepartmentInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Department details are required";
  }
  const allowed = new Set([
    "departmentName",
    "managerPersonId",
    "description",
    "status",
    "defaultRoleIds",
  ]);
  if (Object.keys(body).some(field => !allowed.has(field))) {
    return "Department details contain unsupported fields";
  }
  if (
    typeof body.departmentName !== "string" ||
    body.departmentName.trim().length < 2 ||
    body.departmentName.trim().length > 150
  ) {
    return "Department name must contain 2 to 150 characters";
  }
  if (
    body.managerPersonId !== undefined &&
    body.managerPersonId !== null &&
    body.managerPersonId !== "" &&
    !isId(body.managerPersonId)
  ) {
    return "Department manager ID is invalid";
  }
  if (
    body.description !== undefined &&
    body.description !== null &&
    (typeof body.description !== "string" || body.description.trim().length > 1000)
  ) {
    return "Description must be 1000 characters or fewer";
  }
  if (
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !["ACTIVE", "INACTIVE"].includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  if (body.defaultRoleIds !== undefined) {
    if (!Array.isArray(body.defaultRoleIds) || body.defaultRoleIds.length > 100) {
      return "Default roles must be an array of up to 100 role IDs";
    }
    if (body.defaultRoleIds.some(roleId => !isId(roleId))) {
      return "Default role IDs must be positive PostgreSQL IDs";
    }
    const uniqueIds = new Set(body.defaultRoleIds.map(String));
    if (uniqueIds.size !== body.defaultRoleIds.length) {
      return "Default roles cannot contain duplicates";
    }
  }
  return null;
}

function validateDepartmentStatus(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(field => field !== "status") ||
    typeof body.status !== "string" ||
    !["ACTIVE", "INACTIVE"].includes(body.status.trim().toUpperCase())
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return null;
}

function validateDepartmentQuery(query) {
  for (const [field, max] of [["page", Number.MAX_SAFE_INTEGER], ["limit", 100]]) {
    if (query[field] === undefined || query[field] === "") continue;
    if (!/^[1-9]\d*$/.test(String(query[field]))) {
      return `${field} must be a positive integer`;
    }
    const value = Number(query[field]);
    if (!Number.isSafeInteger(value) || value > max) {
      return `${field} exceeds the allowed limit`;
    }
  }
  if (
    query.search !== undefined &&
    (typeof query.search !== "string" || query.search.trim().length > 100)
  ) {
    return "Search must be 100 characters or fewer";
  }
  if (
    query.status &&
    !["ACTIVE", "INACTIVE"].includes(String(query.status).trim().toUpperCase())
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return null;
}

function validateDepartmentDefaultRoles(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(field => field !== "roleIds") ||
    !Array.isArray(body.roleIds) ||
    body.roleIds.length > 100
  ) {
    return "Default roles must contain a roleIds array of up to 100 IDs";
  }
  if (body.roleIds.some(roleId => !isId(roleId))) {
    return "Default role IDs must be positive PostgreSQL IDs";
  }
  if (new Set(body.roleIds.map(String)).size !== body.roleIds.length) {
    return "Default roles cannot contain duplicates";
  }
  return null;
}

function validateEmployeeDepartmentInput(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(field => field !== "departmentId") ||
    (body.departmentId !== null &&
      body.departmentId !== "" &&
      !isId(body.departmentId))
  ) {
    return "Department ID must be a valid department ID or null";
  }
  return null;
}

module.exports = {
  validateDepartmentId,
  validateDepartmentInput,
  validateDepartmentStatus,
  validateDepartmentQuery,
  validateDepartmentDefaultRoles,
  validateEmployeeDepartmentInput,
};
