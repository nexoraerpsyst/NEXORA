const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateRelatedVoucher,
  purchaseOrderReceiptStatus,
} = require("../src/modules/vouchers/voucher.linked");

const BASE_PARENT = {
  id: "10",
  company_id: "1",
  voucher_type: "PURCHASE_ORDER",
  voucher_number: "PO-1",
  status: "posted",
  business_entity_id: null,
  store_id: "4",
};

function createClient({
  parent = BASE_PARENT,
  parentLines = [{ trade_element_id: "2", uom_id: "3", quantity: "100.000" }],
  postedLines = [],
} = {}) {
  return {
    async query(sql) {
      if (sql.includes("SELECT id, company_id, voucher_type, voucher_number")) {
        return { rows: parent ? [parent] : [], rowCount: parent ? 1 : 0 };
      }
      if (sql.includes("SELECT trade_element_id, uom_id, quantity")) {
        return { rows: parentLines, rowCount: parentLines.length };
      }
      if (sql.includes("SUM(line.quantity)::text")) {
        return { rows: postedLines, rowCount: postedLines.length };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

function goodsReceipt(quantity, acceptedQuantity, damagedQuantity) {
  return {
    voucher_type: "GOODS_RECEIVING",
    related_voucher_id: "10",
    store_id: "4",
    business_entity_id: null,
    id: "21",
    lines: [{
      trade_element_id: "2",
      uom_id: "3",
      quantity,
      accepted_quantity: acceptedQuantity,
      damaged_quantity: damagedQuantity,
    }],
  };
}

test("partial and damaged receipts consume total received quantity, not accepted quantity", async () => {
  const first = await validateRelatedVoucher(
    createClient(),
    "1",
    goodsReceipt("30.000", "25.000", "5.000"),
    { lines: [{ tradeElementId: "2", uomId: "3", quantity: "30.000" }], validateRemaining: true, currentVoucherId: "21" },
  );
  assert.equal(first.requestedQuantities.get("2:3"), 30000n);
  assert.equal(purchaseOrderReceiptStatus(first), "partially_received");

  const second = await validateRelatedVoucher(
    createClient({ postedLines: [{ trade_element_id: "2", uom_id: "3", quantity: "30.000" }] }),
    "1",
    { ...goodsReceipt("70.000", "60.000", "10.000"), id: "22" },
    { lines: [{ tradeElementId: "2", uomId: "3", quantity: "70.000" }], validateRemaining: true, currentVoucherId: "22" },
  );
  assert.equal(purchaseOrderReceiptStatus(second), "completed");
});

test("goods receipts may omit a source PO and may reference a draft PO", async () => {
  assert.equal(
    await validateRelatedVoucher(createClient(), "1", {
      voucher_type: "GOODS_RECEIVING",
    }),
    null,
  );

  const linked = await validateRelatedVoucher(
    createClient({ parent: { ...BASE_PARENT, status: "draft" } }),
    "1",
    goodsReceipt("1", "1", "0"),
    { lines: [{ tradeElementId: "2", uomId: "3", quantity: "1" }] },
  );
  assert.equal(linked.parent.status, "draft");
});

test("linked goods receipts must keep the purchase order supplier", async () => {
  const purchaseOrder = { ...BASE_PARENT, business_entity_id: "41" };
  await assert.rejects(
    validateRelatedVoucher(
      createClient({ parent: purchaseOrder }),
      "1",
      { ...goodsReceipt("1", "1", "0"), business_entity_id: "42" },
      { lines: [{ tradeElementId: "2", uomId: "3", quantity: "1" }] },
    ),
    /same supplier as its purchase order/,
  );
  const linked = await validateRelatedVoucher(
    createClient({ parent: purchaseOrder }),
    "1",
    { ...goodsReceipt("1", "1", "0"), business_entity_id: "41" },
    { lines: [{ tradeElementId: "2", uomId: "3", quantity: "1" }] },
  );
  assert.equal(linked.parent.business_entity_id, "41");
});

test("rejects cumulative receipt quantities above the ordered amount", async () => {
  await assert.rejects(
    validateRelatedVoucher(
      createClient({ postedLines: [{ trade_element_id: "2", uom_id: "3", quantity: "30.000" }] }),
      "1",
      goodsReceipt("70.001", "70.001", "0"),
      { lines: [{ tradeElementId: "2", uomId: "3", quantity: "70.001" }], validateRemaining: true, currentVoucherId: "21" },
    ),
    { statusCode: 409 },
  );
});

test("rejects cross-company links and incompatible parent voucher types", async () => {
  await assert.rejects(
    validateRelatedVoucher(createClient({ parent: null }), "1", goodsReceipt("1", "1", "0"), {
      lines: [{ tradeElementId: "2", uomId: "3", quantity: "1" }],
    }),
    /missing or belongs to another company/,
  );
  await assert.rejects(
    validateRelatedVoucher(
      createClient({ parent: { ...BASE_PARENT, voucher_type: "STORE_REQUEST" } }),
      "1",
      goodsReceipt("1", "1", "0"),
      { lines: [{ tradeElementId: "2", uomId: "3", quantity: "1" }] },
    ),
    /must reference PURCHASE_ORDER/,
  );
});

test("supports partial store issues and returns while enforcing source quantities", async () => {
  const issue = {
    id: "22",
    voucher_type: "STORE_ISSUE",
    related_voucher_id: "10",
    store_id: "4",
  };
  const requestClient = createClient({
    parent: {
      ...BASE_PARENT,
      voucher_type: "STORE_REQUEST",
    },
    parentLines: [{ trade_element_id: "2", uom_id: "3", quantity: "10.000" }],
    postedLines: [{ trade_element_id: "2", uom_id: "3", quantity: "4.000" }],
  });
  const issueCheck = await validateRelatedVoucher(
    requestClient,
    "1",
    issue,
    {
      lines: [{ trade_element_id: "2", uom_id: "3", quantity: "6.000" }],
      validateRemaining: true,
      currentVoucherId: "22",
    },
  );
  assert.equal(issueCheck.requestedQuantities.get("2:3"), 6000n);

  const storeReturn = {
    id: "23",
    voucher_type: "STORE_RETURN",
    related_voucher_id: "10",
    store_id: "4",
  };
  const returnClient = createClient({
    parent: {
      ...BASE_PARENT,
      voucher_type: "STORE_ISSUE",
    },
    parentLines: [{ trade_element_id: "2", uom_id: "3", quantity: "10.000" }],
    postedLines: [{ trade_element_id: "2", uom_id: "3", quantity: "3.000" }],
  });
  const returnCheck = await validateRelatedVoucher(
    returnClient,
    "1",
    storeReturn,
    {
      lines: [{ trade_element_id: "2", uom_id: "3", quantity: "7.000" }],
      validateRemaining: true,
      currentVoucherId: "23",
    },
  );
  assert.equal(returnCheck.requestedQuantities.get("2:3"), 7000n);
});
