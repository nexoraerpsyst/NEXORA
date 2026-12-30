const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const {
  saveOpeningBalance,
  deleteOpeningBalance,
} = require("../src/modules/trade-elements/tradeElement.service");

function openingBalanceRow(id, tradeElementId, storeId) {
  return {
    id,
    company_id: "1",
    trade_element_id: tradeElementId,
    element_type: "item",
    element_code: "ITEM-C001-00001",
    element_name: "Test Item",
    store_id: storeId,
    store_name: "Main Store",
    opening_quantity: "5.00",
    unit_cost: "2.00",
    created_at: new Date("2026-01-01T00:00:00Z"),
  };
}

function stubPool(queryHandler) {
  const originalConnect = pool.connect;
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      return queryHandler(sql, values);
    },
    release() {},
  };
  pool.connect = async () => client;
  return {
    calls,
    restore() {
      pool.connect = originalConnect;
    },
  };
}

function empty(rows = []) {
  return { rows, rowCount: rows.length };
}

test("serializes opening-balance creation with the stock-dimension advisory lock", async () => {
  const stub = stubPool((sql) => {
    if (sql.includes("SELECT element_type, track_inventory")) {
      return empty([{ element_type: "item", track_inventory: true }]);
    }
    if (sql.includes("FROM public.stores")) return empty([{ id: "4" }]);
    if (sql.includes("FROM public.companies")) return empty([{ company_code: "C001" }]);
    if (sql.includes("FROM public.trade_element_opening_balances") &&
        sql.includes("SELECT trade_element_id, store_id")) return empty();
    if (sql.includes("pg_advisory_xact_lock")) return empty();
    if (sql.includes("INSERT INTO public.trade_element_opening_balances")) {
      return empty([{ id: "21" }]);
    }
    if (sql.includes("SELECT balance.id")) return empty([openingBalanceRow("21", "2", "4")]);
    return empty();
  });

  try {
    const saved = await saveOpeningBalance("1", "6", {
      tradeElementId: "2",
      storeId: "4",
      openingQuantity: "5",
      unitCost: "2",
    });
    const lockIndex = stub.calls.findIndex((call) => call.sql.includes("pg_advisory_xact_lock"));
    const insertIndex = stub.calls.findIndex((call) => call.sql.includes("INSERT INTO public.trade_element_opening_balances"));
    assert.equal(saved.id, "21");
    assert.ok(lockIndex >= 0 && lockIndex < insertIndex);
    assert.deepEqual(stub.calls[lockIndex].values, ["1:2:4"]);
  } finally {
    stub.restore();
  }
});

test("locks both old and new stock dimensions before changing an opening balance", async () => {
  let previousRead = 0;
  const stub = stubPool((sql) => {
    if (sql.includes("SELECT element_type, track_inventory")) {
      return empty([{ element_type: "item", track_inventory: true }]);
    }
    if (sql.includes("FROM public.stores")) return empty([{ id: "4" }]);
    if (sql.includes("FROM public.companies")) return empty([{ company_code: "C001" }]);
    if (sql.includes("SELECT trade_element_id, store_id") &&
        sql.includes("FROM public.trade_element_opening_balances")) {
      previousRead += 1;
      return empty([{ trade_element_id: "1", store_id: "3" }]);
    }
    if (sql.includes("pg_advisory_xact_lock")) return empty();
    if (sql.includes("FOR UPDATE") &&
        sql.includes("FROM public.trade_element_opening_balances")) {
      return empty([{ trade_element_id: "1", store_id: "3" }]);
    }
    if (sql.includes("UPDATE public.trade_element_opening_balances")) {
      return empty([{ id: "21" }]);
    }
    if (sql.includes("SELECT balance.id")) return empty([openingBalanceRow("21", "2", "4")]);
    return empty();
  });

  try {
    await saveOpeningBalance("1", "6", {
      tradeElementId: "2",
      storeId: "4",
      openingQuantity: "5",
      unitCost: "2",
    }, "21");
    const locks = stub.calls.filter((call) => call.sql.includes("pg_advisory_xact_lock"));
    assert.equal(previousRead, 2);
    assert.deepEqual(locks.map((call) => call.values[0]), ["1:1:3", "1:2:4"]);
  } finally {
    stub.restore();
  }
});

test("serializes opening-balance deletion with its stock-dimension lock", async () => {
  const stub = stubPool((sql) => {
    if (sql.includes("FROM public.trade_element_opening_balances balance") &&
        sql.includes("JOIN public.trade_elements")) {
      return empty([{ trade_element_id: "2", store_id: "4" }]);
    }
    if (sql.includes("pg_advisory_xact_lock")) return empty();
    if (sql.includes("FOR UPDATE")) {
      return empty([{ trade_element_id: "2", store_id: "4" }]);
    }
    return empty();
  });

  try {
    await deleteOpeningBalance("1", "21");
    const lockIndex = stub.calls.findIndex((call) => call.sql.includes("pg_advisory_xact_lock"));
    const deleteIndex = stub.calls.findIndex((call) => call.sql.includes("DELETE FROM public.trade_element_opening_balances"));
    assert.ok(lockIndex >= 0 && lockIndex < deleteIndex);
    assert.deepEqual(stub.calls[lockIndex].values, ["1:2:4"]);
  } finally {
    stub.restore();
  }
});
