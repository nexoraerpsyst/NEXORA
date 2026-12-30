const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const {
  deleteTradeElementCategory,
  getTradeElement,
  listTradeElementCategories,
  setTradeElementCategoryStatus,
  updateTradeElementCategory,
} = require("../src/modules/trade-elements/tradeElement.service");

test("company category reads retain eligible global and same-company categories", async () => {
  const originalQuery = pool.query;
  const queries = [];
  pool.query = async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes("trade_element_categories")) {
      return {
        rowCount: 2,
        rows: [
          {
            id: "1",
            company_id: null,
            category_code: "GLOBAL-ITEM",
            category_name: "Global Item",
            element_type: "item",
            description: "",
            status: "active",
          },
          {
            id: "2",
            company_id: "company-1",
            category_code: "LOCAL-ITEM",
            category_name: "Local Item",
            element_type: "item",
            description: "",
            status: "active",
          },
        ],
      };
    }
    return { rowCount: 0, rows: [] };
  };

  try {
    const result = await listTradeElementCategories("company-1", "item");

    assert.deepEqual(
      result.categories.map(category => category.companyId),
      [null, "company-1"],
    );
    assert.match(queries[0].sql, /company_id IS NULL OR company_id = \$2/);
    assert.deepEqual(queries[0].values, ["item", "company-1"]);
  } finally {
    pool.query = originalQuery;
  }
});

test("trade-element joins do not expose another company's private category", async () => {
  const executor = {
    async query(sql, values) {
      assert.match(sql, /category\.company_id IS NULL OR category\.company_id = element\.company_id/);
      assert.deepEqual(values, ["company-1", "7"]);
      return {
        rowCount: 1,
        rows: [{
          id: "7",
          company_id: "company-1",
          element_code: "ITEM-1",
          element_type: "item",
          element_name: "Item",
          category_id: null,
          category_name: null,
          purchase_price: "1",
          selling_price: "2",
          tax_amount: "0",
          net_selling_price: "2",
          status: "active",
        }],
      };
    },
  };

  const result = await getTradeElement("company-1", "7", executor);
  assert.equal(result.categoryName, "");
});

test("global and other-company categories cannot be updated or deactivated", async () => {
  const originalQuery = pool.query;
  const queries = [];
  pool.query = async (sql, values) => {
    queries.push({ sql, values });
    return { rowCount: 0, rows: [] };
  };

  try {
    await assert.rejects(
      updateTradeElementCategory(
        "company-1",
        "7",
        { categoryName: "Changed", companyId: "company-2" },
      ),
      error => error.statusCode === 404,
    );
    await assert.rejects(
      setTradeElementCategoryStatus("company-1", "7", "INACTIVE"),
      error => error.statusCode === 404,
    );

    assert.match(queries[0].sql, /WHERE id = \$2 AND company_id = \$3/);
    assert.deepEqual(queries[0].values, ["Changed", "7", "company-1"]);
    assert.match(queries[1].sql, /WHERE id = \$2 AND company_id = \$3/);
    assert.deepEqual(queries[1].values, ["inactive", "7", "company-1"]);
    assert.ok(queries.every(query => !/company_id IS NULL/.test(query.sql)));
  } finally {
    pool.query = originalQuery;
  }
});

test("company-owned category can be updated by its tenant", async () => {
  const originalQuery = pool.query;
  pool.query = async (sql, values) => {
    assert.match(sql, /WHERE id = \$2 AND company_id = \$3/);
    assert.deepEqual(values, ["Updated", "7", "company-1"]);
    return {
      rowCount: 1,
      rows: [{
        id: "7",
        company_id: "company-1",
        category_code: "CAT-1",
        category_name: "Updated",
        element_type: "item",
        description: "",
        status: "active",
      }],
    };
  };

  try {
    const category = await updateTradeElementCategory(
      "company-1",
      "7",
      { categoryName: "Updated" },
    );
    assert.equal(category.name, "Updated");
    assert.equal(category.companyId, "company-1");
  } finally {
    pool.query = originalQuery;
  }
});

test("global categories cannot be deleted and do not trigger cross-company usage checks", async () => {
  const originalConnect = pool.connect;
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql === "BEGIN" || sql === "ROLLBACK") {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("FROM public.trade_element_categories")) {
        assert.match(sql, /WHERE id = \$1 AND company_id = \$2/);
        assert.deepEqual(values, ["7", "company-1"]);
        return { rowCount: 0, rows: [] };
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      this.released = true;
    },
  };
  pool.connect = async () => client;

  try {
    await assert.rejects(
      deleteTradeElementCategory("company-1", "7"),
      error => error.statusCode === 404,
    );
    assert.ok(queries.some(query => query.sql === "ROLLBACK"));
    assert.ok(!queries.some(query => query.sql.includes("DELETE FROM")));
    assert.ok(!queries.some(query => query.sql.includes("FROM public.trade_elements")));
    assert.equal(client.released, true);
  } finally {
    pool.connect = originalConnect;
  }
});

test("category deletion checks only element usage owned by the authenticated company", async () => {
  const originalConnect = pool.connect;
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql === "BEGIN" || sql === "COMMIT") {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("DELETE FROM public.trade_element_categories")) {
        assert.match(sql, /WHERE id = \$1 AND company_id = \$2/);
        assert.deepEqual(values, ["7", "company-1"]);
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("FROM public.trade_element_categories")) {
        assert.match(sql, /WHERE id = \$1 AND company_id = \$2/);
        assert.deepEqual(values, ["7", "company-1"]);
        return { rowCount: 1, rows: [{ id: "7" }] };
      }
      if (sql.includes("SELECT EXISTS")) {
        assert.match(sql, /category_id = \$1 AND company_id = \$2/);
        assert.deepEqual(values, ["7", "company-1"]);
        return { rowCount: 1, rows: [{ has_elements: false }] };
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      this.released = true;
    },
  };
  pool.connect = async () => client;

  try {
    const result = await deleteTradeElementCategory("company-1", "7");
    assert.deepEqual(result, { deleted: true });
    assert.equal(client.released, true);
    assert.ok(queries.some(query => query.sql === "COMMIT"));
  } finally {
    pool.connect = originalConnect;
  }
});
