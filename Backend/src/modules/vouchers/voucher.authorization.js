const pool = require("../../config/database");
const { VOUCHER_TYPES, validateVoucherId } = require("./voucher.validation");
const VOUCHER_ACTIONS = new Set(["view", "create", "edit", "delete", "approve", "post"]);

function authorizeVoucherAction(action) {
  return async function authorize(req, res, next) {
    if (!VOUCHER_ACTIONS.has(action)) {
      return next(new Error(`Unsupported voucher permission action: ${action}`));
    }
    if (req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN") {
      req.allowedVoucherTypes = VOUCHER_TYPES;
      return next();
    }

    try {
      let requestedType = req.body?.voucherType || req.query.voucher_type;
      if (req.params.id) {
        if (!validateVoucherId(req.params.id)) {
          return res.status(400).json({ success: false, message: "Voucher ID is invalid" });
        }
        const voucher = await pool.query(
          `SELECT voucher_type FROM public.business_vouchers
           WHERE id = $1 AND company_id = $2`,
          [req.params.id, req.companyAdmin.company_id],
        );
        if (voucher.rowCount === 0) {
          return res.status(404).json({ success: false, message: "Voucher not found" });
        }
        if (requestedType &&
            String(requestedType).toUpperCase() !== voucher.rows[0].voucher_type) {
          return res.status(400).json({ success: false, message: "Voucher type does not match the requested voucher" });
        }
        requestedType = voucher.rows[0].voucher_type;
      }
      requestedType = requestedType ? String(requestedType).toUpperCase() : null;
      if (requestedType && !VOUCHER_TYPES.includes(requestedType)) {
        return res.status(400).json({ success: false, message: "voucher_type is not supported" });
      }
      const result = await pool.query(
        `SELECT 1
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
           AND permission.permission_code = $3
         LIMIT 1`,
        [req.companyAdmin.company_id, req.companyAdmin.id, `voucher:${action}`],
      );
      if (result.rowCount === 0) {
        return res.status(403).json({
          success: false,
          message: `You do not have ${action} permission for this voucher`,
        });
      }
      req.allowedVoucherTypes = VOUCHER_TYPES;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { authorizeVoucherAction };
