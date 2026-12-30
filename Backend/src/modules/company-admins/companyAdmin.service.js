const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("../../config/database");
const { sendCompanyAdminWelcomeEmail } = require("../../config/email");
const { generateTemporaryPassword } = require("./credentials");
const { assertPasswordPolicy } = require("../system-settings/settings.service");

function mapAdmin(row) {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    phoneNumber: row.phone_number,
    role: row.role,
    status: row.account_status,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    companyCode: row.company_code,
    companyName: row.company_name,
  };
}

function emailLoginUrl() {
  const frontendUrl = (
    process.env.FRONTEND_URL ||
    process.env.VITE_FRONTEND_URL ||
    "http://localhost:5173"
  ).replace(/\/$/, "");
  return `${frontendUrl}/login`;
}

async function deliverInitialCredentials(admin, temporaryPassword) {
  try {
    await sendCompanyAdminWelcomeEmail({
      email: admin.email,
      fullName: admin.full_name,
      companyName: admin.company_name,
      companyCode: admin.company_code,
      verificationCode: admin.verification_code,
      username: admin.username,
      temporaryPassword,
      loginUrl: emailLoginUrl(),
    });
    return { status: "SENT" };
  } catch (error) {
    console.error("Company System Admin welcome email delivery failed", {
      code: error.code || "EMAIL_DELIVERY_FAILED",
      responseCode: error.responseCode || null,
      command: error.command || null,
      response: error.response || null,
    });
    return {
      status: "FAILED",
      message:
        "The welcome email could not be delivered. Re-create the initial password to retry delivery.",
    };
  }
}

