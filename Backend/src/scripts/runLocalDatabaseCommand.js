const { spawn } = require("node:child_process");
const path = require("node:path");

const backendRoot = path.resolve(__dirname, "..", "..");
const PRODUCTION_CHECK_ENVIRONMENT_VARIABLES = [
  "PATH",
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
  "DATABASE_URL",
  "NEXORA_EXPECTED_PRODUCTION_HOST",
  "NEXORA_EXPECTED_PRODUCTION_DATABASE",
  "NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE",
  "DB_POOL_MAX",
  "DB_IDLE_TIMEOUT_MS",
  "DB_CONNECTION_TIMEOUT_MS",
];

function buildProductionCheckEnvironment(env = process.env) {
  const childEnv = {};
  for (const name of PRODUCTION_CHECK_ENVIRONMENT_VARIABLES) {
    if (env[name] !== undefined) childEnv[name] = env[name];
  }
  childEnv.NODE_ENV = "production";
  childEnv.NEXORA_DATABASE_TARGET = "production";
  childEnv.NEXORA_DATABASE_VERIFICATION = "1";
  return childEnv;
}

function runLocalDatabaseCommand(profile, command) {
  if (profile !== "production" || command !== "check") {
    console.error("Only the read-only production database check is available.");
    process.exitCode = 1;
    return;
  }

  const child = spawn(
    process.execPath,
    [path.join(backendRoot, "src/scripts/checkDatabase.js")],
    {
      cwd: backendRoot,
      env: buildProductionCheckEnvironment(),
      stdio: "inherit",
    },
  );
  child.on("error", () => {
    console.error("Could not start the read-only database check.");
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    process.exitCode = code === null ? 1 : code;
  });
}

if (require.main === module) {
  runLocalDatabaseCommand(process.argv[2], process.argv[3]);
}

module.exports = {
  buildProductionCheckEnvironment,
  runLocalDatabaseCommand,
};
