const express = require("express");
const { authenticateSuperAdmin } = require("../../middleware/authenticate");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authorizeEntityAction } = require("../business-entities/entity.authorization");
const controller = require("./activityLog.controller");

const router = express.Router();

router.get(
  "/api/company/activity-logs",
  authenticateCompanyAdmin,
  authorizeEntityAction("activity-log", "view"),
  controller.listCompanyActivity,
);
router.get(
  "/api/company/settings/audit-logs",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-audit-logs", "view"),
  controller.listCompanySettingsAudit,
);
router.get(
  "/api/super-admin/activity-logs",
  authenticateSuperAdmin,
  controller.list,
);
router.get(
  "/api/super-admin/activity-logs/companies",
  authenticateSuperAdmin,
  controller.listCompanies,
);

module.exports = router;
