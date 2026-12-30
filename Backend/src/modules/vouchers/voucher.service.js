const pool = require("../../config/database");
const { VOUCHER_TYPES } = require("./voucher.validation");
const {
  buildStockDeltas,
  requiresStoreForStockMovement,
  lockStockDimensions,
} = require("./voucher.inventory");
const { validatePostingReferences } = require("./voucher.posting-references");
const {
  assertDraftVoucher,
  postingDecision,
} = require("./voucher.rules");
const { buildVoucherAuditInput } = require("./voucher.audit");
const { recordActivityLog } = require("../activity-logs/activityLog.service");
const {
  validateRelatedVoucher,
  purchaseOrderReceiptStatus,
  milliunits,
} = require("./voucher.linked");
const {
  validateVoucherMetadata,
  loadVoucherMetadata,
  saveVoucherMetadata,
} = require("./voucher.metadata");

const INVENTORY_ONLY_TYPES = new Set([
  "GOODS_RECEIVING",
  "STORE_REQUEST",
  "STORE_ISSUE",
  "STORE_TRANSFER",
  "STORE_RETURN",
  "STOCK_ADJUSTMENT",
  "ITEM_CONSUMPTION",
]);
function httpError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

async function recordVoucherAudit(client, companyId, voucher, action, actor, override = {}) {
  if (!actor || !actor.userId) {
    throw httpError("Authenticated Company Admin identity is required for voucher audit", 403);
  }
  const admin = await client.query(
    `SELECT id, username
     FROM public.company_admins
     WHERE id = $1 AND company_id = $2 AND account_status = 'ACTIVE'
     FOR SHARE`,
    [actor.userId, companyId],
  );
  if (admin.rowCount === 0) {
    throw httpError("Authenticated Company Admin is not available to this company", 403);
  }
  const audit = buildVoucherAuditInput({
    companyId,
    voucherId: voucher.id,
    voucherNumber: voucher.voucherNumber,
    voucherType: voucher.voucherType,
    action,
    actor: {
      ...actor,
      username: admin.rows[0].username,
    },
  });
  return recordActivityLog({ ...audit, ...override }, client);
}

