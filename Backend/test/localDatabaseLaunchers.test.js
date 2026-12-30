const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  buildProductionServerEnvironment,
  parseProductionEnvironment,
  readProductionEnvironment,
  validateProductionServerEnvironment,
} = require("../src/scripts/productionServerEnvironment");
const {
  buildProductionCheckEnvironment,
} = require("../src/scripts/runLocalDatabaseCommand");
const {
  buildSourceTestEnvironment,
} = require("../src/scripts/runSourceTests");
const {
  runVoucherIntegrationTests,
} = require("../src/scripts/runVoucherIntegrationTests");

const suppliedEnvironment = {
  PATH: "path",
  DATABASE_URL: "production-secret",
  NEXORA_DATABASE_TARGET: "integration",
  NEXORA_TEST_DATABASE_URL: "test-secret",
  NEXORA_EXPECTED_PRODUCTION_HOST: "production.example",
  NEXORA_EXPECTED_PRODUCTION_DATABASE: "nexora_db",
  NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE: "runtime_role",
  NEXORA_TEST_MIGRATION_DATABASE_URL: "migration-secret",
  PGHOST: "production-host",
  PGPASSWORD: "production-password",
  NEON_API_KEY: "management-key",
  NEXORA_NEON_RECOVERY_PARENT_BRANCH_ID: "recovery-branch",
  NEXORA_DATABASE_VERIFICATION: "0",
  CLOUDINARY_CLOUD_NAME: "example-cloud",
  CLOUDINARY_API_KEY: "example-key",
  CLOUDINARY_API_SECRET: "example-secret",
  UNRELATED_SECRET: "not-forwarded",
};

function assertNoTestOrManagementSecrets(environment) {
  for (const name of [
    "NEXORA_TEST_DATABASE_URL",
    "NEXORA_TEST_MIGRATION_DATABASE_URL",
    "NEON_API_KEY",
    "NEXORA_NEON_RECOVERY_PARENT_BRANCH_ID",
    "PGHOST",
    "PGPASSWORD",
    "UNRELATED_SECRET",
  ]) {
    assert.equal(name in environment, false, `${name} must not be forwarded`);
  }
}

test("development launcher explicitly uses verified production with an allowlist", () => {
  const childEnv = buildProductionServerEnvironment(suppliedEnvironment);
  assert.equal(childEnv.NODE_ENV, "production");
  assert.equal(childEnv.NEXORA_DATABASE_TARGET, "production");
  assert.equal(childEnv.NEXORA_DATABASE_VERIFICATION, "1");
  assert.equal(childEnv.DATABASE_URL, "production-secret");
  assert.equal(childEnv.NEXORA_EXPECTED_PRODUCTION_HOST, "production.example");
  assert.equal(childEnv.NEXORA_EXPECTED_PRODUCTION_DATABASE, "nexora_db");
  assert.equal(childEnv.CLOUDINARY_CLOUD_NAME, "example-cloud");
  assert.equal(childEnv.CLOUDINARY_API_KEY, "example-key");
  assert.equal(childEnv.CLOUDINARY_API_SECRET, "example-secret");
  assertNoTestOrManagementSecrets(childEnv);
  assert.equal("UNRELATED_SECRET" in childEnv, false);
});

