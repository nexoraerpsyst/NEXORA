const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const {
  assertAssignableCompanyRoles,
  getAccessControl,
  getAssignableCompanyRoles,
  resolveAssignedRoleIds,
  syncAccessControl,
} = require("../src/modules/access-control/accessControl.service");

function createRoleSyncClient({
  catalogEntries = {},
  roleUpdateRowCount = 1,
  actorRole = "COMPANY_SYSTEM_ADMIN",
  effectivePermissions = [],
} = {}) {
  const queries = [];
  const client = {
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim())) {
        return { rowCount: 0, rows: [] };
      }
      if (
        sql.includes("FROM company_admins") &&
        sql.includes("WHERE company_id = $1 AND id = $2")
      ) {
        return {
          rowCount: 1,
          rows: [{ role: actorRole, account_status: "ACTIVE" }],
        };
      }
      if (sql.includes("FROM user_roles ur") && sql.includes("module_name")) {
        return {
          rowCount: effectivePermissions.length,
          rows: effectivePermissions,
        };
      }
      if (sql.includes("SET role_code = $1")) {
        return {
          rowCount: roleUpdateRowCount,
          rows: roleUpdateRowCount ? [{ id: values[3] }] : [],
        };
      }
      if (sql.includes("DELETE FROM role_permissions")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("FROM public.permissions")) {
        const requestedCodes = Array.isArray(values[0]) ? values[0] : [values[0]];
        const rows = requestedCodes
          .filter(code => catalogEntries[code])
          .map(code => ({
            ...catalogEntries[code],
            permission_code: code,
          }));
        return { rowCount: rows.length, rows };
      }
      if (sql.includes("INSERT INTO role_permissions")) {
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SELECT role.id, role.role_name")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("UPDATE roles")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("INSERT INTO settings_audit_logs")) {
        return { rowCount: 1, rows: [] };
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      this.released = true;
    },
  };
  return { client, queries };
}

async function withRoleSyncClient(client, operation) {
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  try {
    return await operation();
  } finally {
    pool.connect = originalConnect;
  }
}

test("resolves selected role IDs only from active roles in the current company", async () => {
  const queries = [];
  const client = {
    query: async (sql, values) => {
      queries.push({ sql, values });
      return { rowCount: 1, rows: [{ id: "17" }] };
    },
  };

  const roleIds = await resolveAssignedRoleIds(
    client,
    "company-1",
    { username: "ahmed", roleIds: ["17"], roleNames: ["stale role"] },
    new Map(),
  );

  assert.deepEqual(roleIds, ["17"]);
  assert.match(queries[0].sql, /company_id = \$1/);
  assert.match(queries[0].sql, /status = 'ACTIVE'/);
  assert.deepEqual(queries[0].values, ["company-1", ["17"]]);
});

test("rejects selected role IDs that are not active in the current company", async () => {
  const client = {
    query: async () => ({ rowCount: 0, rows: [] }),
  };

  await assert.rejects(
    resolveAssignedRoleIds(
      client,
      "company-1",
      { username: "ahmed", roleIds: ["17"] },
      new Map(),
    ),
    /not active in this company/,
  );
});

test("continues to resolve role names for older clients", async () => {
  const roleIds = await resolveAssignedRoleIds(
    { query: async () => assert.fail("unexpected query") },
    "company-1",
    { username: "ahmed", roleNames: ["General Manager"] },
    new Map([["general manager", "17"]]),
  );

  assert.deepEqual(roleIds, ["17"]);
});

