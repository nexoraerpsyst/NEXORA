const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateStoreInput,
  validateStoreId,
  validateStoreQuery,
} = require("../src/modules/stores/store.validation");

test("validates store registration input", () => {
  assert.equal(
    validateStoreInput({
      storeName: "Main Store",
      storeType: "WAREHOUSE",
      branchId: "12",
      managerPersonId: "34",
      storeLocation: "Addis Ababa",
      phone: "+251911000000",
      email: "store@example.com",
      description: "Main warehouse",
      status: "ACTIVE",
    }),
    null,
  );
  assert.match(
    validateStoreInput({ storeName: "", storeType: "OUTLET", status: "ACTIVE" }),
    /Store name/,
  );
  assert.match(
    validateStoreInput({ storeName: "Main Store", storeType: "UNKNOWN", status: "ACTIVE" }),
    /Store type/,
  );
  assert.match(
    validateStoreInput({ storeName: "Main Store", storeType: "OUTLET", email: "invalid", status: "ACTIVE" }),
    /Email address/,
  );
  assert.match(
    validateStoreInput({ storeName: "Main Store", storeType: "OUTLET", branchId: "abc", status: "ACTIVE" }),
    /Branch ID/,
  );
  assert.equal(validateStoreId("123"), true);
  assert.equal(validateStoreId("abc"), false);
  assert.equal(validateStoreQuery({ page: "2", limit: "20", storeType: "OUTLET", status: "ACTIVE" }), null);
});
