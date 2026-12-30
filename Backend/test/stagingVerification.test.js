const test = require("node:test");
const assert = require("node:assert/strict");
const {
  assertRuntimeDatabaseRole,
  loadAfterDatabasePreflight,
  startAfterDatabaseVerification,
  validateDatabaseVerificationEnvironment,
  verifyRuntimeDatabaseRole,
} = require("../src/config/stagingVerification");

const productionUrl =
  "postgresql://runtime-user:fake-password@production.example/main";

function productionEnvironment(overrides = {}) {
  return {
    NODE_ENV: "production",
    NEXORA_DATABASE_TARGET: "production",
    DATABASE_URL: productionUrl,
    NEXORA_EXPECTED_PRODUCTION_HOST: "production.example",
    NEXORA_EXPECTED_PRODUCTION_DATABASE: "main",
    NEXORA_DATABASE_VERIFICATION: "1",
    NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE: "nexora_runtime",
    ...overrides,
  };
}

function makeMockPool({
  rows = [{ current_user: "nexora_runtime", session_user: "nexora_login" }],
  queryError,
  probeError,
} = {}) {
  const calls = [];
  let endCount = 0;
  const pool = {
    async testDatabaseConnection() {
      calls.push("PROBE");
      if (probeError) throw probeError;
    },
    async connect() {
      calls.push("CONNECT");
      return {
        async query(sql) {
          calls.push(sql);
          if (sql.startsWith("SELECT current_user") && queryError) {
            throw queryError;
          }
          return sql.startsWith("SELECT current_user") ? { rows } : { rows: [] };
        },
        release() {
          calls.push("RELEASE");
        },
      };
    },
    async end() {
      endCount += 1;
      calls.push("END");
    },
  };
  return { pool, calls, get endCount() { return endCount; } };
}

test("production verification resolves only the production identity and role", () => {
  assert.deepEqual(
    validateDatabaseVerificationEnvironment(productionEnvironment()),
    {
      target: "production",
      urlVariable: "DATABASE_URL",
      host: "production.example",
      database: "main",
      expectedRuntimeRole: "nexora_runtime",
    },
  );
});

test("production verification cannot be disabled or omit the expected role", () => {
  assert.throws(
    () => validateDatabaseVerificationEnvironment(
      productionEnvironment({ NEXORA_DATABASE_VERIFICATION: "0" }),
    ),
    /must be 1 in the production runtime/,
  );
  assert.throws(
    () => validateDatabaseVerificationEnvironment(
      productionEnvironment({ NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE: "" }),
    ),
    /NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE is required/,
  );
  assert.throws(
    () => validateDatabaseVerificationEnvironment(
      productionEnvironment({ NEXORA_EXPECTED_PRODUCTION_HOST: "" }),
    ),
    /NEXORA_EXPECTED_PRODUCTION_HOST is required/,
  );
});

test("preflight failure does not load the application", () => {
  let loaded = false;
  assert.throws(
    () => loadAfterDatabasePreflight(
      productionEnvironment({ NEXORA_DATABASE_TARGET: "" }),
      () => { loaded = true; },
    ),
    /NEXORA_DATABASE_TARGET/,
  );
  assert.equal(loaded, false);
});

test("runtime role comparison is exact and does not disclose either role", () => {
  assert.equal(assertRuntimeDatabaseRole("nexora_runtime", "nexora_runtime"), true);
  assert.throws(
    () => assertRuntimeDatabaseRole("unexpected_role", "nexora_runtime"),
    (error) => {
      assert.match(error.message, /does not match the expected runtime role/);
      assert.equal(error.code, "DB_ROLE_MISMATCH");
      assert.equal(error.message.includes("unexpected_role"), false);
      return true;
    },
  );
});

test("role verification uses a read-only transaction and releases the client", async () => {
  const mock = makeMockPool();
  await verifyRuntimeDatabaseRole(mock.pool, "nexora_runtime");
  assert.deepEqual(mock.calls, [
    "CONNECT",
    "BEGIN READ ONLY",
    "SELECT current_user AS current_user, session_user AS session_user",
    "ROLLBACK",
    "RELEASE",
  ]);
});

test("missing or mismatched runtime roles fail closed without leaking details", async () => {
  const missingRole = makeMockPool({
    rows: [{ current_user: null, session_user: "nexora_login" }],
  });
  await assert.rejects(
    verifyRuntimeDatabaseRole(missingRole.pool, "nexora_runtime"),
    /Runtime database-role verification failed/,
  );
  const mismatch = makeMockPool({
    rows: [{ current_user: "private_role", session_user: "nexora_login" }],
  });
  await assert.rejects(
    verifyRuntimeDatabaseRole(mismatch.pool, "nexora_runtime"),
    (error) => {
      assert.match(error.message, /Runtime database-role verification failed/);
      assert.equal(error.code, "DB_ROLE_MISMATCH");
      assert.equal(error.message.includes("private_role"), false);
      return true;
    },
  );
});

test("startup probes and verifies role before listening; failure closes pool", async () => {
  const mock = makeMockPool();
  let started = false;
  await startAfterDatabaseVerification(mock.pool, {
    expectedRuntimeRole: "nexora_runtime",
  }, () => {
    started = true;
    mock.calls.push("LISTEN");
  });
  assert.equal(started, true);
  assert.deepEqual(mock.calls.slice(0, 2), ["PROBE", "CONNECT"]);
  assert.equal(mock.calls[mock.calls.length - 1], "LISTEN");

  const mismatch = makeMockPool({
    rows: [{ current_user: "wrong_role", session_user: "nexora_login" }],
  });
  let listened = false;
  await assert.rejects(
    startAfterDatabaseVerification(
      mismatch.pool,
      { expectedRuntimeRole: "nexora_runtime" },
      () => { listened = true; },
    ),
    /Runtime database-role verification failed/,
  );
  assert.equal(listened, false);
  assert.equal(mismatch.endCount, 1);
});
