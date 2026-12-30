const test = require("node:test");
const assert = require("node:assert/strict");
const {
  assertProductionMigrationAllowed,
  migrate,
} = require("../src/scripts/migrate");

test("migration authorization is disabled before any database operation", async () => {
  assert.throws(
    () => assertProductionMigrationAllowed(),
    /Migrations are disabled until production schema reconciliation/,
  );
  await assert.rejects(
    migrate(),
    /Migrations are disabled until production schema reconciliation/,
  );
});
