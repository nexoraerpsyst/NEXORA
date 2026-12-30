const MIGRATIONS_DISABLED =
  "Migrations are disabled until production schema reconciliation and the approved backup, SQL review, and operator-approval workflow are complete.";

function assertProductionMigrationAllowed() {
  throw new Error(MIGRATIONS_DISABLED);
}

async function migrate() {
  return assertProductionMigrationAllowed();
}

if (require.main === module) {
  migrate().catch(() => {
    console.error(MIGRATIONS_DISABLED);
    process.exitCode = 1;
  });
}

module.exports = {
  assertProductionMigrationAllowed,
  migrate,
};
