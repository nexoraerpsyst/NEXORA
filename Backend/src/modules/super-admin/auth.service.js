const bcrypt = require("bcrypt");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const pool = require("../../config/database");
const { sendPasswordResetEmail } = require("../../config/email");

const ACCESS_SECRET = () =>
  process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;

function hashSecret(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function createRefreshToken() {
  return crypto.randomBytes(48).toString("base64url");
}

function createAccessToken(superAdmin) {
  if (!ACCESS_SECRET()) {
    throw Object.assign(
      new Error("JWT_ACCESS_SECRET or JWT_SECRET is not configured"),
      { statusCode: 503 },
    );
  }

  return jwt.sign(
    {
      sub: superAdmin.id,
      principalType: "SUPER_ADMIN",
      role: superAdmin.role,
    },
    ACCESS_SECRET(),
    {
      expiresIn:
        process.env.JWT_ACCESS_EXPIRES_IN ||
        process.env.JWT_EXPIRES_IN ||
        "15m",
    },
  );
}

async function createSession(client, superAdminId) {
  const refreshToken = createRefreshToken();
  const refreshTokenHash = hashSecret(refreshToken);
  const expiresAt = new Date(
    Date.now() +
      (process.env.JWT_REFRESH_EXPIRES_IN_SECONDS
        ? Number(process.env.JWT_REFRESH_EXPIRES_IN_SECONDS) * 1000
        : 7 * 24 * 60 * 60 * 1000),
  );

  await client.query(
    `
      INSERT INTO super_admin_sessions
        (super_admin_id, refresh_token_hash, expires_at)
      VALUES ($1, $2, $3)
    `,
    [superAdminId, refreshTokenHash, expiresAt],
  );

  return refreshToken;
}

async function login(identity, password, audit = {}) {
  const normalizedIdentity = String(identity || "").trim();
  if (!normalizedIdentity || !password) {
    throw Object.assign(new Error("Username and password are required"), {
      statusCode: 400,
    });
  }

  const result = await pool.query(
    `
      SELECT id, full_name, username, email, password_hash, role, status
      FROM super_admins
      WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)
      LIMIT 1
    `,
    [normalizedIdentity],
  );

  if (result.rowCount === 0) {
    throw Object.assign(new Error("Invalid username or password"), {
      statusCode: 401,
    });
  }

  const superAdmin = result.rows[0];
  if (superAdmin.status !== "ACTIVE") {
    throw Object.assign(new Error("Super Admin account is inactive"), {
      statusCode: 403,
    });
  }

  const passwordMatches = await bcrypt.compare(password, superAdmin.password_hash);
  if (!passwordMatches) {
    throw Object.assign(new Error("Invalid username or password"), {
      statusCode: 401,
    });
  }

  const client = await pool.connect();
  let refreshToken;
  try {
    await client.query("BEGIN");
    refreshToken = await createSession(client, superAdmin.id);
    await client.query(
      "UPDATE super_admins SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1",
      [superAdmin.id],
    );
    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, action, module, description, ip_address, user_agent)
        VALUES ($1, 'LOGIN', 'AUTHENTICATION', 'Super Admin logged in', $2, $3)
      `,
      [superAdmin.id, audit.ipAddress || null, audit.userAgent || null],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  return {
    accessToken: createAccessToken(superAdmin),
    refreshToken,
    superAdmin: {
      id: superAdmin.id,
      fullName: superAdmin.full_name,
      username: superAdmin.username,
      email: superAdmin.email,
      role: superAdmin.role,
    },
  };
}

async function refresh(refreshToken) {
  const refreshTokenHash = hashSecret(refreshToken);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const sessionResult = await client.query(
      `
        SELECT s.id, s.super_admin_id, s.expires_at,
               a.full_name, a.username, a.email, a.role, a.status
        FROM super_admin_sessions s
        JOIN super_admins a ON a.id = s.super_admin_id
        WHERE s.refresh_token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > NOW()
        FOR UPDATE OF s
      `,
      [refreshTokenHash],
    );

    if (sessionResult.rowCount === 0) {
      await client.query("ROLLBACK");
      throw Object.assign(new Error("Invalid or expired refresh token"), {
        statusCode: 401,
      });
    }

    const session = sessionResult.rows[0];
    if (session.status !== "ACTIVE") {
      await client.query("ROLLBACK");
      throw Object.assign(new Error("Super Admin account is inactive"), {
        statusCode: 403,
      });
    }

    await client.query(
      "UPDATE super_admin_sessions SET revoked_at = NOW() WHERE id = $1",
      [session.id],
    );
    const nextRefreshToken = await createSession(client, session.super_admin_id);
    await client.query("COMMIT");

    const superAdmin = {
      id: session.super_admin_id,
      fullName: session.full_name,
      username: session.username,
      email: session.email,
      role: session.role,
    };

    return {
      accessToken: createAccessToken(superAdmin),
      refreshToken: nextRefreshToken,
      superAdmin: {
        id: superAdmin.id,
        fullName: superAdmin.fullName,
        username: superAdmin.username,
        email: superAdmin.email,
        role: superAdmin.role,
      },
    };
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch {}
    }
    throw error;
  } finally {
    client.release();
  }
}

async function logout(superAdminId, refreshToken) {
  if (refreshToken) {
    await pool.query(
      `
        UPDATE super_admin_sessions
        SET revoked_at = NOW()
        WHERE super_admin_id = $1
          AND refresh_token_hash = $2
          AND revoked_at IS NULL
      `,
      [superAdminId, hashSecret(refreshToken)],
    );
  } else {
    await pool.query(
      `
        UPDATE super_admin_sessions
        SET revoked_at = NOW()
        WHERE super_admin_id = $1
          AND revoked_at IS NULL
      `,
      [superAdminId],
    );
  }
}

async function forgotPassword(email) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const result = await pool.query(
    `
      SELECT id, full_name, email
      FROM super_admins
      WHERE LOWER(email) = $1 AND status = 'ACTIVE'
      LIMIT 1
    `,
    [normalizedEmail],
  );

  if (result.rowCount > 0) {
    const superAdmin = result.rows[0];
    const rawToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = hashSecret(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        `
          UPDATE super_admin_password_reset_tokens
          SET used_at = NOW()
          WHERE super_admin_id = $1
            AND used_at IS NULL
        `,
        [superAdmin.id],
      );
      await client.query(
        `
          INSERT INTO super_admin_password_reset_tokens
            (super_admin_id, token_hash, expires_at)
          VALUES ($1, $2, $3)
        `,
        [superAdmin.id, tokenHash, expiresAt],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
    const resetUrl = `${frontendUrl.replace(/\/$/, "")}/super-admin/reset-password?token=${encodeURIComponent(rawToken)}`;
    try {
      await sendPasswordResetEmail(superAdmin.email, superAdmin.full_name, resetUrl);
    } catch (error) {
      try {
        await pool.query(
          `
            UPDATE super_admin_password_reset_tokens
            SET used_at = NOW()
            WHERE super_admin_id = $1
              AND token_hash = $2
              AND used_at IS NULL
          `,
          [superAdmin.id, tokenHash],
        );
      } catch {
        console.error("Could not invalidate an undelivered Super Admin reset token.");
      }
      const response = String(error.response || "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email redacted]")
        .replace(/([?&]token=)[^&\s"'<>]+/gi, "$1[redacted]")
        .replace(/\b(password|pass|key|token)=\S+/gi, "$1=[redacted]")
        .slice(0, 300);
      console.error(
        "Super Admin password reset email delivery failed:",
        JSON.stringify({
          code: error.code || "EMAIL_DELIVERY_ERROR",
          responseCode: error.responseCode || null,
          command: error.command || null,
          response: response || null,
        }),
      );
    }
  }
}

async function resetPassword(token, newPassword) {
  const tokenHash = hashSecret(token);
  const passwordHash = await bcrypt.hash(newPassword, 12);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await client.query(
      `
        SELECT super_admin_id
        FROM super_admin_password_reset_tokens
        WHERE token_hash = $1
          AND used_at IS NULL
          AND expires_at > NOW()
        FOR UPDATE
      `,
      [tokenHash],
    );

    if (result.rowCount === 0) {
      throw Object.assign(new Error("Reset token is invalid or has expired"), {
        statusCode: 400,
      });
    }

    const superAdminId = result.rows[0].super_admin_id;
    await client.query(
      "UPDATE super_admin_password_reset_tokens SET used_at = NOW() WHERE token_hash = $1",
      [tokenHash],
    );
    await client.query(
      "UPDATE super_admins SET password_hash = $1, updated_at = NOW() WHERE id = $2",
      [passwordHash, superAdminId],
    );
    await client.query(
      "UPDATE super_admin_sessions SET revoked_at = NOW() WHERE super_admin_id = $1 AND revoked_at IS NULL",
      [superAdminId],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function changePassword(superAdminId, currentPassword, newPassword) {
  const result = await pool.query(
    "SELECT password_hash FROM super_admins WHERE id = $1",
    [superAdminId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Super Admin not found"), { statusCode: 404 });
  }

  const matches = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
  if (!matches) {
    throw Object.assign(new Error("Current password is incorrect"), {
      statusCode: 401,
    });
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE super_admins SET password_hash = $1, updated_at = NOW() WHERE id = $2",
      [passwordHash, superAdminId],
    );
    await client.query(
      "UPDATE super_admin_sessions SET revoked_at = NOW() WHERE super_admin_id = $1 AND revoked_at IS NULL",
      [superAdminId],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  login,
  refresh,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
};
