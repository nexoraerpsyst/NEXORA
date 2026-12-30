const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const router = require("../src/modules/business-entity-categories/category.routes");
const {
  createCategory,
  deleteCategory,
  getCategory,
  listCategories,
  setCategoryStatus,
  updateCategory,
} = require("../src/modules/business-entity-categories/category.service");

const CATEGORY_MODULES = {
  PERSON: "business-entities-persons",
  ORGANIZATION: "business-entities-organizations",
};

function findRoute(method, path) {
  const layer = router.stack.find(entry =>
    entry.route &&
    entry.route.path === path &&
    entry.route.methods[method],
  );
  assert.ok(layer, `${method.toUpperCase()} ${path} route exists`);
  return layer.route.stack.map(entry => entry.handle);
}

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function invokeMiddleware(handler, req, res) {
  let nextCalled = false;
  let nextError = null;
  await handler(req, res, error => {
    nextCalled = true;
    nextError = error || null;
  });
  if (nextError) throw nextError;
  return nextCalled;
}

function baseCategory(overrides = {}) {
  return {
    id: "7",
    company_id: "company-1",
    category_code: "BEC-NXR001-00007",
    category_name: "Original",
    entity_type: "PERSON",
    parent_category_id: null,
    description: "Existing category",
    status: "ACTIVE",
    created_at: "2025-01-01T00:00:00.000Z",
    updated_at: "2025-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function createCategoryClient({
  actorRole = "COMPANY_USER",
  permissionCodes = [],
  category = baseCategory(),
  missingCategory = false,
  categoryExists = true,
  auditFails = false,
  companyCode = "NXR001",
} = {}) {
  const queries = [];
  const audits = [];
  const state = { category: { ...category } };
  const client = {
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim())) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("FROM company_admins") && sql.includes("account_status")) {
        assert.deepEqual(values, ["company-1", "user-1"]);
        return {
          rowCount: 1,
          rows: [{ role: actorRole, account_status: "ACTIVE" }],
        };
      }
      if (sql.includes("FROM user_roles ur") && sql.includes("module_name")) {
        const rows = permissionCodes.map(permissionCode => {
          const moduleName = permissionCode.slice(0, permissionCode.lastIndexOf(":"));
          return { permission_code: permissionCode, module_name: moduleName };
        });
        return { rowCount: rows.length, rows };
      }
      if (sql.includes("SELECT * FROM business_entity_categories")) {
        if (sql.includes("WHERE id = $1 AND company_id = $2")) {
          assert.deepEqual(values, ["7", "company-1"]);
        } else {
          assert.deepEqual(values, ["company-1", "7"]);
        }
        return missingCategory
          ? { rowCount: 0, rows: [] }
          : { rowCount: 1, rows: [{ ...state.category }] };
      }
      if (sql.includes("SELECT category.id")) {
        return {
          rowCount: 1,
          rows: [{
            ...state.category,
            parent_category_name: null,
          }],
        };
      }
      if (sql.includes("UPDATE business_entity_categories")) {
        if (sql.includes("SET category_name")) {
          state.category = {
            ...state.category,
            category_name: values[0],
            entity_type: values[1],
            parent_category_id: values[2],
            description: values[3],
            status: values[4],
          };
        } else {
          state.category.status = values[0];
        }
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("INSERT INTO settings_audit_logs")) {
        audits.push(values);
        if (auditFails) throw new Error("audit unavailable");
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SELECT 1 FROM business_entity_category_assignments")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("SELECT 1 FROM business_entity_categories")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("DELETE FROM business_entity_categories")) {
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SELECT company_code FROM companies")) {
        return { rowCount: 1, rows: [{ company_code: companyCode }] };
      }
      if (sql.includes("SELECT id FROM business_entity_categories")) {
        return categoryExists
          ? { rowCount: 1, rows: [{ id: "existing" }] }
          : { rowCount: 0, rows: [] };
      }
      if (sql.includes("regexp_match(category_code")) {
        return { rowCount: 1, rows: [{ highest_number: "7" }] };
      }
      if (sql.includes("UPDATE business_entity_category_sequences")) {
        return { rowCount: 1, rows: [{ last_number: 8 }] };
      }
      if (sql.includes("INSERT INTO business_entity_categories")) {
        return {
          rowCount: 1,
          rows: [baseCategory({
            id: "8",
            category_code: values[1],
            category_name: values[2],
            entity_type: values[3],
            parent_category_id: values[4],
            description: values[5],
            status: values[6],
          })],
        };
      }
      if (sql.includes("INSERT INTO business_entity_category_sequences")) {
        return { rowCount: 1, rows: [] };
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      this.released = true;
    },
  };
  return { client, queries, audits, state };
}

