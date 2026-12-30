const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authorizeEntityAction } = require("../business-entities/entity.authorization");
const controller = require("./department.controller");

const router = express.Router();
const moduleName = "settings-department-management";
const authorize = action => authorizeEntityAction(moduleName, action);

router.get(
  "/api/departments/available-employees",
  authenticateCompanyAdmin,
  authorize("view"),
  controller.availableEmployees,
);
router.patch(
  "/api/employees/:id/department",
  authenticateCompanyAdmin,
  authorize("edit"),
  controller.assignEmployee,
);
router.get(
  "/api/departments/:id/employees",
  authenticateCompanyAdmin,
  authorize("view"),
  controller.employees,
);
router.get(
  "/api/departments/:id/default-roles",
  authenticateCompanyAdmin,
  authorize("view"),
  controller.defaultRoles,
);
router.put(
  "/api/departments/:id/default-roles",
  authenticateCompanyAdmin,
  authorize("edit"),
  controller.updateDefaultRoles,
);
router.get(
  "/api/departments",
  authenticateCompanyAdmin,
  authorize("view"),
  controller.list,
);
router.post(
  "/api/departments/standard",
  authenticateCompanyAdmin,
  authorize("create"),
  controller.addStandard,
);
router.post(
  "/api/departments",
  authenticateCompanyAdmin,
  authorize("create"),
  controller.create,
);
router.get(
  "/api/departments/:id",
  authenticateCompanyAdmin,
  authorize("view"),
  controller.getById,
);
router.put(
  "/api/departments/:id",
  authenticateCompanyAdmin,
  authorize("edit"),
  controller.update,
);
router.patch(
  "/api/departments/:id/status",
  authenticateCompanyAdmin,
  authorize("edit"),
  controller.setStatus,
);
router.delete(
  "/api/departments/:id",
  authenticateCompanyAdmin,
  authorize("delete"),
  controller.remove,
);

module.exports = router;
