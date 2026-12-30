const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authorizeEntityAction } = require("../business-entities/entity.authorization");
const controller = require("./tradeElement.controller");

const router = express.Router();

router.get(
  "/api/trade-elements",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "view"),
  controller.list,
);
router.get(
  "/api/trade-elements/options",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "view"),
  controller.options,
);
router.get(
  "/api/trade-elements/categories",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "view"),
  controller.listCategories,
);
router.post(
  "/api/trade-elements/categories",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "create"),
  controller.createCategory,
);
router.put(
  "/api/trade-elements/categories/:categoryId",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "edit"),
  controller.updateCategory,
);
router.patch(
  "/api/trade-elements/categories/:categoryId/status",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "edit"),
  controller.setCategoryStatus,
);
router.delete(
  "/api/trade-elements/categories/:categoryId",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "delete"),
  controller.deleteCategory,
);
router.get(
  "/api/trade-elements/opening-balances",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "view"),
  controller.listOpeningBalances,
);
router.post(
  "/api/trade-elements/opening-balances",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "create"),
  controller.saveOpeningBalance,
);
router.put(
  "/api/trade-elements/opening-balances/:balanceId",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "edit"),
  controller.updateOpeningBalance,
);
router.delete(
  "/api/trade-elements/opening-balances/:balanceId",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "delete"),
  controller.removeOpeningBalance,
);
router.post(
  "/api/trade-elements",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "create"),
  controller.create,
);
router.get(
  "/api/trade-elements/:id",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "view"),
  controller.get,
);
router.put(
  "/api/trade-elements/:id",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "edit"),
  controller.update,
);
router.patch(
  "/api/trade-elements/:id/status",
  authenticateCompanyAdmin,
  authorizeEntityAction("trade-elements", "edit"),
  controller.setStatus,
);

module.exports = router;
