const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticateSuperAdmin } = require("../../middleware/authenticate");
const controller = require("./companyAdmin.controller");

const router = express.Router();
const passwordRecreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many initial password requests. Try again later.",
  },
});
const adminCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many Company System Admin creation attempts. Try again later.",
  },
});

router.get(
  "/api/super-admin/companies/:companyId/system-admin",
  authenticateSuperAdmin,
  controller.getForCompany,
);
router.post(
  "/api/super-admin/companies/:companyId/system-admin",
  authenticateSuperAdmin,
  adminCreationLimiter,
  controller.createForCompany,
);
router.patch(
  "/api/super-admin/companies/:companyId/system-admin/:adminId/status",
  authenticateSuperAdmin,
  controller.updateStatusForCompany,
);
router.get(
  "/api/super-admin/company-admins",
  authenticateSuperAdmin,
  controller.list,
);
router.get(
  "/api/super-admin/company-admins/:id",
  authenticateSuperAdmin,
  controller.getById,
);
router.patch(
  "/api/super-admin/company-admins/:id/profile",
  authenticateSuperAdmin,
  controller.updateProfile,
);
router.patch(
  "/api/super-admin/company-admins/:id/status",
  authenticateSuperAdmin,
  controller.updateStatus,
);
router.post(
  "/api/super-admin/company-admins/:id/recreate-initial-password",
  authenticateSuperAdmin,
  passwordRecreationLimiter,
  controller.recreateInitialPassword,
);

module.exports = router;
