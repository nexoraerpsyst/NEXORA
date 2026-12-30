const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticateSuperAdminSetup } = require("../../middleware/authenticateSuperAdminSetup");
const setupController = require("./setup.controller");

const router = express.Router();

const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many Super Admin setup attempts. Try again later.",
  },
});

router.post(
  "/api/super-admin/setup",
  setupLimiter,
  authenticateSuperAdminSetup,
  setupController.create,
);

module.exports = router;
