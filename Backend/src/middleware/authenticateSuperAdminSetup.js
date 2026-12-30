const crypto = require("crypto");

function authenticateSuperAdminSetup(req, res, next) {
  const expectedSecret = process.env.SUPER_ADMIN_SETUP_SECRET || "";
  const expectedBuffer = Buffer.from(expectedSecret, "utf8");

  if (expectedBuffer.length < 32) {
    return res.status(503).json({
      success: false,
      message: "Super Admin setup is not configured",
    });
  }

  const suppliedSecret = req.get("x-setup-secret") || "";
  const suppliedBuffer = Buffer.from(suppliedSecret, "utf8");
  if (
    suppliedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)
  ) {
    return res.status(401).json({
      success: false,
      message: "Valid setup credentials are required",
    });
  }

  return next();
}

module.exports = { authenticateSuperAdminSetup };
