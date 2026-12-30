const pool = require("../../config/database");
const { lockStockDimensions } = require("../vouchers/voucher.inventory");

const SELECT_ELEMENT = `
  SELECT element.id, element.company_id, element.element_code,
         element.element_type, element.element_name, element.barcode,
         element.category_id, category.category_name,
         element.uom_id, uom.unit_name, uom.unit_symbol,
         element.tax_id, tax.tax_name, tax.tax_rate,
         element.purchase_price::TEXT, element.selling_price::TEXT,
         CASE
           WHEN element.price_type = 'BEFORE_VAT'
             THEN (element.selling_price * COALESCE(tax.tax_rate, 0) / 100)::TEXT
           WHEN COALESCE(tax.tax_rate, 0) = 0 THEN '0'
           ELSE (element.selling_price * tax.tax_rate / (100 + tax.tax_rate))::TEXT
         END AS tax_amount,
         CASE
           WHEN element.price_type = 'BEFORE_VAT' THEN element.selling_price::TEXT
           WHEN COALESCE(tax.tax_rate, 0) = 0 THEN element.selling_price::TEXT
           ELSE (element.selling_price * 100 / (100 + tax.tax_rate))::TEXT
         END AS net_selling_price,
         element.price_type, element.track_inventory, element.status,
         element.description, element.created_by, element.updated_by,
         element.created_at, element.updated_at
  FROM public.trade_elements element
  LEFT JOIN public.trade_element_categories category
    ON category.id = element.category_id
   AND (category.company_id IS NULL OR category.company_id = element.company_id)
  LEFT JOIN public.units_of_measure uom
    ON uom.id = element.uom_id AND uom.company_id = element.company_id
  LEFT JOIN public.tax_rates tax
    ON tax.id = element.tax_id
`;

