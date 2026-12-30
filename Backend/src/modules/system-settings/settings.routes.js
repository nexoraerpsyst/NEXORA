const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authenticateSuperAdmin } = require("../../middleware/superAdminAuth");
const { authorizeEntityAction } = require("../business-entities/entity.authorization");
const controller = require("./settings.controller");

const router = express.Router();

router.get(
  "/api/company/settings/general",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-general-settings", "view"),
  controller.getGeneral,
);
router.put(
  "/api/company/settings/general",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-general-settings", "edit"),
  controller.putGeneral,
);
router.get(
  "/api/company/settings/security",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-security-user-management", "view"),
  controller.getSecurity,
);
router.put(
  "/api/company/settings/security",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-security-user-management", "edit"),
  controller.putSecurity,
);
router.get(
  "/api/company/settings/preferences",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-company-preferences", "view"),
  controller.getPreferences,
);
router.put(
  "/api/company/settings/preferences",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-company-preferences", "edit"),
  controller.putPreferences,
);
router.get(
  "/api/company/settings/notifications",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-notification-settings", "view"),
  controller.getNotifications,
);
router.put(
  "/api/company/settings/notifications",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-notification-settings", "edit"),
  controller.putNotifications,
);
router.get(
  "/api/company/settings/system-info",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-system-information", "view"),
  controller.getSystemInformation,
);
router.get(
  "/api/company/settings/license",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-system-licence-subscription", "view"),
  controller.getCompanyLicense,
);
router.get(
  "/api/super-admin/companies/:companyId/license",
  authenticateSuperAdmin,
  controller.getSuperAdminLicense,
);
router.put(
  "/api/super-admin/companies/:companyId/license",
  authenticateSuperAdmin,
  controller.putSuperAdminLicense,
);

module.exports = router;
