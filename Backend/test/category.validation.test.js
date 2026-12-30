const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateCategoryInput,
  validateCategoryId,
} = require("../src/modules/business-entity-categories/category.validation");

test("validates business entity category input", () => {
  assert.equal(
    validateCategoryInput({
      categoryName: "Regional Customer",
      entityType: "PERSON",
      parentCategoryId: "",
      description: "Person category",
      status: "ACTIVE",
    }),
    null,
  );
  assert.match(
    validateCategoryInput({
      categoryName: "A",
      entityType: "PERSON",
      status: "ACTIVE",
    }),
    /Category name/,
  );
  assert.match(
    validateCategoryInput({
      categoryName: "Regional Customer",
      entityType: "PERSON",
      status: "UNKNOWN",
    }),
    /Status/,
  );
  assert.match(
    validateCategoryInput({
      categoryName: "Regional Customer",
      entityType: "OTHER",
      status: "ACTIVE",
    }),
    /Entity type/,
  );
  assert.match(
    validateCategoryInput({
      categoryName: "Regional Customer",
      entityType: "PERSON",
      parentCategoryId: "12x",
      status: "ACTIVE",
    }),
    /Parent category ID/,
  );
  assert.equal(validateCategoryId("123"), true);
  assert.equal(validateCategoryId("abc"), false);
});
