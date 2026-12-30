const { spawn } = require("node:child_process");
const {
  backendRoot,
  buildProductionServerEnvironment,
  readProductionEnvironment,
  validateProductionServerEnvironment,
} = require("./productionServerEnvironment");

function runDevelopmentServer() {
  const childEnv = buildProductionServerEnvironment(
    process.env,
    readProductionEnvironment(),
  );
  if (!validateProductionServerEnvironment(childEnv)) {
    process.exitCode = 1;
    return;
  }

  const nodemon = require.resolve("nodemon/bin/nodemon.js");
  const child = spawn(
    process.execPath,
    [nodemon, "src/server.js"],
    {
      cwd: backendRoot,
      env: childEnv,
      stdio: "inherit",
    },
  );

  child.on("error", () => {
    console.error("Could not start the development server.");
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
  runDevelopmentServer();
}

module.exports = { runDevelopmentServer };
