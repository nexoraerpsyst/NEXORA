const { createDatabasePool } = require("./createDatabasePool");
const pool = createDatabasePool();

async function testDatabaseConnection() {
  let client;
  try {
    client = await pool.connect();
    await client.query("SELECT 1");
  } catch (error) {
    const connectionError = new Error("Database connectivity check failed.");
    if (
      error &&
      typeof error.code === "string" &&
      /^[A-Za-z0-9_]{1,16}$/.test(error.code)
    ) {
      connectionError.code = error.code;
    }
    throw connectionError;
  } finally {
    if (client) {
      client.release();
    }
  }
}

module.exports = pool;
module.exports.testDatabaseConnection = testDatabaseConnection;
