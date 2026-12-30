const express = require("express");
const { rateLimit } = require("express-rate-limit");
const authController = require("./auth.controller");
const { authenticateSuperAdmin } = require("../../middleware/superAdminAuth");

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many login attempts. Try again later." },
});

const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many password reset attempts. Try again later." },
});

router.post("/api/super-admin/auth/login", loginLimiter, authController.login);
router.post("/api/super-admin/auth/refresh", authController.refresh);
router.post("/api/super-admin/auth/logout", authenticateSuperAdmin, authController.logout);
router.post(
  "/api/super-admin/auth/forgot-password",
  passwordResetLimiter,
  authController.forgotPassword,
);
router.post(
  "/api/super-admin/auth/reset-password",
  passwordResetLimiter,
  authController.resetPassword,
);
router.post(
  "/api/super-admin/auth/change-password",
  authenticateSuperAdmin,
  authController.changePassword,
);
router.get("/api/super-admin/auth/me", authenticateSuperAdmin, authController.me);

module.exports = router;