async function listCompanyAdmins(options = {}) {
  const values = [];
  const filters = ["a.role = 'COMPANY_SYSTEM_ADMIN'"];
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    filters.push(
      `(a.full_name ILIKE $1 OR a.username ILIKE $1 OR a.email ILIKE $1 OR c.company_name ILIKE $1 OR c.company_code ILIKE $1)`,
    );
  }
  if (options.companyId) {
    values.push(options.companyId);
    filters.push(`a.company_id = $${values.length}`);
  }
  if (options.status) {
    values.push(options.status);
    filters.push(`a.account_status = $${values.length}`);
  }
  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const countResult = await pool.query(
    `
      SELECT COUNT(*)::int AS total
      FROM company_admins a
      JOIN companies c ON c.id = a.company_id
      ${whereClause}
    `,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `
      SELECT a.id, a.company_id, a.full_name, a.username, a.email,
             a.phone_number, a.role, a.account_status, a.must_change_password,
             a.last_login_at, a.created_at, c.company_code, c.company_name
      FROM company_admins a
      JOIN companies c ON c.id = a.company_id
      ${whereClause}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );
  const total = countResult.rows[0].total;
  return {
    admins: result.rows.map(mapAdmin),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getCompanyAdminById(adminId) {
  const result = await pool.query(
    `
      SELECT a.id, a.company_id, a.full_name, a.username, a.email,
             a.phone_number, a.role, a.account_status, a.must_change_password,
             a.last_login_at, a.created_at, c.company_code, c.company_name
      FROM company_admins a
      JOIN companies c ON c.id = a.company_id
      WHERE a.id = $1 AND a.role = 'COMPANY_SYSTEM_ADMIN'
    `,
    [adminId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Company System Administrator not found"), {
      statusCode: 404,
    });
  }
  return mapAdmin(result.rows[0]);
}

async function getCompanySystemAdminByCompanyId(companyId) {
  const company = await pool.query(
    "SELECT id FROM companies WHERE id = $1",
    [companyId],
  );
  if (company.rowCount === 0) {
    throw Object.assign(new Error("Company not found"), { statusCode: 404 });
  }
  const result = await pool.query(
    `SELECT a.id, a.company_id, a.full_name, a.username, a.email,
            a.phone_number, a.role, a.account_status, a.must_change_password,
            a.last_login_at, a.created_at, c.company_code, c.company_name
     FROM company_admins a
     JOIN companies c ON c.id = a.company_id
     WHERE a.company_id = $1 AND a.role = 'COMPANY_SYSTEM_ADMIN'
     ORDER BY a.created_at, a.id
     LIMIT 2`,
    [companyId],
  );
  if (result.rowCount > 1) {
    throw Object.assign(
      new Error("This company has multiple System Admin accounts; resolve the duplicate assignment first"),
      { statusCode: 409 },
    );
  }
  return result.rowCount ? mapAdmin(result.rows[0]) : null;
}

async function createCompanySystemAdmin(companyId, input, audit = {}) {
  const temporaryPassword = generateTemporaryPassword(64);
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);
  const client = await pool.connect();
  let transactionStarted = false;
  let createdAdmin;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const companyResult = await client.query(
      `SELECT id, company_code, company_name, verification_code
       FROM companies WHERE id = $1 FOR UPDATE`,
      [companyId],
    );
    if (companyResult.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }
    const company = companyResult.rows[0];
    const existing = await client.query(
      `SELECT id FROM company_admins
       WHERE company_id = $1 AND role = 'COMPANY_SYSTEM_ADMIN'
       LIMIT 1 FOR UPDATE`,
      [companyId],
    );
    if (existing.rowCount > 0) {
      throw Object.assign(
        new Error("This company already has an assigned System Admin"),
        { statusCode: 409 },
      );
    }

    await assertPasswordPolicy(companyId, temporaryPassword, client);
    const inserted = await client.query(
      `INSERT INTO company_admins (
         company_id, full_name, username, email, phone_number, password_hash,
         role, account_status, must_change_password, initial_password_created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6,
               'COMPANY_SYSTEM_ADMIN', 'ACTIVE', TRUE, NOW())
       RETURNING id, company_id, full_name, username, email, phone_number, role,
                 account_status, must_change_password, last_login_at, created_at`,
      [
        companyId,
        input.fullName.trim(),
        input.username.trim(),
        input.email.trim().toLowerCase(),
        String(input.phoneNumber || "").trim() || null,
        passwordHash,
      ],
    );
    createdAdmin = {
      ...inserted.rows[0],
      company_code: company.company_code,
      company_name: company.company_name,
      verification_code: company.verification_code,
    };
    await client.query(
      `INSERT INTO super_admin_audit_logs
         (super_admin_id, company_id, action, module, description, ip_address, user_agent)
       VALUES ($1, $2, 'COMPANY_SYSTEM_ADMIN_CREATED', 'COMPANY_ADMIN_MANAGEMENT',
               $3, $4, $5)`,
      [
        audit.superAdminId || null,
        companyId,
        `Created the Company System Administrator for ${company.company_code}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );
    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw Object.assign(
        new Error("The username or email is already assigned within this company"),
        { statusCode: 409 },
      );
    }
    throw error;
  } finally {
    client.release();
  }

  const emailDelivery = await deliverInitialCredentials(
    createdAdmin,
    temporaryPassword,
  );
  return { admin: mapAdmin(createdAdmin), emailDelivery };
}