function dateOnly(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

function mapVoucher(row, lines = [], metadata = null, payments = [], paymentSummary = null) {
  return {
    id: String(row.id),
    companyCode: row.company_code,
    voucherType: row.voucher_type,
    voucherNumber: row.voucher_number,
    voucherDate: dateOnly(row.voucher_date),
    dueDate: dateOnly(row.due_date),
    businessEntityId: row.business_entity_id === null ? null : String(row.business_entity_id),
    storeId: row.store_id === null ? null : String(row.store_id),
    fromStoreId: row.from_store_id === null ? null : String(row.from_store_id),
    toStoreId: row.to_store_id === null ? null : String(row.to_store_id),
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference,
    relatedVoucherId: row.related_voucher_id === null ? null : String(row.related_voucher_id),
    referenceNumber: row.reference_number,
    remarks: row.remarks,
    currencyCode: row.currency_code,
    subtotal: String(row.subtotal),
    discountAmount: String(row.discount_amount),
    taxAmount: String(row.tax_amount),
    grandTotal: String(row.grand_total),
    status: row.status,
    preparedBy: row.prepared_by === null ? null : String(row.prepared_by),
    approvedBy: row.approved_by === null ? null : String(row.approved_by),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    approvedAt: row.approved_at,
    postedAt: row.posted_at,
    lines: lines.map((line) => ({
      id: String(line.id),
      lineNumber: line.line_number,
      tradeElementId: String(line.trade_element_id),
      elementCode: line.element_code,
      elementName: line.element_name,
      elementType: line.element_type,
      uomId: String(line.uom_id),
      storeId: line.store_id === null ? null : String(line.store_id),
      quantity: String(line.quantity),
      unitPrice: String(line.unit_price),
      discountPercent: String(line.discount_percent),
      discountAmount: String(line.discount_amount),
      taxId: line.tax_id === null ? null : String(line.tax_id),
      taxRate: String(line.tax_rate),
      taxAmount: String(line.tax_amount),
      lineSubtotal: String(line.line_subtotal),
      lineTotal: String(line.line_total),
      adjustmentDirection: line.adjustment_direction,
      direction: row.voucher_type === "STOCK_ADJUSTMENT"
        ? (line.adjustment_direction === "increase" ? "IN" : "OUT")
        : null,
      acceptedQuantity: line.accepted_quantity == null ? null : String(line.accepted_quantity),
      damagedQuantity: line.damaged_quantity == null ? null : String(line.damaged_quantity),
      batchNumber: line.batch_number || null,
      expiryDate: dateOnly(line.expiry_date),
      systemQuantity: line.system_quantity == null ? null : String(line.system_quantity),
      physicalQuantity: line.physical_quantity == null ? null : String(line.physical_quantity),
      description: line.description,
    })),
    metadata: metadata ? {
      departmentId: metadata.department_id == null ? null : String(metadata.department_id),
      responsibleEmployeeId: metadata.responsible_employee_id == null ? null : String(metadata.responsible_employee_id),
      authorizedEmployeeId: metadata.authorized_employee_id == null ? null : String(metadata.authorized_employee_id),
      reason: metadata.reason,
      purpose: metadata.purpose,
      conditionCode: metadata.condition_code,
      orderDate: dateOnly(metadata.order_date),
      expectedDate: dateOnly(metadata.expected_date),
      receivingDate: dateOnly(metadata.receiving_date),
    } : null,
    payments: payments.map((payment) => ({
      id: String(payment.id),
      paymentDate: dateOnly(payment.payment_date),
      amount: String(payment.amount),
      appliedAmount: String(payment.applied_amount),
      changeAmount: String(payment.change_amount),
      paymentMethod: payment.payment_method,
      paymentMethodId: payment.payment_method_id == null ? null : String(payment.payment_method_id),
      paymentAccountId: payment.payment_account_id == null ? null : String(payment.payment_account_id),
      paymentReference: payment.payment_reference,
      status: payment.status,
      createdBy: String(payment.created_by),
      createdAt: payment.created_at,
    })),
    paymentSummary: paymentSummary ? {
      amountPaid: String(paymentSummary.amount_paid),
      outstandingBalance: String(paymentSummary.outstanding_balance),
      changeAmount: String(paymentSummary.change_amount),
      pendingAmount: String(paymentSummary.pending_amount),
    } : null,
  };
}

async function fetchVoucher(client, companyId, voucherId, lock = false) {
  const header = await client.query(
    `SELECT * FROM public.business_vouchers
     WHERE id = $1 AND company_id = $2${lock ? " FOR UPDATE" : ""}`,
    [voucherId, companyId],
  );
  if (header.rowCount === 0) throw httpError("Voucher not found", 404);
  const lineResult = await client.query(
    `SELECT line.*, element.element_code, element.element_name, element.element_type
     FROM public.business_voucher_lines line
     JOIN public.trade_elements element
       ON element.id = line.trade_element_id
      AND element.company_id = line.company_id
     WHERE line.voucher_id = $1 AND line.company_id = $2
     ORDER BY line.line_number`,
    [voucherId, companyId],
  );
  const metadata = await loadVoucherMetadata(client, companyId, voucherId);
  const paymentResult = await client.query(
    `SELECT id, payment_date, amount, applied_amount, change_amount,
            payment_method, payment_method_id, payment_account_id,
            payment_reference, status, created_by, created_at
     FROM public.business_voucher_payments
     WHERE company_id = $1 AND voucher_id = $2
     ORDER BY payment_date, id`,
    [companyId, voucherId],
  );
  const summary = await client.query(
    `SELECT
       COALESCE(SUM(applied_amount) FILTER (WHERE status = 'posted'), 0)::numeric AS amount_paid,
       GREATEST($3::numeric - COALESCE(SUM(applied_amount) FILTER (WHERE status = 'posted'), 0), 0)::numeric AS outstanding_balance,
       COALESCE(SUM(change_amount) FILTER (WHERE status = 'posted'), 0)::numeric AS change_amount,
       COALESCE(SUM(applied_amount) FILTER (WHERE status IN ('pending', 'approved')), 0)::numeric AS pending_amount
     FROM public.business_voucher_payments
     WHERE company_id = $1 AND voucher_id = $2`,
    [companyId, voucherId, header.rows[0].grand_total],
  );
  return mapVoucher(
    header.rows[0],
    lineResult.rows,
    metadata,
    paymentResult.rows,
    summary.rows[0],
  );
}

async function getVoucher(companyId, voucherId) {
  const client = await pool.connect();
  try {
    return await fetchVoucher(client, companyId, voucherId);
  } finally {
    client.release();
  }
}

async function listVouchers(companyId, query, allowedTypes) {
  const filters = ["voucher.company_id = $1"];
  const values = [companyId];
  if (query.voucher_type) {
    values.push(String(query.voucher_type).toUpperCase());
    filters.push(`voucher.voucher_type = $${values.length}`);
  } else if (allowedTypes.length !== VOUCHER_TYPES.length) {
    values.push(allowedTypes);
    filters.push(`voucher.voucher_type = ANY($${values.length}::text[])`);
  }
  if (query.status) {
    values.push(String(query.status).toLowerCase());
    filters.push(`voucher.status = $${values.length}`);
  }
  if (query.store_id) {
    values.push(query.store_id);
    filters.push(`(voucher.store_id = $${values.length} OR voucher.from_store_id = $${values.length} OR voucher.to_store_id = $${values.length})`);
  }
  if (query.related_voucher_id) {
    values.push(query.related_voucher_id);
    filters.push(`voucher.related_voucher_id = $${values.length}`);
  }
  if (query.search) {
    values.push(`%${query.search.trim()}%`);
    filters.push(`(voucher.voucher_number ILIKE $${values.length} OR voucher.reference_number ILIKE $${values.length} OR voucher.remarks ILIKE $${values.length})`);
  }
  const where = filters.join(" AND ");
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM public.business_vouchers voucher WHERE ${where}`,
    values,
  );
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 50);
  const listValues = [...values, limit, (page - 1) * limit];
  const headers = await pool.query(
    `SELECT voucher.*
     FROM public.business_vouchers voucher
     WHERE ${where}
     ORDER BY voucher.voucher_date DESC, voucher.id DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues,
  );
  if (headers.rowCount === 0) {
    return { vouchers: [], pagination: { page, limit, total: countResult.rows[0].total } };
  }
  const lineResult = await pool.query(
    `SELECT line.*, element.element_code, element.element_name, element.element_type
     FROM public.business_voucher_lines line
     JOIN public.trade_elements element
       ON element.id = line.trade_element_id
      AND element.company_id = line.company_id
     WHERE line.company_id = $1 AND line.voucher_id = ANY($2::bigint[])
     ORDER BY line.voucher_id, line.line_number`,
    [companyId, headers.rows.map((row) => row.id)],
  );
  const linesByVoucher = new Map();
  for (const line of lineResult.rows) {
    const key = String(line.voucher_id);
    const lines = linesByVoucher.get(key) || [];
    lines.push(line);
    linesByVoucher.set(key, lines);
  }
  const [metadataResult, paymentSummaryResult] = await Promise.all([
    pool.query(
      `SELECT * FROM public.business_voucher_metadata
       WHERE company_id = $1 AND voucher_id = ANY($2::bigint[])`,
      [companyId, headers.rows.map((row) => row.id)],
    ),
    pool.query(
      `SELECT voucher.id AS voucher_id,
              COALESCE(SUM(payment.applied_amount)
                FILTER (WHERE payment.status = 'posted'), 0)::numeric AS amount_paid,
              GREATEST(voucher.grand_total - COALESCE(SUM(payment.applied_amount)
                FILTER (WHERE payment.status = 'posted'), 0), 0)::numeric AS outstanding_balance,
              COALESCE(SUM(payment.change_amount)
                FILTER (WHERE payment.status = 'posted'), 0)::numeric AS change_amount,
              COALESCE(SUM(payment.applied_amount)
                FILTER (WHERE payment.status IN ('pending', 'approved')), 0)::numeric AS pending_amount
       FROM public.business_vouchers voucher
       LEFT JOIN public.business_voucher_payments payment
         ON payment.company_id = voucher.company_id
        AND payment.voucher_id = voucher.id
       WHERE voucher.company_id = $1 AND voucher.id = ANY($2::bigint[])
       GROUP BY voucher.id, voucher.grand_total`,
      [companyId, headers.rows.map((row) => row.id)],
    ),
  ]);
  const metadataByVoucher = new Map(metadataResult.rows.map((row) => [String(row.voucher_id), row]));
  const paymentsByVoucher = new Map(paymentSummaryResult.rows.map((row) => [String(row.voucher_id), row]));
  return {
    vouchers: headers.rows.map((row) => mapVoucher(
      row,
      linesByVoucher.get(String(row.id)) || [],
      metadataByVoucher.get(String(row.id)) || null,
      [],
      paymentsByVoucher.get(String(row.id)) || {
        amount_paid: "0",
        outstanding_balance: String(row.grand_total),
        change_amount: "0",
        pending_amount: "0",
      },
    )),
    pagination: {
      page,
      limit,
      total: countResult.rows[0].total,
      totalPages: Math.ceil(countResult.rows[0].total / limit),
    },
  };
}

