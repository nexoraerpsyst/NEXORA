const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const controller = require("./store.controller");
const { authorizeStoreAction } = require("./store.authorization");

const router = express.Router();

router.get("/api/stores/dropdowns", authenticateCompanyAdmin, authorizeStoreAction("view"), controller.dropdowns);
router.get("/api/stores", authenticateCompanyAdmin, authorizeStoreAction("view"), controller.list);
router.post("/api/stores", authenticateCompanyAdmin, authorizeStoreAction("create"), controller.create);
router.get("/api/stores/:id", authenticateCompanyAdmin, authorizeStoreAction("view"), controller.getById);
router.put("/api/stores/:id", authenticateCompanyAdmin, authorizeStoreAction("edit"), controller.update);
router.patch("/api/stores/:id/status", authenticateCompanyAdmin, authorizeStoreAction("edit"), controller.setStatus);
router.delete("/api/stores/:id", authenticateCompanyAdmin, authorizeStoreAction("delete"), controller.remove);

module.exports = router;
