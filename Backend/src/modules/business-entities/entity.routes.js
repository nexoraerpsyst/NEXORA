const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authorizeEntityAction } = require("./entity.authorization");
const controller = require("./entity.controller");

const router = express.Router();

function authorizePersonAccount(action) {
  const authorize = authorizeEntityAction(
    "settings-security-user-management",
    action,
  );
  return function authorizeAccountWhenRequested(req, res, next) {
    if (req.body?.userAccount === undefined) return next();
    return authorize(req, res, next);
  };
}

function mountEntityRoutes(path, moduleName, handlers) {
  router.get(
    path,
    authenticateCompanyAdmin,
    authorizeEntityAction(moduleName, "view"),
    handlers.list,
  );
  router.post(
    path,
    authenticateCompanyAdmin,
    authorizeEntityAction(moduleName, "create"),
    ...(moduleName === "business-entities-persons"
      ? [authorizePersonAccount("create")]
      : []),
    handlers.create,
  );
  router.get(
    `${path}/:id`,
    authenticateCompanyAdmin,
    authorizeEntityAction(moduleName, "view"),
    handlers.get,
  );
  router.put(
    `${path}/:id`,
    authenticateCompanyAdmin,
    authorizeEntityAction(moduleName, "edit"),
    ...(moduleName === "business-entities-persons"
      ? [authorizePersonAccount("edit")]
      : []),
    handlers.update,
  );
  router.patch(
    `${path}/:id/status`,
    authenticateCompanyAdmin,
    authorizeEntityAction(moduleName, "edit"),
    handlers.setStatus,
  );
  router.delete(
    `${path}/:id`,
    authenticateCompanyAdmin,
    authorizeEntityAction(moduleName, "delete"),
    handlers.remove,
  );
}

router.get(
  "/api/organizations/next-code",
  authenticateCompanyAdmin,
  authorizeEntityAction("business-entities-organizations", "view"),
  controller.organization.nextCode,
);

mountEntityRoutes("/api/persons", "business-entities-persons", controller.person);
mountEntityRoutes(
  "/api/organizations",
  "business-entities-organizations",
  controller.organization,
);
mountEntityRoutes(
  "/api/employee-categories",
  "employee-categories",
  controller.employeeCategory,
);

module.exports = router;
