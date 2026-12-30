const activityLogService = require("./activityLog.service");
const {
  validateListActivityLogsQuery,
  validateCompanyActivityLogsQuery,
} = require("./activityLog.validation");

async function list(req, res, next) {
  try {
    const validationError = validateListActivityLogsQuery(req.query);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }
    const data = await activityLogService.listActivityLogs(req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function listCompany(req, res, next, requiredSource) {
  const validationError = validateCompanyActivityLogsQuery(req.query);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await activityLogService.listCompanyActivityLogs({
      ...req.query,
      companyId: String(req.companyAdmin.company_id),
      actorId: String(req.companyAdmin.id),
      requiredSource,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

function listCompanyActivity(req, res, next) {
  return listCompany(req, res, next, "activity");
}

function listCompanySettingsAudit(req, res, next) {
  return listCompany(req, res, next, "settings");
}

async function listCompanies(req, res, next) {
  try {
    const companies = await activityLogService.listActivityLogCompanies();
    return res.status(200).json({
      success: true,
      data: { companies },
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list,
  listCompanyActivity,
  listCompanySettingsAudit,
  listCompanies,
};
