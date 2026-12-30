const test = require("node:test");
const assert = require("node:assert/strict");
const {
  assertProductionWriteAuthorization,
  WRITE_OPERATIONS_DISABLED,
} = require("../src/config/productionWriteAuthorization");

test("production seed and reset authorization fails closed unconditionally", () => {
  assert.throws(
    () => assertProductionWriteAuthorization(),
    (error) => error.message === WRITE_OPERATIONS_DISABLED,
  );
});
