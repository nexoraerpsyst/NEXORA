const express = require("express");
const { rateLimit } = require("express-rate-limit");
const companyController = require("./company.controller");
const { authenticateSuperAdmin } = require("../../middleware/authenticate");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");

const router = express.Router();
const companyLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many company login attempts. Try again later.",
  },
});
const companyPasswordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password reset attempts. Try again later.",
  },
});
const companyAdminPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password changes. Try again later.",
  },
});
const companyRefreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many refresh requests. Try again later.",
  },
});
const companyLogoUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many company logo upload requests. Try again later.",
  },
});
const companyCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many company registration attempts. Try again later.",
  },
});

router.post("/api/company/auth/login", companyLoginLimiter, companyController.login);
router.post(
  "/api/company/auth/validate-code",
  companyLoginLimiter,
  companyController.validateVerificationCode,
);
router.post(
  "/api/company/auth/forgot-password",
  companyPasswordResetLimiter,
  companyController.forgotPassword,
);
router.post(
  "/api/company/auth/reset-password",
  companyPasswordResetLimiter,
  companyController.resetPassword,
);
router.post("/api/company/auth/refresh", companyRefreshLimiter, companyController.refreshLogin);
router.get("/api/company/auth/me", authenticateCompanyAdmin, companyController.currentCompanyAdmin);
router.post(
  "/api/company/auth/change-password",
  companyAdminPasswordLimiter,
  authenticateCompanyAdmin,
  companyController.changePassword,
);
router.post("/api/company/auth/logout", authenticateCompanyAdmin, companyController.logoutCompanyAdmin);
router.get(
  "/api/super-admin/companies",
  authenticateSuperAdmin,
  companyController.list,
);
router.post(
  "/api/super-admin/company-logos/upload-signature",
  authenticateSuperAdmin,
  companyLogoUploadLimiter,
  companyController.getLogoUploadSignature,
);
router.post(
  "/api/super-admin/companies",
  authenticateSuperAdmin,
  companyCreationLimiter,
  companyController.create,
);
router.get(
  "/api/super-admin/companies/:id",
  authenticateSuperAdmin,
  companyController.getById,
);
router.put(
  "/api/super-admin/companies/:id",
  authenticateSuperAdmin,
  companyController.update,
);
router.get(
  "/api/super-admin/companies/:id/verification-code",
  authenticateSuperAdmin,
  companyController.getVerificationCode,
);
router.post(
  "/api/super-admin/companies/:id/verification-code/regenerate",
  authenticateSuperAdmin,
  companyController.regenerateVerificationCode,
);

module.exports = router;
