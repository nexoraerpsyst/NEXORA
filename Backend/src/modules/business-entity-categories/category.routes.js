const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const {
  authorizeAnyEntityAction,
} = require("../business-entities/entity.authorization");
const controller = require("./category.controller");

const router = express.Router();

const CATEGORY_MODULES = Object.freeze({
  PERSON: "business-entities-persons",
  ORGANIZATION: "business-entities-organizations",
});
const categoryReadRequirements = Object.entries(CATEGORY_MODULES).map(
  ([entityType, moduleName]) => ({
    entityType,
    moduleName,
    action: "view",
  }),
);

function authorizeCategoryList(req, res, next) {
  return authorizeAnyEntityAction(categoryReadRequirements)(req, res, (error) => {
    if (error) return next(error);
    const permissions = req.authorizedEntityPermissionCodes || new Set();
    req.authorizedBusinessEntityCategoryTypes =
      req.companyAdmin.role === "COMPANY_SYSTEM_ADMIN"
        ? Object.keys(CATEGORY_MODULES)
        : categoryReadRequirements
          .filter(({ moduleName, action }) => permissions.has(`${moduleName}:${action}`))
          .map(({ entityType }) => entityType);
    return next();
  });
}

router.get(
  "/api/company/business-entity-categories",
  authenticateCompanyAdmin,
  authorizeCategoryList,
  controller.list,
);
router.post(
  "/api/company/business-entity-categories",
  authenticateCompanyAdmin,
  controller.create,
);
router.get(
  "/api/company/business-entity-categories/:id",
  authenticateCompanyAdmin,
  controller.getById,
);
router.put(
  "/api/company/business-entity-categories/:id",
  authenticateCompanyAdmin,
  controller.update,
);
router.patch(
  "/api/company/business-entity-categories/:id/status",
  authenticateCompanyAdmin,
  controller.setStatus,
);
router.delete(
  "/api/company/business-entity-categories/:id",
  authenticateCompanyAdmin,
  controller.remove,
);

module.exports = router;