test("limits assignable roles to the current administrator's permissions", async () => {
  const calls = [];
  const client = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (calls.length === 1) {
        return {
          rows: [
            { id: "1", role_name: "Sales", role_code: "ROLE-SALES", permission_codes: ["sales:view"] },
            { id: "2", role_name: "Finance", role_code: "ROLE-FINANCE", permission_codes: ["sales:view", "finance:edit"] },
            { id: "3", role_name: "No Access", role_code: "ROLE-NONE", permission_codes: [] },
            { id: "4", role_name: "Super Administrator", role_code: "ROLE-SUPER-ADMINISTRATOR", permission_codes: [] },
            { id: "5", role_name: "System Administrator", role_code: "ROLE-SYSTEM-ADMINISTRATOR", permission_codes: [] },
          ],
        };
      }
      return { rows: [{ permission_code: "sales:view" }] };
    },
  };

  const roles = await getAssignableCompanyRoles(client, "company-1", "admin-1");

  assert.deepEqual(roles.map(role => role.id), ["1", "3"]);
  assert.deepEqual(calls[0].values, ["company-1"]);
  assert.match(calls[0].sql, /role\.company_id = \$1/);
  assert.deepEqual(calls[1].values, ["company-1", "admin-1"]);
});

test("rejects cross-company, unauthorized, and Super Administrator role IDs", async () => {
  const rows = [
    { id: "10", role_name: "General Manager", role_code: "ROLE-GM", permission_codes: ["dashboard:view"] },
    { id: "11", role_name: "Super Administrator", role_code: "ROLE-SUPER-ADMIN", permission_codes: [] },
    { id: "12", role_name: "System Administrator", role_code: "ROLE-SYSTEM-ADMINISTRATOR", permission_codes: [] },
  ];
  const client = {
    async query(sql, values) {
      if (sql.includes("FROM roles role")) {
        assert.deepEqual(values, ["company-1"]);
        return { rows };
      }
      return { rows: [{ permission_code: "dashboard:view" }] };
    },
  };

  await assert.doesNotReject(
    assertAssignableCompanyRoles(client, "company-1", "admin-1", false, ["10"]),
  );
  await assert.rejects(
    assertAssignableCompanyRoles(client, "company-1", "admin-1", false, ["99"]),
    error => error.statusCode === 403,
  );
  await assert.rejects(
    assertAssignableCompanyRoles(client, "company-1", "admin-1", true, ["11"]),
    error => error.statusCode === 403,
  );
  await assert.rejects(
    assertAssignableCompanyRoles(client, "company-1", "admin-1", true, ["12"]),
    error => error.statusCode === 403,
  );
});

test("syncAccessControl rejects roles beyond the actor's permission ceiling", async () => {
  const originalConnect = pool.connect;
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql === "BEGIN" || sql === "ROLLBACK") {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("FROM company_admins") && sql.includes("account_status")) {
        return {
          rowCount: 1,
          rows: [{ role: "COMPANY_USER", account_status: "ACTIVE" }],
        };
      }
      if (sql.includes("FROM user_roles ur") && sql.includes("module_name")) {
        return {
          rowCount: 2,
          rows: [
            {
              permission_code: "sales:view",
              module_name: "sales",
            },
            {
              permission_code: "settings-security-user-management:edit",
              module_name: "settings-security-user-management",
            },
          ],
        };
      }
      if (sql.includes("SELECT id, role_name") && sql.includes("FROM roles")) {
        return {
          rowCount: 2,
          rows: [
            { id: "1", role_name: "Sales" },
            { id: "2", role_name: "Finance" },
          ],
        };
      }
      if (sql.includes("SELECT id, role, password_hash, employee_id")) {
        return {
          rowCount: 1,
          rows: [{
            id: "user-1",
            role: "COMPANY_USER",
            password_hash: "stored-hash",
            employee_id: "person-1",
          }],
        };
      }
      if (sql.includes("FROM persons person")) {
        return { rowCount: 1, rows: [{ id: "person-1" }] };
      }
      if (sql.includes("UPDATE company_admins")) {
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SELECT id::TEXT AS id") && sql.includes("id = ANY")) {
        return { rowCount: 1, rows: [{ id: "2" }] };
      }
      if (sql.includes("FROM roles role")) {
        return {
          rowCount: 2,
          rows: [
            {
              id: "1",
              role_name: "Sales",
              role_code: "ROLE-SALES",
              permission_codes: ["sales:view"],
            },
            {
              id: "2",
              role_name: "Finance",
              role_code: "ROLE-FINANCE",
              permission_codes: ["sales:view", "finance:edit"],
            },
          ],
        };
      }
      if (sql.includes("SELECT DISTINCT permission.permission_code")) {
        return { rowCount: 1, rows: [{ permission_code: "sales:view" }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {
      this.released = true;
    },
  };
  pool.connect = async () => client;

  try {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          users: [{
            username: "user-1",
            fullName: "User One",
            status: "ACTIVE",
            personId: "person-1",
            roleIds: ["2"],
          }],
        },
        { userId: "manager-1", actorRole: "COMPANY_USER" },
      ),
      error => error.statusCode === 403,
    );

    assert.ok(queries.some(query => query.sql === "ROLLBACK"));
    assert.ok(!queries.some(query => query.sql.includes("INSERT INTO user_roles")));
    assert.equal(client.released, true);
  } finally {
    pool.connect = originalConnect;
  }
});

