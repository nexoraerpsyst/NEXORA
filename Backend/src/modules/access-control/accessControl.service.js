const bcrypt = require("bcrypt");
const pool = require("../../config/database");
const {
  assertPasswordPolicy,
  recordSettingsAudit,
} = require("../system-settings/settings.service");
const {
  resolveCompanyActor,
  assertCompanyActorPermissions,
  assertCompanyActorHasAnyPermission,
} = require("../business-entities/entity.authorization");

function requestedRolePermissions(roles) {
  const permissions = new Map();
  for (const role of roles || []) {
    for (const [moduleName, actions] of Object.entries(role.permissions || {})) {
      if (!actions || typeof actions !== "object") continue;
      for (const [action, enabled] of Object.entries(actions)) {
        if (enabled !== true) continue;
        const permissionCode = `${moduleName}:${action}`;
        permissions.set(permissionCode, { permissionCode, moduleName });
      }
    }
  }
  return [...permissions.values()];
}

async function resolveApprovedPermissions(queryable, requestedPermissions) {
  if (requestedPermissions.length === 0) return new Map();
  const result = await queryable.query(
    `SELECT id, permission_code, module_name
     FROM public.permissions
     WHERE permission_code = ANY($1::TEXT[])`,
    [requestedPermissions.map(({ permissionCode }) => permissionCode)],
  );
  const catalog = new Map(
    result.rows.map((permission) => [permission.permission_code, permission]),
  );
  for (const { permissionCode, moduleName } of requestedPermissions) {
    const permission = catalog.get(permissionCode);
    if (!permission) {
      throw Object.assign(
        new Error(
          `Required permission "${permissionCode}" is missing from the approved permission catalog`,
        ),
        { statusCode: 400 },
      );
    }
    if (permission.module_name !== moduleName) {
      throw Object.assign(
        new Error(`Permission "${permissionCode}" has inconsistent catalog metadata`),
        { statusCode: 409 },
      );
    }
  }
  return catalog;
}

function isProtectedAdministratorRole(role) {
  return [role.role_name, role.role_code].some((value) =>
    /(?:SUPER|SYSTEM)[_\s-]?ADMIN/i.test(
      String(value || "").replace(/[^A-Z0-9_\s-]/gi, ""),
    ),
  );
}

async function getAssignableCompanyRoles(
  queryable,
  companyId,
  adminId,
  isCompanySystemAdmin = false,
) {
  const result = await queryable.query(
    `
      SELECT role.id::TEXT AS id, role.role_code, role.role_name,
             role.description, role.status,
             COALESCE(
               ARRAY_AGG(DISTINCT permission.permission_code)
                 FILTER (WHERE permission.permission_code IS NOT NULL),
               ARRAY[]::TEXT[]
             ) AS permission_codes
      FROM roles role
      LEFT JOIN role_permissions role_permission
        ON role_permission.role_id = role.id
       AND role_permission.company_id = role.company_id
      LEFT JOIN public.permissions permission
        ON permission.id = role_permission.permission_id
      WHERE role.company_id = $1 AND role.status = 'ACTIVE'
      GROUP BY role.id
      ORDER BY role.role_name
    `,
    [companyId],
  );
  const roles = result.rows.filter((role) => !isProtectedAdministratorRole(role));
  if (isCompanySystemAdmin) return roles;

  const permissions = await queryable.query(
    `
      SELECT DISTINCT permission.permission_code
      FROM user_roles assignment
      JOIN roles actor_role
        ON actor_role.id = assignment.role_id
       AND actor_role.company_id = assignment.company_id
       AND actor_role.status = 'ACTIVE'
      JOIN role_permissions actor_permission
        ON actor_permission.role_id = actor_role.id
       AND actor_permission.company_id = assignment.company_id
      JOIN public.permissions permission
        ON permission.id = actor_permission.permission_id
      WHERE assignment.company_id = $1 AND assignment.user_id = $2
    `,
    [companyId, adminId],
  );
  const permissionCodes = new Set(
    permissions.rows.map((permission) => permission.permission_code),
  );
  return roles.filter((role) =>
    role.permission_codes.every((permissionCode) =>
      permissionCodes.has(permissionCode),
    ),
  );
}

