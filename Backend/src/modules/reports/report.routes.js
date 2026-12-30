const express = require("express");
const { authenticateCompanyAdmin } = require("../../middleware/authenticateCompanyAdmin");
const controller = require("./report.controller");

const router = express.Router();

router.get("/api/reports/data", authenticateCompanyAdmin, controller.data);

module.exports = router;