function fromMilliunits(value) {
  const whole = value / 1000n;
  const fraction = String(value % 1000n).padStart(3, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

function normalizeVoucherLines(input) {
  return input.lines.map((line) => {
    const normalized = { ...line };
    if (input.voucherType === "GOODS_RECEIVING") {
      normalized.acceptedQuantity = line.acceptedQuantity ?? line.quantity;
      normalized.damagedQuantity = line.damagedQuantity ?? "0";
    }
    if (input.voucherType === "STOCK_ADJUSTMENT") {
      const system = milliunits(line.systemQuantity);
      const physical = milliunits(line.physicalQuantity);
      normalized.quantity = fromMilliunits(system > physical ? system - physical : physical - system);
      normalized.adjustmentDirection = physical > system ? "increase" : "decrease";
    }
    return normalized;
  });
}

async function validateReferences(client, companyId, input) {
  const company = await client.query(
    "SELECT company_code FROM public.companies WHERE id = $1",
    [companyId],
  );
  if (company.rowCount === 0) throw httpError("Authenticated company is unavailable", 403);
  const companyCode = company.rows[0].company_code;

  if (input.businessEntityId) {
    const person = await client.query(
      "SELECT id, company_id FROM public.persons WHERE id = $1",
      [input.businessEntityId],
    );
    const organization = await client.query(
      "SELECT id, company_id FROM public.organizations WHERE id = $1",
      [input.businessEntityId],
    );
    const entities = [...person.rows, ...organization.rows];
    if (entities.length === 0 ||
        entities.some((entity) => String(entity.company_id) !== String(companyId))) {
      throw httpError("Business entity is not available to this company", 400);
    }
  }

  const elements = await client.query(
    `SELECT id, element_type, track_inventory, price_type, tax_id
     FROM public.trade_elements
     WHERE company_id = $1 AND id = ANY($2::bigint[]) AND status = 'active'`,
    [companyId, [...new Set(input.lines.map((line) => String(line.tradeElementId)))]],
  );
  if (elements.rowCount !== new Set(input.lines.map((line) => String(line.tradeElementId))).size) {
    throw httpError("Every trade element must be active and belong to the authenticated company", 400);
  }
  const elementsById = new Map(elements.rows.map((row) => [String(row.id), row]));

  const normalizedLines = input.lines.map((line) => {
    const element = elementsById.get(String(line.tradeElementId));
    if (INVENTORY_ONLY_TYPES.has(input.voucherType) &&
        (element.element_type === "service" || !element.track_inventory)) {
      throw httpError("Inventory vouchers accept only inventory-tracked items and products", 400);
    }
    const taxId = Object.prototype.hasOwnProperty.call(line, "taxId")
      ? (line.taxId || null)
      : element.tax_id;
    return {
      ...line,
      tradeElementId: String(line.tradeElementId),
      uomId: String(line.uomId),
      storeId: line.storeId ? String(line.storeId) : null,
      taxId: taxId === null ? null : String(taxId),
      element,
    };
  });

  const uomIds = [...new Set(normalizedLines.map((line) => line.uomId))];
  const uoms = await client.query(
    `SELECT id FROM public.units_of_measure
     WHERE company_id = $1 AND id = ANY($2::bigint[]) AND status = 'ACTIVE'`,
    [companyId, uomIds],
  );
  if (uoms.rowCount !== uomIds.length) throw httpError("Every UOM must be active and belong to the authenticated company", 400);

  const taxIds = [...new Set(normalizedLines.filter((line) => line.taxId).map((line) => line.taxId))];
  const taxes = taxIds.length
    ? await client.query(
      `SELECT id, tax_rate, tax_type FROM public.tax_rates
       WHERE id = ANY($1::bigint[]) AND (company_id IS NULL OR company_id = $2)
         AND status = 'active'`,
      [taxIds, companyId],
    )
    : { rows: [] };
  if (taxes.rows.length !== taxIds.length) throw httpError("Every tax must be active and available to this company", 400);
  const taxesById = new Map(taxes.rows.map((row) => [String(row.id), row]));

  const storeIds = new Set();
  for (const key of ["storeId", "fromStoreId", "toStoreId"]) {
    if (input[key]) storeIds.add(String(input[key]));
  }
  for (const line of normalizedLines) {
    if (line.storeId) storeIds.add(line.storeId);
    if (line.element.element_type === "service" && line.storeId) {
      throw httpError("Services cannot be assigned to a store", 400);
    }
    const tax = line.taxId ? taxesById.get(line.taxId) : null;
    line.taxRate = tax ? String(tax.tax_rate) : "0";
    line.taxType = tax ? tax.tax_type : "percentage";
    line.priceType = line.element.price_type;
    if (input.voucherType === "STOCK_ADJUSTMENT" &&
        !["increase", "decrease"].includes(String(line.adjustmentDirection).toLowerCase())) {
      throw httpError("Stock adjustment lines require an increase or decrease direction", 400);
    }
    if (input.voucherType === "STORE_TRANSFER" && line.storeId) {
      throw httpError("Transfer lines use the voucher's fromStoreId and toStoreId", 400);
    }
    if (requiresStoreForStockMovement(input.voucherType, line.element) &&
        !line.storeId && !input.storeId) {
      throw httpError("A store is required for inventory-tracked voucher lines", 400);
    }
    line.storeId = line.storeId ||
      (line.element.element_type === "service" ? null : (input.storeId ? String(input.storeId) : null));
  }

  if (storeIds.size) {
    const stores = await client.query(
      `SELECT id FROM public.stores
       WHERE company_id = $1 AND id = ANY($2::bigint[]) AND status = 'ACTIVE'`,
      [companyId, [...storeIds]],
    );
    if (stores.rowCount !== storeIds.size) throw httpError("Every store must be active and belong to the authenticated company", 400);
  }

  if (input.voucherType === "STORE_TRANSFER" &&
      String(input.fromStoreId) === String(input.toStoreId)) {
    throw httpError("A store transfer must use two different stores", 400);
  }
  await validateRelatedVoucher(client, companyId, input, {
    currentVoucherId: input.id,
    lines: normalizedLines,
  });
  return { companyCode, lines: normalizedLines };
}

function codePrefix(type) {
  const prefixes = {
    CASH_SALE: "CS",
    CREDIT_SALE: "CRS",
    SALES_RETURN: "SRT",
    PURCHASE_ORDER: "POV",
    GOODS_RECEIVING: "GRV",
    STORE_REQUEST: "SRV",
    STORE_ISSUE: "SIV",
    STORE_TRANSFER: "STV",
    STORE_RETURN: "SRT",
    STOCK_ADJUSTMENT: "SAD",
    ITEM_CONSUMPTION: "ICV",
  };
  return prefixes[type];
}

async function generateVoucherNumber(client, companyId, companyCode, type) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext('nexora-voucher-code'), hashtext($1))",
    [`${companyId}:${type}`],
  );
  const prefix = `${codePrefix(type)}-${companyCode}-`;
  const pattern = `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([0-9]+)$`;
  const existing = await client.query(
    `SELECT COALESCE(MAX((regexp_match(voucher_number, $3))[1]::numeric), 0)::text AS maximum
     FROM public.business_vouchers
     WHERE company_id = $1 AND voucher_type = $2 AND voucher_number ~ $3`,
    [companyId, type, pattern],
  );
  const sequence = BigInt(existing.rows[0].maximum) + 1n;
  return `${prefix}${String(sequence).padStart(5, "0")}`;
}

