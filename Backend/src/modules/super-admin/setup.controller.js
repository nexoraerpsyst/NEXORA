const setupService = require("./setup.service");
const { validateInitialSuperAdmin } = require("./setup.validation");

async function create(req, res, next) {
  const validationError = validateInitialSuperAdmin(req.body);
  if (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError,
    });
  }

  try {
    const admin = await setupService.createInitialSuperAdmin(req.body);
    return res.status(201).json({
      success: true,
      message: "Initial Super Admin account created successfully",
      data: admin,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { create };