test("role synchronization assigns an existing approved permission without changing the catalog", async () => {
  const { client, queries } = createRoleSyncClient({
    catalogEntries: {
      "business-entities-persons:view": {
        id: "permission-1",
        module_name: "business-entities-persons",
      },
    },
  });

  await withRoleSyncClient(client, () => syncAccessControl(
    "company-1",
    {
      roles: [{
        id: "17",
        name: "Person Viewer",
        permissions: { "business-entities-persons": { view: true } },
      }],
    },
    { userId: "admin-1" },
  ));

  assert.ok(queries.some(query =>
    query.sql.includes("INSERT INTO role_permissions") &&
    query.values[0] === "17" &&
    query.values[1].includes("permission-1") &&
    query.values[2] === "company-1",
  ));
  assert.ok(queries.some(query =>
    query.sql.includes("permission_code = ANY($1::TEXT[])"),
  ));
  assert.ok(queries.some(query =>
    query.sql.includes("FROM public.permissions"),
  ));
  assert.ok(!queries.some(query =>
    /INSERT INTO permissions|UPDATE permissions/i.test(query.sql),
  ));
  assert.equal(client.released, true);
});

test("role synchronization assigns dashboard:view only from the approved catalog", async () => {
  const { client, queries } = createRoleSyncClient({
    catalogEntries: {
      "dashboard:view": {
        id: "1885",
        module_name: "dashboard",
      },
    },
  });

  await withRoleSyncClient(client, () => syncAccessControl(
    "company-1",
    {
      roles: [{
        id: "17",
        name: "Dashboard Viewer",
        permissions: { dashboard: { view: true } },
      }],
    },
    { userId: "admin-1" },
  ));

  assert.ok(queries.some(query =>
    query.sql.includes("INSERT INTO role_permissions") &&
    query.values[0] === "17" &&
    query.values[1].includes("1885") &&
    query.values[2] === "company-1",
  ));
  assert.ok(queries.some(query =>
    query.sql.includes("FROM public.permissions"),
  ));
  assert.ok(!queries.some(query =>
    /INSERT INTO permissions|UPDATE permissions/i.test(query.sql),
  ));
});

