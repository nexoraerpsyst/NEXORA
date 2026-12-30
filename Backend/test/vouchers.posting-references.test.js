const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePostingReferences } = require("../src/modules/vouchers/voucher.posting-references");

const voucher = {
  id: "7",
  company_id: "1",
  voucher_type: "ITEM_CONSUMPTION",
  store_id: "4",
  from_store_id: null,
  to_store_id: null,
  business_entity_id: null,
};

const line = {
  id: "8",
  company_id: "1",
  trade_element_id: "2",
  uom_id: "3",
  tax_id: "5",
  store_id: "4",
  adjustment_direction: null,
  quantity: "2",
};

function createClient(overrides = {}) {
  const records = {
    lines: [line],
    elements: [{
      id: "2",
      company_id: "1",
      element_type: "item",
      track_inventory: true,
      status: "active",
    }],
    uoms: [{ id: "3", company_id: "1", status: "ACTIVE" }],
    taxes: [{ id: "5", company_id: null, status: "active" }],
    stores: [{ id: "4", company_id: "1", status: "ACTIVE" }],
    persons: [],
    organizations: [],
    ...overrides,
  };
  return {
    async query(sql) {
      if (sql.includes("FROM public.business_voucher_lines")) return result(records.lines);
      if (sql.includes("FROM public.trade_elements")) return result(records.elements);
      if (sql.includes("FROM public.units_of_measure")) return result(records.uoms);
      if (sql.includes("FROM public.tax_rates")) return result(records.taxes);
      if (sql.includes("FROM public.stores")) return result(records.stores);
      if (sql.includes("FROM public.persons")) return result(records.persons);
      if (sql.includes("FROM public.organizations")) return result(records.organizations);
      if (sql.includes("FROM public.business_voucher_metadata")) return result([]);
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

function result(rows) {
  return { rows, rowCount: rows.length };
}

test("rejects missing voucher lines and cross-company trade elements", async () => {
  await assert.rejects(
    validatePostingReferences(createClient({ lines: [] }), "1", voucher),
    /without lines cannot be posted/,
  );
  await assert.rejects(
    validatePostingReferences(
      createClient({
        elements: [{
          id: "2",
          company_id: "9",
          element_type: "item",
          track_inventory: true,
          status: "active",
        }],
      }),
      "1",
      voucher,
    ),
    /trade element/,
  );
});

test("rejects cross-company stores and missing UOM or tax references", async () => {
  await assert.rejects(
    validatePostingReferences(
      createClient({ stores: [{ id: "4", company_id: "9", status: "ACTIVE" }] }),
      "1",
      voucher,
    ),
    /store/,
  );
  await assert.rejects(
    validatePostingReferences(createClient({ uoms: [] }), "1", voucher),
    /UOM/,
  );
  await assert.rejects(
    validatePostingReferences(createClient({ taxes: [] }), "1", voucher),
    /tax rate/,
  );
});

test("accepts global taxes and rejects a cross-company business entity", async () => {
  const valid = createClient();
  const lines = await validatePostingReferences(valid, "1", voucher);
  assert.equal(lines.lines[0].element_type, "item");

  await assert.rejects(
    validatePostingReferences(
      createClient({ persons: [{ id: "11", company_id: "9" }] }),
      "1",
      { ...voucher, business_entity_id: "11" },
    ),
    /Business entity/,
  );
});
