const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authorizeVoucherAction } = require("./voucher.authorization");
const controller = require("./voucher.controller");

const router = express.Router();

router.get(
  "/api/inventory/stock-balances",
  authenticateCompanyAdmin,
  authorizeVoucherAction("view"),
  controller.stockBalances,
);
router.get(
  "/api/vouchers",
  authenticateCompanyAdmin,
  authorizeVoucherAction("view"),
  controller.list,
);
router.get(
  "/api/vouchers/:id",
  authenticateCompanyAdmin,
  authorizeVoucherAction("view"),
  controller.get,
);
router.post(
  "/api/vouchers",
  authenticateCompanyAdmin,
  authorizeVoucherAction("create"),
  controller.create,
);
router.put(
  "/api/vouchers/:id",
  authenticateCompanyAdmin,
  authorizeVoucherAction("edit"),
  controller.update,
);
router.delete(
  "/api/vouchers/:id",
  authenticateCompanyAdmin,
  authorizeVoucherAction("delete"),
  controller.remove,
);
router.post(
  "/api/vouchers/:id/approve",
  authenticateCompanyAdmin,
  authorizeVoucherAction("approve"),
  controller.approve,
);
router.post(
  "/api/vouchers/:id/post",
  authenticateCompanyAdmin,
  authorizeVoucherAction("post"),
  controller.post,
);
router.post(
  "/api/vouchers/:id/payments",
  authenticateCompanyAdmin,
  authorizeVoucherAction("edit"),
  controller.recordPayment,
);

module.exports = router;