test("actors can grant role permissions within their effective permission ceiling", async () => {
  const { client, queries } = createRoleSyncClient({
    actorRole: "COMPANY_USER",
    effectivePermissions: [{
      permission_code: "sales:view",
      module_name: "sales",
    }, {
      permission_code: "settings-roles-permissions:configure",
      module_name: "settings-roles-permissions",
    }, {
      permission_code: "settings-roles-permissions:delegate",
      module_name: "settings-roles-permissions",
    }],
    catalogEntries: {
      "sales:view": { id: "permission-1", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, () => syncAccessControl(
    "company-1",
    {
      roles: [{
        id: "17",
        name: "Sales Viewer",
        permissions: { sales: { view: true } },
      }],
    },
    { userId: "manager-1", actorRole: "COMPANY_USER" },
  ));

  assert.ok(queries.some(query =>
    query.sql.includes("INSERT INTO role_permissions") &&
    query.values[1].includes("permission-1"),
  ));
  assert.ok(queries.some(query => query.sql === "COMMIT"));
});

test("role synchronization inserts each role's approved permissions in one batch", async () => {
  const { client, queries } = createRoleSyncClient({
    catalogEntries: {
      "sales:view": { id: "permission-1", module_name: "sales" },
      "sales:edit": { id: "permission-2", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, () => syncAccessControl(
    "company-1",
    {
      roles: [{
        id: "17",
        name: "Sales Manager",
        permissions: { sales: { view: true, edit: true } },
      }],
    },
    { userId: "admin-1" },
  ));

  const inserts = queries.filter(query => query.sql.includes("INSERT INTO role_permissions"));
  assert.equal(inserts.length, 1);
  assert.match(inserts[0].sql, /UNNEST\(\$2::BIGINT\[\]\)/);
  assert.deepEqual(inserts[0].values, [
    "17",
    ["permission-1", "permission-2"],
    "company-1",
  ]);
});

test("actors cannot delegate permissions without explicit delegation authority", async () => {
  const { client, queries } = createRoleSyncClient({
    actorRole: "COMPANY_USER",
    effectivePermissions: [{
      permission_code: "sales:view",
      module_name: "sales",
    }, {
      permission_code: "settings-roles-permissions:configure",
      module_name: "settings-roles-permissions",
    }],
    catalogEntries: {
      "sales:view": { id: "permission-1", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "17",
            name: "Sales Viewer",
            permissions: { sales: { view: true } },
          }],
        },
        { userId: "manager-1", actorRole: "COMPANY_USER" },
      ),
      error => error.statusCode === 403,
    );
  });

  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("UPDATE roles")));
  assert.ok(!queries.some(query => query.sql.includes("DELETE FROM role_permissions")));
});

test("actors cannot grant permissions outside their effective permission ceiling", async () => {
  const { client, queries } = createRoleSyncClient({
    actorRole: "COMPANY_USER",
    effectivePermissions: [{
      permission_code: "sales:view",
      module_name: "sales",
    }, {
      permission_code: "settings-roles-permissions:configure",
      module_name: "settings-roles-permissions",
    }, {
      permission_code: "settings-roles-permissions:delegate",
      module_name: "settings-roles-permissions",
    }],
    catalogEntries: {
      "sales:delete": { id: "permission-2", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "17",
            name: "Sales Administrator",
            permissions: { sales: { delete: true } },
          }],
        },
        { userId: "manager-1", actorRole: "COMPANY_USER" },
      ),
      error => error.statusCode === 403,
    );
  });

  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("UPDATE roles")));
  assert.ok(!queries.some(query => query.sql.includes("DELETE FROM role_permissions")));
});

test("direct role synchronization still requires the existing role-management permission", async () => {
  const { client, queries } = createRoleSyncClient({
    actorRole: "COMPANY_USER",
    effectivePermissions: [{
      permission_code: "sales:view",
      module_name: "sales",
    }, {
      permission_code: "settings-roles-permissions:delegate",
      module_name: "settings-roles-permissions",
    }],
    catalogEntries: {
      "sales:view": { id: "permission-1", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "17",
            name: "Sales Viewer",
            permissions: { sales: { view: true } },
          }],
        },
        { userId: "manager-1", actorRole: "COMPANY_USER" },
      ),
      error => error.statusCode === 403,
    );
  });

  assert.ok(!queries.some(query => query.sql.includes("UPDATE roles")));
  assert.ok(!queries.some(query => query.sql.includes("DELETE FROM role_permissions")));
});

