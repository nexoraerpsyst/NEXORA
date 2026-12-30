const adminService = require("./admin.service");
const { validateCreateSuperAdmin } = require("./admin.validation");

async function create(req, res, next) {
  const validationError = validateCreateSuperAdmin(req.body);
  if (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError,
    });
  }

  try {
    const admin = await adminService.createSuperAdmin(req.body, {
      superAdminId: req.superAdmin.id,
      ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
      userAgent: req.get("user-agent") || null,
    });

    return res.status(201).json({
      success: true,
      message: "Super Admin account created successfully",
      data: admin,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { create };
