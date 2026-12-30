const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const controller = require("./uom.controller");
const { authorizeUomAction } = require("./uom.authorization");

const router = express.Router();

router.get(
  "/api/uom",
  authenticateCompanyAdmin,
  authorizeUomAction("view"),
  controller.list,
);
router.post(
  "/api/uom",
  authenticateCompanyAdmin,
  authorizeUomAction("create"),
  controller.create,
);
router.post(
  "/api/uom/convert",
  authenticateCompanyAdmin,
  authorizeUomAction("view"),
  controller.convert,
);
router.get(
  "/api/uom/:id",
  authenticateCompanyAdmin,
  authorizeUomAction("view"),
  controller.getById,
);
router.put(
  "/api/uom/:id",
  authenticateCompanyAdmin,
  authorizeUomAction("edit"),
  controller.update,
);
router.patch(
  "/api/uom/:id/status",
  authenticateCompanyAdmin,
  authorizeUomAction("edit"),
  controller.setStatus,
);
router.delete(
  "/api/uom/:id",
  authenticateCompanyAdmin,
  authorizeUomAction("delete"),
  controller.remove,
);

module.exports = router;
