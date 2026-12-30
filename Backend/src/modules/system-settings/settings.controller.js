const service = require("./settings.service");
const {
  validateCompanySettingsInput,
  validateSecuritySettingsInput,
  validateCompanyPreferencesInput,
  validateCompanyNotificationSettingsInput,
  validateCompanyLicenseId,
  validateCompanyLicenseInput,
} = require("./settings.validation");

function invalid(res, message) {
  return res.status(400).json({ success: false, message });
}

function companyAudit(req) {
  return {
    userId: req.companyAdmin.id,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
  };
}

function superAdminAudit(req) {
  return {
    superAdminId: req.superAdmin.id,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
    userAgent: req.get("user-agent") || null,
  };
}

async function getGeneral(req, res, next) {
  try {
    const data = await service.getCompanySettings(req.companyAdmin.company_id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function putGeneral(req, res, next) {
  const error = validateCompanySettingsInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.updateCompanySettings(
      req.companyAdmin.company_id,
      req.body,
      companyAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "General settings saved",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function getSecurity(req, res, next) {
  try {
    const data = await service.getCompanySecuritySettings(
      req.companyAdmin.company_id,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function putSecurity(req, res, next) {
  const error = validateSecuritySettingsInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.updateCompanySecuritySettings(
      req.companyAdmin.company_id,
      req.body,
      companyAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Security settings saved",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function getPreferences(req, res, next) {
  try {
    const data = await service.getCompanyPreferences(
      req.companyAdmin.company_id,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function putPreferences(req, res, next) {
  const error = validateCompanyPreferencesInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.updateCompanyPreferences(
      req.companyAdmin.company_id,
      req.body,
      companyAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company preferences saved",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function getNotifications(req, res, next) {
  try {
    const data = await service.getCompanyNotificationSettings(
      req.companyAdmin.company_id,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function putNotifications(req, res, next) {
  const error = validateCompanyNotificationSettingsInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.updateCompanyNotificationSettings(
      req.companyAdmin.company_id,
      req.body,
      companyAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Notification settings saved",
      data,
    });
  } catch (failure) {
    return next(failure);
  }
}

async function getSystemInformation(req, res, next) {
  try {
    const data = await service.getSystemInformation();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getCompanyLicense(req, res, next) {
  try {
    const data = await service.getCompanyLicense(req.companyAdmin.company_id);
    if (data.license) delete data.license.licenseCode;
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

function validateLicenseRoute(req, res) {
  if (!validateCompanyLicenseId(req.params.companyId)) {
    invalid(res, "Company ID must be a positive integer");
    return false;
  }
  return true;
}

async function getSuperAdminLicense(req, res, next) {
  if (!validateLicenseRoute(req, res)) return;
  try {
    const data = await service.getCompanyLicense(req.params.companyId);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function putSuperAdminLicense(req, res, next) {
  if (!validateLicenseRoute(req, res)) return;
  const error = validateCompanyLicenseInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.updateCompanyLicense(
      req.params.companyId,
      req.body,
      superAdminAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company license and subscription updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getGeneral,
  putGeneral,
  getSecurity,
  putSecurity,
  getPreferences,
  putPreferences,
  getNotifications,
  putNotifications,
  getSystemInformation,
  getCompanyLicense,
  getSuperAdminLicense,
  putSuperAdminLicense,
};
