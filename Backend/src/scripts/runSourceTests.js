const { spawnSync } = require("node:child_process");
const path = require("node:path");

const backendRoot = path.resolve(__dirname, "..", "..");
const SAFE_TEST_ENVIRONMENT_VARIABLES = [
  "PATH",
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
];

function buildSourceTestEnvironment(env = process.env) {
  const childEnv = {};
  for (const name of SAFE_TEST_ENVIRONMENT_VARIABLES) {
    if (env[name] !== undefined) childEnv[name] = env[name];
  }
  delete childEnv.NEXORA_RUN_DB_INTEGRATION;
  return childEnv;
}

function runSourceTests(args = process.argv.slice(2)) {
  const result = spawnSync(process.execPath, ["--test", ...args], {
    cwd: backendRoot,
    env: buildSourceTestEnvironment(),
    stdio: "inherit",
  });
  if (result.error) {
    console.error("Could not start the isolated source test suite.");
    process.exitCode = 1;
  } else {
    process.exitCode = result.status === null ? 1 : result.status;
  }
}

if (require.main === module) {
  runSourceTests();
}

module.exports = { buildSourceTestEnvironment, runSourceTests };
