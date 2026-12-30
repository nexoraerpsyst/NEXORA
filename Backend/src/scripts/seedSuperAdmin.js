const bcrypt = require("bcrypt");
const pool = require("../config/database");
const { logSanitizedDatabaseError } = require("../config/createDatabasePool");
const {
  assertProductionWriteAuthorization,
} = require("../config/productionWriteAuthorization");

async function seedSuperAdmin() {
  assertProductionWriteAuthorization();
  const fullName = process.env.INITIAL_SUPER_ADMIN_NAME;
  const username = process.env.INITIAL_SUPER_ADMIN_USERNAME;
  const email = process.env.INITIAL_SUPER_ADMIN_EMAIL;
  const password = process.env.INITIAL_SUPER_ADMIN_PASSWORD;

  if (!fullName || !username || !email || !password) {
    throw new Error(
      "INITIAL_SUPER_ADMIN_NAME, INITIAL_SUPER_ADMIN_USERNAME, INITIAL_SUPER_ADMIN_EMAIL, and INITIAL_SUPER_ADMIN_PASSWORD are required",
    );
  }

  if (password.length < 14) {
    throw new Error("INITIAL_SUPER_ADMIN_PASSWORD must contain at least 14 characters");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `
      INSERT INTO super_admins
        (admin_code, full_name, username, email, password_hash, role, status)
      VALUES ('SA001', $1, $2, $3, $4, 'SUPER_ADMIN', 'ACTIVE')
      ON CONFLICT (username) DO NOTHING
    `,
    [fullName, username, email, passwordHash],
  );

  console.log("Controlled Super Admin seed completed. The plaintext password was not stored.");
}

seedSuperAdmin()
  .catch((error) => {
    logSanitizedDatabaseError("Super Admin seed failed", error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
