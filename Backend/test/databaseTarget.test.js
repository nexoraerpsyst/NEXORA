const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("pg-connection-string");
const { resolveDatabaseTarget } = require("../src/config/databaseTarget");

const productionUrl = "postgresql://test-user:test-password@prod.example/nexora_db";

function productionEnv(connectionString = productionUrl, overrides = {}) {
  return {
    NODE_ENV: "production",
    NEXORA_DATABASE_TARGET: "production",
    DATABASE_URL: connectionString,
    NEXORA_EXPECTED_PRODUCTION_HOST: "prod.example",
    NEXORA_EXPECTED_PRODUCTION_DATABASE: "nexora_db",
    ...overrides,
  };
}

test("requires explicit production target selection and runtime mode", () => {
  assert.throws(() => resolveDatabaseTarget({}), /NEXORA_DATABASE_TARGET/);
  for (const target of ["development", "integration", "staging", "preview"]) {
    assert.throws(
      () => resolveDatabaseTarget(productionEnv(productionUrl, {
        NEXORA_DATABASE_TARGET: target,
      })),
      /NEXORA_DATABASE_TARGET must be explicitly set to production/,
    );
  }
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(productionUrl, {
      NODE_ENV: "development",
    })),
    /available only in the production runtime/,
  );
});

test("production selects only DATABASE_URL and verifies independent identity", () => {
  const result = resolveDatabaseTarget(productionEnv());
  assert.equal(result.target, "production");
  assert.equal(result.urlVariable, "DATABASE_URL");
  assert.equal(result.host, "prod.example");
  assert.equal(result.database, "nexora_db");
  assert.equal(result.ssl.rejectUnauthorized, true);
  assert.equal(result.ssl.servername, "prod.example");
});

test("matches the expected database against the decoded URL database path", () => {
  const result = resolveDatabaseTarget(productionEnv(
    "postgresql://test-user:test-password@prod.example/nexora%2Fdb",
    { NEXORA_EXPECTED_PRODUCTION_DATABASE: "nexora/db" },
  ));
  assert.equal(result.database, "nexora/db");
});

test("production requires URL and independently supplied expected identity", () => {
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(productionUrl, { DATABASE_URL: "" })),
    /DATABASE_URL is required/,
  );
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(productionUrl, {
      NEXORA_EXPECTED_PRODUCTION_HOST: "",
    })),
    /NEXORA_EXPECTED_PRODUCTION_HOST is required/,
  );
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(productionUrl, {
      NEXORA_EXPECTED_PRODUCTION_DATABASE: "",
    })),
    /NEXORA_EXPECTED_PRODUCTION_DATABASE is required/,
  );
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(productionUrl, {
      NEXORA_EXPECTED_PRODUCTION_HOST: "other.example",
    })),
    /production URL host does not match NEXORA_EXPECTED_PRODUCTION_HOST/,
  );
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(productionUrl, {
      NEXORA_EXPECTED_PRODUCTION_DATABASE: "other_database",
    })),
    /production URL database name does not match NEXORA_EXPECTED_PRODUCTION_DATABASE/,
  );
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(
      "postgresql://test-user:test-password@localhost/main",
      { NEXORA_EXPECTED_PRODUCTION_HOST: "localhost" },
    )),
    /NEXORA_EXPECTED_PRODUCTION_HOST must not be a loopback host/,
  );
});

test("requires PostgreSQL URL, explicit credentials, host, and database path", () => {
  for (const url of [
    "https://prod.example/main",
    "postgresql://prod.example/main",
    "postgresql://user:password@prod.example/",
  ]) {
    assert.throws(
      () => resolveDatabaseTarget(productionEnv(url)),
      /must (use PostgreSQL|include a host and explicit credentials|include a database name)/,
    );
  }
});

test("requires verified TLS and rejects disabled, duplicate, or custom TLS settings", () => {
  for (const mode of ["require", "verify-full"]) {
    const result = resolveDatabaseTarget(
      productionEnv(`${productionUrl}?sslmode=${mode}`),
    );
    assert.equal(result.ssl.rejectUnauthorized, true);
    assert.equal(new URL(result.connectionString).searchParams.has("sslmode"), false);
  }
  for (const suffix of [
    "?sslmode=disable",
    "?sslmode=prefer",
    "?ssl=0",
    "?ssl=false",
    "?sslmode=require&sslmode=verify-full",
    "?sslrootcert=private-path",
  ]) {
    assert.throws(
      () => resolveDatabaseTarget(productionEnv(`${productionUrl}${suffix}`)),
      /must not disable TLS|unsupported or disabled SSL mode|duplicate TLS parameters|unsupported custom TLS parameters/,
    );
  }
});

test("rejects URL parameters that could override database identity", () => {
  for (const parameter of [
    "host=other",
    "database=other",
    "user=other",
    "password=other",
    "port=5433",
  ]) {
    assert.throws(
      () => resolveDatabaseTarget(productionEnv(`${productionUrl}?${parameter}`)),
      /must not override connection identity/,
    );
  }
});

test("preserves encoded credentials and database characters for the driver", () => {
  const result = resolveDatabaseTarget(productionEnv(
    "postgresql://test%40user:p%40ss%3Aword@prod.example/n%65xora_db",
  ));
  const parsed = parse(result.connectionString);
  assert.equal(parsed.user, "test@user");
  assert.equal(parsed.password, "p@ss:word");
  assert.equal(result.database, "nexora_db");
  assert.equal(parsed.database, "nexora_db");
});

test("redacts credentials from invalid-URL errors", () => {
  const privatePassword = "private-password";
  assert.throws(
    () => resolveDatabaseTarget(productionEnv(
      `postgresql://private-user:${privatePassword}@`,
    )),
    (error) => {
      assert.equal(error.message.includes(privatePassword), false);
      assert.equal(error.message.includes("private-user"), false);
      return true;
    },
  );
});
