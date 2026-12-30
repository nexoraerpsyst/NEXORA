const pool = require("../../config/database");

function authorizeUomAction(action) {
  return async function authorize(req, res, next) {
    if (req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN") return next();
    try {
      const result = await pool.query(
        `
          SELECT 1
          FROM user_roles ur
          JOIN role_permissions rp
            ON rp.role_id = ur.role_id
           AND rp.company_id = ur.company_id
          JOIN public.permissions permission ON permission.id = rp.permission_id
          WHERE ur.company_id = $1
            AND ur.user_id = $2
            AND permission.module_name = 'misc-unit-of-measurement'
            AND permission.permission_code = $3
          LIMIT 1
        `,
        [
          req.companyAdmin.company_id,
          req.companyAdmin.id,
          `misc-unit-of-measurement:${action}`,
        ],
      );
      if (result.rowCount === 0) {
        return res.status(403).json({
          success: false,
          message: `You do not have ${action} permission for units of measurement`,
        });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { authorizeUomAction };
