const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const { authorizeEntityAction } = require("../business-entities/entity.authorization");
const controller = require("./payment.controller");

const router = express.Router();
const authorizeAllocation = authorizeEntityAction("payment", "allocate");

function requireAllocationPermissionForPayment(req, res, next) {
  if (String(req.body?.direction || "").toUpperCase() === "TRANSFER") return next();
  return authorizeAllocation(req, res, next);
}

router.get(
  "/api/payment-methods",
  authenticateCompanyAdmin,
  authorizeEntityAction("misc-payment-methods", "view"),
  controller.listMethods,
);
router.post(
  "/api/payment-methods",
  authenticateCompanyAdmin,
  authorizeEntityAction("misc-payment-methods", "create"),
  controller.createMethod,
);
router.patch(
  "/api/payment-methods/:id",
  authenticateCompanyAdmin,
  authorizeEntityAction("misc-payment-methods", "edit"),
  controller.updateMethod,
);

router.get(
  "/api/payment-accounts",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment-accounts", "view"),
  controller.listAccounts,
);
router.post(
  "/api/payment-accounts",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment-accounts", "create"),
  controller.createAccount,
);
router.patch(
  "/api/payment-accounts/:id",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment-accounts", "edit"),
  controller.updateAccount,
);

router.get(
  "/api/payments",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "view"),
  controller.listPayments,
);
router.get(
  "/api/payments/eligible-vouchers",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "view"),
  controller.eligibleVouchers,
);
router.post(
  "/api/payments",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "create"),
  requireAllocationPermissionForPayment,
  controller.createPayment,
);
router.post(
  "/api/payments/:id/approve",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "approve"),
  controller.approvePayment,
);
router.post(
  "/api/payments/:id/post",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "post"),
  controller.postPayment,
);
router.post(
  "/api/payments/:id/reverse",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "reverse"),
  controller.reversePayment,
);
router.get(
  "/api/payments/dashboard",
  authenticateCompanyAdmin,
  authorizeEntityAction("payment", "view"),
  controller.dashboard,
);

module.exports = router;
