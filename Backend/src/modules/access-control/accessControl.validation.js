function validateAccessControlSync(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Access control data is required";
  }
  if (
    Object.keys(body).some((field) => !["roles", "users"].includes(field)) ||
    !Array.isArray(body.roles) ||
    !Array.isArray(body.users)
  ) {
    return "Roles and users arrays are required";
  }
  return validateRoleList(body.roles) || validateUserList(body.users);
}

function validateRoleList(roles) {
  if (!Array.isArray(roles)) return "Roles array is required";
  if (roles.length > 200) {
    return "Roles exceed the allowed limit";
  }
  for (const role of roles) {
    if (
      !role ||
      typeof role !== "object" ||
      typeof role.name !== "string" ||
      !role.name.trim() ||
      role.name.trim().length > 100 ||
      (role.description !== undefined &&
        (typeof role.description !== "string" ||
          role.description.trim().length > 1000))
    ) {
      return "Each role must have a valid name and description";
    }
    if (
      role.id !== undefined &&
      (!/^[1-9]\d{0,18}$/.test(String(role.id)) ||
        BigInt(role.id) > 9223372036854775807n)
    ) {
      return "Role ID must be a positive PostgreSQL ID";
    }
    if (
      role.permissions !== undefined &&
      (typeof role.permissions !== "object" || Array.isArray(role.permissions))
    ) {
      return "Role permissions must be an object";
    }
    for (const actions of Object.values(role.permissions || {})) {
      if (
        !actions ||
        typeof actions !== "object" ||
        Array.isArray(actions) ||
        Object.values(actions).some((enabled) => typeof enabled !== "boolean")
      ) {
        return "Role permission actions must be boolean values";
      }
    }
  }
  return null;
}

function validateUserList(users) {
  if (!Array.isArray(users)) return "Users array is required";
  if (users.length > 1000) {
    return "Roles or users exceed the allowed limit";
  }
  for (const user of users) {
    if (
      !user ||
      typeof user !== "object" ||
      typeof user.username !== "string" ||
      user.username.trim().length < 3 ||
      user.username.trim().length > 100 ||
      typeof user.fullName !== "string" ||
      user.fullName.trim().length < 2 ||
      user.fullName.trim().length > 150
    ) {
      return "Each user must have a valid username and full name";
    }
    if (
      user.status !== undefined &&
      !["ACTIVE", "INACTIVE"].includes(String(user.status).trim().toUpperCase())
    ) {
      return "User status must be ACTIVE or INACTIVE";
    }
    if (
      !Array.isArray(user.roleNames) &&
      !Array.isArray(user.roleIds)
    ) {
      return "Each user must provide roleNames or roleIds";
    }
    if (
      (user.roleNames &&
        (user.roleNames.length > 100 ||
          user.roleNames.some(
            (name) =>
              typeof name !== "string" ||
              !name.trim() ||
              name.trim().length > 100,
          ))) ||
      (user.roleIds &&
        (user.roleIds.length > 100 ||
          user.roleIds.some(
            (roleId) =>
              !/^[1-9]\d{0,18}$/.test(String(roleId)) ||
              BigInt(roleId) > 9223372036854775807n,
          ) ||
          new Set(user.roleIds.map(String)).size !== user.roleIds.length))
    ) {
      return "Each user must have up to 100 valid role names or IDs";
    }
    if (user.personId !== undefined) {
      const personId = String(user.personId);
      if (
        !/^[1-9]\d{0,18}$/.test(personId) ||
        BigInt(personId) > 9223372036854775807n
      ) {
        return "Linked employee person ID is invalid";
      }
    }
    if (user.password !== undefined && user.password !== null) {
      if (typeof user.password !== "string" ||
          user.password.trim().length < 4 ||
          Buffer.byteLength(user.password, "utf8") > 72) {
        return "User password must contain 4 characters and be 72 bytes or fewer";
      }
    }
  }
  return null;
}

function validateAccessControlRoles(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((field) => field !== "roles")
  ) {
    return "A roles array is required";
  }
  return validateRoleList(body.roles);
}

function validateAccessControlUsers(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((field) => field !== "users")
  ) {
    return "A users array is required";
  }
  return validateUserList(body.users);
}

module.exports = {
  validateAccessControlSync,
  validateAccessControlRoles,
  validateAccessControlUsers,
};
