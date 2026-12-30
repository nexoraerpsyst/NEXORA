const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
require("../testSupport/configureFakeDatabase");
const {
  validateListActivityLogsQuery,
} = require("../src/modules/activity-logs/activityLog.validation");
const { listCompanyActivityLogs } = require("../src/modules/activity-logs/activityLog.service");
const activityLogController = require("../src/modules/activity-logs/activityLog.controller");
const activityLogRouter = require("../src/modules/activity-logs/activityLog.routes");

test("validates server-side activity filters and pagination", () => {
  assert.equal(
    validateListActivityLogsQuery({
      page: "2",
      limit: "50",
      companyId: "123",
      search: "admin",
      module: "Inventory",
      role: "COMPANY_SYSTEM_ADMIN",
      action: "Create",
      from: "2026-01-01",
      to: "2026-12-31",
    }),
    null,
  );
  assert.match(validateListActivityLogsQuery({ companyId: "not-a-uuid" }), /valid company ID/);
  assert.match(validateListActivityLogsQuery({ page: "0" }), /positive integer/);
  assert.match(validateListActivityLogsQuery({ limit: "101" }), /100 or fewer/);
  assert.match(
    validateListActivityLogsQuery({ from: "2026-12-31", to: "2026-01-01" }),
    /on or before/,
  );
});

test("lists company audit records with company-scoped parameterized filters", async () => {
  const calls = [];
  const queryable = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes("FROM company_admins") && sql.includes("account_status")) {
        return {
          rowCount: 1,
          rows: [{ role: "COMPANY_USER", account_status: "ACTIVE" }],
        };
      }
      if (sql.includes("FROM user_roles ur") && sql.includes("module_name")) {
        return {
          rowCount: 1,
          rows: [{
            permission_code: "activity-log:view",
            module_name: "activity-log",
          }],
        };
      }
      if (sql.includes("COUNT(*)")) return { rows: [{ total: 1 }] };
      return {
        rows: [{
          id: "activity:1",
          username: "test-admin",
          moduleName: "Vouchers",
        }],
      };
    },
  };

  const result = await listCompanyActivityLogs({
    actorId: "user-1",
    companyId: "42",
    requiredSource: "activity",
    module: "Vouchers",
    page: "2",
    limit: "25",
  }, queryable);

  const logQueries = calls.filter(({ sql }) => sql.includes("WITH logs AS"));
  assert.equal(logQueries.length, 2);
  assert.ok(logQueries.every(({ sql }) => sql.includes("logs.company_id = $1")));
  assert.ok(logQueries.every(({ sql }) => sql.includes("FROM activity_logs")));
  assert.ok(logQueries.every(({ sql }) => !sql.includes("FROM settings_audit_logs")));
  assert.deepEqual(logQueries[0].values, ["42", "Vouchers"]);
  assert.deepEqual(logQueries[1].values, ["42", "Vouchers", 25, 25]);
  assert.equal(result.pagination.total, 1);
  assert.equal(result.pagination.page, 2);
});

function activityLogQueryable(permissionCodes, logRows = []) {
  const calls = [];
  return {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "COMMIT", "ROLLBACK"].includes(sql)) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("FROM company_admins") && sql.includes("account_status")) {
        return {
          rowCount: 1,
          rows: [{ role: "COMPANY_USER", account_status: "ACTIVE" }],
        };
      }
      if (sql.includes("FROM user_roles ur") && sql.includes("module_name")) {
        const rows = permissionCodes.map(permissionCode => {
          const moduleName = permissionCode.slice(0, permissionCode.lastIndexOf(":"));
          return { permission_code: permissionCode, module_name: moduleName };
        });
        return { rowCount: rows.length, rows };
      }
      if (sql.includes("COUNT(*)")) return { rows: [{ total: logRows.length }] };
      if (sql.includes("WITH logs AS")) return { rows: logRows };
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      this.released = true;
    },
  };
}

test("settings-audit-only actors receive only settings audit records", async () => {
  const queryable = activityLogQueryable(["settings-audit-logs:view"]);
  const result = await listCompanyActivityLogs({
    actorId: "user-1",
    companyId: "42",
    requiredSource: "settings",
  }, queryable);

  const logQueries = queryable.calls.filter(({ sql }) => sql.includes("WITH logs AS"));
  assert.equal(result.activities.length, 0);
  assert.equal(logQueries.length, 2);
  assert.ok(logQueries.every(({ sql }) => !sql.includes("FROM activity_logs")));
  assert.ok(logQueries.every(({ sql }) => sql.includes("FROM settings_audit_logs")));
});

