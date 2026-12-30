const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticateSuperAdmin } = require("../../../middleware/superAdminAuth");
const adminController = require("./admin.controller");

const router = express.Router();

const createAdminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many Super Admin creation attempts. Try again later.",
  },
});

function requireSuperAdminRole(req, res, next) {
  if (req.superAdmin.role !== "SUPER_ADMIN") {
    return res.status(403).json({
      success: false,
      message: "Only a Super Admin can create another Super Admin account",
    });
  }
  return next();
}

router.post(
  "/api/super-admin/admins",
  authenticateSuperAdmin,
  requireSuperAdminRole,
  createAdminLimiter,
  adminController.create,
);

module.exports = router;
