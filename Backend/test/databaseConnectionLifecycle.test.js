const test = require("node:test");
const assert = require("node:assert/strict");
process.env.NODE_ENV = "production";
process.env.NEXORA_DATABASE_TARGET = "production";
process.env.DATABASE_URL =
  "postgresql://test:test@production.example/main";
process.env.NEXORA_EXPECTED_PRODUCTION_HOST = "production.example";
process.env.NEXORA_EXPECTED_PRODUCTION_DATABASE = "main";
process.env.NEXORA_DATABASE_VERIFICATION = "1";
process.env.NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE = "test_runtime";
const pool = require("../src/config/database");
const categoryService = require("../src/modules/business-entity-categories/category.service");
const { listPersons } = require("../src/modules/business-entities/entity.service");

function makeCategoryClient(failListing = false) {
  const queries = [];
  let releases = 0;
  return {
    queries,
    get releases() {
      return releases;
    },
    async query(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      queries.push(normalized);
      if (normalized === "BEGIN" || normalized === "COMMIT" || normalized === "ROLLBACK") {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith("SELECT role, account_status FROM company_admins")) {
        return {
          rowCount: 1,
          rows: [{ role: "COMPANY_SYSTEM_ADMIN", account_status: "ACTIVE" }],
        };
      }
      if (normalized.startsWith("SELECT company_code FROM companies")) {
        return { rowCount: 1, rows: [{ company_code: "TEST" }] };
      }
      if (normalized.startsWith("SELECT id FROM business_entity_categories")) {
        return { rowCount: 1, rows: [{ id: "category-1" }] };
      }
      if (normalized.startsWith("SELECT category.id")) {
        if (failListing) throw new Error("simulated list failure");
        return { rowCount: 0, rows: [] };
      }
      assert.fail(`Unexpected query: ${normalized}`);
    },
    release() {
      releases += 1;
    },
  };
}

test("category transaction commits and releases its client after success", async () => {
  const originalConnect = pool.connect;
  const client = makeCategoryClient();
  pool.connect = async () => client;

  try {
    const categories = await categoryService.listCategories("company-1", {
      userId: "admin-1",
    });
    assert.deepEqual(categories, []);
    assert.ok(client.queries.includes("COMMIT"));
    assert.equal(client.releases, 1);
  } finally {
    pool.connect = originalConnect;
  }
});

test("category transaction rolls back and releases its client after failure", async () => {
  const originalConnect = pool.connect;
  const client = makeCategoryClient(true);
  pool.connect = async () => client;

  try {
    await assert.rejects(
      categoryService.listCategories("company-1", { userId: "admin-1" }),
      /simulated list failure/,
    );
    assert.ok(client.queries.includes("ROLLBACK"));
    assert.equal(client.releases, 1);
  } finally {
    pool.connect = originalConnect;
  }
});

test("concurrent person reads recover after a connection failure and stay tenant-scoped", async () => {
  const originalQuery = pool.query;
  const calls = [];
  let failNext = true;
  pool.query = async (sql, values) => {
    if (failNext) {
      failNext = false;
      throw new Error("Connection terminated due to connection timeout");
    }
    calls.push({ sql, values });
    await new Promise(resolve => setImmediate(resolve));
    if (/SELECT COUNT\(\*\)/i.test(sql)) {
      return { rowCount: 1, rows: [{ total: 0 }] };
    }
    return { rowCount: 0, rows: [] };
  };

  try {
    await assert.rejects(listPersons("company-before-recovery"), /connection timeout/);
    const results = await Promise.all([
      listPersons("company-a"),
      listPersons("company-b"),
    ]);

    assert.deepEqual(results.map(result => result.pagination.total), [0, 0]);
    assert.equal(calls.length, 4);
    for (const call of calls) {
      assert.match(call.sql, /person\.company_id = \$1/);
      assert.ok(["company-a", "company-b"].includes(call.values[0]));
    }
  } finally {
    pool.query = originalQuery;
  }
});