test("settings-audit endpoint returns the combined records authorized for a dual-permission actor", async () => {
  const companyId = "2222222222222222222";
  const actorId = "user-1";
  const logRows = [
    { id: "activity:1", description: "Activity record" },
    { id: "settings:2", description: "Settings audit record" },
  ];
  const queryable = activityLogQueryable([
    "activity-log:view",
    "settings-audit-logs:view",
  ], logRows);
  const pool = require("../src/config/database");
  const service = require("../src/modules/activity-logs/activityLog.service");
  const originalConnect = pool.connect;
  const originalListCompanyActivityLogs = service.listCompanyActivityLogs;
  let receivedOptions;
  pool.connect = async () => queryable;
  service.listCompanyActivityLogs = async options => {
    receivedOptions = options;
    return originalListCompanyActivityLogs(options);
  };

  const response = {
    statusCode: undefined,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextError;

  try {
    await activityLogController.listCompanySettingsAudit({
      query: {},
      body: {
        requiredSource: "activity",
        companyId: "9999999999999999999",
        actorId: "attacker",
      },
      companyAdmin: { id: actorId, company_id: companyId },
    }, response, error => { nextError = error; });
  } finally {
    pool.connect = originalConnect;
    service.listCompanyActivityLogs = originalListCompanyActivityLogs;
  }

  assert.equal(nextError, undefined);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.data.activities, logRows);
  assert.equal(receivedOptions.requiredSource, "settings");
  assert.equal(receivedOptions.companyId, companyId);
  assert.equal(receivedOptions.actorId, actorId);

  const actorQuery = queryable.calls.find(({ sql }) =>
    sql.includes("FROM company_admins") && sql.includes("account_status"),
  );
  assert.deepEqual(actorQuery.values, [companyId, actorId]);

  const logQueries = queryable.calls.filter(({ sql }) => sql.includes("WITH logs AS"));
  assert.equal(logQueries.length, 2);
  assert.ok(logQueries.every(({ sql, values }) =>
    sql.includes("FROM activity_logs") &&
    sql.includes("FROM settings_audit_logs") &&
    sql.includes("logs.company_id = $1") &&
    values[0] === companyId &&
    !sql.includes("super_admin_audit_logs"),
  ));
});

test("settings-audit endpoint rejects a caller-selected source query parameter", async () => {
  const response = {
    statusCode: undefined,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextError;

  await activityLogController.listCompanySettingsAudit({
    query: { requiredSource: "activity" },
    body: {},
    companyAdmin: { id: "user-1", company_id: "42" },
  }, response, error => { nextError = error; });

  assert.equal(nextError, undefined);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /unsupported fields/);
});

test("settings-audit endpoint rejects a caller-supplied cross-company query", async () => {
  const response = {
    statusCode: undefined,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextError;

  await activityLogController.listCompanySettingsAudit({
    query: { companyId: "9999999999999999999" },
    body: {},
    companyAdmin: { id: "user-1", company_id: "42" },
  }, response, error => { nextError = error; });

  assert.equal(nextError, undefined);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /unsupported fields/);
});

test("settings-audit-only actors cannot use the activity-log endpoint", async () => {
  const queryable = activityLogQueryable(["settings-audit-logs:view"]);
  await assert.rejects(
    listCompanyActivityLogs({
      actorId: "user-1",
      companyId: "42",
      requiredSource: "activity",
    }, queryable),
    error => error.statusCode === 403,
  );
  assert.ok(!queryable.calls.some(({ sql }) => sql.includes("WITH logs AS")));
});

test("activity-log-only actors cannot use the settings-audit endpoint", async () => {
  const queryable = activityLogQueryable(["activity-log:view"]);
  await assert.rejects(
    listCompanyActivityLogs({
      actorId: "user-1",
      companyId: "42",
      requiredSource: "settings",
    }, queryable),
    error => error.statusCode === 403,
  );
  assert.ok(!queryable.calls.some(({ sql }) => sql.includes("WITH logs AS")));
});