test("mixed and combined synchronization fails before any role or user changes", async () => {
  const { client, queries } = createRoleSyncClient({
    actorRole: "COMPANY_USER",
    effectivePermissions: [{
      permission_code: "sales:view",
      module_name: "sales",
    }, {
      permission_code: "settings-roles-permissions:configure",
      module_name: "settings-roles-permissions",
    }, {
      permission_code: "settings-security-user-management:edit",
      module_name: "settings-security-user-management",
    }, {
      permission_code: "settings-roles-permissions:delegate",
      module_name: "settings-roles-permissions",
    }],
    catalogEntries: {
      "sales:view": { id: "permission-1", module_name: "sales" },
      "sales:edit": { id: "permission-2", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          actorId: "system-admin-1",
          roles: [
            {
              id: "17",
              name: "Authorized Role",
              permissions: { sales: { view: true } },
            },
            {
              id: "18",
              name: "Escalated Role",
              permissions: { sales: { edit: true } },
            },
          ],
          users: [{
            username: "new-user",
            fullName: "New User",
            personId: "person-1",
            roleIds: ["17"],
          }],
        },
        { userId: "manager-1", actorRole: "COMPANY_USER" },
      ),
      error => error.statusCode === 403,
    );
  });

  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query =>
    /UPDATE roles|INSERT INTO roles|DELETE FROM role_permissions|INSERT INTO role_permissions|INSERT INTO company_admins|UPDATE company_admins|INSERT INTO user_roles|DELETE FROM user_roles/.test(query.sql),
  ));
});

test("request-body actor identity cannot replace the authenticated principal", async () => {
  const { client, queries } = createRoleSyncClient({
    actorRole: "COMPANY_USER",
    effectivePermissions: [{
      permission_code: "sales:view",
      module_name: "sales",
    }, {
      permission_code: "settings-roles-permissions:configure",
      module_name: "settings-roles-permissions",
    }, {
      permission_code: "settings-roles-permissions:delegate",
      module_name: "settings-roles-permissions",
    }],
    catalogEntries: {
      "sales:delete": { id: "permission-2", module_name: "sales" },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          actorId: "system-admin-1",
          actorRole: "COMPANY_SYSTEM_ADMIN",
          permissions: ["sales:delete"],
          roles: [{
            id: "17",
            name: "Escalated Role",
            permissions: { sales: { delete: true } },
          }],
        },
        { userId: "manager-1", actorRole: "COMPANY_USER" },
      ),
      error => error.statusCode === 403,
    );
  });

  assert.ok(!queries.some(query => query.sql.includes("UPDATE roles")));
});

test("role synchronization removes permissions without changing the catalog", async () => {
  const { client, queries } = createRoleSyncClient();

  await withRoleSyncClient(client, () => syncAccessControl(
    "company-1",
    { roles: [{ id: "17", name: "Person Viewer", permissions: {} }] },
    { userId: "admin-1" },
  ));

  assert.ok(queries.some(query =>
    query.sql.includes("DELETE FROM role_permissions") &&
    query.values[0] === "company-1" &&
    query.values[1] === "17",
  ));
  assert.ok(!queries.some(query =>
    query.sql.includes("permission_code = ANY($1::TEXT[])"),
  ));
});

test("role synchronization rejects a permission missing from the approved catalog", async () => {
  const { client, queries } = createRoleSyncClient();

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "17",
            name: "Unknown Permission Role",
            permissions: { "unlisted-module": { edit: true } },
          }],
        },
        { userId: "admin-1" },
      ),
      error =>
        error.statusCode === 400 &&
        error.message.includes("unlisted-module:edit") &&
        error.message.includes("approved permission catalog"),
    );
  });

  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("INSERT INTO role_permissions")));
  assert.ok(!queries.some(query =>
    /INSERT INTO permissions|UPDATE permissions/i.test(query.sql),
  ));
});

test("role synchronization rejects inconsistent permission catalog metadata", async () => {
  const { client, queries } = createRoleSyncClient({
    catalogEntries: {
      "business-entities-persons:view": {
        id: "permission-1",
        module_name: "business-entities-organizations",
      },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "17",
            name: "Person Viewer",
            permissions: { "business-entities-persons": { view: true } },
          }],
        },
        { userId: "admin-1" },
      ),
      error => error.statusCode === 409 &&
        error.message.includes("inconsistent catalog metadata"),
    );
  });

  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("UPDATE roles")));
  assert.ok(!queries.some(query => query.sql.includes("DELETE FROM role_permissions")));
});

