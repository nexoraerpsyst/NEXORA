const bcrypt = require("bcrypt");
const crypto = require("crypto");
const pool = require("../../config/database");

async function generateAdminCode(client) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const adminCode = `SA-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const result = await client.query(
      "SELECT 1 FROM super_admins WHERE admin_code = $1",
      [adminCode],
    );
    if (result.rowCount === 0) return adminCode;
  }

  throw new Error("Could not generate a unique Super Admin code");
}

async function createInitialSuperAdmin(input) {
  const fullName = input.full_name.trim();
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1), $2)",
      ["nexora:super-admin:initial-setup", 1],
    );

    const countResult = await client.query(
      "SELECT COUNT(*)::int AS account_count FROM super_admins",
    );
    if (countResult.rows[0].account_count > 0) {
      throw Object.assign(
        new Error("Initial Super Admin setup has already been completed"),
        { statusCode: 409 },
      );
    }

    const duplicate = await client.query(
      `
        SELECT 1
        FROM super_admins
        WHERE LOWER(username) = $1 OR LOWER(email) = $2
        LIMIT 1
      `,
      [username, email],
    );
    if (duplicate.rowCount > 0) {
      throw Object.assign(
        new Error("A Super Admin with that username or email already exists"),
        { statusCode: 409 },
      );
    }

    const adminCode = await generateAdminCode(client);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const result = await client.query(
      `
        INSERT INTO super_admins
          (admin_code, full_name, username, email, password_hash, role, status)
        VALUES ($1, $2, $3, $4, $5, 'SUPER_ADMIN', 'ACTIVE')
        RETURNING
          id,
          admin_code AS "adminCode",
          full_name AS "fullName",
          username,
          email,
          role,
          status,
          created_at AS "createdAt"
      `,
      [adminCode, fullName, username, email, passwordHash],
    );

    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (action, module, description)
        VALUES (
          'INITIAL_SUPER_ADMIN_CREATED',
          'SUPER_ADMIN_SETUP',
          'Initial Super Admin account created through secure setup'
        )
      `,
    );

    await client.query("COMMIT");
    transactionStarted = false;
    return result.rows[0];
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
      transactionStarted = false;
    }
    if (error.code === "23505") {
      throw Object.assign(
        new Error("A Super Admin with that username, email, or admin code already exists"),
        { statusCode: 409 },
      );
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { createInitialSuperAdmin };
