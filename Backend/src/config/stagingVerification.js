const { resolveDatabaseTarget } = require("./databaseTarget");

function isDatabaseVerificationEnabled(env = process.env) {
  const configured = env.NEXORA_DATABASE_VERIFICATION;
  const value = String(configured || "").trim();
  if (env.NODE_ENV === "production") {
    if (value !== "1") {
      throw new Error(
        "NEXORA_DATABASE_VERIFICATION must be 1 in the production runtime.",
      );
    }
    return true;
  }
  if (configured === undefined || value === "" || value === "0") {
    return false;
  }
  if (value !== "1") {
    throw new Error("NEXORA_DATABASE_VERIFICATION must be 1, 0, or unset.");
  }
  return true;
}

function validateDatabaseVerificationEnvironment(env = process.env) {
  if (!isDatabaseVerificationEnabled(env)) {
    return null;
  }
  const target = resolveDatabaseTarget(env);
  const roleVariable = "NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE";
  const expectedRuntimeRole = String(
    env[roleVariable] || "",
  ).trim();
  if (!expectedRuntimeRole) {
    throw new Error(`${roleVariable} is required.`);
  }
  if (/[\u0000-\u001f\u007f]/.test(expectedRuntimeRole)) {
    throw new Error(`${roleVariable} contains unsupported characters.`);
  }

  return Object.freeze({
    target: target.target,
    urlVariable: target.urlVariable,
    host: target.host,
    database: target.database,
    expectedRuntimeRole,
  });
}

function loadAfterDatabasePreflight(env, loadApplication) {
  if (typeof loadApplication !== "function") {
    throw new Error("An application loader is required.");
  }
  const verification = validateDatabaseVerificationEnvironment(env);
  return loadApplication(verification);
}

function assertRuntimeDatabaseRole(actualRole, expectedRole) {
  const expected = String(expectedRole || "").trim();
  if (!expected) {
    throw new Error("An expected runtime database role is required.");
  }
  if (String(actualRole || "") !== expected) {
    const error = new Error(
      "The connected database role does not match the expected runtime role.",
    );
    error.code = "DB_ROLE_MISMATCH";
    throw error;
  }
  return true;
}

function getRuntimeVerificationErrorCode(error) {
  if (
    error &&
    typeof error.code === "string" &&
    /^[A-Za-z0-9_]{1,16}$/.test(error.code)
  ) {
    return error.code;
  }
  return "ROLE_VERIFY_FAIL";
}

async function verifyRuntimeDatabaseRole(pool, expectedRole) {
  if (!String(expectedRole || "").trim()) {
    throw new Error("An expected runtime database role is required.");
  }
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("A shared database pool is required for role verification.");
  }

  let client;
  let transactionStarted = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN READ ONLY");
    transactionStarted = true;
    const result = await client.query(
      "SELECT current_user AS current_user, session_user AS session_user",
    );
    const row = result.rows[0];
    if (
      !row ||
      typeof row.current_user !== "string" ||
      !row.current_user.trim() ||
      typeof row.session_user !== "string" ||
      !row.session_user.trim()
    ) {
      throw new Error("The connected database session identity is unavailable.");
    }

    assertRuntimeDatabaseRole(row.current_user, expectedRole);
    await client.query("ROLLBACK");
    transactionStarted = false;
    return true;
  } catch (error) {
    if (client && transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        transactionStarted = false;
      }
    }
    const verificationError = new Error(
      "Runtime database-role verification failed.",
    );
    verificationError.code = getRuntimeVerificationErrorCode(error);
    throw verificationError;
  } finally {
    if (client) client.release();
  }
}

async function startAfterDatabaseVerification(
  pool,
  verification,
  startApplication,
) {
  if (
    !pool ||
    typeof pool.testDatabaseConnection !== "function" ||
    typeof pool.end !== "function"
  ) {
    throw new Error("A shared database pool is required for application startup.");
  }
  if (typeof startApplication !== "function") {
    throw new Error("An application starter is required.");
  }

  try {
    await pool.testDatabaseConnection();
    if (verification) {
      await verifyRuntimeDatabaseRole(
        pool,
        verification.expectedRuntimeRole,
      );
    }
    return await startApplication();
  } catch (error) {
    try {
      await pool.end();
    } catch {
      throw new Error("Application startup failed and the database pool could not be closed.");
    }
    throw error;
  }
}

module.exports = {
  assertRuntimeDatabaseRole,
  isDatabaseVerificationEnabled,
  loadAfterDatabasePreflight,
  startAfterDatabaseVerification,
  validateDatabaseVerificationEnvironment,
  verifyRuntimeDatabaseRole,
};