test("attempted shared permission metadata changes are rejected without catalog writes", async () => {
  const approvedCatalogEntry = {
    id: "permission-1",
    module_name: "business-entities-persons",
    permission_name: "View persons",
  };
  const { client, queries } = createRoleSyncClient({
    catalogEntries: {
      "business-entities-persons:view": approvedCatalogEntry,
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "17",
            name: "Person Viewer",
            permissions: {
              "business-entities-persons": {
                permission_name: true,
                view: true,
              },
            },
          }],
        },
        { userId: "admin-1" },
      ),
      error =>
        error.statusCode === 400 &&
        error.message.includes("business-entities-persons:permission_name"),
    );
  });

  assert.equal(approvedCatalogEntry.permission_name, "View persons");
  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("INSERT INTO role_permissions")));
  assert.ok(!queries.some(query =>
    /INSERT INTO permissions|UPDATE permissions/i.test(query.sql),
  ));
});

test("role synchronization cannot update a role owned by another company", async () => {
  const { client, queries } = createRoleSyncClient({
    roleUpdateRowCount: 0,
    catalogEntries: {
      "business-entities-persons:view": {
        id: "permission-1",
        module_name: "business-entities-persons",
      },
    },
  });

  await withRoleSyncClient(client, async () => {
    await assert.rejects(
      syncAccessControl(
        "company-1",
        {
          roles: [{
            id: "99",
            name: "Foreign Role",
            permissions: { "business-entities-persons": { view: true } },
          }],
        },
        { userId: "admin-1" },
      ),
      error => error.statusCode === 404,
    );
  });

  assert.ok(queries.some(query =>
    query.sql.includes("SET role_code = $1") &&
    query.sql.includes("company_id = $5") &&
    query.values[4] === "company-1",
  ));
  assert.ok(!queries.some(query => query.sql.includes("DELETE FROM role_permissions")));
  assert.ok(queries.some(query =>
    query.sql.includes("permission_code = ANY($1::TEXT[])"),
  ));
});

function createAccessReadClient({ actorRole, permissionCodes = [] }) {
  const queries = [];
  const rowsByTable = {
    roles: [{ id: "1", role_name: "General Manager" }],
    permissions: [{ role_id: "1", permission_code: "dashboard:view" }],
    assignments: [{ user_id: "2", role_id: "1" }],
    users: [{ id: "2", username: "ahmed", roleIds: ["1"] }],
    departments: [{ id: "3", name: "Administration", defaultRoleIds: ["1"] }],
  };
  const client = {
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "COMMIT", "ROLLBACK"].includes(sql)) {
        return { rowCount: 0, rows: [] };
      }
      if (
        sql.includes("FROM company_admins") &&
        sql.includes("WHERE company_id = $1 AND id = $2")
      ) {
        return {
          rowCount: 1,
          rows: [{ role: actorRole, account_status: "ACTIVE" }],
        };
      }
      if (sql.includes("FROM user_roles ur") && sql.includes("module_name")) {
        return {
          rowCount: permissionCodes.length,
          rows: permissionCodes.map(permissionCode => ({
            permission_code: permissionCode,
            module_name: permissionCode.slice(0, permissionCode.lastIndexOf(":")),
          })),
        };
      }
      if (sql.includes("FROM roles r")) return { rows: rowsByTable.roles };
      if (sql.includes("FROM role_permissions rp")) return { rows: rowsByTable.permissions };
      if (sql.includes("FROM user_roles ur")) return { rows: rowsByTable.assignments };
      if (sql.includes("FROM company_admins admin")) return { rows: rowsByTable.users };
      if (sql.includes("FROM departments department")) return { rows: rowsByTable.departments };
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      this.released = true;
    },
  };
  return { client, queries, rowsByTable };
}

