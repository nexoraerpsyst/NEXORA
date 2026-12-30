const pool = require("../../config/database");
const {
  assertCompanyActorPermissions,
  resolveCompanyActor,
} = require("../business-entities/entity.authorization");
const SECRET_VALUE_PATTERN =
  /(?:\b(?:password|passphrase|token|secret|authorization|api[_ -]?key)\b\s*[:=]|\bBearer\s+[A-Za-z0-9._~+/=-]+|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/i;

async function recordActivityLog(input, queryable = pool) {
  const result = await queryable.query(
    `
      INSERT INTO activity_logs (
        company_id, user_id, action, module, entity_type, entity_id,
        description, ip_address, user_agent
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id::text AS id, created_at AS "createdAt"
    `,
    [
      input.companyId,
      input.userId || null,
      input.action,
      input.module,
      input.entityType || null,
      input.entityId || null,
      input.description,
      input.ipAddress || null,
      typeof input.userAgent === "string" &&
      !SECRET_VALUE_PATTERN.test(input.userAgent)
        ? input.userAgent.slice(0, 1000)
        : null,
    ],
  );
  return result.rows[0];
}

async function listActivityLogs(options) {
  const filters = [];
  const values = [];
  const addFilter = (sql, value) => {
    values.push(value);
    filters.push(sql.replace("?", `$${values.length}`));
  };

  if (options.companyId) addFilter("activity.company_id = ?", options.companyId);
  if (options.search) {
    addFilter("users.username ILIKE ?", `%${options.search.trim()}%`);
  }
  if (options.module) addFilter("activity.module = ?", options.module);
  if (options.role) addFilter("users.role = ?", options.role);
  if (options.action) addFilter("activity.action = ?", options.action);
  if (options.from) addFilter("activity.created_at >= ?::date", options.from);
  if (options.to) {
    addFilter("activity.created_at < ?::date + INTERVAL '1 day'", options.to);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const fromClause = `
    FROM activity_logs AS activity
    LEFT JOIN company_admins AS users ON users.id = activity.user_id
    LEFT JOIN companies ON companies.id = activity.company_id
    ${whereClause}
  `;
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total ${fromClause}`,
    values,
  );

  const page = Number(options.page || 1);
  const limit = Number(options.limit || 25);
  const offset = (page - 1) * limit;
  const listValues = [...values, limit, offset];
  const result = await pool.query(
    `
      SELECT
        activity.id::text AS id,
        activity.created_at AS "createdAt",
        companies.company_code AS "companyCode",
        companies.company_name AS "companyName",
        COALESCE(users.full_name, 'Unknown user') AS "userName",
        COALESCE(users.username, '') AS username,
        COALESCE(users.role, 'Unknown') AS role,
        activity.module,
        activity.action,
        activity.entity_type AS "entityType",
        activity.entity_id AS "entityId",
        activity.description,
        activity.ip_address AS "ipAddress"
      ${fromClause}
      ORDER BY activity.created_at DESC, activity.id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );

  const [modules, roles, actions] = await Promise.all([
    pool.query("SELECT DISTINCT module FROM activity_logs ORDER BY module"),
    pool.query(`
      SELECT DISTINCT users.role
      FROM activity_logs AS activity
      JOIN company_admins AS users ON users.id = activity.user_id
      ORDER BY users.role
    `),
    pool.query("SELECT DISTINCT action FROM activity_logs ORDER BY action"),
  ]);

  return {
    activityLogs: result.rows,
    pagination: {
      page,
      limit,
      total: countResult.rows[0].total,
      totalPages: Math.ceil(countResult.rows[0].total / limit),
    },
    filters: {
      modules: modules.rows.map((row) => row.module),
      roles: roles.rows.map((row) => row.role),
      actions: actions.rows.map((row) => row.action),
    },
  };
}

async function listCompanyActivityLogs(options, queryable) {
  const requiredSources = {
    activity: {
      permissionCode: "activity-log:view",
      moduleName: "activity-log",
    },
    settings: {
      permissionCode: "settings-audit-logs:view",
      moduleName: "settings-audit-logs",
    },
  };
  const requiredSource = Object.prototype.hasOwnProperty.call(
    requiredSources,
    options.requiredSource,
  )
    ? requiredSources[options.requiredSource]
    : null;
  if (!requiredSource) {
    throw Object.assign(new Error("An authorized activity-log source is required"), {
      statusCode: 403,
    });
  }

  const ownsClient = !queryable;
  const client = queryable || await pool.connect();
  let transactionStarted = false;
  try {
    if (ownsClient) {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      transactionStarted = true;
    }

    const actor = await resolveCompanyActor(
      client,
      options.companyId,
      options.actorId,
      false,
    );
    assertCompanyActorPermissions(actor, [requiredSource]);

    const hasPermission = (permissionCode, moduleName) =>
      actor.role === "COMPANY_SYSTEM_ADMIN" ||
      actor.permissions.some(permission =>
        permission.permission_code === permissionCode &&
        permission.module_name === moduleName,
      );
    const sources = [];
    if (hasPermission("activity-log:view", "activity-log")) {
      sources.push(`
        SELECT activity.company_id, activity.id AS log_id,
               'activity'::text AS source, activity.created_at,
               account.username,
               COALESCE(account.full_name, account.username, 'Unknown user') AS employee_name,
               COALESCE(account.department, '') AS department,
               activity.module AS module_name, activity.action,
               activity.description
        FROM activity_logs activity
        LEFT JOIN company_admins account
          ON account.id = activity.user_id
         AND account.company_id = activity.company_id
        WHERE activity.company_id = $1
      `);
    }
    if (hasPermission("settings-audit-logs:view", "settings-audit-logs")) {
      sources.push(`
        SELECT audit.company_id, audit.id AS log_id,
               'settings'::text AS source, audit.created_at,
               account.username,
               COALESCE(account.full_name, account.username, 'Unknown user') AS employee_name,
               COALESCE(account.department, '') AS department,
               audit.setting_module AS module_name, audit.action,
               'Updated ' || audit.setting_module ||
                 CASE WHEN audit.record_id IS NULL THEN ''
                      ELSE ' (record ' || audit.record_id::text || ')' END AS description
        FROM settings_audit_logs audit
        LEFT JOIN company_admins account
          ON account.id = audit.user_id
         AND account.company_id = audit.company_id
        WHERE audit.company_id = $1
      `);
    }

    const filters = ["logs.company_id = $1"];
    const values = [options.companyId];
    const addFilter = (sql, value) => {
      values.push(value);
      filters.push(sql.replace("?", `$${values.length}`));
    };
    if (options.search) {
      addFilter(
        `concat_ws(' ', logs.username, logs.employee_name, logs.description,
                   logs.module_name, logs.action) ILIKE ?`,
        `%${options.search.trim()}%`,
      );
    }
    if (options.user) {
      addFilter("LOWER(COALESCE(logs.username, '')) = LOWER(?)", options.user.trim());
    }
    if (options.department) {
      addFilter("COALESCE(logs.department, '') = ?", options.department.trim());
    }
    if (options.module) addFilter("logs.module_name = ?", options.module.trim());
    if (options.action) addFilter("logs.action = ?", options.action.trim());
    if (options.from) addFilter("logs.created_at >= ?::date", options.from);
    if (options.to) {
      addFilter("logs.created_at < ?::date + INTERVAL '1 day'", options.to);
    }

    const whereClause = `WHERE ${filters.join(" AND ")}`;
    const logEntries = `WITH logs AS (${sources.join("\nUNION ALL\n")})`;
    const count = await client.query(
      `${logEntries} SELECT COUNT(*)::int AS total FROM logs ${whereClause}`,
      values,
    );
    const page = Number(options.page || 1);
    const limit = Number(options.limit || 50);
    const listValues = [...values, limit, (page - 1) * limit];
    const result = await client.query(
      `${logEntries}
       SELECT source || ':' || log_id::text AS id, username,
              employee_name AS "employeeName", department, module_name AS "moduleName",
              action, description, created_at AS "createdAt", 'Success' AS status
       FROM logs
       ${whereClause}
       ORDER BY created_at DESC, log_id DESC, source
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );
    if (ownsClient) {
      await client.query("COMMIT");
      transactionStarted = false;
    }
    return {
      activities: result.rows,
      pagination: {
        page,
        limit,
        total: count.rows[0].total,
        totalPages: Math.ceil(count.rows[0].total / limit),
      },
    };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (ownsClient) client.release();
  }
}

async function listActivityLogCompanies() {
  const result = await pool.query(`
    SELECT id::text AS "companyId", company_code AS "companyCode",
           company_name AS "companyName"
    FROM companies
    ORDER BY company_name, company_code
  `);
  return result.rows;
}

module.exports = {
  recordActivityLog,
  listActivityLogs,
  listCompanyActivityLogs,
  listActivityLogCompanies,
};
