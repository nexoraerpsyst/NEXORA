function runVoucherIntegrationTests() {
  console.error(
    "Database-writing integration tests are disabled; only source-level tests may run.",
  );
  process.exitCode = 1;
}

if (require.main === module) {
  runVoucherIntegrationTests();
}

module.exports = { runVoucherIntegrationTests };
