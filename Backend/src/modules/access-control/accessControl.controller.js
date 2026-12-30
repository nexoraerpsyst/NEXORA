const service = require("./accessControl.service");
const pool = require("../../config/database");
const {
  validateAccessControlSync,
  validateAccessControlRoles,
  validateAccessControlUsers,
} = require("./accessControl.validation");

function requestAudit(req) {
  return {
    userId: req.companyAdmin.id,
    actorRole: req.companyAdmin.role,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
  };
}

async function sync(req, res, next) {
  try {
    const validationError = validateAccessControlSync(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }
    const data = await service.syncAccessControl(
      req.companyAdmin.company_id,
      req.body,
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Users, roles, and permissions synchronized",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function syncRoles(req, res, next) {
  try {
    const validationError = validateAccessControlRoles(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }
    const data = await service.syncAccessControl(
      req.companyAdmin.company_id,
      { roles: req.body.roles },
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Roles and permissions synchronized",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function syncUsers(req, res, next) {
  try {
    const validationError = validateAccessControlUsers(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }
    const data = await service.syncAccessControl(
      req.companyAdmin.company_id,
      { users: req.body.users },
      requestAudit(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company user accounts synchronized",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function get(req, res, next) {
  try {
    const data = await service.getAccessControl(
      req.companyAdmin.company_id,
      req.companyAdmin.id,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getAssignableRoles(req, res, next) {
  try {
    const roles = await service.getAssignableCompanyRoles(
      pool,
      req.companyAdmin.company_id,
      req.companyAdmin.id,
      req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN",
    );
    return res.status(200).json({
      success: true,
      data: {
        roles: roles.map((role) => ({
          id: String(role.id),
          name: role.role_name,
          description: role.description || "",
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function getEmployeeAccount(req, res, next) {
  const personId = String(req.params.personId || "");
  if (!/^[1-9]\d{0,18}$/.test(personId) ||
      BigInt(personId) > 9223372036854775807n) {
    return res.status(400).json({
      success: false,
      message: "Person ID is invalid",
    });
  }
  try {
    const data = await service.getEmployeeAccount(
      req.companyAdmin.company_id,
      personId,
      req.companyAdmin.id,
      req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN",
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  sync,
  syncRoles,
  syncUsers,
  get,
  getAssignableRoles,
  getEmployeeAccount,
};