async function withClient(client, operation) {
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  try {
    return await operation();
  } finally {
    pool.connect = originalConnect;
  }
}

function auditContext(overrides = {}) {
  return { userId: "user-1", ipAddress: "127.0.0.1", ...overrides };
}

function updateInput(overrides = {}) {
  return {
    categoryName: "Updated",
    entityType: "PERSON",
    parentCategoryId: null,
    description: "Updated description",
    status: "ACTIVE",
    ...overrides,
  };
}

test("unauthenticated business-entity-category writes stop at authentication", async () => {
  const handlers = findRoute(
    "post",
    "/api/company/business-entity-categories",
  );
  const response = createResponse();
  const nextCalled = await invokeMiddleware(
    handlers[0],
    { headers: {}, get: () => undefined },
    response,
  );
  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 401);
});

test("category update routes defer write authorization to the transactional service", () => {
  for (const [method, path] of [
    ["post", "/api/company/business-entity-categories"],
    ["put", "/api/company/business-entity-categories/:id"],
    ["patch", "/api/company/business-entity-categories/:id/status"],
    ["delete", "/api/company/business-entity-categories/:id"],
  ]) {
    assert.equal(findRoute(method, path).length, 2);
  }
});

test("category detail read authorizes the locked current type inside the service transaction", async () => {
  const { client, queries } = createCategoryClient({
    category: baseCategory({ entity_type: "ORGANIZATION" }),
    permissionCodes: ["business-entities-organizations:view"],
  });
  await withClient(client, async () => {
    const category = await getCategory(
      "company-1",
      "7",
      auditContext(),
    );
    assert.equal(category.entityType, "ORGANIZATION");
  });

  const lockIndex = queries.findIndex(query =>
    query.sql.includes("SELECT category.id") &&
    query.sql.includes("FOR SHARE OF category"),
  );
  const actorIndex = queries.findIndex(query =>
    query.sql.includes("FROM company_admins") &&
    query.sql.includes("account_status"),
  );
  const permissionIndex = queries.findIndex(query =>
    query.sql.includes("FROM user_roles ur") &&
    query.sql.includes("module_name"),
  );
  assert.ok(lockIndex >= 0 && lockIndex < actorIndex);
  assert.ok(actorIndex < permissionIndex);
  assert.ok(queries.some(query => query.sql === "COMMIT"));
  assert.equal(client.released, true);
});

test("direct category detail service calls reject actors without current-type view permission", async () => {
  const { client, queries } = createCategoryClient({
    permissionCodes: ["business-entities-organizations:view"],
  });
  await withClient(client, async () => {
    await assert.rejects(
      getCategory("company-1", "7", auditContext()),
      error => error.statusCode === 403,
    );
  });

  assert.ok(queries.some(query =>
    query.sql.includes("FOR SHARE OF category"),
  ));
  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql === "COMMIT"));
});

test("PERSON-only actors can update PERSON categories in the same transaction", async () => {
  const { client, queries, audits } = createCategoryClient({
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(client, async () => {
    const updated = await updateCategory(
      "company-1",
      "7",
      updateInput(),
      auditContext(),
    );
    assert.equal(updated.entityType, "PERSON");
    assert.equal(updated.categoryName, "Updated");
  });

  const lockIndex = queries.findIndex(query =>
    query.sql.includes("SELECT * FROM business_entity_categories") &&
    query.sql.includes("FOR UPDATE"),
  );
  const actorIndex = queries.findIndex(query =>
    query.sql.includes("FROM company_admins") && query.sql.includes("account_status"),
  );
  const mutationIndex = queries.findIndex(query =>
    query.sql.includes("SET category_name"),
  );
  assert.ok(lockIndex >= 0 && lockIndex < actorIndex && actorIndex < mutationIndex);
  assert.equal(audits[0][2], "BUSINESS_ENTITY_CATEGORIES");
  assert.equal(audits[0][3], "UPDATED");
  assert.equal(audits[0][4], "7");
});

test("ORGANIZATION-only actors can update ORGANIZATION categories", async () => {
  const { client, state } = createCategoryClient({
    category: baseCategory({ entity_type: "ORGANIZATION" }),
    permissionCodes: ["business-entities-organizations:edit"],
  });
  await withClient(client, async () => {
    const updated = await updateCategory(
      "company-1",
      "7",
      updateInput({ entityType: "ORGANIZATION" }),
      auditContext(),
    );
    assert.equal(updated.entityType, "ORGANIZATION");
  });
  assert.equal(state.category.entity_type, "ORGANIZATION");
});

test("PERSON-only actors cannot update an ORGANIZATION category", async () => {
  const { client, queries } = createCategoryClient({
    category: baseCategory({ entity_type: "ORGANIZATION" }),
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(client, async () => {
    await assert.rejects(
      updateCategory(
        "company-1",
        "7",
        updateInput({ entityType: "ORGANIZATION" }),
        auditContext(),
      ),
      error => error.statusCode === 403,
    );
  });
  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("SET category_name")));
});

test("ORGANIZATION-only actors cannot update a PERSON category", async () => {
  const { client, queries } = createCategoryClient({
    permissionCodes: ["business-entities-organizations:edit"],
  });
  await withClient(client, async () => {
    await assert.rejects(
      updateCategory(
        "company-1",
        "7",
        updateInput(),
        auditContext(),
      ),
      error => error.statusCode === 403,
    );
  });
  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql.includes("SET category_name")));
});

