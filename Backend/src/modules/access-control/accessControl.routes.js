const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const {
  authorizeAnyEntityAction,
  authorizeEntityAction,
} = require("../business-entities/entity.authorization");
const controller = require("./accessControl.controller");

const router = express.Router();

router.get(
  "/api/company/access-control/assignable-roles",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-security-user-management", [
    "create",
    "edit",
    "manage",
  ]),
  controller.getAssignableRoles,
);
router.get(
  "/api/company/access-control/employee-account/:personId",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-security-user-management", [
    "create",
    "edit",
    "manage",
  ]),
  controller.getEmployeeAccount,
);
router.get(
  "/api/company/access-control",
  authenticateCompanyAdmin,
  authorizeAnyEntityAction([
    { moduleName: "settings-roles-permissions", action: "view" },
    { moduleName: "settings-security-user-management", action: "view" },
  ]),
  controller.get,
);
router.post(
  "/api/company/access-control/roles",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-roles-permissions", ["configure", "manage"]),
  controller.syncRoles,
);
router.post(
  "/api/company/access-control/users",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-security-user-management", [
    "create",
    "edit",
    "manage",
  ]),
  controller.syncUsers,
);
router.post(
  "/api/company/access-control/sync",
  authenticateCompanyAdmin,
  authorizeEntityAction("settings-roles-permissions", ["configure", "manage"]),
  authorizeEntityAction("settings-security-user-management", [
    "create",
    "edit",
    "manage",
  ]),
  controller.sync,
);

module.exports = router;