test("activity-log-only actors receive no settings audit records", async () => {
  const queryable = activityLogQueryable(["activity-log:view"]);
  await listCompanyActivityLogs({
    actorId: "user-1",
    companyId: "42",
    requiredSource: "activity",
  }, queryable);

  const logQueries = queryable.calls.filter(({ sql }) => sql.includes("WITH logs AS"));
  assert.ok(logQueries.every(({ sql }) => !sql.includes("FROM settings_audit_logs")));
});

test("users with both log permissions receive the combined response", async () => {
  const queryable = activityLogQueryable([
    "activity-log:view",
    "settings-audit-logs:view",
  ]);
  await listCompanyActivityLogs({
    actorId: "user-1",
    companyId: "42",
    requiredSource: "activity",
  }, queryable);

  const logQueries = queryable.calls.filter(({ sql }) => sql.includes("WITH logs AS"));
  assert.equal(logQueries.length, 2);
  assert.ok(logQueries.every(({ sql }) => sql.includes("FROM activity_logs")));
  assert.ok(logQueries.every(({ sql }) => sql.includes("FROM settings_audit_logs")));
});

test("users without a permission for the requested log domain receive no log data", async () => {
  const queryable = activityLogQueryable([]);
  await assert.rejects(
    listCompanyActivityLogs({
      actorId: "user-1",
      companyId: "42",
      requiredSource: "activity",
    }, queryable),
    error => error.statusCode === 403,
  );
  assert.ok(!queryable.calls.some(({ sql }) => sql.includes("WITH logs AS")));
});

test("users without permissions cannot access the settings-audit endpoint", async () => {
  const queryable = activityLogQueryable([]);
  await assert.rejects(
    listCompanyActivityLogs({
      actorId: "user-1",
      companyId: "42",
      requiredSource: "settings",
    }, queryable),
    error => error.statusCode === 403,
  );
  assert.ok(!queryable.calls.some(({ sql }) => sql.includes("WITH logs AS")));
});

test("company activity-log reads authorize and query through one read-only transaction", async () => {
  const pool = require("../src/config/database");
  const queryable = activityLogQueryable(["activity-log:view"]);
  const originalConnect = pool.connect;
  pool.connect = async () => queryable;
  try {
    await listCompanyActivityLogs({
      actorId: "user-1",
      companyId: "42",
      requiredSource: "activity",
    });
  } finally {
    pool.connect = originalConnect;
  }

  assert.equal(queryable.calls[0].sql, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  assert.equal(queryable.calls[queryable.calls.length - 1].sql, "COMMIT");
  assert.equal(queryable.released, true);
});

test("log routes pass a static source scope instead of caller query parameters", () => {
  const routeFor = (method, path) => activityLogRouter.stack
    .find(layer =>
      layer.route &&
      layer.route.path === path &&
      layer.route.methods[method],
    )
    .route.stack.slice(-1)[0].handle;

  assert.equal(
    routeFor("get", "/api/company/activity-logs"),
    activityLogController.listCompanyActivity,
  );
  assert.equal(
    routeFor("get", "/api/company/settings/audit-logs"),
    activityLogController.listCompanySettingsAudit,
  );
});

test("company activity-log creation is server-internal only", () => {
  const route = activityLogRouter.stack.find(layer =>
    layer.route &&
    layer.route.path === "/api/company/activity-logs" &&
    layer.route.methods.post,
  );
  assert.equal(route, undefined);
  assert.equal(activityLogController.create, undefined);
});

test("POST activity-log requests receive HTTP 404", async () => {
  const app = express();
  app.use(express.json());
  app.use(activityLogRouter);
  app.use(require("../src/middleware/errorHandler").notFound);

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  try {
    const response = await new Promise((resolve, reject) => {
      const request = http.request({
        host: "127.0.0.1",
        port: server.address().port,
        path: "/api/company/activity-logs",
        method: "POST",
        headers: { "content-type": "application/json" },
      }, result => {
        let body = "";
        result.setEncoding("utf8");
        result.on("data", chunk => { body += chunk; });
        result.on("end", () => resolve({ statusCode: result.statusCode, body }));
      });
      request.on("error", reject);
      request.end(JSON.stringify({ description: "Client-submitted event" }));
    });

    assert.equal(response.statusCode, 404);
    assert.equal(JSON.parse(response.body).message, "Route not found");
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
});