async function withAccessReadClient(client, operation) {
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  try {
    return await operation();
  } finally {
    pool.connect = originalConnect;
  }
}

test("loads company access-control data using one pooled connection for a system administrator", async () => {
  const { client, queries, rowsByTable } = createAccessReadClient({
    actorRole: "COMPANY_SYSTEM_ADMIN",
  });

  await withAccessReadClient(client, async () => {
    const result = await getAccessControl("company-1", "admin-1");

    assert.deepEqual(result.roles, rowsByTable.roles);
    assert.deepEqual(result.permissions, rowsByTable.permissions);
    assert.deepEqual(result.assignments, rowsByTable.assignments);
    assert.deepEqual(result.users, rowsByTable.users);
    assert.deepEqual(result.departments, rowsByTable.departments);
    assert.ok(queries.some(query => query.sql.startsWith("BEGIN")));
    assert.ok(queries.some(query => query.sql === "COMMIT"));
    assert.equal(client.released, true);
  });
});

test("roles/permissions-only actors receive no users, departments, or assignments", async () => {
  const { client, queries, rowsByTable } = createAccessReadClient({
    actorRole: "COMPANY_USER",
    permissionCodes: ["settings-roles-permissions:view"],
  });

  await withAccessReadClient(client, async () => {
    const result = await getAccessControl("company-1", "user-1");
    assert.deepEqual(result.roles, rowsByTable.roles);
    assert.deepEqual(result.permissions, rowsByTable.permissions);
    assert.deepEqual(result.users, []);
    assert.deepEqual(result.departments, []);
    assert.deepEqual(result.assignments, []);
    assert.ok(!queries.some(query =>
      /SELECT ur\.user_id|FROM company_admins admin|FROM departments department/.test(query.sql),
    ));
  });
});

test("user-management-only actors receive no roles or permission catalog data", async () => {
  const { client, queries, rowsByTable } = createAccessReadClient({
    actorRole: "COMPANY_USER",
    permissionCodes: ["settings-security-user-management:view"],
  });

  await withAccessReadClient(client, async () => {
    const result = await getAccessControl("company-1", "user-1");
    assert.deepEqual(result.roles, []);
    assert.deepEqual(result.permissions, []);
    assert.deepEqual(result.assignments, rowsByTable.assignments);
    assert.deepEqual(result.users, rowsByTable.users);
    assert.deepEqual(result.departments, rowsByTable.departments);
    assert.ok(!queries.some(query =>
      /FROM roles r|FROM role_permissions rp/.test(query.sql),
    ));
  });
});

test("actors with both read permissions receive both independent projections", async () => {
  const { client, rowsByTable } = createAccessReadClient({
    actorRole: "COMPANY_USER",
    permissionCodes: [
      "settings-roles-permissions:view",
      "settings-security-user-management:view",
    ],
  });

  await withAccessReadClient(client, async () => {
    const result = await getAccessControl("company-1", "user-1");
    assert.deepEqual(result.roles, rowsByTable.roles);
    assert.deepEqual(result.permissions, rowsByTable.permissions);
    assert.deepEqual(result.assignments, rowsByTable.assignments);
    assert.deepEqual(result.users, rowsByTable.users);
    assert.deepEqual(result.departments, rowsByTable.departments);
  });
});

test("actors with neither read permission and direct calls without an actor are denied", async () => {
  const { client, queries } = createAccessReadClient({
    actorRole: "COMPANY_USER",
  });

  await withAccessReadClient(client, async () => {
    await assert.rejects(
      getAccessControl("company-1", "user-1"),
      error => error.statusCode === 403,
    );
    assert.ok(queries.some(query => query.sql === "ROLLBACK"));
    assert.ok(!queries.some(query =>
      /FROM roles r|FROM role_permissions rp|FROM departments department/.test(query.sql),
    ));
    await assert.rejects(
      getAccessControl("company-1"),
      error => error.statusCode === 403,
    );
  });
});
