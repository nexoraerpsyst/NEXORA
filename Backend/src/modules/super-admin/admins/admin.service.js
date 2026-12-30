const crypto = require("crypto");
const bcrypt = require("bcrypt");
const pool = require("../../../config/database");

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

async function createSuperAdmin(input, audit = {}) {
  const fullName = input.fullName.trim();
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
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
      [username, email],
    );

    if (existing.rowCount > 0) {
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
          (super_admin_id, action, module, description, ip_address, user_agent)
        VALUES ($1, 'SUPER_ADMIN_CREATED', 'SUPER_ADMIN_MANAGEMENT',
                'Created a Super Admin account', $2, $3)
      `,
      [
        audit.superAdminId,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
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

module.exports = { createSuperAdmin };
