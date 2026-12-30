const pool = require("../../config/database");

async function getEffectiveEntityPermissions(queryable, companyId, userId) {
  const result = await queryable.query(
    `
      SELECT DISTINCT permission.permission_code, permission.module_name
      FROM user_roles ur
      JOIN roles role
        ON role.id = ur.role_id
       AND role.company_id = ur.company_id
       AND role.status = 'ACTIVE'
      JOIN role_permissions rp
        ON rp.role_id = ur.role_id
       AND rp.company_id = ur.company_id
      JOIN public.permissions permission ON permission.id = rp.permission_id
      WHERE ur.company_id = $1 AND ur.user_id = $2
    `,
    [companyId, userId],
  );
  return result.rows;
}

async function resolveCompanyActor(queryable, companyId, userId, lock = true) {
  if (!userId) {
    throw Object.assign(new Error("Authenticated company administrator is required"), {
      statusCode: 403,
    });
  }
  const actorResult = await queryable.query(
    `SELECT role, account_status
     FROM company_admins
     WHERE company_id = $1 AND id = $2${lock ? " FOR SHARE" : ""}`,
    [companyId, userId],
  );
  const actor = actorResult.rows[0];
  if (
    !actor ||
    actor.account_status !== "ACTIVE" ||
    !["COMPANY_SYSTEM_ADMIN", "COMPANY_USER"].includes(actor.role)
  ) {
    throw Object.assign(new Error("Authenticated company administrator is unavailable"), {
      statusCode: 403,
    });
  }
  return {
    id: String(userId),
    role: actor.role,
    permissions: actor.role === "COMPANY_SYSTEM_ADMIN"
      ? []
      : await getEffectiveEntityPermissions(queryable, companyId, userId),
  };
}

function assertCompanyActorPermissions(actor, requirements) {
  if (actor.role === "COMPANY_SYSTEM_ADMIN") return;
  const missing = requirements.filter(({ permissionCode, moduleName }) =>
    !actor.permissions.some(permission =>
      permission.permission_code === permissionCode &&
      permission.module_name === moduleName,
    ),
  );
  if (missing.length > 0) {
    throw Object.assign(
      new Error("You are not authorized to grant or perform one or more requested permissions"),
      { statusCode: 403 },
    );
  }
}

function assertCompanyActorHasAnyPermission(actor, requirements) {
  if (actor.role === "COMPANY_SYSTEM_ADMIN") return;
  const authorized = requirements.some(({ permissionCode, moduleName }) =>
    actor.permissions.some(permission =>
      permission.permission_code === permissionCode &&
      permission.module_name === moduleName,
    ),
  );
  if (!authorized) {
    throw Object.assign(
      new Error("You are not authorized to perform this operation"),
      { statusCode: 403 },
    );
  }
}

function authorizeEntityAction(moduleName, action) {
  const allowedActions = Array.isArray(action) ? action : [action];
  return async function authorize(req, res, next) {
    if (req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN") return next();
    try {
      const result = await pool.query(
        `
          SELECT 1
          FROM user_roles ur
          JOIN roles role
            ON role.id = ur.role_id
           AND role.company_id = ur.company_id
           AND role.status = 'ACTIVE'
          JOIN role_permissions rp
            ON rp.role_id = ur.role_id
           AND rp.company_id = ur.company_id
          JOIN public.permissions permission ON permission.id = rp.permission_id
          WHERE ur.company_id = $1
            AND ur.user_id = $2
            AND permission.module_name = $3
            AND permission.permission_code = ANY($4::TEXT[])
          LIMIT 1
        `,
        [
          req.companyAdmin.company_id,
          req.companyAdmin.id,
          moduleName,
          allowedActions.map((allowedAction) => `${moduleName}:${allowedAction}`),
        ],
      );
      if (result.rowCount === 0) {
        return res.status(403).json({
          success: false,
          message: `You do not have ${allowedActions.join(" or ")} permission for ${moduleName}`,
        });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

function authorizeAnyEntityAction(requirements) {
  return async function authorize(req, res, next) {
    const permissionCodes = requirements.map(
      ({ moduleName, action }) => `${moduleName}:${action}`,
    );
    if (req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN") {
      req.authorizedEntityPermissionCodes = new Set(permissionCodes);
      return next();
    }
    try {
      const result = await pool.query(
        `
          SELECT DISTINCT permission.permission_code
          FROM user_roles ur
          JOIN roles role
            ON role.id = ur.role_id
           AND role.company_id = ur.company_id
           AND role.status = 'ACTIVE'
          JOIN role_permissions rp
            ON rp.role_id = ur.role_id
           AND rp.company_id = ur.company_id
          JOIN public.permissions permission ON permission.id = rp.permission_id
          WHERE ur.company_id = $1
            AND ur.user_id = $2
            AND permission.permission_code = ANY($3::TEXT[])
        `,
        [
          req.companyAdmin.company_id,
          req.companyAdmin.id,
          permissionCodes,
        ],
      );
      if (result.rowCount === 0) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to view this data",
        });
      }
      req.authorizedEntityPermissionCodes = new Set(
        result.rows.map((row) => row.permission_code),
      );
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  authorizeEntityAction,
  authorizeAnyEntityAction,
  getEffectiveEntityPermissions,
  resolveCompanyActor,
  assertCompanyActorPermissions,
  assertCompanyActorHasAnyPermission,
};