test("entity-type transitions require permission for both stored and requested types", async () => {
  const { client, queries } = createCategoryClient({
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(client, async () => {
    await assert.rejects(
      updateCategory(
        "company-1",
        "7",
        updateInput({ entityType: "ORGANIZATION" }),
        auditContext(),
      ),
      error => error.statusCode === 403,
    );
  });
  assert.ok(!queries.some(query => query.sql.includes("SET category_name")));
});

test("locked reread rejects a stale authorization after the stored type changes", async () => {
  const { client, queries } = createCategoryClient({
    category: baseCategory({ entity_type: "ORGANIZATION" }),
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(client, async () => {
    await assert.rejects(
      updateCategory(
        "company-1",
        "7",
        updateInput({ entityType: "PERSON" }),
        auditContext(),
      ),
      error => error.statusCode === 403,
    );
  });
  assert.ok(queries.some(query =>
    query.sql.includes("FOR UPDATE") &&
    query.sql.includes("business_entity_categories"),
  ));
  assert.ok(!queries.some(query => query.sql.includes("SET category_name")));
});

test("cross-company category IDs remain concealed and request company IDs are ignored", async () => {
  const { client: missingClient, queries: missingQueries } = createCategoryClient({
    missingCategory: true,
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(missingClient, async () => {
    await assert.rejects(
      updateCategory(
        "company-1",
        "7",
        updateInput({ company_id: "company-2" }),
        auditContext(),
      ),
      error => error.statusCode === 404,
    );
  });
  assert.deepEqual(
    missingQueries.find(query =>
      query.sql.includes("SELECT * FROM business_entity_categories"),
    ).values,
    ["7", "company-1"],
  );
  assert.ok(!missingQueries.some(query => query.sql.includes("FROM user_roles ur")));

  const { client, state } = createCategoryClient({
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(client, () => updateCategory(
    "company-1",
    "7",
    updateInput({ company_id: "company-2" }),
    auditContext(),
  ));
  assert.equal(state.category.company_id, "company-1");
});

test("direct service invocation cannot bypass update authorization", async () => {
  const { client, queries } = createCategoryClient({
    permissionCodes: ["business-entities-persons:view"],
  });
  await withClient(client, async () => {
    await assert.rejects(
      updateCategory("company-1", "7", updateInput(), auditContext()),
      error => error.statusCode === 403,
    );
  });
  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
});

test("direct create, status, and delete calls enforce their own action permissions", async () => {
  const createFixture = createCategoryClient({
    permissionCodes: ["business-entities-persons:view"],
  });
  await withClient(createFixture.client, async () => {
    await assert.rejects(
      createCategory(
        "company-1",
        {
          categoryName: "Unauthorized",
          entityType: "PERSON",
          parentCategoryId: null,
          description: "",
          status: "ACTIVE",
        },
        auditContext(),
      ),
      error => error.statusCode === 403,
    );
  });
  assert.ok(createFixture.queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!createFixture.queries.some(query =>
    query.sql.includes("INSERT INTO business_entity_categories"),
  ));

  const statusFixture = createCategoryClient({
    permissionCodes: ["business-entities-persons:view"],
  });
  await withClient(statusFixture.client, async () => {
    await assert.rejects(
      setCategoryStatus("company-1", "7", "INACTIVE", auditContext()),
      error => error.statusCode === 403,
    );
  });
  assert.ok(!statusFixture.queries.some(query => query.sql.includes("SET status = $1")));

  const deleteFixture = createCategoryClient({
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(deleteFixture.client, async () => {
    await assert.rejects(
      deleteCategory("company-1", "7", auditContext()),
      error => error.statusCode === 403,
    );
  });
  assert.ok(!deleteFixture.queries.some(query =>
    query.sql.includes("DELETE FROM business_entity_categories"),
  ));
});

test("update authorization remains transaction-bound and locks the stored type before checking", async () => {
  const { client, queries } = createCategoryClient({
    permissionCodes: ["business-entities-persons:edit"],
  });
  await withClient(client, () => updateCategory(
    "company-1",
    "7",
    updateInput({ entityType: "PERSON" }),
    auditContext(),
  ));

  const beginIndex = queries.findIndex(query => query.sql === "BEGIN");
  const lockIndex = queries.findIndex(query =>
    query.sql.includes("FOR UPDATE") &&
    query.sql.includes("business_entity_categories"),
  );
  const effectivePermissionsIndex = queries.findIndex(query =>
    query.sql.includes("FROM user_roles ur") && query.sql.includes("module_name"),
  );
  const updateIndex = queries.findIndex(query => query.sql.includes("SET category_name"));
  const commitIndex = queries.findIndex(query => query.sql === "COMMIT");
  assert.ok(beginIndex < lockIndex);
  assert.ok(lockIndex < effectivePermissionsIndex);
  assert.ok(effectivePermissionsIndex < updateIndex && updateIndex < commitIndex);
});

test("category create, status, and delete mutations use the shared audit mechanism", async () => {
  const createFixture = createCategoryClient({
    actorRole: "COMPANY_SYSTEM_ADMIN",
  });
  await withClient(createFixture.client, async () => {
    await createCategory(
      "company-1",
      {
        categoryName: "New Person Type",
        entityType: "PERSON",
        parentCategoryId: null,
        description: "",
        status: "ACTIVE",
      },
      auditContext(),
    );
  });
  assert.equal(createFixture.audits[0][3], "CREATED");
  assert.equal(createFixture.audits[0][4], "8");
  assert.equal(createFixture.audits[0][5], null);
  assert.equal(createFixture.audits[0][6].categoryName, "New Person Type");
  assert.equal(createFixture.audits[0][0], "company-1");
  assert.equal(createFixture.audits[0][1], "user-1");
  assert.equal(createFixture.audits[0][7], "127.0.0.1");

  const statusFixture = createCategoryClient({
    actorRole: "COMPANY_SYSTEM_ADMIN",
  });
  await withClient(statusFixture.client, () => setCategoryStatus(
    "company-1",
    "7",
    "INACTIVE",
    auditContext(),
  ));
  assert.equal(statusFixture.audits[0][3], "STATUS_CHANGED");
  assert.equal(statusFixture.audits[0][5].status, "ACTIVE");
  assert.equal(statusFixture.audits[0][6].status, "INACTIVE");

  const deleteFixture = createCategoryClient({
    actorRole: "COMPANY_SYSTEM_ADMIN",
  });
  await withClient(deleteFixture.client, () => deleteCategory(
    "company-1",
    "7",
    auditContext(),
  ));
  assert.equal(deleteFixture.audits[0][3], "DELETED");
  assert.equal(deleteFixture.audits[0][5].categoryName, "Original");
  assert.equal(deleteFixture.audits[0][6], null);
});

test("category audit failure rolls back the underlying mutation", async () => {
  const { client, queries } = createCategoryClient({
    actorRole: "COMPANY_SYSTEM_ADMIN",
    auditFails: true,
  });
  await withClient(client, async () => {
    await assert.rejects(
      setCategoryStatus("company-1", "7", "INACTIVE", auditContext()),
      /audit unavailable/,
    );
  });
  assert.ok(queries.some(query => query.sql.includes("SET status = $1")));
  assert.ok(queries.some(query => query.sql === "ROLLBACK"));
  assert.ok(!queries.some(query => query.sql === "COMMIT"));
});

test("category reads and seeding remain limited to the caller's view permission", async () => {
  const { client, queries } = createCategoryClient({
    permissionCodes: ["business-entities-persons:view"],
  });
  await withClient(client, async () => {
    await listCategories("company-1", auditContext());
  });
  const listQuery = queries.find(query => query.sql.includes("SELECT category.id"));
  assert.deepEqual(listQuery.values, ["company-1", ["PERSON"]]);
  assert.ok(!queries.some(query =>
    query.sql.includes("INSERT INTO business_entity_categories") &&
    query.values[3] === "ORGANIZATION",
  ));
});

test("runtime default-category seeding is audited and limited to visible entity types", async () => {
  const { client, queries, audits } = createCategoryClient({
    categoryExists: false,
    permissionCodes: ["business-entities-persons:view"],
  });
  await withClient(client, () => listCategories("company-1", auditContext()));

  const seedInserts = queries.filter(query =>
    query.sql.includes("INSERT INTO business_entity_categories"),
  );
  assert.ok(seedInserts.length > 0);
  assert.ok(seedInserts.every(query => query.values[3] === "PERSON"));
  assert.equal(audits.length, seedInserts.length);
  assert.ok(audits.every(values =>
    values[2] === "BUSINESS_ENTITY_CATEGORIES" &&
    values[3] === "SEEDED" &&
    values[1] === "user-1",
  ));
});
