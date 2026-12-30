const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateListQuery,
  validateTradeElementCategoryInput,
  validateTradeElementCategoryUpdateInput,
  validateTradeElementCategoryStatusInput,
  validateTradeElementInput,
  validateOpeningBalanceInput,
} = require("../src/modules/trade-elements/tradeElement.validation");

function element(elementType, extras = {}) {
  return {
    elementType,
    elementName: `Example ${elementType}`,
    categoryId: "12",
    uomId: "7",
    taxId: "3",
    purchasePrice: "12.3400",
    sellingPrice: "99.9900",
    priceType: "AFTER_VAT",
    ...extras,
  };
}

test("accepts item, product, and non-inventory service registration inputs", () => {
  assert.equal(validateTradeElementInput(element("item")), null);
  assert.equal(validateTradeElementInput(element("product", {
    trackInventory: false,
  })), null);
  assert.equal(validateTradeElementInput(element("service", {
    trackInventory: false,
  })), null);
});

test("rejects service inventory fields and non-decimal or client-owned fields", () => {
  assert.match(
    validateTradeElementInput(element("service", { storeId: "4" })),
    /unsupported fields/,
  );
  assert.match(
    validateTradeElementInput(element("service", { openingBalance: null })),
    /cannot have a store assignment or opening balance/,
  );
  assert.match(
    validateTradeElementInput(element("service", { trackInventory: true })),
    /cannot track inventory/,
  );
  assert.match(
    validateTradeElementInput(element("item", {
      openingBalance: { storeId: "5", openingQuantity: "1e2", unitCost: "2" },
    })),
    /decimal/,
  );
  assert.match(
    validateTradeElementInput(element("item", { companyId: "other-company" })),
    /unsupported fields/,
  );
});

test("validates filters and company-scoped opening balance request shapes", () => {
  assert.equal(validateListQuery({
    element_type: "product",
    category_id: "14",
    status: "ACTIVE",
    search: "chair",
    page: "2",
    limit: "50",
  }), null);
  assert.equal(validateListQuery({ element_type: "service" }), null);
  assert.match(validateListQuery({ element_type: "inventory" }), /element_type/);
  assert.match(validateListQuery({ limit: "101" }), /limit/);
  assert.equal(validateOpeningBalanceInput({
    tradeElementId: "1",
    storeId: "2",
    openingQuantity: "10.2500",
    unitCost: "2.5",
  }), null);
  assert.match(validateOpeningBalanceInput({
    tradeElementId: "1",
    storeId: "2",
    openingQuantity: "0.0000",
    unitCost: "2.5",
  }), /greater than zero/);
  assert.match(validateOpeningBalanceInput({
    tradeElementId: "1",
    storeId: "2",
    openingQuantity: "10",
    unitCost: "2",
    companyId: "another-company",
  }), /unsupported fields/);
});

test("validates trade-element category create, edit, and status requests", () => {
  assert.equal(validateTradeElementCategoryInput({
    categoryName: "Office Supplies",
    elementType: "item",
  }), null);
  assert.match(validateTradeElementCategoryInput({
    categoryName: "Office Supplies",
    elementType: "other",
  }), /element type/i);
  assert.match(validateTradeElementCategoryInput({
    categoryName: "Office Supplies",
    elementType: "item",
    companyId: "another-company",
  }), /unsupported fields/);
  assert.equal(validateTradeElementCategoryUpdateInput({
    categoryName: "Office Supplies and Stationery",
  }), null);
  assert.match(validateTradeElementCategoryUpdateInput({
    categoryName: "Office Supplies",
    companyId: "another-company",
  }), /unsupported fields/);
  assert.match(validateTradeElementCategoryUpdateInput({
    categoryName: "Office Supplies",
    description: "not editable from this form",
  }), /unsupported fields/);
  assert.equal(validateTradeElementCategoryStatusInput({ status: "INACTIVE" }), null);
  assert.match(validateTradeElementCategoryStatusInput({ status: "ARCHIVED" }), /status/i);
});
