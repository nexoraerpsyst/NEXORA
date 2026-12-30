const companyService = require("./company.service");
const {
  createCompanyLogoUploadSignature,
} = require("../../config/cloudinary");
const {
  validateCreateCompany,
  validateUpdateCompany,
  validateListCompaniesQuery,
  isValidCompanyId,
  validateCompanyLogin,
  validateCompanyVerificationCode,
  validateCompanyAdminPasswordChange,
  validateCompanyAdminForgotPassword,
  validateCompanyAdminPasswordReset,
} = require("./company.validation");
const { authenticateCompanyAdmin } = require("../company-admins/companyAdmin.service");

function requestAudit(req) {
  return {
    superAdminId: req.superAdmin?.id || null,
    ipAddress:
      req.ip && req.ip !== "::1"
        ? req.ip
        : null,
    userAgent: req.get("user-agent") || null,
  };
}

function activityRequestMetadata(req) {
  return {
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
    userAgent: req.get("user-agent") || null,
  };
}

function getLogoUploadSignature(req, res, next) {
  try {
    return res.status(200).json({
      success: true,
      data: createCompanyLogoUploadSignature(),
    });
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  try {
    const validationError = validateCreateCompany(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const company = await companyService.createCompany(
      req.body,
      requestAudit(req),
    );
    return res.status(201).json({
      success: true,
      message: "Company registered successfully",
      data: company,
    });
  } catch (error) {
    return next(error);
  }
}

async function list(req, res, next) {
  try {
    const validationError = validateListCompaniesQuery(req.query);
    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const data = await companyService.listCompanies({
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
      companyStatus: req.query.companyStatus,
      subscriptionStatus: req.query.subscriptionStatus,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  try {
    if (!isValidCompanyId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Company ID must be a positive integer",
      });
    }
    const company = await companyService.getCompanyById(req.params.id);
    return res.status(200).json({ success: true, data: company });
  } catch (error) {
    return next(error);
  }
}

async function update(req, res, next) {
  if (!isValidCompanyId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Company ID must be a positive integer",
    });
  }
  const validationError = validateUpdateCompany(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const company = await companyService.updateCompany(
      req.params.id,
      req.body,
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company information updated successfully",
      data: company,
    });
  } catch (error) {
    return next(error);
  }
}

async function getVerificationCode(req, res, next) {
  try {
    if (!isValidCompanyId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Company ID must be a positive integer",
      });
    }
    const company = await companyService.getVerificationCode(req.params.id);
    return res.status(200).json({
      success: true,
      data: company,
    });
  } catch (error) {
    return next(error);
  }
}

async function regenerateVerificationCode(req, res, next) {
  try {
    if (!isValidCompanyId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Company ID must be a positive integer",
      });
    }
    const company = await companyService.regenerateVerificationCode(
      req.params.id,
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company Verification Code regenerated",
      data: company,
    });
  } catch (error) {
    return next(error);
  }
}

async function login(req, res, next) {
  try {
    const validationError = validateCompanyLogin(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const result = await companyService.companyLogin(
      req.body,
      activityRequestMetadata(req),
    );
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function validateVerificationCode(req, res, next) {
  const validationError = validateCompanyVerificationCode(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const valid = await companyService.isCompanyVerificationCodeValid(
      req.body.verificationCode,
    );
    return res.status(200).json({ success: true, data: { valid } });
  } catch (error) {
    return next(error);
  }
}

async function forgotPassword(req, res, next) {
  const validationError = validateCompanyAdminForgotPassword(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    await companyService.requestCompanyPasswordReset(req.body);
    return res.status(200).json({
      success: true,
      message: "If an account matches those details, password reset instructions will be sent.",
    });
  } catch (error) {
    return next(error);
  }
}

async function resetPassword(req, res, next) {
  const validationError = validateCompanyAdminPasswordReset(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    await companyService.resetCompanyPassword(req.body.token, req.body.newPassword);
    return res.status(200).json({
      success: true,
      message: "Password reset successfully",
    });
  } catch (error) {
    return next(error);
  }
}

async function refreshLogin(req, res, next) {
  try {
    if (typeof req.body?.refreshToken !== "string" || !req.body.refreshToken) {
      return res.status(400).json({
        success: false,
        message: "Refresh token is required",
      });
    }
    const result = await companyService.refreshCompanyAdminSession(
      req.body.refreshToken,
    );
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
}

async function changePassword(req, res, next) {
  try {
    const validationError = validateCompanyAdminPasswordChange(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }
    const result = await companyService.changeCompanyAdminPassword(
      req.companyAdmin.id,
      req.companyAdmin.sessionId,
      req.body,
      activityRequestMetadata(req),
    );
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
}

async function currentCompanyAdmin(req, res) {
  return res.status(200).json({
    success: true,
    data: {
      user: {
        id: String(req.companyAdmin.id),
        companyId: String(req.companyAdmin.company_id),
        fullName: req.companyAdmin.full_name,
        username: req.companyAdmin.username,
        email: req.companyAdmin.email,
        role: req.companyAdmin.role,
      },
      mustChangePassword: req.companyAdmin.must_change_password,
    },
  });
}

async function logoutCompanyAdmin(req, res, next) {
  try {
    await companyService.revokeCompanyAdminSession(
      req.companyAdmin.id,
      req.companyAdmin.sessionId,
      req.companyAdmin.company_id,
      activityRequestMetadata(req),
    );
    return res.status(200).json({ success: true });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list,
  getLogoUploadSignature,
  create,
  getById,
  update,
  getVerificationCode,
  regenerateVerificationCode,
  login,
  validateVerificationCode,
  forgotPassword,
  resetPassword,
  refreshLogin,
  changePassword,
  currentCompanyAdmin,
  logoutCompanyAdmin,
};
