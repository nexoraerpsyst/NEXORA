const pool = require("../../config/database");

const UOM_SELECT = `
  SELECT u.id, u.company_id, u.uom_code, u.unit_name, u.unit_symbol,
         u.unit_category, u.base_unit_id, u.conversion_factor,
         u.is_base_unit, u.status, u.description, u.created_at, u.updated_at,
         base.uom_code AS base_uom_code,
         base.unit_name AS base_unit_name,
         base.unit_symbol AS base_unit_symbol
  FROM units_of_measure u
  LEFT JOIN units_of_measure base
    ON base.id = u.base_unit_id AND base.company_id = u.company_id
`;

function mapUom(row) {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    uomCode: row.uom_code,
    unitName: row.unit_name,
    unitSymbol: row.unit_symbol,
    unitCategory: row.unit_category,
    baseUnitId: row.base_unit_id ? String(row.base_unit_id) : null,
    baseUnitCode: row.base_uom_code || null,
    baseUnitName: row.base_unit_name || null,
    baseUnitSymbol: row.base_unit_symbol || null,
    conversionFactor: String(row.conversion_factor),
    isBaseUnit: row.is_base_unit,
    status: row.status,
    description: row.description || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listUoms(companyId, options = {}) {
  const filters = ["u.company_id = $1"];
  const values = [companyId];
  const addFilter = (sql, value) => {
    values.push(value);
    filters.push(sql.replace("?", `$${values.length}`));
  };
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    const parameter = `$${values.length}`;
    filters.push(
      `(u.uom_code ILIKE ${parameter} OR u.unit_name ILIKE ${parameter} OR u.unit_symbol ILIKE ${parameter})`,
    );
  }
  if (options.category) {
    addFilter("u.unit_category = ?", String(options.category).toUpperCase());
  }
  if (options.status) {
    addFilter("u.status = ?", String(options.status).toUpperCase());
  }
  const whereClause = `WHERE ${filters.join(" AND ")}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM units_of_measure u ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `
      ${UOM_SELECT}
      ${whereClause}
      ORDER BY u.created_at DESC NULLS LAST, u.id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );
  const total = count.rows[0].total;
  return {
    uoms: result.rows.map(mapUom),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

async function getUom(companyId, uomId, executor = pool) {
  const result = await executor.query(
    `${UOM_SELECT} WHERE u.company_id = $1 AND u.id = $2`,
    [companyId, uomId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Unit of measurement not found"), {
      statusCode: 404,
    });
  }
  return mapUom(result.rows[0]);
}

