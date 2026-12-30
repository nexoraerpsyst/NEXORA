

const crypto = require("crypto");
const bcrypt = require("bcrypt");
const pool = require("../../config/database");
const {
  assertProductionWriteAuthorization,
} = require("../../config/productionWriteAuthorization");

function readInitialAccount() {
  const fullName = String(process.env.INITIAL_SUPER_ADMIN_NAME || "").trim();
  const username = String(process.env.INITIAL_SUPER_ADMIN_USERNAME || "")
    .trim()
    .toLowerCase();
  const email = String(process.env.INITIAL_SUPER_ADMIN_EMAIL || "")
    .trim()
    .toLowerCase();
  const password = process.env.INITIAL_SUPER_ADMIN_PASSWORD || "";

  if (!fullName || !username || !email || !password) {
    throw new Error(
      "Set INITIAL_SUPER_ADMIN_NAME, INITIAL_SUPER_ADMIN_USERNAME, INITIAL_SUPER_ADMIN_EMAIL, and INITIAL_SUPER_ADMIN_PASSWORD",
    );
  }
  if (fullName.length > 150) {
    throw new Error("INITIAL_SUPER_ADMIN_NAME must not exceed 150 characters");
  }
  if (username.length > 80) {
    throw new Error("INITIAL_SUPER_ADMIN_USERNAME must not exceed 80 characters");
  }
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("INITIAL_SUPER_ADMIN_EMAIL must be a valid email of 255 characters or fewer");
  }
  if (password.length < 4 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error(
      "INITIAL_SUPER_ADMIN_PASSWORD must contain at least 4 characters and no more than 72 UTF-8 bytes",
    );
  }

  return { fullName, username, email, password };
}

async function createAdminCode(client) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const adminCode = `SA-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const existing = await client.query(
      "SELECT 1 FROM super_admins WHERE admin_code = $1",
      [adminCode],
    );
    if (existing.rowCount === 0) return adminCode;
  }

  throw new Error("Could not generate a unique Super Admin code");
}

async function createSuperAdmin() {
  assertProductionWriteAuthorization();
  const account = readInitialAccount();
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("LOCK TABLE super_admins IN SHARE ROW EXCLUSIVE MODE");

    const existing = await client.query(
      `
        SELECT 1
        FROM super_admins
        WHERE LOWER(username) = $1 OR LOWER(email) = $2
        LIMIT 1
      `,
      [account.username, account.email],
    );

    if (existing.rowCount > 0) {
      await client.query("COMMIT");
      transactionStarted = false;
      return false;
    }

    const adminCode = await createAdminCode(client);
    const passwordHash = await bcrypt.hash(account.password, 12);

    await client.query(
      `
        INSERT INTO super_admins
          (admin_code, full_name, username, email, password_hash, role, status)
        VALUES ($1, $2, $3, $4, $5, 'SUPER_ADMIN', 'ACTIVE')
      `,
      [
        adminCode,
        account.fullName,
        account.username,
        account.email,
        passwordHash,
      ],
    );

    await client.query("COMMIT");
    transactionStarted = false;
    return true;
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
      transactionStarted = false;
    }
    throw error;
  } finally {
    client.release();
  }
}

async function run() {
  try {
    const created = await createSuperAdmin();
    console.log(
      created
        ? "Initial Super Admin created successfully."
        : "A matching Super Admin already exists. No account was changed.",
    );
  } catch {
    console.error(
      "Super Admin seed failed. Check the environment configuration and database schema.",
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  run();
}

module.exports = { createSuperAdmin, readInitialAccount, run };