function mapElement(row) {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    elementCode: row.element_code,
    elementType: row.element_type,
    elementName: row.element_name,
    barcode: row.barcode || "",
    categoryId: row.category_id ? String(row.category_id) : null,
    categoryName: row.category_name || "",
    uomId: row.uom_id ? String(row.uom_id) : null,
    uomName: row.unit_name || "",
    uomSymbol: row.unit_symbol || "",
    taxId: row.tax_id ? String(row.tax_id) : null,
    taxName: row.tax_name || "",
    taxRate: row.tax_rate === null || row.tax_rate === undefined
      ? null
      : String(row.tax_rate),
    purchasePrice: String(row.purchase_price),
    sellingPrice: String(row.selling_price),
    taxAmount: String(row.tax_amount),
    netSellingPrice: String(row.net_selling_price),
    priceType: row.price_type,
    trackInventory: row.track_inventory,
    status: String(row.status).toUpperCase(),
    description: row.description || "",
    createdBy: row.created_by ? String(row.created_by) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategory(row) {
  return {
    id: String(row.id),
    companyId: row.company_id === null ? null : String(row.company_id),
    code: row.category_code,
    name: row.category_name,
    elementType: row.element_type,
    description: row.description || "",
    status: String(row.status).toUpperCase(),
  };
}

async function validateReferences(executor, companyId, input) {
  const category = await executor.query(
    `SELECT id FROM public.trade_element_categories
     WHERE id = $1 AND element_type = $2 AND status = 'active'
       AND (company_id IS NULL OR company_id = $3)
     ORDER BY company_id NULLS LAST
     LIMIT 1 FOR SHARE`,
    [input.categoryId, input.elementType, companyId],
  );
  if (category.rowCount === 0) {
    throw Object.assign(
      new Error("The selected category is unavailable for this element type and company"),
      { statusCode: 400 },
    );
  }

  const uom = await executor.query(
    `SELECT id FROM public.units_of_measure
     WHERE id = $1 AND company_id = $2 AND status = 'ACTIVE'
     FOR SHARE`,
    [input.uomId, companyId],
  );
  if (uom.rowCount === 0) {
    throw Object.assign(
      new Error("The selected unit of measurement is unavailable for this company"),
      { statusCode: 400 },
    );
  }

  if (input.taxId) {
    const tax = await executor.query(
      `SELECT id FROM public.tax_rates
       WHERE id = $1 AND status = 'active'
         AND (company_id IS NULL OR company_id = $2)
       FOR SHARE`,
      [input.taxId, companyId],
    );
    if (tax.rowCount === 0) {
      throw Object.assign(
        new Error("The selected tax rate is unavailable for this company"),
        { statusCode: 400 },
      );
    }
  }
}

async function validateStore(executor, companyId, storeId) {
  const store = await executor.query(
    `SELECT id FROM public.stores
     WHERE id = $1 AND company_id = $2 AND status = 'ACTIVE'
     FOR SHARE`,
    [storeId, companyId],
  );
  if (store.rowCount === 0) {
    throw Object.assign(
      new Error("The selected active store is unavailable for this company"),
      { statusCode: 400 },
    );
  }
}

async function nextElementCode(client, companyId, elementType) {
  const company = await client.query(
    "SELECT company_code FROM public.companies WHERE id = $1",
    [companyId],
  );
  if (company.rowCount === 0) {
    throw Object.assign(new Error("Company not found"), { statusCode: 404 });
  }
  const prefix = { item: "ITEM", product: "PRD", service: "SRV" }[elementType];
  if (!prefix) {
    throw Object.assign(new Error("Trade element type is invalid"), { statusCode: 400 });
  }
  const codePattern = `^${prefix}-[A-Z0-9]+-([0-9]+)$`;
  const existing = await client.query(
    `
      SELECT COALESCE(
        MAX((regexp_match(element_code, $3))[1]::BIGINT),
        0
      )::TEXT AS highest_number
      FROM public.trade_elements
      WHERE company_id = $1 AND element_type = $2 AND element_code ~ $3
    `,
    [String(companyId), elementType, codePattern],
  );
  await client.query(
    `INSERT INTO public.trade_element_code_sequences (company_id, element_type, last_number)
     VALUES ($1, $2, 0) ON CONFLICT (company_id, element_type) DO NOTHING`,
    [String(companyId), elementType],
  );
  const sequence = await client.query(
    `UPDATE public.trade_element_code_sequences
     SET last_number = GREATEST(last_number, $3::BIGINT) + 1,
         updated_at = NOW()
     WHERE company_id = $1 AND element_type = $2
     RETURNING last_number`,
    [String(companyId), elementType, existing.rows[0]?.highest_number || "0"],
  );
  return {
    companyCode: company.rows[0].company_code,
    code: `${prefix}-${company.rows[0].company_code}-${String(sequence.rows[0].last_number).padStart(5, "0")}`,
  };
}

async function listTradeElements(companyId, options = {}) {
  const filters = ["element.company_id = $1"];
  const values = [companyId];
  const add = (expression, value) => {
    values.push(value);
    filters.push(expression.replace("?", `$${values.length}`));
  };
  if (options.element_type) {
    add("element.element_type = ?", String(options.element_type).toLowerCase());
  }
  if (options.category_id) add("element.category_id = ?", options.category_id);
  if (options.status) add("element.status = ?", String(options.status).toLowerCase());
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    const parameter = `$${values.length}`;
    filters.push(
      `(element.element_code ILIKE ${parameter} OR element.element_name ILIKE ${parameter} OR element.barcode ILIKE ${parameter})`,
    );
  }
  const whereClause = `WHERE ${filters.join(" AND ")}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM public.trade_elements element ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `${SELECT_ELEMENT}
     ${whereClause}
     ORDER BY element.created_at DESC, element.id DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues,
  );
  const total = count.rows[0].total;
  return {
    tradeElements: result.rows.map(mapElement),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getTradeElement(companyId, id, executor = pool) {
  const result = await executor.query(
    `${SELECT_ELEMENT}
     WHERE element.company_id = $1 AND element.id = $2`,
    [companyId, id],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Trade element not found"), { statusCode: 404 });
  }
  return mapElement(result.rows[0]);
}

async function createTradeElement(companyId, userId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  const elementType = String(input.elementType).trim().toLowerCase();
  const normalizedInput = { ...input, elementType };
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await validateReferences(client, companyId, normalizedInput);
    if (normalizedInput.openingBalance) {
      await validateStore(client, companyId, normalizedInput.openingBalance.storeId);
    }
    const { code, companyCode } = await nextElementCode(client, companyId, elementType);
    const inserted = await client.query(
      `INSERT INTO public.trade_elements (
         company_id, company_code, element_code, element_type, element_name, barcode,
         category_id, uom_id, tax_id, purchase_price, selling_price,
         price_type, track_inventory, status, description, created_by, updated_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::NUMERIC, $11::NUMERIC,
               $12, $13, $14, $15, $16, $16)
       RETURNING id`,
      [
        companyId,
        companyCode,
        code,
        elementType,
        input.elementName.trim(),
        input.barcode?.trim() || null,
        input.categoryId,
        input.uomId,
        input.taxId || null,
        input.purchasePrice === undefined ? "0" : String(input.purchasePrice),
        input.sellingPrice === undefined ? "0" : String(input.sellingPrice),
        input.priceType.toUpperCase(),
        elementType === "service" ? false : input.trackInventory !== false,
        (input.status || "ACTIVE").toLowerCase(),
        input.description?.trim() || null,
        userId,
      ],
    );
    if (normalizedInput.openingBalance) {
      await client.query(
        `INSERT INTO public.trade_element_opening_balances (
           company_id, company_code, trade_element_id, store_id,
           opening_quantity, unit_cost, created_by
         )
         VALUES ($1, $2, $3, $4, $5::NUMERIC, $6::NUMERIC, $7)`,
        [
          companyId,
          companyCode,
          inserted.rows[0].id,
          normalizedInput.openingBalance.storeId,
          String(normalizedInput.openingBalance.openingQuantity),
          String(normalizedInput.openingBalance.unitCost),
          userId,
        ],
      );
    }
    const saved = await getTradeElement(companyId, inserted.rows[0].id, client);
    await client.query("COMMIT");
    transactionStarted = false;
    return saved;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A trade element with the generated code already exists";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateTradeElement(companyId, userId, id, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await client.query(
      `SELECT element_type FROM public.trade_elements
       WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      [id, companyId],
    );
    if (existing.rowCount === 0) {
      throw Object.assign(new Error("Trade element not found"), { statusCode: 404 });
    }
    const elementType = String(input.elementType).trim().toLowerCase();
    const normalizedInput = { ...input, elementType };
    if (existing.rows[0].element_type !== elementType) {
      throw Object.assign(new Error("An element's type cannot be changed after creation"), {
        statusCode: 400,
      });
    }
    if (Object.prototype.hasOwnProperty.call(input, "openingBalance")) {
      throw Object.assign(
        new Error("Opening balances must be managed through the opening balance endpoint"),
        { statusCode: 400 },
      );
    }
    await validateReferences(client, companyId, normalizedInput);
    await client.query(
      `UPDATE public.trade_elements
       SET element_name = $1, barcode = $2, category_id = $3, uom_id = $4,
           tax_id = $5, purchase_price = $6::NUMERIC, selling_price = $7::NUMERIC,
           price_type = $8, track_inventory = $9, status = $10,
           description = $11, updated_by = $12, updated_at = NOW()
       WHERE id = $13 AND company_id = $14`,
      [
        input.elementName.trim(),
        input.barcode?.trim() || null,
        input.categoryId,
        input.uomId,
        input.taxId || null,
        input.purchasePrice === undefined ? "0" : String(input.purchasePrice),
        input.sellingPrice === undefined ? "0" : String(input.sellingPrice),
        input.priceType.toUpperCase(),
        elementType === "service" ? false : input.trackInventory !== false,
        (input.status || "ACTIVE").toLowerCase(),
        input.description?.trim() || null,
        userId,
        id,
        companyId,
      ],
    );
    const saved = await getTradeElement(companyId, id, client);
    await client.query("COMMIT");
    transactionStarted = false;
    return saved;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function setTradeElementStatus(companyId, userId, id, status) {
  const result = await pool.query(
    `UPDATE public.trade_elements
     SET status = $1, updated_by = $2, updated_at = NOW()
     WHERE id = $3 AND company_id = $4
     RETURNING id`,
    [String(status).toLowerCase(), userId, id, companyId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Trade element not found"), { statusCode: 404 });
  }
  return await getTradeElement(companyId, id);
}

async function listCategoriesAndTaxes(companyId, elementType) {
  const [categories, taxes] = await Promise.all([
    pool.query(
      `SELECT id, company_id, category_code, category_name, element_type, status
       FROM public.trade_element_categories
       WHERE element_type = $1 AND status = 'active'
         AND (company_id IS NULL OR company_id = $2)
       ORDER BY company_id NULLS FIRST, category_name, id`,
      [elementType, companyId],
    ),
    pool.query(
      `SELECT id, company_id, tax_name, tax_rate, status
       FROM public.tax_rates
       WHERE status = 'active' AND (company_id IS NULL OR company_id = $1)
       ORDER BY company_id NULLS FIRST, tax_name, id`,
      [companyId],
    ),
  ]);
  return {
    categories: categories.rows.map(mapCategory),
    taxRates: taxes.rows.map((row) => ({
      id: String(row.id),
      companyId: row.company_id === null ? null : String(row.company_id),
      name: row.tax_name,
      rate: String(row.tax_rate),
      status: String(row.status).toUpperCase(),
    })),
  };
}

async function listTradeElementCategories(companyId, elementType) {
  const result = await pool.query(
    `SELECT id, company_id, category_code, category_name, element_type,
            description, status
     FROM public.trade_element_categories
     WHERE element_type = $1
       AND (company_id IS NULL OR company_id = $2)
     ORDER BY company_id NULLS FIRST, category_name, id`,
    [elementType, companyId],
  );
  return { categories: result.rows.map(mapCategory) };
}

async function createTradeElementCategory(companyId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const elementType = String(input.elementType).trim().toLowerCase();
    const company = await client.query(
      "SELECT company_code FROM public.companies WHERE id = $1",
      [companyId],
    );
    if (company.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }
    const categorySequence = await client.query(
      `INSERT INTO public.trade_element_category_code_sequences (company_id, last_number)
       SELECT $1::TEXT,
              COALESCE(MAX((regexp_match(category_code, '-([0-9]+)$'))[1]::BIGINT), 0) + 1
       FROM public.trade_element_categories
       WHERE company_id = $2 AND category_code LIKE $3
       ON CONFLICT (company_id) DO UPDATE
       SET last_number = GREATEST(
         trade_element_category_code_sequences.last_number,
         EXCLUDED.last_number - 1
       ) + 1,
       updated_at = NOW()
       RETURNING last_number`,
      [String(companyId), companyId, `CAT-${company.rows[0].company_code}-%`],
    );
    const categoryCode = `CAT-${company.rows[0].company_code}-${String(
      categorySequence.rows[0].last_number,
    ).padStart(5, "0")}`;
    const result = await client.query(
      `INSERT INTO public.trade_element_categories (
         company_id, company_code, category_code, category_name,
         element_type, description, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'active')
       RETURNING id, company_id, category_code, category_name, element_type, status`,
      [
        companyId,
        company.rows[0].company_code,
        categoryCode,
        input.categoryName.trim(),
        elementType,
        input.description?.trim() || null,
      ],
    );
    const row = result.rows[0];
    const category = mapCategory(row);
    await client.query("COMMIT");
    transactionStarted = false;
    return category;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A category with this name already exists for this element type";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateTradeElementCategory(companyId, id, input) {
  try {
    const result = await pool.query(
      `UPDATE public.trade_element_categories
       SET category_name = $1, updated_at = NOW()
       WHERE id = $2 AND company_id = $3
       RETURNING id, company_id, category_code, category_name, element_type,
                 description, status`,
      [
        input.categoryName.trim(),
        id,
        companyId,
      ],
    );
    if (result.rowCount === 0) {
      throw Object.assign(
        new Error("Company trade element category not found or not editable"),
        { statusCode: 404 },
      );
    }
    return mapCategory(result.rows[0]);
  } catch (error) {
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A category with this name already exists for this element type";
    }
    throw error;
  }
}

async function setTradeElementCategoryStatus(companyId, id, status) {
  const result = await pool.query(
    `UPDATE public.trade_element_categories
     SET status = $1, updated_at = NOW()
    WHERE id = $2 AND company_id = $3
     RETURNING id, company_id, category_code, category_name, element_type,
               description, status`,
    [String(status).toLowerCase(), id, companyId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(
      new Error("Company trade element category not found or not editable"),
      { statusCode: 404 },
    );
  }
  return mapCategory(result.rows[0]);
}

async function deleteTradeElementCategory(companyId, id) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const category = await client.query(
      `SELECT id
       FROM public.trade_element_categories
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [id, companyId],
    );
    if (category.rowCount === 0) {
      throw Object.assign(
        new Error("Company trade element category not found or not deletable"),
        { statusCode: 404 },
      );
    }
    const usage = await client.query(
      `SELECT EXISTS (
         SELECT 1
         FROM public.trade_elements
         WHERE category_id = $1 AND company_id = $2
       ) AS has_elements`,
      [id, companyId],
    );
    if (usage.rows[0].has_elements) {
      throw Object.assign(
        new Error("This category is in use. Reassign its elements before deleting it."),
        { statusCode: 409 },
      );
    }
    await client.query(
      `DELETE FROM public.trade_element_categories
       WHERE id = $1 AND company_id = $2`,
      [id, companyId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 409;
      error.message = "This category is in use and cannot be deleted";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function listOpeningBalances(companyId, elementType, executor = pool) {
  const result = await executor.query(
    `SELECT balance.id, balance.company_id, balance.trade_element_id,
            element.element_type, element.element_code, element.element_name,
            balance.store_id, store.store_name,
            balance.opening_quantity::TEXT, balance.unit_cost::TEXT,
            (balance.opening_quantity * balance.unit_cost)::TEXT AS total_value,
            balance.created_by, balance.created_at
     FROM public.trade_element_opening_balances balance
     JOIN public.trade_elements element
       ON element.id = balance.trade_element_id
      AND element.company_id = balance.company_id
     JOIN public.stores store
       ON store.id = balance.store_id AND store.company_id = balance.company_id
     WHERE balance.company_id = $1 AND element.element_type = $2
     ORDER BY balance.created_at DESC, balance.id DESC`,
    [companyId, elementType],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    companyId: String(row.company_id),
    tradeElementId: String(row.trade_element_id),
    elementType: row.element_type,
    elementCode: row.element_code,
    elementName: row.element_name,
    storeId: String(row.store_id),
    storeName: row.store_name,
    openingQuantity: String(row.opening_quantity),
    unitCost: String(row.unit_cost),
    totalValue: String(row.total_value),
    createdAt: row.created_at,
  }));
}

async function saveOpeningBalance(companyId, userId, input, balanceId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const element = await client.query(
      `SELECT element_type, track_inventory FROM public.trade_elements
       WHERE id = $1 AND company_id = $2 FOR SHARE`,
      [input.tradeElementId, companyId],
    );
    if (element.rowCount === 0) {
      throw Object.assign(new Error("Trade element not found"), { statusCode: 404 });
    }
    if (!["item", "product"].includes(element.rows[0].element_type) ||
        !element.rows[0].track_inventory) {
      throw Object.assign(
        new Error("Opening balances are only allowed for inventory-tracked items and products"),
        { statusCode: 400 },
      );
    }
    await validateStore(client, companyId, input.storeId);
    const company = await client.query(
      "SELECT company_code FROM public.companies WHERE id = $1",
      [companyId],
    );
    if (company.rowCount === 0) {
      throw Object.assign(new Error("Company not found"), { statusCode: 404 });
    }
    let previousBalance = null;
    if (balanceId) {
      const current = await client.query(
        `SELECT trade_element_id, store_id
         FROM public.trade_element_opening_balances
         WHERE id = $1 AND company_id = $2`,
        [balanceId, companyId],
      );
      if (current.rowCount === 0) {
        throw Object.assign(new Error("Opening balance not found"), { statusCode: 404 });
      }
      previousBalance = current.rows[0];
    }
    const dimensions = [
      {
        elementId: String(input.tradeElementId),
        storeId: String(input.storeId),
      },
    ];
    if (previousBalance) {
      dimensions.push({
        elementId: String(previousBalance.trade_element_id),
        storeId: String(previousBalance.store_id),
      });
    }
    await lockStockDimensions(client, companyId, dimensions);
    let result;
    if (balanceId) {
      const lockedBalance = await client.query(
        `SELECT trade_element_id, store_id
         FROM public.trade_element_opening_balances
         WHERE id = $1 AND company_id = $2
         FOR UPDATE`,
        [balanceId, companyId],
      );
      if (lockedBalance.rowCount === 0) {
        throw Object.assign(new Error("Opening balance not found"), { statusCode: 404 });
      }
      if (
        String(lockedBalance.rows[0].trade_element_id) !== String(previousBalance.trade_element_id) ||
        String(lockedBalance.rows[0].store_id) !== String(previousBalance.store_id)
      ) {
        throw Object.assign(
          new Error("Opening balance changed concurrently; reload and retry"),
          { statusCode: 409 },
        );
      }
      result = await client.query(
        `UPDATE public.trade_element_opening_balances
         SET trade_element_id = $1, store_id = $2, opening_quantity = $3::NUMERIC,
             unit_cost = $4::NUMERIC
         WHERE id = $5 AND company_id = $6
         RETURNING id`,
        [
          input.tradeElementId, input.storeId, String(input.openingQuantity),
          String(input.unitCost), balanceId, companyId,
        ],
      );
      if (result.rowCount === 0) {
        throw Object.assign(new Error("Opening balance not found"), { statusCode: 404 });
      }
    } else {
      result = await client.query(
        `INSERT INTO public.trade_element_opening_balances (
           company_id, company_code, trade_element_id, store_id,
           opening_quantity, unit_cost, created_by
         )
         VALUES ($1, $2, $3, $4, $5::NUMERIC, $6::NUMERIC, $7)
         RETURNING id`,
        [
          companyId, company.rows[0].company_code, input.tradeElementId, input.storeId,
          String(input.openingQuantity), String(input.unitCost), userId,
        ],
      );
    }
    const balances = await listOpeningBalances(companyId, element.rows[0].element_type, client);
    const savedBalance = balances.find((balance) => balance.id === String(result.rows[0].id));
    await client.query("COMMIT");
    transactionStarted = false;
    return savedBalance;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "An opening balance already exists for this element and store";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function deleteOpeningBalance(companyId, balanceId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const previous = await client.query(
      `SELECT balance.trade_element_id, balance.store_id
       FROM public.trade_element_opening_balances balance
       JOIN public.trade_elements element
         ON element.id = balance.trade_element_id
        AND element.company_id = balance.company_id
       WHERE balance.id = $1 AND balance.company_id = $2
         AND element.element_type IN ('item', 'product')
       `,
      [balanceId, companyId],
    );
    if (previous.rowCount === 0) {
      throw Object.assign(new Error("Opening balance not found"), { statusCode: 404 });
    }
    const dimension = {
      elementId: String(previous.rows[0].trade_element_id),
      storeId: String(previous.rows[0].store_id),
    };
    await lockStockDimensions(client, companyId, [dimension]);
    const locked = await client.query(
      `SELECT balance.trade_element_id, balance.store_id
       FROM public.trade_element_opening_balances balance
       WHERE balance.id = $1 AND balance.company_id = $2
       FOR UPDATE`,
      [balanceId, companyId],
    );
    if (locked.rowCount === 0) {
      throw Object.assign(new Error("Opening balance not found"), { statusCode: 404 });
    }
    if (
      String(locked.rows[0].trade_element_id) !== dimension.elementId ||
      String(locked.rows[0].store_id) !== dimension.storeId
    ) {
      throw Object.assign(
        new Error("Opening balance changed concurrently; reload and retry"),
        { statusCode: 409 },
      );
    }
    await client.query(
      `DELETE FROM public.trade_element_opening_balances
       WHERE id = $1 AND company_id = $2`,
      [balanceId, companyId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  listTradeElements,
  getTradeElement,
  createTradeElement,
  updateTradeElement,
  setTradeElementStatus,
  listCategoriesAndTaxes,
  listTradeElementCategories,
  createTradeElementCategory,
  updateTradeElementCategory,
  setTradeElementCategoryStatus,
  deleteTradeElementCategory,
  listOpeningBalances,
  saveOpeningBalance,
  deleteOpeningBalance,
};
