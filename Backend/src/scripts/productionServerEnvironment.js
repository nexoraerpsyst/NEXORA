const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
const {
  validateDatabaseVerificationEnvironment,
} = require("../config/stagingVerification");

const backendRoot = path.resolve(__dirname, "..", "..");
const productionEnvironmentFile = path.join(backendRoot, ".env");

const PRODUCTION_RUNTIME_ENVIRONMENT_VARIABLES = [
  "PATH",
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
  "NODE_ENV",
  "PORT",
  "DATABASE_URL",
  "NEXORA_EXPECTED_PRODUCTION_HOST",
  "NEXORA_EXPECTED_PRODUCTION_DATABASE",
  "NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE",
  "DB_POOL_MAX",
  "DB_IDLE_TIMEOUT_MS",
  "DB_CONNECTION_TIMEOUT_MS",
  "CORS_ORIGIN",
  "FRONTEND_URL",
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "JWT_SECRET",
  "JWT_ACCESS_EXPIRES_IN",
  "JWT_REFRESH_EXPIRES_IN",
  "SUPER_ADMIN_SETUP_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "EMAIL_FROM",
];

function parseProductionEnvironment(source) {
  const parsed = dotenv.parse(source);
  const allowedEnvironment = {};
  for (const name of PRODUCTION_RUNTIME_ENVIRONMENT_VARIABLES) {
    if (parsed[name] !== undefined) allowedEnvironment[name] = parsed[name];
  }
  return allowedEnvironment;
}

function readProductionEnvironment(filePath = productionEnvironmentFile) {
  let source;
  try {
    source = fs.readFileSync(filePath);
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new Error(`Could not read the production environment file: ${error.message}`);
  }
  return parseProductionEnvironment(source);
}

function buildProductionServerEnvironment(
  env = process.env,
  fileEnvironment = {},
) {
  const childEnv = {};
  for (const name of PRODUCTION_RUNTIME_ENVIRONMENT_VARIABLES) {
    if (env[name] !== undefined) {
      childEnv[name] = env[name];
    } else if (fileEnvironment[name] !== undefined) {
      childEnv[name] = fileEnvironment[name];
    }
  }
  childEnv.NODE_ENV = "production";
  childEnv.NEXORA_DATABASE_TARGET = "production";
  childEnv.NEXORA_DATABASE_VERIFICATION = "1";
  return childEnv;
}

function validateProductionServerEnvironment(environment) {
  try {
    validateDatabaseVerificationEnvironment(environment);
    return true;
  } catch (error) {
    console.error(`NEXORA production startup preflight failed: ${error.message}`);
    console.error(
      "Set the required production identity and connection settings; no server process was started.",
    );
    return false;
  }
}

module.exports = {
  backendRoot,
  buildProductionServerEnvironment,
  parseProductionEnvironment,
  readProductionEnvironment,
  validateProductionServerEnvironment,
};
