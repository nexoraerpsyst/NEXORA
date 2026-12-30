const test = require("node:test");
const assert = require("node:assert/strict");
const {
  assertIsolatedTestDatabase,
  configureIsolatedTestDatabase,
  verifyIsolatedTestDatabase,
} = require("../src/config/isolatedTestDatabase");

test("all database integration-test access fails closed without a test database", async () => {
  assert.throws(
    () => assertIsolatedTestDatabase(),
    /Database integration tests are disabled/,
  );
  assert.throws(
    () => configureIsolatedTestDatabase(),
    /Database integration tests are disabled/,
  );
  await assert.rejects(
    verifyIsolatedTestDatabase({ connect: async () => {
      throw new Error("must not connect");
    } }),
    /Database integration tests are disabled/,
  );
});