async function insertLines(client, companyId, voucherId, lines) {
  for (const [index, line] of lines.entries()) {
    await client.query(
      `WITH source AS (
         SELECT $1::numeric AS quantity,
                $2::numeric AS unit_price,
                $3::numeric AS discount_percent,
                $4::numeric AS discount_amount,
                $5::numeric AS tax_rate,
                $6::text AS tax_type,
                $7::text AS price_type
       ), amounts AS (
         SELECT quantity, unit_price, discount_percent,
                ROUND(quantity * unit_price, 2) AS gross,
                ROUND(COALESCE(discount_amount,
                  quantity * unit_price * discount_percent / 100), 2) AS discount,
                tax_rate, tax_type, price_type
         FROM source
       ), taxed AS (
         SELECT *,
           CASE
             WHEN price_type = 'AFTER_VAT' AND tax_type = 'percentage'
               THEN ROUND((gross - discount) * tax_rate / NULLIF(100 + tax_rate, 0), 2)
             WHEN tax_type = 'fixed'
               THEN ROUND(quantity * tax_rate, 2)
             ELSE ROUND((gross - discount) * tax_rate / 100, 2)
           END AS tax
         FROM amounts
       )
       INSERT INTO public.business_voucher_lines (
         company_id, voucher_id, line_number, trade_element_id, uom_id,
         store_id, quantity, unit_price, discount_percent, discount_amount,
         tax_id, tax_rate, tax_amount, line_subtotal, line_total,
         adjustment_direction, accepted_quantity, damaged_quantity,
         batch_number, expiry_date, system_quantity, physical_quantity,
         description
       )
       SELECT $8, $9, $10, $11, $12, $13, quantity, unit_price,
              discount_percent, discount, $14, tax_rate, tax,
              CASE WHEN price_type = 'AFTER_VAT'
                THEN ROUND(gross - discount - tax, 2)
                ELSE ROUND(gross - discount, 2)
              END,
              CASE WHEN price_type = 'AFTER_VAT'
                THEN ROUND(gross - discount, 2)
                ELSE ROUND(gross - discount + tax, 2)
              END,
              $15, $16, $17::numeric, $18, $19::date, $20::numeric,
              $21::numeric, $22
       FROM taxed`,
      [
        String(line.quantity),
        String(line.unitPrice),
        String(line.discountPercent || "0"),
        line.discountAmount === undefined ? null : String(line.discountAmount),
        line.taxRate,
        line.taxType,
        line.priceType,
        companyId,
        voucherId,
        index + 1,
        line.tradeElementId,
        line.uomId,
        line.storeId,
        line.taxId,
        line.adjustmentDirection ? String(line.adjustmentDirection).toLowerCase() : null,
        line.acceptedQuantity === undefined ? null : String(line.acceptedQuantity),
        line.damagedQuantity === undefined ? null : String(line.damagedQuantity),
        line.batchNumber || null,
        line.expiryDate || null,
        line.systemQuantity === undefined ? null : String(line.systemQuantity),
        line.physicalQuantity === undefined ? null : String(line.physicalQuantity),
        line.description || null,
      ],
    );
  }
  await client.query(
    `UPDATE public.business_vouchers voucher
     SET subtotal = totals.subtotal,
         discount_amount = totals.discount_amount,
         tax_amount = totals.tax_amount,
         grand_total = totals.grand_total,
         updated_at = NOW()
     FROM (
       SELECT COALESCE(SUM(ROUND(quantity * unit_price, 2)), 0) AS subtotal,
              COALESCE(SUM(discount_amount), 0) AS discount_amount,
              COALESCE(SUM(tax_amount), 0) AS tax_amount,
              COALESCE(SUM(line_total), 0) AS grand_total
       FROM public.business_voucher_lines
       WHERE company_id = $1 AND voucher_id = $2
     ) totals
     WHERE voucher.company_id = $1 AND voucher.id = $2`,
    [companyId, voucherId],
  );
}

async function insertInitialPayment(client, companyId, voucherId, type, input, actor) {
  const amount = String(input.amount);
  const total = await client.query(
    `SELECT grand_total, currency_code, grand_total > 0 AS has_total
     FROM public.business_vouchers
     WHERE company_id = $1 AND id = $2
     FOR UPDATE`,
    [companyId, voucherId],
  );
  if (!total.rows[0]?.has_total) {
    throw httpError("An initial payment cannot be recorded for a zero-total voucher", 400);
  }
  if (type === "CREDIT_SALE") {
    const withinBalance = await client.query(
      "SELECT $1::numeric <= $2::numeric AS valid",
      [amount, total.rows[0].grand_total],
    );
    if (!withinBalance.rows[0].valid) {
      throw httpError("Credit Sale payment exceeds the voucher outstanding balance", 409);
    }
  }
  const selectedMethod = await client.query(
    `SELECT id, method_name, requires_reference
     FROM public.payment_methods
     WHERE id = $1 AND is_active = TRUE
       AND (company_id IS NULL OR company_id = $2)
     FOR SHARE`,
    [input.paymentMethodId, companyId],
  );
  if (selectedMethod.rowCount === 0) {
    throw httpError("Active payment method is required and must belong to this company", 400);
  }
  const method = selectedMethod.rows[0].method_name;
  const paymentMethodId = selectedMethod.rows[0].id;
  let paymentAccountId = null;
  if (input.paymentAccountId) {
    const selected = await client.query(
      `SELECT id, currency_code
       FROM public.payment_accounts
       WHERE id = $1 AND company_id = $2
         AND payment_method_id = $3 AND status = 'ACTIVE'
       FOR SHARE`,
      [input.paymentAccountId, companyId, paymentMethodId],
    );
    if (selected.rowCount === 0) {
      throw httpError("Active payment account must belong to the selected method and company", 400);
    }
    if (selected.rows[0].currency_code !== total.rows[0].currency_code) {
      throw httpError("Payment account currency must match the voucher currency", 400);
    }
    paymentAccountId = selected.rows[0].id;
  }
  const paymentReference = String(input.paymentReference || "").trim();
  if (selectedMethod.rows[0].requires_reference && !paymentReference) {
    throw httpError("A reference is required for this payment method", 400);
  }
  const result = await client.query(
    `INSERT INTO public.business_voucher_payments (
       company_id, voucher_id, payment_date, amount, applied_amount,
       change_amount, payment_method, payment_reference, status, created_by,
       payment_method_id, payment_account_id, direction, currency_code
     )
     SELECT $1, voucher.id, COALESCE($3::date, CURRENT_DATE), $4::numeric,
            CASE WHEN voucher.voucher_type = 'CASH_SALE'
              THEN LEAST($4::numeric, voucher.grand_total)
              ELSE $4::numeric
            END,
            CASE WHEN voucher.voucher_type = 'CASH_SALE'
              THEN GREATEST($4::numeric - voucher.grand_total, 0)
              ELSE 0
            END,
            $5, $6, 'pending', $7, $8, $9, 'INCOMING', voucher.currency_code
     FROM public.business_vouchers voucher
     WHERE voucher.id = $2 AND voucher.company_id = $1
     RETURNING id, amount, applied_amount, change_amount`,
    [
      companyId,
      voucherId,
      input.paymentDate || null,
      amount,
      method,
      paymentReference || null,
      actor?.userId || null,
      paymentMethodId,
      paymentAccountId,
    ],
  );
  if (result.rowCount === 0) throw httpError("Voucher not found", 404);
  await client.query(
    `INSERT INTO public.payment_allocations (
       company_id, payment_id, voucher_id, allocated_amount, created_by
     )
     VALUES ($1, $2, $3, $4::numeric, $5)`,
    [
      companyId,
      result.rows[0].id,
      voucherId,
      result.rows[0].applied_amount,
      actor?.userId,
    ],
  );
  return result.rows[0];
}

