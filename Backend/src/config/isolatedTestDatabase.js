const INTEGRATION_TESTS_DISABLED =
  "Database integration tests are disabled because no nonproduction database is configured.";

function assertIsolatedTestDatabase() {
  throw new Error(INTEGRATION_TESTS_DISABLED);
}

function configureIsolatedTestDatabase() {
  return assertIsolatedTestDatabase();
}

async function verifyIsolatedTestDatabase() {
  return assertIsolatedTestDatabase();
}

module.exports = {
  assertIsolatedTestDatabase,
  configureIsolatedTestDatabase,
  verifyIsolatedTestDatabase,
};