async function getBaseUnit(client, companyId, baseUnitId, category) {
  const result = await client.query(
    `
      SELECT id, unit_category
      FROM units_of_measure
      WHERE id = $1 AND company_id = $2
        AND is_base_unit = TRUE AND status = 'ACTIVE'
      FOR SHARE
    `,
    [baseUnitId, companyId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(
      new Error("The selected base unit is unavailable for this company"),
      { statusCode: 400 },
    );
  }
  if (result.rows[0].unit_category !== category) {
    throw Object.assign(
      new Error("The base unit must belong to the same unit category"),
      { statusCode: 400 },
    );
  }
}

async function createUom(companyId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const company = await client.query(
      "SELECT company_code FROM companies WHERE id = $1",
      [companyId],
    );
    if (company.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }
    const category = input.unitCategory.trim().toUpperCase();
    const isBaseUnit = input.isBaseUnit;
    if (!isBaseUnit) {
      await getBaseUnit(client, companyId, input.baseUnitId, category);
    }

    const existing = await client.query(
      `
        SELECT COALESCE(
          MAX((regexp_match(uom_code, '^UOM-[A-Z0-9]+-([0-9]+)$'))[1]::BIGINT),
          0
        )::TEXT AS highest_number
        FROM units_of_measure
        WHERE company_id = $1 AND uom_code ~ '^UOM-[A-Z0-9]+-([0-9]+)$'
      `,
      [companyId],
    );
    await client.query(
      `
        INSERT INTO uom_code_sequences (company_id, last_number)
        VALUES ($1, 0)
        ON CONFLICT (company_id) DO NOTHING
      `,
      [companyId],
    );
    const sequence = await client.query(
      `
        UPDATE uom_code_sequences
        SET last_number = GREATEST(last_number, $2::BIGINT) + 1,
            updated_at = NOW()
        WHERE company_id = $1
        RETURNING last_number
      `,
      [companyId, existing.rows[0]?.highest_number || "0"],
    );
    const uomCode =
      `UOM-${company.rows[0].company_code}-${String(sequence.rows[0].last_number).padStart(5, "0")}`;
    const inserted = await client.query(
      `
        INSERT INTO units_of_measure (
          company_id, uom_code, unit_name, unit_symbol, unit_category,
          base_unit_id, conversion_factor, is_base_unit, status, description
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10)
        RETURNING id
      `,
      [
        companyId,
        uomCode,
        input.unitName.trim(),
        input.unitSymbol.trim(),
        category,
        isBaseUnit ? null : input.baseUnitId,
        input.conversionFactor.trim(),
        isBaseUnit,
        (input.status || "ACTIVE").trim().toUpperCase(),
        input.description?.trim() || null,
      ],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return await getUom(companyId, inserted.rows[0].id);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A unit with the generated code already exists";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateUom(companyId, uomId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existingResult = await client.query(
      `
        SELECT id, unit_category, is_base_unit
        FROM units_of_measure
        WHERE id = $1 AND company_id = $2
        FOR UPDATE
      `,
      [uomId, companyId],
    );
    if (existingResult.rowCount === 0) {
      throw Object.assign(new Error("Unit of measurement not found"), {
        statusCode: 404,
      });
    }
    const existing = existingResult.rows[0];
    const category = input.unitCategory.trim().toUpperCase();
    if (
      existing.is_base_unit &&
      (category !== existing.unit_category || !input.isBaseUnit)
    ) {
      const references = await client.query(
        "SELECT 1 FROM units_of_measure WHERE company_id = $1 AND base_unit_id = $2 LIMIT 1",
        [companyId, uomId],
      );
      if (references.rowCount > 0) {
        throw Object.assign(
          new Error("Reassign units that use this base unit before changing its category or type"),
          { statusCode: 409 },
        );
      }
    }
    if (!input.isBaseUnit) {
      if (String(input.baseUnitId) === String(uomId)) {
        throw Object.assign(new Error("A unit cannot be its own base unit"), {
          statusCode: 400,
        });
      }
      await getBaseUnit(client, companyId, input.baseUnitId, category);
    }

    await client.query(
      `
        UPDATE units_of_measure
        SET unit_name = $1, unit_symbol = $2, unit_category = $3,
            base_unit_id = $4, conversion_factor = $5::numeric,
            is_base_unit = $6, description = $7, updated_at = NOW()
        WHERE id = $8 AND company_id = $9
      `,
      [
        input.unitName.trim(),
        input.unitSymbol.trim(),
        category,
        input.isBaseUnit ? null : input.baseUnitId,
        input.conversionFactor.trim(),
        input.isBaseUnit,
        input.description?.trim() || null,
        uomId,
        companyId,
      ],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return await getUom(companyId, uomId);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function setUomStatus(companyId, uomId, status) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await client.query(
      `
        SELECT id, is_base_unit
        FROM units_of_measure
        WHERE id = $1 AND company_id = $2
        FOR UPDATE
      `,
      [uomId, companyId],
    );
    if (existing.rowCount === 0) {
      throw Object.assign(new Error("Unit of measurement not found"), {
        statusCode: 404,
      });
    }
    if (status === "INACTIVE" && existing.rows[0].is_base_unit) {
      const activeChildren = await client.query(
        `
          SELECT 1 FROM units_of_measure
          WHERE company_id = $1 AND base_unit_id = $2 AND status = 'ACTIVE'
          LIMIT 1
        `,
        [companyId, uomId],
      );
      if (activeChildren.rowCount > 0) {
        throw Object.assign(
          new Error("Reassign or deactivate active units that use this base unit first"),
          { statusCode: 409 },
        );
      }
    }
    await client.query(
      "UPDATE units_of_measure SET status = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3",
      [status, uomId, companyId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return await getUom(companyId, uomId);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replace(/"/g, '""')}"`;
}

async function hasExternalReferences(client, uom) {
  const references = await client.query(
    `
      SELECT source_namespace.nspname AS schema_name,
             source_table.relname AS table_name,
             array_agg(source_column.attname ORDER BY key_columns.ordinality) AS source_columns,
             array_agg(target_column.attname ORDER BY key_columns.ordinality) AS target_columns
      FROM pg_constraint constraint_row
      JOIN pg_class source_table ON source_table.oid = constraint_row.conrelid
      JOIN pg_namespace source_namespace ON source_namespace.oid = source_table.relnamespace
      JOIN LATERAL unnest(constraint_row.conkey, constraint_row.confkey)
        WITH ORDINALITY AS key_columns(source_number, target_number, ordinality) ON TRUE
      JOIN pg_attribute source_column
        ON source_column.attrelid = source_table.oid
       AND source_column.attnum = key_columns.source_number
      JOIN pg_attribute target_column
        ON target_column.attrelid = constraint_row.confrelid
       AND target_column.attnum = key_columns.target_number
      WHERE constraint_row.contype = 'f'
        AND constraint_row.confrelid = 'public.units_of_measure'::regclass
        AND constraint_row.conrelid <> 'public.units_of_measure'::regclass
      GROUP BY source_namespace.nspname, source_table.relname, constraint_row.oid
    `,
  );
  const targetValues = {
    id: uom.id,
    company_id: uom.company_id,
    uom_code: uom.uom_code,
  };
  for (const reference of references.rows) {
    if (!reference.target_columns.includes("id")) continue;
    const conditions = [];
    const values = [];
    for (let index = 0; index < reference.target_columns.length; index += 1) {
      const targetColumn = reference.target_columns[index];
      if (targetValues[targetColumn] === undefined) continue;
      values.push(targetValues[targetColumn]);
      conditions.push(
        `${quoteIdentifier(reference.source_columns[index])} = $${values.length}`,
      );
    }
    if (!conditions.length) continue;
    const result = await client.query(
      `SELECT 1 FROM ${quoteIdentifier(reference.schema_name)}.${quoteIdentifier(reference.table_name)} WHERE ${conditions.join(" AND ")} LIMIT 1`,
      values,
    );
    if (result.rowCount > 0) return true;
  }
  return false;
}

async function deleteUom(companyId, uomId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await client.query(
      `
        SELECT id, company_id, uom_code
        FROM units_of_measure
        WHERE id = $1 AND company_id = $2
        FOR UPDATE
      `,
      [uomId, companyId],
    );
    if (existing.rowCount === 0) {
      throw Object.assign(new Error("Unit of measurement not found"), {
        statusCode: 404,
      });
    }
    const children = await client.query(
      "SELECT 1 FROM units_of_measure WHERE company_id = $1 AND base_unit_id = $2 LIMIT 1",
      [companyId, uomId],
    );
    if (children.rowCount > 0) {
      throw Object.assign(
        new Error("This unit is a base unit for other UOM records. Reassign them before deletion."),
        { statusCode: 409 },
      );
    }
    if (await hasExternalReferences(client, existing.rows[0])) {
      throw Object.assign(
        new Error("This unit is used by related business records and cannot be deleted"),
        { statusCode: 409 },
      );
    }
    await client.query(
      "DELETE FROM units_of_measure WHERE id = $1 AND company_id = $2",
      [uomId, companyId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 409;
      error.message = "This unit is referenced by another record and cannot be deleted";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function convertUom(companyId, input) {
  const result = await pool.query(
    `
      SELECT source.unit_category AS source_category,
             target.unit_category AS target_category,
             CASE WHEN source.is_base_unit THEN source.id ELSE source.base_unit_id END AS source_root_id,
             CASE WHEN target.is_base_unit THEN target.id ELSE target.base_unit_id END AS target_root_id,
             source.conversion_factor AS source_factor,
             target.conversion_factor AS target_factor,
             ($3::numeric * source.conversion_factor / target.conversion_factor)::text AS converted_quantity
      FROM units_of_measure source
      JOIN units_of_measure target
        ON target.id = $2 AND target.company_id = $1 AND target.status = 'ACTIVE'
      WHERE source.id = $4 AND source.company_id = $1 AND source.status = 'ACTIVE'
    `,
    [companyId, input.targetUomId, input.quantity.trim(), input.sourceUomId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(
      new Error("Source and target units must be active units belonging to this company"),
      { statusCode: 404 },
    );
  }
  const conversion = result.rows[0];
  if (
    conversion.source_category !== conversion.target_category ||
    String(conversion.source_root_id) !== String(conversion.target_root_id)
  ) {
    throw Object.assign(
      new Error("Units can only be converted when they share a category and base unit"),
      { statusCode: 400 },
    );
  }
  return {
    sourceUomId: String(input.sourceUomId),
    targetUomId: String(input.targetUomId),
    sourceCategory: conversion.source_category,
    quantity: input.quantity.trim(),
    sourceConversionFactor: String(conversion.source_factor),
    targetConversionFactor: String(conversion.target_factor),
    convertedQuantity: conversion.converted_quantity,
  };
}

module.exports = {
  listUoms,
  getUom,
  createUom,
  updateUom,
  setUomStatus,
  deleteUom,
  convertUom,
};
