const pool = require("../../config/database");

function mapStore(row) {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    branchId: row.branch_id ? String(row.branch_id) : null,
    branchCode: row.branch_code || null,
    branchName: row.branch_name || null,
    storeCode: row.store_code,
    storeName: row.store_name,
    storeType: row.store_type,
    storeLocation: row.store_location || "",
    managerPersonId: row.manager_person_id ? String(row.manager_person_id) : null,
    managerName: row.manager_name || null,
    managerCode: row.manager_code || null,
    phone: row.phone || "",
    email: row.email || "",
    description: row.description || "",
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listDropdowns(companyId) {
  const [branches, managers] = await Promise.all([
    pool.query(
      `
        SELECT id, branch_code AS "branchCode", branch_name AS "branchName"
        FROM company_branches
        WHERE company_id = $1 AND status = 'ACTIVE'
        ORDER BY branch_name, branch_code
      `,
      [companyId],
    ),
    pool.query(
      `
        SELECT person.id, role.role_code AS "personCode",
               person.person_name AS "personName"
        FROM persons person
        JOIN person_business_roles role
          ON role.person_id = person.id
         AND role.company_id = person.company_id
        WHERE person.company_id = $1
          AND person.status = 'ACTIVE'
          AND role.role_type = 'EMPLOYEE'
          AND role.status = 'ACTIVE'
        ORDER BY person.person_name, role.role_code
      `,
      [companyId],
    ),
  ]);
  return { branches: branches.rows, managers: managers.rows };
}

async function listStores(companyId, options = {}) {
  const filters = ["store.company_id = $1"];
  const values = [companyId];
  const add = (sql, value) => {
    values.push(value);
    filters.push(sql.replace("?", `$${values.length}`));
  };
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    const parameter = `$${values.length}`;
    filters.push(
      `(store.store_code ILIKE ${parameter} OR store.store_name ILIKE ${parameter})`,
    );
  }
  if (options.storeType) add("store.store_type = ?", String(options.storeType).toUpperCase());
  if (options.status) add("store.status = ?", String(options.status).toUpperCase());

  const whereClause = `WHERE ${filters.join(" AND ")}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM stores store ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `
      SELECT store.id, store.company_id, store.branch_id,
             branch.branch_code, branch.branch_name,
             store.store_code, store.store_name, store.store_type,
             store.store_location, store.manager_person_id,
             COALESCE(manager_role.role_code, manager.person_code) AS manager_code,
             manager.person_name AS manager_name,
             store.phone, store.email, store.description, store.status,
             store.created_at, store.updated_at
      FROM stores store
      LEFT JOIN company_branches branch
        ON branch.id = store.branch_id AND branch.company_id = store.company_id
      LEFT JOIN persons manager
        ON manager.id = store.manager_person_id AND manager.company_id = store.company_id
      LEFT JOIN person_business_roles manager_role
        ON manager_role.person_id = manager.id
       AND manager_role.company_id = manager.company_id
       AND manager_role.role_type = 'EMPLOYEE'
      ${whereClause}
      ORDER BY store.created_at DESC, store.id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );
  const total = count.rows[0].total;
  return {
    stores: result.rows.map(mapStore),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getStore(companyId, storeId) {
  const result = await pool.query(
    `
      SELECT store.id, store.company_id, store.branch_id,
             branch.branch_code, branch.branch_name,
             store.store_code, store.store_name, store.store_type,
             store.store_location, store.manager_person_id,
             COALESCE(manager_role.role_code, manager.person_code) AS manager_code,
             manager.person_name AS manager_name,
             store.phone, store.email, store.description, store.status,
             store.created_at, store.updated_at
      FROM stores store
      LEFT JOIN company_branches branch
        ON branch.id = store.branch_id AND branch.company_id = store.company_id
      LEFT JOIN persons manager
        ON manager.id = store.manager_person_id AND manager.company_id = store.company_id
      LEFT JOIN person_business_roles manager_role
        ON manager_role.person_id = manager.id
       AND manager_role.company_id = manager.company_id
       AND manager_role.role_type = 'EMPLOYEE'
      WHERE store.company_id = $1 AND store.id = $2
    `,
    [companyId, storeId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Store not found"), { statusCode: 404 });
  }
  return mapStore(result.rows[0]);
}

async function createStore(companyId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    if (input.branchId) {
      const branch = await client.query(
        "SELECT id FROM company_branches WHERE id = $1 AND company_id = $2",
        [input.branchId, companyId],
      );
      if (branch.rowCount === 0) {
        throw Object.assign(new Error("Branch does not belong to this company"), { statusCode: 400 });
      }
    }
    if (input.managerPersonId) {
      const manager = await client.query(
        `
          SELECT person.id
          FROM persons person
          JOIN person_business_roles role
            ON role.person_id = person.id
           AND role.company_id = person.company_id
          WHERE person.id = $1 AND person.company_id = $2
            AND person.status = 'ACTIVE'
            AND role.role_type = 'EMPLOYEE' AND role.status = 'ACTIVE'
        `,
        [input.managerPersonId, companyId],
      );
      if (manager.rowCount === 0) {
        throw Object.assign(new Error("Store manager must be an active employee of this company"), { statusCode: 400 });
      }
    }
    const existing = await client.query(
      `
        SELECT COALESCE(
          MAX((regexp_match(store_code, '^STO-[A-Z0-9]+-([0-9]+)$'))[1]::BIGINT),
          0
        )::TEXT AS highest_number
        FROM stores
        WHERE company_id = $1 AND store_code ~ '^STO-[A-Z0-9]+-([0-9]+)$'
      `,
      [companyId],
    );
    await client.query(
      "INSERT INTO store_code_sequences (company_id, last_number) VALUES ($1, 0) ON CONFLICT (company_id) DO NOTHING",
      [companyId],
    );
    const sequence = await client.query(
      `
        UPDATE store_code_sequences
        SET last_number = GREATEST(last_number, $2::BIGINT) + 1,
            updated_at = NOW()
        WHERE company_id = $1
        RETURNING last_number
      `,
      [companyId, existing.rows[0]?.highest_number || "0"],
    );
    const company = await client.query(
      "SELECT company_code FROM companies WHERE id = $1",
      [companyId],
    );
    const storeCode =
      `STO-${company.rows[0].company_code}-${String(sequence.rows[0].last_number).padStart(5, "0")}`;
    const result = await client.query(
      `
        INSERT INTO stores (
          company_id, branch_id, store_code, store_name, store_type,
          store_location, manager_person_id, phone, email, description, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
      `,
      [
        companyId,
        input.branchId || null,
        storeCode,
        input.storeName.trim(),
        input.storeType.toUpperCase(),
        input.storeLocation?.trim() || null,
        input.managerPersonId || null,
        input.phone?.trim() || null,
        input.email?.trim().toLowerCase() || null,
        input.description?.trim() || null,
        (input.status || "ACTIVE").toUpperCase(),
      ],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return await getStore(companyId, result.rows[0].id);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A store with this code or name already exists";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateStore(companyId, storeId, input) {
  const existing = await pool.query(
    "SELECT id, status FROM stores WHERE id = $1 AND company_id = $2",
    [storeId, companyId],
  );
  if (existing.rowCount === 0) {
    throw Object.assign(new Error("Store not found"), { statusCode: 404 });
  }
  if (input.branchId) {
    const branch = await pool.query(
      "SELECT id FROM company_branches WHERE id = $1 AND company_id = $2",
      [input.branchId, companyId],
    );
    if (branch.rowCount === 0) {
      throw Object.assign(new Error("Branch does not belong to this company"), { statusCode: 400 });
    }
  }
  if (input.managerPersonId) {
    const manager = await pool.query(
      `
        SELECT person.id
        FROM persons person
        JOIN person_business_roles role
          ON role.person_id = person.id
         AND role.company_id = person.company_id
        WHERE person.id = $1 AND person.company_id = $2
          AND person.status = 'ACTIVE'
          AND role.role_type = 'EMPLOYEE' AND role.status = 'ACTIVE'
      `,
      [input.managerPersonId, companyId],
    );
    if (manager.rowCount === 0) {
      throw Object.assign(new Error("Store manager must be an active employee of this company"), { statusCode: 400 });
    }
  }
  const result = await pool.query(
    `
      UPDATE stores
      SET branch_id = $1, store_name = $2, store_type = $3,
          store_location = $4, manager_person_id = $5, phone = $6,
          email = $7, description = $8, status = $9, updated_at = NOW()
      WHERE id = $10 AND company_id = $11
      RETURNING id
    `,
    [
      input.branchId || null,
      input.storeName.trim(),
      input.storeType.toUpperCase(),
      input.storeLocation?.trim() || null,
      input.managerPersonId || null,
      input.phone?.trim() || null,
      input.email?.trim().toLowerCase() || null,
      input.description?.trim() || null,
      (input.status || existing.rows[0].status).toUpperCase(),
      storeId,
      companyId,
    ],
  );
  return await getStore(companyId, result.rows[0].id);
}

async function setStoreStatus(companyId, storeId, status) {
  const result = await pool.query(
    "UPDATE stores SET status = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3 RETURNING id",
    [status, storeId, companyId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Store not found"), { statusCode: 404 });
  }
  return await getStore(companyId, result.rows[0].id);
}

async function deleteStore(companyId, storeId) {
  const existing = await pool.query(
    "SELECT id FROM stores WHERE id = $1 AND company_id = $2",
    [storeId, companyId],
  );
  if (existing.rowCount === 0) {
    throw Object.assign(new Error("Store not found"), { statusCode: 404 });
  }
  const references = await pool.query(
    `
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('store_id', 'source_store_id', 'destination_store_id')
    `,
  );
  for (const reference of references.rows) {
    const table = reference.table_name.replace(/[^a-zA-Z0-9_]/g, "");
    const column = reference.column_name.replace(/[^a-zA-Z0-9_]/g, "");
    const usage = await pool.query(
      `SELECT 1 FROM "${table}" WHERE "${column}" = $1 LIMIT 1`,
      [storeId],
    );
    if (usage.rowCount > 0) {
      throw Object.assign(
        new Error("This store is used by inventory records or transactions and cannot be deleted"),
        { statusCode: 409 },
      );
    }
  }
  await pool.query(
    "DELETE FROM stores WHERE id = $1 AND company_id = $2",
    [storeId, companyId],
  );
  return { deleted: true };
}

module.exports = {
  listDropdowns,
  listStores,
  getStore,
  createStore,
  updateStore,
  setStoreStatus,
  deleteStore,
};
