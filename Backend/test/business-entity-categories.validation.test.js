const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateCategoryId,
  validateCategoryInput,
} = require("../src/modules/business-entity-categories/category.validation");

test("validates business entity categories and rejects client-generated fields", () => {
  const category = {
    categoryName: "Regional Customer",
    entityType: "PERSON",
    parentCategoryId: "4",
    description: "Customers in a region",
    status: "ACTIVE",
  };
  assert.equal(validateCategoryInput(category), null);
  assert.match(
    validateCategoryInput({ ...category, categoryCode: "BEC-C004-00007" }),
    /unsupported fields/,
  );
  assert.match(
    validateCategoryInput({ ...category, companyId: "another-company" }),
    /unsupported fields/,
  );
  assert.match(
    validateCategoryInput({ ...category, entityType: "COMPANY" }),
    /Entity type/,
  );
  assert.match(
    validateCategoryInput({ ...category, parentCategoryId: "0" }),
    /Parent category ID/,
  );
  assert.equal(validateCategoryId("9223372036854775807"), true);
  assert.equal(validateCategoryId("9223372036854775808"), false);
  assert.equal(validateCategoryId("invalid"), false);
});
