const test = require("node:test");
const assert = require("node:assert/strict");
const {
  VOUCHER_TYPES,
  VOUCHER_MODULES,
  validateVoucherId,
  validateVoucherListQuery,
  validateVoucherInput,
} = require("../src/modules/vouchers/voucher.validation");
const {
  buildStockDeltas,
  requiresStoreForStockMovement,
} = require("../src/modules/vouchers/voucher.inventory");

function voucher(overrides = {}) {
  return {
    voucherType: "GOODS_RECEIVING",
    voucherDate: "2026-01-10",
    relatedVoucherId: "41",
    storeId: "12",
    lines: [{
      tradeElementId: "3",
      uomId: "2",
      quantity: "2.5",
      unitPrice: "10.25",
    }],
    ...overrides,
  };
}

test("supports all existing database voucher types and maps them to frontend permissions", () => {
  assert.equal(VOUCHER_TYPES.length, 11);
  assert.equal(VOUCHER_MODULES.GOODS_RECEIVING, "goods-receiving");
  assert.equal(VOUCHER_MODULES.STORE_TRANSFER, "store-transfer");
});

test("validates voucher headers and decimal line values without accepting client totals", () => {
  assert.equal(validateVoucherInput(voucher()), null);
  assert.equal(validateVoucherInput(voucher({ relatedVoucherId: undefined })), null);
  assert.match(validateVoucherInput(voucher({
    voucherType: "STORE_ISSUE",
    relatedVoucherId: undefined,
  })), /requires relatedVoucherId/);
  assert.match(validateVoucherInput(voucher({ grandTotal: "100" })), /Unsupported fields/);
  assert.match(validateVoucherInput(voucher({
    lines: [{ ...voucher().lines[0], quantity: "1e3" }],
  })), /positive with at most/);
  assert.match(validateVoucherInput(voucher({
    lines: [{ ...voucher().lines[0], taxRate: "15" }],
  })), /Unsupported fields/);
});

test("requires distinct transfer stores and server-derived stock adjustment counts", () => {
  assert.match(validateVoucherInput(voucher({
    voucherType: "STORE_TRANSFER",
    relatedVoucherId: undefined,
    fromStoreId: "4",
    toStoreId: "4",
  })), /two different stores/);
  assert.match(validateVoucherInput(voucher({
    voucherType: "STOCK_ADJUSTMENT",
    relatedVoucherId: undefined,
  })), /systemQuantity and physicalQuantity/);
  assert.equal(validateVoucherInput(voucher({
    voucherType: "STOCK_ADJUSTMENT",
    relatedVoucherId: undefined,
    lines: [{
      ...voucher().lines[0],
      quantity: undefined,
      systemQuantity: "1",
      physicalQuantity: "2",
    }],
  })), null);
});

test("validates damaged receipts and rejects client-inconsistent adjustment quantities", () => {
  assert.equal(validateVoucherInput(voucher({
    lines: [{
      ...voucher().lines[0],
      quantity: "10",
      acceptedQuantity: "8",
      damagedQuantity: "2",
    }],
  })), null);
  assert.match(validateVoucherInput(voucher({
    lines: [{
      ...voucher().lines[0],
      quantity: "10",
      acceptedQuantity: "8",
      damagedQuantity: "1",
    }],
  })), /acceptedQuantity plus damagedQuantity/);
  assert.match(validateVoucherInput(voucher({
    voucherType: "STOCK_ADJUSTMENT",
    relatedVoucherId: undefined,
    lines: [{
      ...voucher().lines[0],
      systemQuantity: "10",
      physicalQuantity: "12",
      quantity: "1",
    }],
  })), /server-derived adjustment difference/);
});

test("validates list filters, IDs, and pagination limits", () => {
  assert.equal(validateVoucherId("9223372036854775807"), true);
  assert.equal(validateVoucherId("9223372036854775808"), false);
  assert.equal(validateVoucherId("0"), false);
  assert.equal(validateVoucherId("1x"), false);
  assert.equal(validateVoucherListQuery({ voucher_type: "store_issue", limit: "100" }), null);
  assert.match(validateVoucherListQuery({ limit: "101" }), /limit/);
  assert.match(validateVoucherListQuery({ voucher_type: "UNKNOWN" }), /voucher_type/);
});

test("creates stock deltas only for inventory-tracked item/product lines", () => {
  const deltas = buildStockDeltas(
    { voucher_type: "CASH_SALE", store_id: "8" },
    [
      { trade_element_id: "1", element_type: "item", track_inventory: true, quantity: "2", store_id: "8" },
      { trade_element_id: "2", element_type: "service", track_inventory: false, quantity: "4", store_id: null },
    ],
  );
  assert.deepEqual(deltas, [{ elementId: "1", storeId: "8", delta: "-2" }]);
  assert.deepEqual(
    buildStockDeltas(
      { voucher_type: "GOODS_RECEIVING", store_id: "8" },
      [{
        trade_element_id: "3",
        element_type: "product",
        track_inventory: true,
        quantity: "10",
        accepted_quantity: "7",
        store_id: "8",
      }],
    ),
    [{ elementId: "3", storeId: "8", delta: "7" }],
  );
});

test("models store transfers and positive adjustments as balanced stock ledger entries", () => {
  assert.deepEqual(
    buildStockDeltas(
      { voucher_type: "STORE_TRANSFER", from_store_id: "8", to_store_id: "9" },
      [{ trade_element_id: "1", element_type: "product", track_inventory: true, quantity: "3" }],
    ),
    [
      { elementId: "1", storeId: "8", delta: "-3" },
      { elementId: "1", storeId: "9", delta: "3" },
    ],
  );
  assert.deepEqual(
    buildStockDeltas(
      { voucher_type: "STOCK_ADJUSTMENT", store_id: "8" },
      [{ trade_element_id: "1", element_type: "item", track_inventory: true, quantity: "1.5", adjustment_direction: "increase" }],
    ),
    [{ elementId: "1", storeId: "8", delta: "1.5" }],
  );
});

test("requires a store for every inventory effect but not for requests or services", () => {
  const trackedItem = { element_type: "item", track_inventory: true };
  assert.equal(requiresStoreForStockMovement("STORE_RETURN", trackedItem), true);
  assert.equal(requiresStoreForStockMovement("SALES_RETURN", trackedItem), true);
  assert.equal(requiresStoreForStockMovement("STORE_REQUEST", trackedItem), false);
  assert.equal(requiresStoreForStockMovement("CASH_SALE", {
    element_type: "service",
    track_inventory: false,
  }), false);
});