async function updateCompanySystemAdminProfile(adminId, input, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await client.query(
      `SELECT a.id, a.company_id
       FROM company_admins a
       WHERE a.id = $1 AND a.role = 'COMPANY_SYSTEM_ADMIN'
       FOR UPDATE`,
      [adminId],
    );
    if (existing.rowCount === 0) {
      throw Object.assign(new Error("Company System Administrator not found"), {
        statusCode: 404,
      });
    }
    const companyId = existing.rows[0].company_id;
    const updated = await client.query(
      `UPDATE company_admins
       SET full_name = $1, username = $2, email = $3, phone_number = $4,
           updated_at = NOW()
       WHERE id = $5 AND company_id = $6
       RETURNING id, company_id, full_name, username, email, phone_number,
                 role, account_status, must_change_password, last_login_at, created_at`,
      [
        input.fullName.trim(),
        input.username.trim(),
        input.email.trim().toLowerCase(),
        String(input.phoneNumber || "").trim() || null,
        adminId,
        companyId,
      ],
    );
    await client.query(
      `INSERT INTO super_admin_audit_logs
         (super_admin_id, company_id, action, module, description, ip_address, user_agent)
       VALUES ($1, $2, 'COMPANY_SYSTEM_ADMIN_PROFILE_UPDATED',
               'COMPANY_ADMIN_MANAGEMENT', $3, $4, $5)`,
      [
        audit.superAdminId || null,
        companyId,
        `Updated the profile for Company System Administrator ${updated.rows[0].username}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );
    const company = await client.query(
      "SELECT company_code, company_name FROM companies WHERE id = $1",
      [companyId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return mapAdmin({ ...updated.rows[0], ...company.rows[0] });
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw Object.assign(
        new Error("The username or email is already assigned within this company"),
        { statusCode: 409 },
      );
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateCompanyAdminStatus(adminId, status, audit = {}, companyId = null) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const companyFilter = companyId === null ? "" : "AND company_id::text = $3";
    const values = companyId === null
      ? [status, adminId]
      : [status, adminId, companyId];
    const result = await client.query(
      `
        UPDATE company_admins
        SET account_status = $1, updated_at = NOW()
        WHERE id = $2 AND role = 'COMPANY_SYSTEM_ADMIN' ${companyFilter}
        RETURNING id, company_id, full_name, username, email,
                  phone_number, role, account_status, must_change_password,
                  last_login_at, created_at
      `,
      values,
    );
    if (result.rowCount === 0) {
      throw Object.assign(new Error("Company System Administrator not found"), {
        statusCode: 404,
      });
    }

    const admin = result.rows[0];
    if (status !== "ACTIVE") {
      await client.query(
        `
          UPDATE company_admin_sessions
          SET revoked_at = NOW()
          WHERE company_admin_id = $1 AND revoked_at IS NULL
        `,
        [admin.id],
      );
      await client.query(
        `
          UPDATE company_admin_password_reset_tokens
          SET used_at = NOW()
          WHERE company_admin_id = $1 AND used_at IS NULL
        `,
        [admin.id],
      );
    }
    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, company_id, action, module, description, ip_address, user_agent)
        VALUES ($1, $2, 'COMPANY_SYSTEM_ADMIN_STATUS_UPDATED',
                'COMPANY_ADMIN_MANAGEMENT', $3, $4, $5)
      `,
      [
        audit.superAdminId || null,
        admin.company_id,
        `Set Company System Administrator ${admin.username} status to ${status}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );
    const companyResult = await client.query(
      "SELECT company_code, company_name FROM companies WHERE id = $1",
      [admin.company_id],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return mapAdmin({ ...admin, ...companyResult.rows[0] });
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function recreateInitialPassword(adminId, companyId, audit = {}) {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);
  const client = await pool.connect();
  let transactionStarted = false;
  let admin;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await client.query(
      `
        SELECT a.id, a.company_id, a.full_name, a.username, a.email,
               a.account_status, c.company_name, c.company_code,
               c.verification_code
        FROM company_admins a
        JOIN companies c ON c.id = a.company_id
        WHERE a.id = $1 AND a.company_id = $2
          AND a.role = 'COMPANY_SYSTEM_ADMIN'
        FOR UPDATE OF a
      `,
      [adminId, companyId],
    );
    if (result.rowCount === 0) {
      throw Object.assign(
        new Error("Company System Administrator does not belong to this company"),
        { statusCode: 404 },
      );
    }
    admin = result.rows[0];
    if (admin.account_status !== "ACTIVE") {
      throw Object.assign(
        new Error("Activate the administrator account before recreating its initial password"),
        { statusCode: 409 },
      );
    }

    await client.query(
      `
        UPDATE company_admins
        SET password_hash = $1, must_change_password = TRUE,
            initial_password_created_at = NOW(), updated_at = NOW()
        WHERE id = $2
      `,
      [passwordHash, admin.id],
    );
    await client.query(
      `
        UPDATE company_admin_sessions
        SET revoked_at = NOW()
        WHERE company_admin_id = $1 AND revoked_at IS NULL
      `,
      [admin.id],
    );
    await client.query(
      `
        UPDATE company_admin_password_reset_tokens
        SET used_at = NOW()
        WHERE company_admin_id = $1 AND used_at IS NULL
      `,
      [admin.id],
    );
    await client.query(
      `
        INSERT INTO super_admin_audit_logs
          (super_admin_id, company_id, action, module, description, ip_address, user_agent)
        VALUES ($1, $2, 'COMPANY_SYSTEM_ADMIN_INITIAL_PASSWORD_RECREATED',
                'COMPANY_ADMIN_MANAGEMENT', $3, $4, $5)
      `,
      [
        audit.superAdminId || null,
        admin.company_id,
        `Re-created the initial password for Company System Administrator ${admin.username}`,
        audit.ipAddress || null,
        audit.userAgent || null,
      ],
    );
    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const emailDelivery = await deliverInitialCredentials(admin, temporaryPassword);
  return {
    admin: {
      id: String(admin.id),
      companyId: String(admin.company_id),
      fullName: admin.full_name,
      username: admin.username,
      email: admin.email,
      companyCode: admin.company_code,
      companyName: admin.company_name,
    },
    emailDelivery,
  };
}

async function authenticateCompanyAdmin(req, res, next) {
  const authorization = req.get("authorization");
  const token =
    authorization && authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : null;
  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Company System Administrator authentication required",
    });
  }
  const accessSecret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!accessSecret) {
    return res.status(503).json({
      success: false,
      message: "Authentication service is not configured",
    });
  }

  try {
    const payload = jwt.verify(token, accessSecret);
    if (payload.principalType !== "COMPANY_ADMIN" || !payload.sessionId) {
      return res.status(403).json({
        success: false,
        message: "Company System Administrator access required",
      });
    }
    const result = await pool.query(
      `
        SELECT a.id, a.company_id, a.full_name, a.username, a.email,
               a.role, a.account_status, a.must_change_password
        FROM company_admin_sessions s
        JOIN company_admins a ON a.id = s.company_admin_id
        JOIN companies c ON c.id = a.company_id
        WHERE s.id = $1 AND s.company_admin_id = $2
          AND s.revoked_at IS NULL AND s.expires_at > NOW()
          AND a.account_status = 'ACTIVE' AND c.company_status = 'ACTIVE'
          AND a.role IN ('COMPANY_SYSTEM_ADMIN', 'COMPANY_USER')
          AND c.subscription_status = 'ACTIVE'
          AND (c.subscription_start_date IS NULL OR c.subscription_start_date <= CURRENT_DATE)
          AND (c.subscription_expiry_date IS NULL OR c.subscription_expiry_date >= CURRENT_DATE)
      `,
      [payload.sessionId, payload.sub],
    );
    if (
      result.rowCount === 0 ||
      String(result.rows[0].company_id) !== String(payload.companyId)
    ) {
      return res.status(403).json({
        success: false,
        message: "Company administrator session is unavailable",
      });
    }
    req.companyAdmin = result.rows[0];
    req.companyAdmin.sessionId = payload.sessionId;
    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired access token",
      });
    }
    return next(error);
  }
}

module.exports = {
  listCompanyAdmins,
  getCompanyAdminById,
  getCompanySystemAdminByCompanyId,
  createCompanySystemAdmin,
  updateCompanySystemAdminProfile,
  updateCompanyAdminStatus,
  recreateInitialPassword,
  deliverInitialCredentials,
  authenticateCompanyAdmin,
};
