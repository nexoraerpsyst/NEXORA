const {
  loadAfterDatabasePreflight,
  startAfterDatabaseVerification,
} = require("./config/stagingVerification");
const startup = loadAfterDatabasePreflight(process.env, (verification) => ({
  app: require("./app"),
  verification,
}));
const app = startup.app;
const pool = require("./config/database");
const { logSanitizedDatabaseError } = require("./config/createDatabasePool");

const port = Number(process.env.PORT || 5000);

let server;

async function start() {
  try {
    await startAfterDatabaseVerification(
      pool,
      startup.verification,
      () => {
        console.log("Neon PostgreSQL connection established");
        server = app.listen(port, () => {
          console.log(`NEXORA backend listening on port ${port}`);
        });
        return server;
      },
    );
  } catch (error) {
    logSanitizedDatabaseError("Database connection failed", error);
    process.exitCode = 1;
  }
}

start();

async function shutdown(signal) {
  console.log(`${signal} received. Shutting down gracefully.`);

  if (server) {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  } else {
    pool.end().finally(() => process.exit(0));
  }

  setTimeout(async () => {
    await pool.end();
    process.exit(1);
  }, 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

