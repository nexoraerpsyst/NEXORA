const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateUomInput,
  validateUomId,
  validateUomQuery,
  validateConversionInput,
} = require("../src/modules/uom/uom.validation");

const baseUnit = {
  unitName: "Kilogram",
  unitSymbol: "KG",
  unitCategory: "WEIGHT",
  baseUnitId: null,
  conversionFactor: "1",
  isBaseUnit: true,
};

test("validates base and derived UOM inputs using decimal strings", () => {
  assert.equal(validateUomInput(baseUnit, { creating: true }), null);
  assert.equal(
    validateUomInput({
      unitName: "Gram",
      unitSymbol: "G",
      unitCategory: "WEIGHT",
      baseUnitId: "12",
      conversionFactor: "0.001",
      isBaseUnit: false,
    }),
    null,
  );
  assert.match(
    validateUomInput({ ...baseUnit, conversionFactor: "0.5" }),
    /factor of 1/,
  );
  assert.match(
    validateUomInput({ ...baseUnit, conversionFactor: "0" }),
    /positive decimal/,
  );
  assert.match(
    validateUomInput({
      unitName: "Gram",
      unitSymbol: "G",
      unitCategory: "WEIGHT",
      baseUnitId: "12",
      conversionFactor: "1e-3",
      isBaseUnit: false,
    }),
    /positive decimal/,
  );
  assert.match(
    validateUomInput({ ...baseUnit, companyId: "999" }),
    /unsupported fields/,
  );
  assert.match(
    validateUomInput({ ...baseUnit, company_id: "999" }),
    /unsupported fields/,
  );
  assert.match(
    validateUomInput({ ...baseUnit, uomCode: "UOM-C001-00001" }),
    /unsupported fields/,
  );
  assert.match(
    validateUomInput({
      unitName: "Gram",
      unitSymbol: "G",
      unitCategory: "WEIGHT",
      baseUnitId: "9223372036854775808",
      conversionFactor: "0.001",
      isBaseUnit: false,
    }),
    /base unit/,
  );
});

test("validates UOM IDs and server-side filters", () => {
  assert.equal(validateUomId("9223372036854775807"), true);
  assert.equal(validateUomId("9223372036854775808"), false);
  assert.equal(
    validateUomQuery({
      page: "2",
      limit: "50",
      category: "WEIGHT",
      status: "ACTIVE",
      search: "gram",
    }),
    null,
  );
  assert.match(validateUomQuery({ limit: "101" }), /100 or fewer/);
  assert.match(validateUomQuery({ category: "PACKAGING" }), /category/);
});

test("validates conversion requests without floating-point numbers", () => {
  assert.equal(
    validateConversionInput({
      sourceUomId: "1",
      targetUomId: "2",
      quantity: "500.125",
    }),
    null,
  );
  assert.match(
    validateConversionInput({
      sourceUomId: "1",
      targetUomId: "2",
      quantity: 500.125,
    }),
    /Quantity must be/,
  );
});
