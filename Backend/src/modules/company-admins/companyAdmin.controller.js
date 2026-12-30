const companyAdminService = require("./companyAdmin.service");
const {
  isValidCompanyId,
  validateCompanyAdminStatus,
} = require("../companies/company.validation");
const { validateSystemAdminInput } = require("./companyAdmin.validation");

function requestAudit(req) {
  return {
    superAdminId: req.superAdmin?.id || null,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
    userAgent: req.get("user-agent") || null,
  };
}

function validateListQuery(query) {
  if (query.page !== undefined && !/^[1-9]\d*$/.test(String(query.page))) {
    return "page must be a positive integer";
  }
  if (query.limit !== undefined && !/^[1-9]\d*$/.test(String(query.limit))) {
    return "limit must be a positive integer";
  }
  if (!Number.isSafeInteger(Number(query.page || 1))) return "page is too large";
  if (!Number.isSafeInteger(Number(query.limit || 20))) return "limit is too large";
  if (Number(query.limit || 20) > 100) return "limit must be 100 or fewer";
  if (query.search !== undefined && typeof query.search !== "string") {
    return "search must be text";
  }
  if (query.search && query.search.trim().length > 100) {
    return "search must be 100 characters or fewer";
  }
  if (query.companyId && !isValidCompanyId(query.companyId)) {
    return "companyId must be a positive integer";
  }
  if (
    query.status &&
    !["ACTIVE", "INACTIVE", "SUSPENDED"].includes(
      String(query.status).trim().toUpperCase(),
    )
  ) {
    return "status is invalid";
  }
  return null;
}

async function list(req, res, next) {
  const validationError = validateListQuery(req.query);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await companyAdminService.listCompanyAdmins({
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
      companyId: req.query.companyId,
      status: req.query.status?.trim().toUpperCase(),
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  if (!isValidCompanyId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Administrator ID must be a positive integer",
    });
  }
  try {
    const data = await companyAdminService.getCompanyAdminById(req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getForCompany(req, res, next) {
  if (!isValidCompanyId(req.params.companyId)) {
    return res.status(400).json({
      success: false,
      message: "Company ID must be a positive integer",
    });
  }
  try {
    const data = await companyAdminService.getCompanySystemAdminByCompanyId(
      req.params.companyId,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function createForCompany(req, res, next) {
  if (!isValidCompanyId(req.params.companyId)) {
    return res.status(400).json({
      success: false,
      message: "Company ID must be a positive integer",
    });
  }
  const validationError = validateSystemAdminInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await companyAdminService.createCompanySystemAdmin(
      req.params.companyId,
      req.body,
      requestAudit(req),
    );
    return res.status(201).json({
      success: true,
      message: "Company System Administrator created",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateProfile(req, res, next) {
  if (!isValidCompanyId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Administrator ID must be a positive integer",
    });
  }
  const validationError = validateSystemAdminInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await companyAdminService.updateCompanySystemAdminProfile(
      req.params.id,
      req.body,
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company System Administrator profile updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateStatus(req, res, next) {
  if (!isValidCompanyId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Administrator ID must be a positive integer",
    });
  }
  const validationError = validateCompanyAdminStatus(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await companyAdminService.updateCompanyAdminStatus(
      req.params.id,
      req.body.status,
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Administrator status updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateStatusForCompany(req, res, next) {
  if (
    !isValidCompanyId(req.params.companyId) ||
    !isValidCompanyId(req.params.adminId)
  ) {
    return res.status(400).json({
      success: false,
      message: "Company and administrator IDs must be positive integers",
    });
  }
  const validationError = validateCompanyAdminStatus(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await companyAdminService.updateCompanyAdminStatus(
      req.params.adminId,
      req.body.status,
      requestAudit(req),
      req.params.companyId,
    );
    return res.status(200).json({
      success: true,
      message: "Company System Administrator status updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function recreateInitialPassword(req, res, next) {
  if (!isValidCompanyId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Administrator ID must be a positive integer",
    });
  }
  if (!req.body || !isValidCompanyId(req.body.companyId)) {
    return res.status(400).json({
      success: false,
      message: "A valid companyId is required",
    });
  }
  try {
    const data = await companyAdminService.recreateInitialPassword(
      req.params.id,
      req.body.companyId,
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "A new initial password was created",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list,
  getById,
  getForCompany,
  createForCompany,
  updateProfile,
  updateStatus,
  updateStatusForCompany,
  recreateInitialPassword,
};
