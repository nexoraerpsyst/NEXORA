const pool = require("../config/database");
const { logSanitizedDatabaseError } = require("../config/createDatabasePool");

async function checkDatabase() {
  const client = await pool.connect();

  try {
    const result = await client.query(
      "SELECT current_database() AS database_name, NOW() AS database_time",
    );
    console.log(
      `Database connection successful: ${result.rows[0].database_name} (${result.rows[0].database_time})`,
    );
  } finally {
    client.release();
    await pool.end();
  }
}

checkDatabase().catch((error) => {
  logSanitizedDatabaseError("Database connection failed", error);
  process.exitCode = 1;
});
