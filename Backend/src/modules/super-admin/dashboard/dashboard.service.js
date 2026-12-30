const pool = require("../../../config/database");

const registrationTrendQuery = `
  WITH months AS (
    SELECT generate_series(
      date_trunc('month', CURRENT_DATE) - INTERVAL '11 months',
      date_trunc('month', CURRENT_DATE),
      INTERVAL '1 month'
    ) AS month_start
  )
  SELECT
    to_char(months.month_start, 'YYYY-MM') AS month,
    COUNT(companies.id)::int AS registrations
  FROM months
  LEFT JOIN companies
    ON companies.created_at >= months.month_start
   AND companies.created_at < months.month_start + INTERVAL '1 month'
  GROUP BY months.month_start
  ORDER BY months.month_start
`;

async function getSummary() {
  const result = await pool.query(`
    SELECT
      COUNT(*)::int AS "totalCompanies",
      COUNT(*) FILTER (WHERE company_status = 'ACTIVE')::int AS "activeCompanies",
      COUNT(*) FILTER (WHERE company_status = 'PENDING')::int AS "pendingCompanies",
      COUNT(*) FILTER (WHERE company_status = 'INACTIVE')::int AS "inactiveCompanies",
      COUNT(*) FILTER (WHERE company_status = 'SUSPENDED')::int AS "suspendedCompanies",
      COUNT(*) FILTER (
        WHERE subscription_status = 'EXPIRED'
           OR (subscription_status = 'ACTIVE'
               AND subscription_expiry_date < CURRENT_DATE)
      )::int AS "expiredSubscriptions",
      (SELECT COUNT(*)::int FROM company_admins) AS "totalCompanyAdmins"
    FROM companies
  `);

  return result.rows[0];
}

async function getCompanyStatistics() {
  const [totals, registrationStatistics] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS "totalCompanies",
        COUNT(*) FILTER (WHERE company_status = 'ACTIVE')::int AS "activeCompanies",
        COUNT(*) FILTER (WHERE company_status = 'PENDING')::int AS "pendingCompanies",
        COUNT(*) FILTER (WHERE company_status = 'INACTIVE')::int AS "inactiveCompanies",
        COUNT(*) FILTER (WHERE company_status = 'SUSPENDED')::int AS "suspendedCompanies"
      FROM companies
    `),
    pool.query(registrationTrendQuery),
  ]);

  return {
    ...totals.rows[0],
    registrationStatistics: registrationStatistics.rows,
  };
}

async function getSubscriptionStatistics() {
  const [totals, plans] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*) FILTER (
          WHERE subscription_status = 'ACTIVE'
            AND (subscription_expiry_date IS NULL
                 OR subscription_expiry_date >= CURRENT_DATE)
        )::int AS "activeSubscriptions",
        COUNT(*) FILTER (WHERE subscription_status = 'PENDING')::int AS "pendingSubscriptions",
        COUNT(*) FILTER (
          WHERE subscription_status = 'EXPIRED'
             OR (subscription_status = 'ACTIVE'
                 AND subscription_expiry_date < CURRENT_DATE)
        )::int AS "expiredSubscriptions",
        COUNT(*) FILTER (WHERE subscription_status = 'CANCELLED')::int AS "cancelledSubscriptions",
        COUNT(*) FILTER (WHERE subscription_status = 'SUSPENDED')::int AS "suspendedSubscriptions"
      FROM companies
    `),
    pool.query(`
      SELECT
        COALESCE(subscription_plan, 'UNSPECIFIED') AS plan,
        COUNT(*)::int AS subscriptions
      FROM companies
      GROUP BY COALESCE(subscription_plan, 'UNSPECIFIED')
      ORDER BY subscriptions DESC, plan ASC
    `),
  ]);

  return {
    ...totals.rows[0],
    planDistribution: plans.rows,
  };
}

async function getRecentActivities() {
  const result = await pool.query(`
    SELECT
      audit.id,
      audit.super_admin_id AS "superAdminId",
      admins.full_name AS "superAdminName",
      audit.company_id AS "companyId",
      companies.company_name AS "companyName",
      audit.action,
      audit.module,
      audit.description,
      audit.created_at AS "createdAt"
    FROM super_admin_audit_logs AS audit
    LEFT JOIN super_admins AS admins ON admins.id = audit.super_admin_id
    LEFT JOIN companies ON companies.id = audit.company_id
    ORDER BY audit.created_at DESC, audit.id DESC
    LIMIT 10
  `);

  return result.rows;
}

async function getRecentCompanies() {
  const result = await pool.query(`
    SELECT
      company_code AS "companyCode",
      company_name AS "companyName",
      email,
      created_at AS "registrationDate",
      company_status AS "companyStatus",
      subscription_status AS "subscriptionStatus"
    FROM companies
    ORDER BY created_at DESC, id DESC
    LIMIT 10
  `);

  return result.rows;
}

async function getSystemOverview() {
  const [totals, registrationTrends] = await Promise.all([
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM companies) AS "totalCompanies",
        (SELECT COUNT(*)::int FROM company_admins) AS "totalCompanyAdmins",
        (SELECT COUNT(*)::int FROM companies WHERE company_status = 'ACTIVE')
          AS "totalActiveCompanies",
        (SELECT COUNT(*)::int FROM companies WHERE company_status = 'SUSPENDED')
          AS "totalSuspendedCompanies",
        (SELECT COUNT(*)::int FROM super_admin_audit_logs)
          AS "totalAuditActivities"
    `),
    pool.query(registrationTrendQuery),
  ]);

  return {
    ...totals.rows[0],
    registrationTrends: registrationTrends.rows,
  };
}

module.exports = {
  getSummary,
  getCompanyStatistics,
  getSubscriptionStatistics,
  getRecentActivities,
  getRecentCompanies,
  getSystemOverview,
};
