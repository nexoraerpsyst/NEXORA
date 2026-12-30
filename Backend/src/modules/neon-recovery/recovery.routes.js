const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticateSuperAdmin } = require("../../middleware/superAdminAuth");
const controller = require("./recovery.controller");

const router = express.Router();
const createRecoveryBranchLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

router.get(
  "/api/super-admin/recovery/branches",
  authenticateSuperAdmin,
  controller.getStatus,
);
router.post(
  "/api/super-admin/recovery/branches",
  authenticateSuperAdmin,
  createRecoveryBranchLimiter,
  controller.createBranch,
);

module.exports = router;
