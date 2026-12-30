const dashboardService = require("./dashboard.service");

function createHandler(method, message) {
  return async function dashboardRequest(req, res, next) {
    try {
      const data = await dashboardService[method]();
      return res.status(200).json({
        success: true,
        message,
        data,
      });
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  summary: createHandler(
    "getSummary",
    "Dashboard statistics retrieved successfully",
  ),
  companyStatistics: createHandler(
    "getCompanyStatistics",
    "Company statistics retrieved successfully",
  ),
  subscriptionStatistics: createHandler(
    "getSubscriptionStatistics",
    "Subscription statistics retrieved successfully",
  ),
  recentActivities: createHandler(
    "getRecentActivities",
    "Recent activities retrieved successfully",
  ),
  recentCompanies: createHandler(
    "getRecentCompanies",
    "Recent companies retrieved successfully",
  ),
  systemOverview: createHandler(
    "getSystemOverview",
    "System overview retrieved successfully",
  ),
};
