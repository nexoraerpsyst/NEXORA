const { spawn } = require("node:child_process");
const {
  backendRoot,
  buildProductionServerEnvironment,
  readProductionEnvironment,
  validateProductionServerEnvironment,
} = require("./productionServerEnvironment");

function runProductionServer() {
  const childEnv = buildProductionServerEnvironment(
    process.env,
    readProductionEnvironment(),
  );
  if (!validateProductionServerEnvironment(childEnv)) {
    process.exitCode = 1;
    return;
  }

  const child = spawn(
    process.execPath,
    ["src/server.js"],
    {
      cwd: backendRoot,
      env: childEnv,
      stdio: "inherit",
    },
  );

  child.on("error", () => {
    console.error("Could not start the production-configured server.");
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    process.exitCode = code === null ? 1 : code;
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }
}

if (require.main === module) {
  runProductionServer();
}

module.exports = { runProductionServer };