test("production launchers merge only allowlisted environment-file values below shell values", () => {
  const fileEnvironment = parseProductionEnvironment([
    "DATABASE_URL=file-database-secret",
    "NEXORA_EXPECTED_PRODUCTION_HOST=production.example",
    "NEXORA_EXPECTED_PRODUCTION_DATABASE=nexora_db",
    "NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE=runtime_role",
    "CLOUDINARY_CLOUD_NAME=example-cloud",
    "CLOUDINARY_API_KEY=example-key",
    "CLOUDINARY_API_SECRET=example-secret",
    "PGPASSWORD=not-forwarded",
    "NEON_API_KEY=not-forwarded",
    "UNRELATED_SECRET=not-forwarded",
  ].join("\n"));
  const childEnv = buildProductionServerEnvironment({
    PATH: "path",
    DATABASE_URL: "shell-database-secret",
  }, fileEnvironment);

  assert.equal(childEnv.DATABASE_URL, "shell-database-secret");
  assert.equal(childEnv.NEXORA_EXPECTED_PRODUCTION_HOST, "production.example");
  assert.equal(childEnv.NEXORA_EXPECTED_PRODUCTION_DATABASE, "nexora_db");
  assert.equal(childEnv.NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE, "runtime_role");
  assert.equal(childEnv.CLOUDINARY_CLOUD_NAME, "example-cloud");
  assert.equal(childEnv.CLOUDINARY_API_KEY, "example-key");
  assert.equal(childEnv.CLOUDINARY_API_SECRET, "example-secret");
  assertNoTestOrManagementSecrets(childEnv);
  assert.equal("UNRELATED_SECRET" in childEnv, false);
});

test("production launchers read only allowlisted values from their environment file", () => {
  const filePath = path.join(os.tmpdir(), `nexora-dev-env-${process.pid}-${Date.now()}.tmp`);
  fs.writeFileSync(filePath, [
    "NEXORA_EXPECTED_PRODUCTION_HOST=production.example",
    "NEXORA_EXPECTED_PRODUCTION_DATABASE=nexora_db",
    "PGPASSWORD=not-forwarded",
    "UNRELATED_SECRET=not-forwarded",
  ].join("\n"), { flag: "wx" });
  try {
    const fileEnvironment = readProductionEnvironment(filePath);
    assert.equal(fileEnvironment.NEXORA_EXPECTED_PRODUCTION_HOST, "production.example");
    assert.equal(fileEnvironment.NEXORA_EXPECTED_PRODUCTION_DATABASE, "nexora_db");
    assert.equal("PGPASSWORD" in fileEnvironment, false);
    assert.equal("UNRELATED_SECRET" in fileEnvironment, false);
  } finally {
    fs.unlinkSync(filePath);
  }
});

test("production startup preflight reports missing identity and refuses to launch", () => {
  const previousError = console.error;
  const messages = [];
  console.error = (message) => messages.push(message);
  try {
    const environment = buildProductionServerEnvironment({});
    assert.equal(validateProductionServerEnvironment(environment), false);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /NEXORA_EXPECTED_PRODUCTION_HOST is required/);
    assert.match(messages[1], /no server process was started/);
  } finally {
    console.error = previousError;
  }
});

test("read-only database-check launcher also selects production explicitly", () => {
  const childEnv = buildProductionCheckEnvironment(suppliedEnvironment);
  assert.equal(childEnv.NODE_ENV, "production");
  assert.equal(childEnv.NEXORA_DATABASE_TARGET, "production");
  assert.equal(childEnv.NEXORA_DATABASE_VERIFICATION, "1");
  assert.equal(childEnv.DATABASE_URL, "production-secret");
  assertNoTestOrManagementSecrets(childEnv);
});

test("source test child receives no database credentials or integration opt-in", () => {
  const childEnv = buildSourceTestEnvironment({
    ...suppliedEnvironment,
    NEXORA_RUN_DB_INTEGRATION: "1",
  });
  assert.equal("DATABASE_URL" in childEnv, false);
  assert.equal("NEXORA_TEST_DATABASE_URL" in childEnv, false);
  assert.equal("NEXORA_RUN_DB_INTEGRATION" in childEnv, false);
});

test("database-writing integration-test launcher refuses without spawning", () => {
  const previousExitCode = process.exitCode;
  const previousError = console.error;
  const errors = [];
  console.error = (message) => errors.push(message);
  try {
    runVoucherIntegrationTests();
    assert.equal(process.exitCode, 1);
    assert.match(errors[0], /Database-writing integration tests are disabled/);
  } finally {
    process.exitCode = previousExitCode;
    console.error = previousError;
  }
});