async function assertAssignableCompanyRoles(
  queryable,
  companyId,
  adminId,
  isCompanySystemAdmin,
  roleIds,
) {
  const assignableRoles = await getAssignableCompanyRoles(
    queryable,
    companyId,
    adminId,
    isCompanySystemAdmin,
  );
  const assignableIds = new Set(assignableRoles.map((role) => String(role.id)));
  if (roleIds.some((roleId) => !assignableIds.has(String(roleId)))) {
    throw Object.assign(
      new Error("One or more selected roles are unavailable or you are not authorized to assign them"),
      { statusCode: 403 },
    );
  }
  return assignableRoles;
}

async function resolveAssignedRoleIds(client, companyId, user, roleIdsByName) {
  if (Array.isArray(user.roleIds) && user.roleIds.length) {
    const activeRoles = await client.query(
      `
        SELECT id::TEXT AS id
        FROM roles
        WHERE company_id = $1
          AND id = ANY($2::BIGINT[])
          AND status = 'ACTIVE'
      `,
      [companyId, user.roleIds],
    );
    if (activeRoles.rowCount !== user.roleIds.length) {
      throw Object.assign(
        new Error("One or more selected roles are not active in this company"),
        { statusCode: 400 },
      );
    }
    return activeRoles.rows.map((role) => role.id);
  }

  let assignedRoleNames = user.roleNames || [];
  if (!assignedRoleNames.length && user.department) {
    const defaultRoles = await client.query(
      `
        SELECT role.role_name
        FROM department_default_roles assignment
        JOIN departments department
          ON department.id = assignment.department_id
         AND department.company_id = assignment.company_id
        JOIN roles role
          ON role.id = assignment.role_id
         AND role.company_id = assignment.company_id
        WHERE assignment.company_id = $1
          AND department.department_name = $2
          AND department.status = 'ACTIVE'
          AND role.status = 'ACTIVE'
        ORDER BY role.role_name
      `,
      [companyId, user.department.trim()],
    );
    assignedRoleNames = defaultRoles.rows.map((role) => role.role_name);
  }
  if (!assignedRoleNames.length) {
    throw Object.assign(
      new Error(`Assign at least one active role to ${user.username.trim()}`),
      { statusCode: 400 },
    );
  }

  return assignedRoleNames.map((roleName) => {
    const roleId = roleIdsByName.get(String(roleName).trim().toLowerCase());
    if (!roleId) {
      throw Object.assign(
        new Error(`Role "${roleName}" is not active in this company`),
        { statusCode: 400 },
      );
    }
    return roleId;
  });
}

