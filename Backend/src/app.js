const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const { rateLimit } = require("express-rate-limit");
const pool = require("./config/database");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const companyRoutes = require("./modules/companies/company.routes");
const superAdminAuthRoutes = require("./modules/super-admin/auth.routes");
const superAdminDashboardRoutes = require("./modules/super-admin/dashboard/dashboard.routes");
const superAdminAdminRoutes = require("./modules/super-admin/admins/admin.routes");
const superAdminSetupRoutes = require("./modules/super-admin/setup.routes");
const companyAdminRoutes = require("./modules/company-admins/companyAdmin.routes");
const activityLogRoutes = require("./modules/activity-logs/activityLog.routes");
const businessEntityCategoryRoutes = require("./modules/business-entity-categories/category.routes");
const accessControlRoutes = require("./modules/access-control/accessControl.routes");
const storeRoutes = require("./modules/stores/store.routes");
const uomRoutes = require("./modules/uom/uom.routes");
const businessEntityRoutes = require("./modules/business-entities/entity.routes");
const departmentRoutes = require("./modules/departments/department.routes");
const systemSettingsRoutes = require("./modules/system-settings/settings.routes");
const tradeElementRoutes = require("./modules/trade-elements/tradeElement.routes");
const voucherRoutes = require("./modules/vouchers/voucher.routes");
const reportRoutes = require("./modules/reports/report.routes");
const paymentRoutes = require("./modules/payments/payment.routes");
const neonRecoveryRoutes = require("./modules/neon-recovery/recovery.routes");

const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(",").map((origin) => origin.trim())
      : "http://localhost:5173",
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

app.get("/health", (req, res) => {
  return res.status(200).json({
    success: true,
    status: "ok",
    service: "NEXORA Backend",
  });
});

app.get("/health/db", async (req, res, next) => {
  try {
    const result = await pool.query("SELECT NOW() AS current_time");
    return res.status(200).json({
      success: true,
      status: "connected",
      databaseTime: result.rows[0].current_time,
    });
  } catch (error) {
    error.statusCode = 503;
    return next(error);
  }
});

app.use(companyRoutes);
app.use(companyAdminRoutes);
app.use(activityLogRoutes);
app.use(businessEntityCategoryRoutes);
app.use(accessControlRoutes);
app.use(storeRoutes);
app.use(uomRoutes);
app.use(businessEntityRoutes);
app.use(departmentRoutes);
app.use(systemSettingsRoutes);
app.use(tradeElementRoutes);
app.use(voucherRoutes);
app.use(paymentRoutes);
app.use(reportRoutes);
app.use(neonRecoveryRoutes);
app.use(superAdminAuthRoutes);
app.use(superAdminDashboardRoutes);
app.use(superAdminAdminRoutes);
app.use(superAdminSetupRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