async function saveVoucher(companyId, input, voucherId = null, actor) {
  input = {
    ...input,
    voucherType: String(input.voucherType).toUpperCase(),
  };
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    let id = voucherId;
    let existing = null;
    if (voucherId) {
      const result = await client.query(
        `SELECT status, voucher_type, voucher_number
         FROM public.business_vouchers
         WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [voucherId, companyId],
      );
      if (result.rowCount === 0) throw httpError("Voucher not found", 404);
      existing = result.rows[0];
      assertDraftVoucher(existing.status, "edited");
      if (existing.voucher_type !== input.voucherType) {
        throw httpError("A voucher's type cannot be changed after creation", 400);
      }
      if (input.initialPayment !== undefined) {
        throw httpError("Initial payments can only be supplied when creating a voucher", 400);
      }
      const paymentCheck = await client.query(
        `SELECT 1 FROM public.business_voucher_payments
         WHERE company_id = $1 AND voucher_id = $2 LIMIT 1`,
        [companyId, voucherId],
      );
      if (paymentCheck.rowCount) {
        throw httpError("A voucher with recorded payments cannot be edited", 409);
      }
    }
    input.lines = normalizeVoucherLines(input);
    const { companyCode, lines } = await validateReferences(
      client,
      companyId,
      { ...input, id: voucherId },
    );
    if (input.metadata !== undefined) {
      await validateVoucherMetadata(
        client,
        companyId,
        input.voucherType,
        input.metadata,
      );
    }
    if (voucherId) {
      await client.query(
        `UPDATE public.business_vouchers
         SET voucher_date = $1, due_date = $2, business_entity_id = $3,
             store_id = $4, from_store_id = $5, to_store_id = $6,
             related_voucher_id = $7, payment_method = $8, payment_reference = $9,
             reference_number = $10, remarks = $11, currency_code = $12,
             updated_at = NOW()
         WHERE id = $13 AND company_id = $14`,
        [
          input.voucherDate || new Date().toISOString().slice(0, 10),
          input.dueDate || null,
          input.businessEntityId || null,
          input.storeId || null,
          input.fromStoreId || null,
          input.toStoreId || null,
          input.relatedVoucherId || null,
          input.paymentMethod || null,
          input.paymentReference || null,
          input.referenceNumber || null,
          input.remarks || null,
          (input.currencyCode || "ETB").toUpperCase(),
          voucherId,
          companyId,
        ],
      );
      await client.query(
        "DELETE FROM public.business_voucher_lines WHERE voucher_id = $1 AND company_id = $2",
        [voucherId, companyId],
      );
    } else {
      const voucherNumber = await generateVoucherNumber(
        client,
        companyId,
        companyCode,
        input.voucherType,
      );
      const inserted = await client.query(
        `INSERT INTO public.business_vouchers (
           company_id, company_code, voucher_type, voucher_number,
           voucher_date, due_date, business_entity_id, store_id,
           from_store_id, to_store_id, payment_method, payment_reference,
           related_voucher_id, reference_number, remarks, currency_code, prepared_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NULL)
         RETURNING id`,
        [
          companyId,
          companyCode,
          input.voucherType,
          voucherNumber,
          input.voucherDate || new Date().toISOString().slice(0, 10),
          input.dueDate || null,
          input.businessEntityId || null,
          input.storeId || null,
          input.fromStoreId || null,
          input.toStoreId || null,
          input.paymentMethod || null,
          input.paymentReference || null,
          input.relatedVoucherId || null,
          input.referenceNumber || null,
          input.remarks || null,
          (input.currencyCode || "ETB").toUpperCase(),
        ],
      );
      id = inserted.rows[0].id;
    }
    await insertLines(client, companyId, id, lines);
    if (input.metadata !== undefined) {
      await saveVoucherMetadata(client, companyId, id, input.metadata);
    }
    const initialPayment = !voucherId && input.initialPayment
      ? await insertInitialPayment(
        client,
        companyId,
        id,
        input.voucherType,
        {
          ...input.initialPayment,
          paymentMethod: input.initialPayment.paymentMethod || input.paymentMethod,
          paymentReference: input.initialPayment.paymentReference || input.paymentReference,
        },
        actor,
      )
      : null;
    const saved = await fetchVoucher(client, companyId, id);
    await recordVoucherAudit(
      client,
      companyId,
      saved,
      voucherId ? "UPDATED" : "CREATED",
      actor,
    );
    if (initialPayment) {
      await recordVoucherAudit(
        client,
        companyId,
        saved,
        "PAYMENT_RECORDED",
        actor,
        {
          entityType: "business_voucher_payment",
          entityId: String(initialPayment.id),
          description: `Initial payment ${initialPayment.id} recorded for voucher ${saved.voucherNumber}: amount ${initialPayment.amount}, applied ${initialPayment.applied_amount}, change ${initialPayment.change_amount}`,
        },
      );
    }
    await client.query("COMMIT");
    transactionStarted = false;
    return saved;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw httpError("Voucher number or line number already exists", 409);
    }
    if (error.code === "23503" || error.code === "23514") {
      throw httpError("Voucher references or values violate a database constraint", 400);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function deleteDraftVoucher(companyId, voucherId, actor) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await client.query(
      `SELECT id, voucher_number, voucher_type, status
       FROM public.business_vouchers
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [voucherId, companyId],
    );
    if (existing.rowCount === 0) throw httpError("Voucher not found", 404);
    assertDraftVoucher(existing.rows[0].status, "deleted");
    const payments = await client.query(
      `SELECT 1 FROM public.business_voucher_payments
       WHERE company_id = $1 AND voucher_id = $2 LIMIT 1`,
      [companyId, voucherId],
    );
    if (payments.rowCount) {
      throw httpError("A voucher with recorded payments cannot be deleted", 409);
    }
    await recordVoucherAudit(
      client,
      companyId,
      {
        id: existing.rows[0].id,
        voucherNumber: existing.rows[0].voucher_number,
        voucherType: existing.rows[0].voucher_type,
      },
      "DELETED",
      actor,
    );
    await client.query(
      "DELETE FROM public.business_vouchers WHERE id = $1 AND company_id = $2",
      [voucherId, companyId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { id: String(existing.rows[0].id) };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function approveVoucher(companyId, voucherId, actor) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await client.query(
      `SELECT id, voucher_number, voucher_type, status
       FROM public.business_vouchers
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [voucherId, companyId],
    );
    if (existing.rowCount === 0) throw httpError("Voucher not found", 404);
    if (!["draft", "pending"].includes(existing.rows[0].status)) {
      throw httpError(`Voucher cannot be approved from status ${existing.rows[0].status}`, 409);
    }
    await client.query(
      `UPDATE public.business_vouchers
       SET status = 'approved', approved_at = NOW(), approved_by = NULL,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [voucherId, companyId],
    );
    await recordVoucherAudit(client, companyId, {
      id: existing.rows[0].id,
      voucherNumber: existing.rows[0].voucher_number,
      voucherType: existing.rows[0].voucher_type,
    }, "APPROVED", actor);
    const saved = await fetchVoucher(client, companyId, voucherId);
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

async function currentStockBalance(client, companyId, elementId, storeId) {
  const result = await client.query(
    `WITH stock_deltas AS (
       SELECT opening.trade_element_id, opening.store_id,
              opening.opening_quantity AS delta
       FROM public.trade_element_opening_balances opening
       JOIN public.trade_elements opening_element
         ON opening_element.id = opening.trade_element_id
        AND opening_element.company_id = opening.company_id
       WHERE opening.company_id = $1
         AND opening_element.element_type IN ('item', 'product')
         AND opening_element.track_inventory = TRUE
       UNION ALL
       SELECT line.trade_element_id, COALESCE(line.store_id, voucher.store_id) AS store_id,
         CASE
           WHEN voucher.voucher_type = 'GOODS_RECEIVING'
             THEN COALESCE(line.accepted_quantity, line.quantity)
           WHEN voucher.voucher_type IN ('SALES_RETURN', 'STORE_RETURN')
             THEN line.quantity
           WHEN voucher.voucher_type IN ('CASH_SALE', 'CREDIT_SALE', 'STORE_ISSUE', 'ITEM_CONSUMPTION')
             THEN -line.quantity
           WHEN voucher.voucher_type = 'STOCK_ADJUSTMENT'
             THEN CASE WHEN line.adjustment_direction = 'increase' THEN line.quantity ELSE -line.quantity END
           ELSE 0
         END AS delta
       FROM public.business_vouchers voucher
       JOIN public.business_voucher_lines line
         ON line.voucher_id = voucher.id AND line.company_id = voucher.company_id
       JOIN public.trade_elements element
         ON element.id = line.trade_element_id AND element.company_id = line.company_id
       WHERE voucher.company_id = $1 AND voucher.status = 'posted'
         AND voucher.voucher_type <> 'STORE_TRANSFER'
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
       UNION ALL
       SELECT line.trade_element_id, voucher.from_store_id, -line.quantity
       FROM public.business_vouchers voucher
       JOIN public.business_voucher_lines line
         ON line.voucher_id = voucher.id AND line.company_id = voucher.company_id
       JOIN public.trade_elements element
         ON element.id = line.trade_element_id AND element.company_id = line.company_id
       WHERE voucher.company_id = $1 AND voucher.status = 'posted'
         AND voucher.voucher_type = 'STORE_TRANSFER'
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
       UNION ALL
       SELECT line.trade_element_id, voucher.to_store_id, line.quantity
       FROM public.business_vouchers voucher
       JOIN public.business_voucher_lines line
         ON line.voucher_id = voucher.id AND line.company_id = voucher.company_id
       JOIN public.trade_elements element
         ON element.id = line.trade_element_id AND element.company_id = line.company_id
       WHERE voucher.company_id = $1 AND voucher.status = 'posted'
         AND voucher.voucher_type = 'STORE_TRANSFER'
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
     )
     SELECT COALESCE(SUM(delta), 0)::numeric AS balance
     FROM stock_deltas
     WHERE trade_element_id = $2 AND store_id = $3`,
    [companyId, elementId, storeId],
  );
  return result.rows[0].balance;
}

async function getStockBalances(companyId, filters = {}, queryable = pool) {
  const result = await queryable.query(
    `WITH opening AS (
       SELECT balance.trade_element_id, balance.store_id,
              SUM(balance.opening_quantity)::numeric AS opening_quantity
       FROM public.trade_element_opening_balances balance
       JOIN public.trade_elements element
         ON element.id = balance.trade_element_id
        AND element.company_id = balance.company_id
       WHERE balance.company_id = $1
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
       GROUP BY balance.trade_element_id, balance.store_id
     ),
     movements AS (
       SELECT line.trade_element_id,
              COALESCE(line.store_id, voucher.store_id) AS store_id,
              CASE
                WHEN voucher.voucher_type = 'GOODS_RECEIVING'
                  THEN COALESCE(line.accepted_quantity, line.quantity)
                WHEN voucher.voucher_type IN ('SALES_RETURN', 'STORE_RETURN')
                  THEN line.quantity
                WHEN voucher.voucher_type IN ('CASH_SALE', 'CREDIT_SALE', 'STORE_ISSUE', 'ITEM_CONSUMPTION')
                  THEN -line.quantity
                WHEN voucher.voucher_type = 'STOCK_ADJUSTMENT'
                  THEN CASE WHEN line.adjustment_direction = 'increase'
                    THEN line.quantity ELSE -line.quantity END
              END AS delta
       FROM public.business_vouchers voucher
       JOIN public.business_voucher_lines line
         ON line.voucher_id = voucher.id AND line.company_id = voucher.company_id
       JOIN public.trade_elements element
         ON element.id = line.trade_element_id AND element.company_id = line.company_id
       WHERE voucher.company_id = $1
         AND voucher.status = 'posted'
         AND voucher.voucher_type IN (
           'GOODS_RECEIVING', 'SALES_RETURN', 'STORE_RETURN',
           'CASH_SALE', 'CREDIT_SALE', 'STORE_ISSUE',
           'ITEM_CONSUMPTION', 'STOCK_ADJUSTMENT'
         )
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
       UNION ALL
       SELECT line.trade_element_id, voucher.from_store_id, -line.quantity
       FROM public.business_vouchers voucher
       JOIN public.business_voucher_lines line
         ON line.voucher_id = voucher.id AND line.company_id = voucher.company_id
       JOIN public.trade_elements element
         ON element.id = line.trade_element_id AND element.company_id = line.company_id
       WHERE voucher.company_id = $1
         AND voucher.status = 'posted'
         AND voucher.voucher_type = 'STORE_TRANSFER'
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
       UNION ALL
       SELECT line.trade_element_id, voucher.to_store_id, line.quantity
       FROM public.business_vouchers voucher
       JOIN public.business_voucher_lines line
         ON line.voucher_id = voucher.id AND line.company_id = voucher.company_id
       JOIN public.trade_elements element
         ON element.id = line.trade_element_id AND element.company_id = line.company_id
       WHERE voucher.company_id = $1
         AND voucher.status = 'posted'
         AND voucher.voucher_type = 'STORE_TRANSFER'
         AND element.element_type IN ('item', 'product')
         AND element.track_inventory = TRUE
     ),
     dimensions AS (
       SELECT trade_element_id, store_id FROM opening
       UNION
       SELECT trade_element_id, store_id FROM movements
     ),
     movement_totals AS (
       SELECT trade_element_id, store_id,
              SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END)::numeric AS stock_in,
              SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END)::numeric AS stock_out
       FROM movements
       GROUP BY trade_element_id, store_id
     )
     SELECT element.id::text AS trade_element_id,
            element.element_code,
            element.element_name,
            store.id::text AS store_id,
            store.store_name,
            COALESCE(opening.opening_quantity, 0)::text AS opening_quantity,
            COALESCE(movement_totals.stock_in, 0)::text AS total_stock_in,
            COALESCE(movement_totals.stock_out, 0)::text AS total_stock_out,
            (COALESCE(movement_totals.stock_in, 0)
              - COALESCE(movement_totals.stock_out, 0))::text AS net_movement,
            (COALESCE(opening.opening_quantity, 0)
              + COALESCE(movement_totals.stock_in, 0)
              - COALESCE(movement_totals.stock_out, 0))::text AS current_quantity
     FROM dimensions
     JOIN public.trade_elements element
       ON element.id = dimensions.trade_element_id AND element.company_id = $1
     JOIN public.stores store
       ON store.id = dimensions.store_id AND store.company_id = $1
     LEFT JOIN opening
       ON opening.trade_element_id = dimensions.trade_element_id
      AND opening.store_id = dimensions.store_id
     LEFT JOIN movement_totals
       ON movement_totals.trade_element_id = dimensions.trade_element_id
      AND movement_totals.store_id = dimensions.store_id
     WHERE ($2::bigint IS NULL OR element.id = $2)
       AND ($3::bigint IS NULL OR store.id = $3)
     ORDER BY element.element_name, store.store_name, element.id, store.id`,
    [companyId, filters.trade_element_id || null, filters.store_id || null],
  );
  return { stockBalances: result.rows };
}

async function recordVoucherPayment(companyId, voucherId, input, actor) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const voucherResult = await client.query(
      `SELECT id, voucher_number, voucher_type, grand_total, currency_code, status
       FROM public.business_vouchers
       WHERE company_id = $1 AND id = $2
       FOR UPDATE`,
      [companyId, voucherId],
    );
    if (voucherResult.rowCount === 0) throw httpError("Voucher not found", 404);
    const voucher = voucherResult.rows[0];
    if (!["CASH_SALE", "CREDIT_SALE"].includes(voucher.voucher_type) ||
        voucher.status !== "posted") {
      throw httpError("Payments can only be recorded for posted Cash Sales or Credit Sales", 409);
    }

    const balance = await client.query(
      `SELECT
         GREATEST(
           $3::numeric
           - COALESCE((
             SELECT SUM(payment.applied_amount)
             FROM public.business_voucher_payments payment
             WHERE payment.company_id = $1 AND payment.voucher_id = $2
               AND payment.direction = 'INCOMING'
               AND payment.status IN ('pending', 'approved', 'posted')
               AND NOT EXISTS (
                 SELECT 1 FROM public.payment_allocations allocation
                 WHERE allocation.company_id = payment.company_id
                   AND allocation.payment_id = payment.id
               )
           ), 0)
           - COALESCE((
             SELECT SUM(allocation.allocated_amount)
             FROM public.payment_allocations allocation
             JOIN public.business_voucher_payments payment
               ON payment.company_id = allocation.company_id
              AND payment.id = allocation.payment_id
             WHERE allocation.company_id = $1
               AND allocation.voucher_id = $2
               AND payment.direction = 'INCOMING'
               AND payment.status IN ('pending', 'approved', 'posted')
               AND allocation.status IN ('pending', 'approved', 'posted')
           ), 0),
           0
         )::numeric AS outstanding`,
      [companyId, voucherId, voucher.grand_total],
    );
    const outstanding = balance.rows[0].outstanding;
    const available = await client.query(
      "SELECT $1::numeric > 0 AS has_balance, $2::numeric <= $1::numeric AS fits",
      [outstanding, String(input.amount)],
    );
    if (!available.rows[0].has_balance) {
      throw httpError("Voucher has no outstanding balance for another payment", 409);
    }
    if (voucher.voucher_type === "CREDIT_SALE" && !available.rows[0].fits) {
      throw httpError("Credit Sale payment exceeds the remaining outstanding balance", 409);
    }

    let paymentMethod = input.paymentMethod;
    let paymentMethodId = null;
    let paymentAccountId = null;
    if (input.paymentMethodId && input.paymentAccountId) {
      const selected = await client.query(
        `SELECT method.id, method.method_name, method.requires_reference,
                account.id AS payment_account_id, account.currency_code
         FROM public.payment_methods method
         JOIN public.payment_accounts account
           ON account.id = $2 AND account.company_id = $1
          AND account.payment_method_id = method.id
          AND account.status = 'ACTIVE'
         WHERE method.id = $3
           AND method.is_active = TRUE
           AND (method.company_id IS NULL OR method.company_id = $1)
         FOR SHARE OF method, account`,
        [companyId, input.paymentAccountId, input.paymentMethodId],
      );
      if (selected.rowCount === 0) {
        throw httpError("Active payment method and account are required", 400);
      }
      if (selected.rows[0].currency_code !== voucher.currency_code) {
        throw httpError("Payment account currency must match the voucher currency", 400);
      }
      if (selected.rows[0].requires_reference &&
          !String(input.paymentReference || "").trim()) {
        throw httpError("A reference is required for this payment method", 400);
      }
      paymentMethod = selected.rows[0].method_name;
      paymentMethodId = selected.rows[0].id;
      paymentAccountId = selected.rows[0].payment_account_id;
    }

    const inserted = await client.query(
      `INSERT INTO public.business_voucher_payments (
         company_id, voucher_id, payment_date, amount, applied_amount,
         change_amount, payment_method, payment_reference, status, created_by,
         payment_method_id, payment_account_id, direction, currency_code
       )
       VALUES (
         $1, $2, COALESCE($3::date, CURRENT_DATE), $4::numeric,
         CASE WHEN $5 = 'CASH_SALE'
           THEN LEAST($4::numeric, $6::numeric)
           ELSE $4::numeric
         END,
         CASE WHEN $5 = 'CASH_SALE'
           THEN GREATEST($4::numeric - $6::numeric, 0)
           ELSE 0
         END,
         $7, $8, 'pending', $9, $10, $11, 'INCOMING', $12
       )
       RETURNING id, amount, applied_amount, change_amount`,
      [
        companyId,
        voucherId,
        input.paymentDate || null,
        String(input.amount),
        voucher.voucher_type,
        outstanding,
        paymentMethod,
        input.paymentReference || null,
        actor?.userId || null,
        paymentMethodId,
        paymentAccountId,
        voucher.currency_code,
      ],
    );
    await client.query(
      `INSERT INTO public.payment_allocations (
         company_id, payment_id, voucher_id, allocated_amount, created_by
       )
       VALUES ($1, $2, $3, $4::numeric, $5)`,
      [
        companyId,
        inserted.rows[0].id,
        voucherId,
        inserted.rows[0].applied_amount,
        actor?.userId,
      ],
    );
    await recordVoucherAudit(
      client,
      companyId,
      {
        id: voucher.id,
        voucherNumber: voucher.voucher_number,
        voucherType: voucher.voucher_type,
      },
      "PAYMENT_RECORDED",
      actor,
      {
        entityType: "business_voucher_payment",
        entityId: String(inserted.rows[0].id),
        description: `Payment ${inserted.rows[0].id} recorded for voucher ${voucher.voucher_number}: amount ${inserted.rows[0].amount}, applied ${inserted.rows[0].applied_amount}, change ${inserted.rows[0].change_amount}`,
      },
    );
    const saved = await fetchVoucher(client, companyId, voucherId);
    await client.query("COMMIT");
    transactionStarted = false;
    return saved;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503" || error.code === "23514") {
      throw httpError("Payment references or values violate a database constraint", 400);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function postVoucher(companyId, voucherId, actor) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const header = await client.query(
      `SELECT * FROM public.business_vouchers
       WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      [voucherId, companyId],
    );
    if (header.rowCount === 0) throw httpError("Voucher not found", 404);
    const decision = postingDecision(header.rows[0].status);
    if (decision === "already-posted") {
      const saved = await fetchVoucher(client, companyId, voucherId);
      await client.query("COMMIT");
      transactionStarted = false;
      return saved;
    }
    const { lines, related } = await validatePostingReferences(
      client,
      companyId,
      header.rows[0],
    );
    const deltas = buildStockDeltas(header.rows[0], lines);
    await lockStockDimensions(client, companyId, deltas);
    const required = new Map();
    for (const entry of deltas) {
      const key = `${entry.elementId}:${entry.storeId}`;
      const entries = required.get(key) || [];
      entries.push(entry.delta);
      required.set(key, entries);
    }
    for (const [key, entries] of required) {
      if (!entries.some((delta) => delta.startsWith("-"))) continue;
      const [elementId, storeId] = key.split(":");
      const balance = await currentStockBalance(client, companyId, elementId, storeId);
      const availability = await client.query(
        `SELECT $1::numeric + COALESCE(SUM(delta::numeric), 0) >= 0 AS sufficient
         FROM unnest($2::text[]) AS delta`,
        [balance, entries],
      );
      if (!availability.rows[0].sufficient) {
        throw httpError(`Insufficient stock for element ${elementId} in store ${storeId}`, 409);
      }
    }
    if (header.rows[0].voucher_type === "CASH_SALE") {
      const reconciliation = await client.query(
        `SELECT COALESCE(SUM(applied_amount) FILTER (
                  WHERE status IN ('pending', 'approved', 'posted')
                ), 0)::numeric = $3::numeric AS reconciled
         FROM public.business_voucher_payments
         WHERE company_id = $1 AND voucher_id = $2`,
        [companyId, voucherId, header.rows[0].grand_total],
      );
      if (!reconciliation.rows[0].reconciled) {
        throw httpError("A Cash Sale must have a payment matching its posted total", 409);
      }
    }
    await client.query(
      `UPDATE public.business_vouchers
       SET status = 'posted', posted_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [voucherId, companyId],
    );
    if (["CASH_SALE", "CREDIT_SALE"].includes(header.rows[0].voucher_type)) {
      if (header.rows[0].voucher_type === "CREDIT_SALE") {
        const pending = await client.query(
          `SELECT COALESCE(SUM(applied_amount), 0)::numeric <= $3::numeric AS valid
           FROM public.business_voucher_payments
           WHERE company_id = $1 AND voucher_id = $2 AND status = 'pending'`,
          [companyId, voucherId, header.rows[0].grand_total],
        );
        if (!pending.rows[0].valid) {
          throw httpError("Credit Sale initial payments exceed the voucher total", 409);
        }
      }
      await client.query(
        `UPDATE public.business_voucher_payments
         SET status = 'posted', posted_by = $3, updated_at = NOW()
         WHERE company_id = $1 AND voucher_id = $2 AND status = 'pending'`,
        [companyId, voucherId, actor?.userId || null],
      );
       await client.query(
         `UPDATE public.payment_allocations allocation
          SET status = 'posted', updated_at = NOW()
          FROM public.business_voucher_payments payment
          WHERE allocation.company_id = $1
            AND allocation.voucher_id = $2
            AND payment.company_id = allocation.company_id
            AND payment.id = allocation.payment_id
            AND payment.voucher_id = $2
            AND payment.status = 'posted'
            AND allocation.status = 'pending'`,
         [companyId, voucherId],
       );
    }
    if (related && header.rows[0].voucher_type === "GOODS_RECEIVING") {
      const nextStatus = purchaseOrderReceiptStatus(related);
      await client.query(
        `UPDATE public.business_vouchers
         SET status = $3, updated_at = NOW()
         WHERE id = $1 AND company_id = $2`,
        [related.parent.id, companyId, nextStatus],
      );
      await recordVoucherAudit(
        client,
        companyId,
        {
          id: related.parent.id,
          voucherNumber: related.parent.voucher_number,
          voucherType: related.parent.voucher_type,
        },
        nextStatus === "completed" ? "COMPLETED" : "PARTIALLY_RECEIVED",
        actor,
      );
    }
    await recordVoucherAudit(client, companyId, {
      id: header.rows[0].id,
      voucherNumber: header.rows[0].voucher_number,
      voucherType: header.rows[0].voucher_type,
    }, "POSTED", actor);
    const saved = await fetchVoucher(client, companyId, voucherId);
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

module.exports = {
  listVouchers,
  getVoucher,
  saveVoucher,
  deleteDraftVoucher,
  approveVoucher,
  postVoucher,
  recordVoucherPayment,
  getStockBalances,
  recordVoucherAudit,
  validatePostingReferences,
};