async function syncAccessControl(companyId, input, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const roleIdsByName = new Map();
    const roles = Array.isArray(input.roles) ? input.roles : null;
    const users = Array.isArray(input.users) ? input.users : null;
    const actor = await resolveCompanyActor(client, companyId, audit.userId);
    if (audit.actorRole && audit.actorRole !== actor.role) {
      throw Object.assign(
        new Error("Authenticated company administrator identity is inconsistent"),
        { statusCode: 403 },
      );
    }
    if (roles) {
      assertCompanyActorHasAnyPermission(actor, [
        {
          permissionCode: "settings-roles-permissions:configure",
          moduleName: "settings-roles-permissions",
        },
        {
          permissionCode: "settings-roles-permissions:manage",
          moduleName: "settings-roles-permissions",
        },
      ]);
    }
    if (users) {
      assertCompanyActorHasAnyPermission(actor, [
        {
          permissionCode: "settings-security-user-management:create",
          moduleName: "settings-security-user-management",
        },
        {
          permissionCode: "settings-security-user-management:edit",
          moduleName: "settings-security-user-management",
        },
        {
          permissionCode: "settings-security-user-management:manage",
          moduleName: "settings-security-user-management",
        },
      ]);
    }
    const requestedPermissions = roles ? requestedRolePermissions(roles) : [];
    if (requestedPermissions.length > 0) {
      assertCompanyActorPermissions(actor, [{
        permissionCode: "settings-roles-permissions:delegate",
        moduleName: "settings-roles-permissions",
      }]);
    }
    assertCompanyActorPermissions(actor, requestedPermissions);
    const approvedPermissions = await resolveApprovedPermissions(
      client,
      requestedPermissions,
    );

    for (const role of roles || []) {
      const roleCode = `ROLE-${role.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      let roleResult;
      if (role.id) {
        roleResult = await client.query(
          `
            UPDATE roles
            SET role_code = $1, role_name = $2, description = $3,
                status = 'ACTIVE', updated_at = NOW()
            WHERE id = $4 AND company_id = $5
              AND (is_system_role = FALSE OR role_name = $2)
            RETURNING id
          `,
          [
            roleCode,
            role.name.trim(),
            role.description?.trim() || `${role.name.trim()} access profile`,
            role.id,
            companyId,
          ],
        );
        if (roleResult.rowCount === 0) {
          throw Object.assign(
            new Error("The selected role is not available for this company"),
            { statusCode: 404 },
          );
        }
      } else {
        roleResult = await client.query(
          `
            INSERT INTO roles (
              company_id, role_code, role_name, description, is_system_role, status
            )
            VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
            RETURNING id
          `,
          [
            companyId,
            roleCode,
            role.name.trim(),
            role.description?.trim() || `${role.name.trim()} access profile`,
            role.isBuiltIn === true,
          ],
        );
      }
      const roleId = roleResult.rows[0].id;
      roleIdsByName.set(role.name.trim().toLowerCase(), roleId);

      await client.query(
        "DELETE FROM role_permissions WHERE company_id = $1 AND role_id = $2",
        [companyId, roleId],
      );

      const permissionIds = [];
      for (const [moduleName, actions] of Object.entries(role.permissions || {})) {
        if (!actions || typeof actions !== "object") continue;
        for (const [action, enabled] of Object.entries(actions)) {
          if (enabled !== true) continue;
          const permissionCode = `${moduleName}:${action}`;
          const permission = approvedPermissions.get(permissionCode);
          permissionIds.push(permission.id);
        }
      }
      if (permissionIds.length > 0) {
        await client.query(
          `
            INSERT INTO role_permissions (
              role_id, permission_id, company_id
            )
            SELECT $1::BIGINT, selected.permission_id, $3::BIGINT
            FROM UNNEST($2::BIGINT[]) AS selected(permission_id)
            ON CONFLICT (role_id, permission_id, company_id) DO NOTHING
          `,
          [roleId, permissionIds, companyId],
        );
      }
    }

    if (roles) {
      const retainedCodes = roles.map((role) =>
        `ROLE-${role.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
      );
      const removed = await client.query(
        `
          SELECT role.id, role.role_name
          FROM roles role
          WHERE role.company_id = $1
            AND role.is_system_role = FALSE
            AND NOT (role.role_code = ANY($2::VARCHAR[]))
            AND (
              EXISTS (
                SELECT 1 FROM user_roles assignment
                WHERE assignment.company_id = role.company_id
                  AND assignment.role_id = role.id
              )
              OR EXISTS (
                SELECT 1 FROM department_default_roles assignment
                WHERE assignment.company_id = role.company_id
                  AND assignment.role_id = role.id
              )
            )
          LIMIT 1
        `,
        [companyId, retainedCodes],
      );
      if (removed.rowCount > 0) {
        throw Object.assign(
          new Error(`Role "${removed.rows[0].role_name}" is assigned and cannot be removed`),
          { statusCode: 409 },
        );
      }
      await client.query(
        `
          UPDATE roles
          SET status = 'INACTIVE', updated_at = NOW()
          WHERE company_id = $1 AND is_system_role = FALSE
            AND NOT (role_code = ANY($2::VARCHAR[]))
            AND status <> 'INACTIVE'
        `,
        [companyId, retainedCodes],
      );
    }

    if (users && !roles) {
      const existingRoles = await client.query(
        `
          SELECT id, role_name
          FROM roles
          WHERE company_id = $1 AND status = 'ACTIVE'
        `,
        [companyId],
      );
      for (const role of existingRoles.rows) {
        roleIdsByName.set(role.role_name.trim().toLowerCase(), role.id);
      }
    }

    let usersCreated = 0;
    let usersUpdated = 0;
    for (const user of users || []) {
      const existing = await client.query(
        `
          SELECT id, role, password_hash, employee_id
          FROM company_admins
          WHERE company_id = $1
            AND LOWER(BTRIM(username)) = LOWER(BTRIM($2))
          FOR UPDATE
        `,
        [companyId, user.username.trim()],
      );
      if (
        existing.rowCount > 0 &&
        existing.rows[0].role !== "COMPANY_USER"
      ) {
        throw Object.assign(
          new Error("Company System Administrator accounts cannot be changed here"),
          { statusCode: 409 },
        );
      }

      const personId = user.personId || existing.rows[0]?.employee_id || null;
      if (!existing.rowCount && !personId) {
        throw Object.assign(
          new Error(`Select an existing employee for ${user.username.trim()}`),
          { statusCode: 400 },
        );
      }
      if (personId) {
        const requiresActiveEmployee = !existing.rowCount ||
          (user.personId !== undefined &&
            String(user.personId) !== String(existing.rows[0]?.employee_id || ""));
        const employee = await client.query(
          `
            SELECT person.id
            FROM persons person
            JOIN person_business_roles role
              ON role.person_id = person.id
             AND role.company_id = person.company_id
            WHERE person.id = $1 AND person.company_id = $2
              AND role.role_type = 'EMPLOYEE'
              AND (
                $3::BOOLEAN = FALSE
                OR (person.status = 'ACTIVE' AND role.status = 'ACTIVE')
              )
          `,
          [personId, companyId, requiresActiveEmployee],
        );
        if (employee.rowCount === 0) {
          throw Object.assign(
            new Error("Linked employee must belong to this company and have the Employee role"),
            { statusCode: 400 },
          );
        }
      }

      let passwordHash = null;
      if (user.password) {
        if (!existing.rowCount ||
            !(await bcrypt.compare(user.password, existing.rows[0].password_hash))) {
          await assertPasswordPolicy(companyId, user.password, client);
          passwordHash = await bcrypt.hash(user.password, 12);
        }
      }

      let userId;
      if (existing.rowCount === 0) {
        if (!passwordHash) {
          throw Object.assign(
            new Error(`An initial password is required for ${user.username.trim()}`),
            { statusCode: 400 },
          );
        }
        const inserted = await client.query(
          `
            INSERT INTO company_admins (
              company_id, full_name, username, email, password_hash,
                role, account_status, must_change_password, department, employee_id,
                initial_password_created_at
            )
              VALUES ($1, $2, $3, NULL, $4, 'COMPANY_USER', $5, FALSE, $6, $7, NOW())
            RETURNING id
          `,
          [
            companyId,
            user.fullName.trim(),
            user.username.trim(),
            passwordHash,
            user.status?.toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE",
            user.department?.trim() || null,
            personId,
          ],
        );
        userId = inserted.rows[0].id;
        usersCreated += 1;
      } else {
        userId = existing.rows[0].id;
        await client.query(
          `
            UPDATE company_admins
            SET full_name = $1,
                role = 'COMPANY_USER',
                account_status = $2,
                department = $3,
                password_hash = COALESCE($4, password_hash),
                initial_password_created_at =
                  CASE WHEN $4 IS NULL THEN initial_password_created_at ELSE NOW() END,
                employee_id = COALESCE($5, employee_id),
                updated_at = NOW()
            WHERE id = $6 AND company_id = $7
          `,
          [
            user.fullName.trim(),
            user.status?.toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE",
            user.department?.trim() || null,
            passwordHash,
            personId,
            userId,
            companyId,
          ],
        );
        if (user.status?.toUpperCase() === "INACTIVE") {
          await client.query(
            "UPDATE company_admin_sessions SET revoked_at = NOW() WHERE company_admin_id = $1 AND revoked_at IS NULL",
            [userId],
          );
          await client.query(
            "UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND company_id = $2 AND revoked_at IS NULL",
            [userId, companyId],
          );
        }
        usersUpdated += 1;
      }

      const assignedRoleIds = await resolveAssignedRoleIds(
        client,
        companyId,
        user,
        roleIdsByName,
      );
      await assertAssignableCompanyRoles(
        client,
        companyId,
        audit.userId,
        actor.role === "COMPANY_SYSTEM_ADMIN",
        assignedRoleIds,
      );
      await client.query(
        "DELETE FROM user_roles WHERE company_id = $1 AND user_id = $2",
        [companyId, userId],
      );
      for (const roleId of assignedRoleIds) {
        await client.query(
          `
            INSERT INTO user_roles (user_id, role_id, company_id)
            VALUES ($1, $2, $3)
            ON CONFLICT (user_id, role_id, company_id) DO NOTHING
          `,
          [userId, roleId, companyId],
        );
      }

    }

    if (roles) {
      await recordSettingsAudit(client, {
        companyId,
        userId: audit.userId,
        module: "ROLES_PERMISSIONS",
        action: "SYNCHRONIZED",
        oldValues: null,
        newValues: roles.map((role) => ({
          name: role.name.trim(),
          permissions: role.permissions || {},
        })),
        ipAddress: audit.ipAddress,
      });
    }
    if (users) {
      await recordSettingsAudit(client, {
        companyId,
        userId: audit.userId,
        module: "SECURITY_USER_MANAGEMENT",
        action: "SYNCHRONIZED",
        oldValues: null,
        newValues: users.map((user) => ({
          username: user.username.trim(),
          fullName: user.fullName.trim(),
          status: user.status?.toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE",
          department: user.department?.trim() || null,
          roleNames: user.roleNames,
        })),
        ipAddress: audit.ipAddress,
      });
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return { usersCreated, usersUpdated };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A role or user with that unique value already exists";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function getAccessControl(companyId, actorId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionStarted = true;
    const actor = await resolveCompanyActor(client, companyId, actorId, false);
    const canViewRoles = actor.role === "COMPANY_SYSTEM_ADMIN" ||
      actor.permissions.some(permission =>
        permission.permission_code === "settings-roles-permissions:view" &&
        permission.module_name === "settings-roles-permissions",
      );
    const canViewUsers = actor.role === "COMPANY_SYSTEM_ADMIN" ||
      actor.permissions.some(permission =>
        permission.permission_code === "settings-security-user-management:view" &&
        permission.module_name === "settings-security-user-management",
      );
    if (!canViewRoles && !canViewUsers) {
      throw Object.assign(
        new Error("You are not authorized to view access-control data"),
        { statusCode: 403 },
      );
    }

    let roles = [];
    let permissions = [];
    let assignments = [];
    let users = [];
    let departments = [];
    if (canViewRoles) {
      const roleResult = await client.query(
        `
          SELECT r.id, r.role_code, r.role_name, r.description,
                 r.is_system_role, r.status
          FROM roles r
          WHERE r.company_id = $1 AND r.status = 'ACTIVE'
          ORDER BY r.role_name
        `,
        [companyId],
      );
      roles = roleResult.rows;
      const permissionResult = await client.query(
        `
          SELECT rp.role_id, p.permission_code, p.permission_name,
                 p.module_name
          FROM role_permissions rp
          JOIN roles role
            ON role.id = rp.role_id
           AND role.company_id = rp.company_id
           AND role.status = 'ACTIVE'
          JOIN public.permissions p ON p.id = rp.permission_id
          WHERE rp.company_id = $1
          ORDER BY p.module_name, p.permission_code
        `,
        [companyId],
      );
      permissions = permissionResult.rows;
    }
    if (canViewUsers) {
      const assignmentResult = await client.query(
        `
          SELECT ur.user_id, ur.role_id
          FROM user_roles ur
          JOIN roles role
            ON role.id = ur.role_id
           AND role.company_id = ur.company_id
           AND role.status = 'ACTIVE'
          WHERE ur.company_id = $1
        `,
        [companyId],
      );
      assignments = assignmentResult.rows;
      const userResult = await client.query(
        `
          SELECT admin.id::TEXT AS id, admin.username,
                 admin.full_name AS "fullName", admin.employee_id::TEXT AS "personId",
                 admin.department, admin.email, admin.account_status AS status,
                 COALESCE(
                   ARRAY_AGG(user_role.role_id::TEXT ORDER BY role.role_name)
                     FILTER (WHERE role.id IS NOT NULL),
                   ARRAY[]::TEXT[]
                 ) AS "roleIds"
          FROM company_admins admin
          LEFT JOIN user_roles user_role
            ON user_role.company_id = admin.company_id
           AND user_role.user_id = admin.id
          LEFT JOIN roles role
            ON role.id = user_role.role_id
           AND role.company_id = user_role.company_id
           AND role.status = 'ACTIVE'
          WHERE admin.company_id = $1 AND admin.role = 'COMPANY_USER'
          GROUP BY admin.id
          ORDER BY admin.full_name, admin.username
        `,
        [companyId],
      );
      users = userResult.rows;
      const departmentResult = await client.query(
        `
          SELECT department.id::TEXT AS id,
                 department.department_name AS name,
                 department.status,
                 COALESCE(
                   ARRAY_AGG(assignment.role_id::TEXT ORDER BY assignment.role_id)
                     FILTER (WHERE assignment.role_id IS NOT NULL),
                   ARRAY[]::TEXT[]
                 ) AS "defaultRoleIds"
          FROM departments department
          LEFT JOIN department_default_roles assignment
            ON assignment.department_id = department.id
           AND assignment.company_id = department.company_id
          WHERE department.company_id = $1
          GROUP BY department.id
          ORDER BY department.department_name
        `,
        [companyId],
      );
      departments = departmentResult.rows;
    }
    await client.query("COMMIT");
    transactionStarted = false;
    return {
      roles,
      permissions,
      assignments,
      users,
      departments,
    };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getEmployeeAccount(
  companyId,
  personId,
  adminId,
  isCompanySystemAdmin = false,
) {
  const client = await pool.connect();
  try {
    const person = await client.query(
      `
        SELECT person.id
        FROM persons person
        JOIN employee_details employee
          ON employee.company_id = person.company_id
         AND employee.person_id = person.id
        JOIN employee_categories category
          ON category.company_id = employee.company_id
         AND category.id = employee.employee_category_id
        JOIN person_business_roles business_role
          ON business_role.company_id = person.company_id
         AND business_role.person_id = person.id
         AND business_role.role_type = 'EMPLOYEE'
         AND business_role.status = 'ACTIVE'
        WHERE person.company_id = $1 AND person.id = $2
          AND LOWER(BTRIM(category.category_name)) = 'user'
      `,
      [companyId, personId],
    );
    if (person.rowCount === 0) {
      throw Object.assign(new Error("Person not found"), { statusCode: 404 });
    }

    const accountResult = await client.query(
      `
        SELECT id, username, account_status
        FROM company_admins
        WHERE company_id = $1 AND employee_id = $2
          AND role = 'COMPANY_USER'
        FOR UPDATE
      `,
      [companyId, personId],
    );
    if (accountResult.rowCount > 1) {
      throw Object.assign(
        new Error("More than one company user account is linked to this employee"),
        { statusCode: 409 },
      );
    }
    if (accountResult.rowCount === 0) return { account: null };

    const account = accountResult.rows[0];
    const assigned = await client.query(
      `
        SELECT role.id::TEXT AS id, role.role_name, role.role_code,
               role.description, role.status
        FROM user_roles assignment
        JOIN roles role
          ON role.id = assignment.role_id
         AND role.company_id = assignment.company_id
        WHERE assignment.company_id = $1 AND assignment.user_id = $2
        ORDER BY role.role_name
      `,
      [companyId, account.id],
    );
    const assignableRoles = await getAssignableCompanyRoles(
      client,
      companyId,
      adminId,
      isCompanySystemAdmin,
    );
    const assignableIds = new Set(assignableRoles.map((role) => String(role.id)));
    return {
      roles: assignableRoles.map((role) => ({
        id: String(role.id),
        name: role.role_name,
        description: role.description || "",
      })),
      account: {
        username: account.username,
        status: account.account_status,
        roles: assigned.rows
          .filter((role) => assignableIds.has(String(role.id)))
          .map((role) => ({
          id: String(role.id),
          name: role.role_name,
          description: role.description || "",
          status: role.status,
          })),
      },
    };
  } finally {
    client.release();
  }
}

module.exports = {
  syncAccessControl,
  getAccessControl,
  getAssignableCompanyRoles,
  assertAssignableCompanyRoles,
  getEmployeeAccount,
  resolveAssignedRoleIds,
};
