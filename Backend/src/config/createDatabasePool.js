const { isIP } = require("node:net");
const { Pool } = require("pg");
const { resolveDatabaseTarget } = require("./databaseTarget");
const { instrumentPool } = require("./databaseDiagnostics");
const {
  validateDatabaseVerificationEnvironment,
} = require("./stagingVerification");

function getSafeDatabaseErrorCode(error) {
  return error &&
    typeof error.code === "string" &&
    /^[A-Za-z0-9_]{1,16}$/.test(error.code)
    ? error.code
    : "UNKNOWN";
}

function logSanitizedDatabaseError(context, error) {
  console.error(`${context} (code):`, getSafeDatabaseErrorCode(error));
}

function getDatabaseTlsOptions(target) {
  return target.ssl;
}

function createDatabasePool({ max } = {}) {
  validateDatabaseVerificationEnvironment();
  const target = resolveDatabaseTarget();
  const pool = new Pool({
    connectionString: target.connectionString,
    ssl: getDatabaseTlsOptions(target),
    sslnegotiation: target.sslnegotiation,
    max: max === undefined ? Number(process.env.DB_POOL_MAX || 10) : max,
    idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 30000),
    connectionTimeoutMillis: Number(
      process.env.DB_CONNECTION_TIMEOUT_MS || 15000,
    ),
  });

  return instrumentPool(pool);
}

function isVerifiedTlsConnection(client, target) {
  const stream = client.connection && client.connection.stream;
  if (!stream || !stream.encrypted || stream.authorized !== true) {
    return false;
  }
  if (isIP(target.host) !== 0) {
    return !stream.servername;
  }
  return (
    String(stream.servername || "").toLowerCase() === target.host.toLowerCase()
  );
}

module.exports = {
  createDatabasePool,
  getDatabaseTlsOptions,
  getSafeDatabaseErrorCode,
  isVerifiedTlsConnection,
  logSanitizedDatabaseError,
};
