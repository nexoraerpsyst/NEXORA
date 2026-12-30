const reportService = require("./report.service");
const pool = require("../../config/database");
const REPORT_IDS = new Set([
  "report-executive-dashboard",
  "report-consolidated-business-performance",
  "report-financial-position",
  "report-inventory-stock",
]);

async function data(req, res, next) {
  const reportId = String(req.query.report_id || "");
  if (!REPORT_IDS.has(reportId)) {
    return res.status(400).json({ success: false, message: "Report ID is not supported" });
  }
  if (req.companyAdmin.role !== "COMPANY_SYSTEM_ADMIN") {
    try {
      const permission = await pool.query(
        `SELECT 1
         FROM user_roles user_role
         JOIN roles role
           ON role.id = user_role.role_id
          AND role.company_id = user_role.company_id
          AND role.status = 'ACTIVE'
         JOIN role_permissions role_permission
           ON role_permission.role_id = user_role.role_id
          AND role_permission.company_id = user_role.company_id
         JOIN public.permissions permission
           ON permission.id = role_permission.permission_id
         WHERE user_role.company_id = $1
           AND user_role.user_id = $2
           AND permission.permission_code = $3
         LIMIT 1`,
        [req.companyAdmin.company_id, req.companyAdmin.id, `${reportId}:view`],
      );
      if (permission.rowCount === 0) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to view this report",
        });
      }
    } catch (error) {
      return next(error);
    }
  }

  try {
    const result = await reportService.getReportData(
      String(req.companyAdmin.company_id),
      reportId,
    );
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
}

module.exports = { data };
