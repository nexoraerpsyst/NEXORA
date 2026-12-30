const express = require("express");
const { authenticateSuperAdmin } = require("../../../middleware/superAdminAuth");
const dashboardController = require("./dashboard.controller");

const router = express.Router();

router.get(
  "/api/super-admin/dashboard/summary",
  authenticateSuperAdmin,
  dashboardController.summary,
);
router.get(
  "/api/super-admin/dashboard/company-statistics",
  authenticateSuperAdmin,
  dashboardController.companyStatistics,
);
router.get(
  "/api/super-admin/dashboard/subscription-statistics",
  authenticateSuperAdmin,
  dashboardController.subscriptionStatistics,
);
router.get(
  "/api/super-admin/dashboard/recent-activities",
  authenticateSuperAdmin,
  dashboardController.recentActivities,
);
router.get(
  "/api/super-admin/dashboard/recent-companies",
  authenticateSuperAdmin,
  dashboardController.recentCompanies,
);
router.get(
  "/api/super-admin/dashboard/system-overview",
  authenticateSuperAdmin,
  dashboardController.systemOverview,
);

module.exports = router;
