const { requiresStoreForStockMovement } = require("./voucher.inventory");
const { assertVoucherHasLines } = require("./voucher.rules");
const { validateRelatedVoucher, milliunits } = require("./voucher.linked");
const {
  validateVoucherMetadata,
  loadVoucherMetadata,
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

function badReference(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function assertOwnedRows(rows, ids, companyId, label, options = {}) {
  if (rows.length !== ids.length) {
    throw badReference(`A referenced ${label} is missing`);
  }
  for (const row of rows) {
    const companyMatches = options.global
      ? row.company_id === null || String(row.company_id) === String(companyId)
      : String(row.company_id) === String(companyId);
    if (!companyMatches) {
      throw badReference(`A referenced ${label} does not belong to the authenticated company`);
    }
    if (options.status && row.status !== options.status) {
      throw badReference(`A referenced ${label} is not active`);
    }
  }
}

async function validatePostingReferences(client, companyId, voucher) {
  const lineResult = await client.query(
    `SELECT id, company_id, trade_element_id, uom_id, tax_id, store_id,
            adjustment_direction, quantity, accepted_quantity, damaged_quantity,
            system_quantity, physical_quantity
     FROM public.business_voucher_lines
     WHERE voucher_id = $1
     ORDER BY id`,
    [voucher.id],
  );
  assertVoucherHasLines(lineResult.rowCount);
  const lines = lineResult.rows;
  if (lines.some((line) => String(line.company_id) !== String(companyId))) {
    throw badReference("A voucher line does not belong to the authenticated company");
  }
  if (voucher.voucher_type === "GOODS_RECEIVING" &&
      lines.some((line) => line.accepted_quantity === null ||
        line.damaged_quantity === null ||
        milliunits(line.accepted_quantity) + milliunits(line.damaged_quantity) !== milliunits(line.quantity))) {
    throw badReference("Every Goods Receiving line must have matching accepted and damaged quantities");
  }
  if (voucher.voucher_type === "STOCK_ADJUSTMENT" &&
      lines.some((line) =>
        (line.system_quantity === null) !== (line.physical_quantity === null))) {
    throw badReference("Stock adjustment system and physical quantities must both be present");
  }
  if (voucher.voucher_type === "STOCK_ADJUSTMENT" &&
      lines.some((line) => line.system_quantity !== null &&
        (milliunits(line.system_quantity) === milliunits(line.physical_quantity) ||
         milliunits(line.quantity) !== (
           milliunits(line.system_quantity) > milliunits(line.physical_quantity)
             ? milliunits(line.system_quantity) - milliunits(line.physical_quantity)
             : milliunits(line.physical_quantity) - milliunits(line.system_quantity)
         ) ||
         line.adjustment_direction !== (
           milliunits(line.physical_quantity) > milliunits(line.system_quantity)
             ? "increase"
             : "decrease"
         )))) {
    throw badReference("Stock adjustment quantity and direction must match the system and physical counts");
  }

  const elementIds = [...new Set(lines.map((line) => String(line.trade_element_id)))].sort();
  const elements = await client.query(
    `SELECT id, company_id, element_type, track_inventory, status
     FROM public.trade_elements
     WHERE id = ANY($1::bigint[])
     ORDER BY id
     FOR SHARE`,
    [elementIds],
  );
  assertOwnedRows(elements.rows, elementIds, companyId, "trade element", { status: "active" });
  const elementsById = new Map(elements.rows.map((row) => [String(row.id), row]));

  const uomIds = [...new Set(lines.map((line) => String(line.uom_id)))].sort();
  const uoms = await client.query(
    `SELECT id, company_id, status
     FROM public.units_of_measure
     WHERE id = ANY($1::bigint[])
     ORDER BY id
     FOR SHARE`,
    [uomIds],
  );
  assertOwnedRows(uoms.rows, uomIds, companyId, "UOM", { status: "ACTIVE" });

  const taxIds = [...new Set(lines.filter((line) => line.tax_id !== null)
    .map((line) => String(line.tax_id)))].sort();
  if (taxIds.length) {
    const taxes = await client.query(
      `SELECT id, company_id, status
       FROM public.tax_rates
       WHERE id = ANY($1::bigint[])
       ORDER BY id
       FOR SHARE`,
      [taxIds],
    );
    assertOwnedRows(taxes.rows, taxIds, companyId, "tax rate", { status: "active", global: true });
  }

  const storeIds = [...new Set([
    voucher.store_id,
    voucher.from_store_id,
    voucher.to_store_id,
    ...lines.map((line) => line.store_id),
  ].filter((id) => id !== null && id !== undefined).map(String))].sort();
  if (storeIds.length) {
    const stores = await client.query(
      `SELECT id, company_id, status
       FROM public.stores
       WHERE id = ANY($1::bigint[])
       ORDER BY id
       FOR SHARE`,
      [storeIds],
    );
    assertOwnedRows(stores.rows, storeIds, companyId, "store", { status: "ACTIVE" });
  }

  if (voucher.business_entity_id !== null && voucher.business_entity_id !== undefined) {
    const person = await client.query(
      "SELECT id, company_id FROM public.persons WHERE id = $1 FOR SHARE",
      [voucher.business_entity_id],
    );
    const organization = await client.query(
      "SELECT id, company_id FROM public.organizations WHERE id = $1 FOR SHARE",
      [voucher.business_entity_id],
    );
    const entities = [...person.rows, ...organization.rows];
    if (entities.length === 0 ||
        entities.some((entity) => String(entity.company_id) !== String(companyId))) {
      throw badReference("Business entity is missing, ambiguous, or not owned by the authenticated company");
    }
  }

  const linesWithElements = lines.map((line) => {
    const element = elementsById.get(String(line.trade_element_id));
    if (!element) throw badReference("A voucher line references a missing trade element");
    if (INVENTORY_ONLY_TYPES.has(voucher.voucher_type) &&
        (element.element_type === "service" || !element.track_inventory)) {
      throw badReference("Inventory vouchers accept only inventory-tracked items and products");
    }
    if (element.element_type === "service" && line.store_id !== null) {
      throw badReference("Services cannot be assigned to a store");
    }
    if (voucher.voucher_type === "STORE_TRANSFER" && line.store_id !== null) {
      throw badReference("Store transfer lines must use the header's source and destination stores");
    }
    if (requiresStoreForStockMovement(voucher.voucher_type, element) &&
        line.store_id === null && voucher.store_id === null) {
      throw badReference("A store is required for inventory-tracked voucher lines");
    }
    if (voucher.voucher_type === "STOCK_ADJUSTMENT" &&
        !["increase", "decrease"].includes(line.adjustment_direction)) {
      throw badReference("Stock adjustment lines require an increase or decrease direction");
    }
    return {
      ...line,
      element_type: element.element_type,
      track_inventory: element.track_inventory,
    };
  });

  if (voucher.voucher_type === "STORE_TRANSFER" &&
      (!voucher.from_store_id || !voucher.to_store_id ||
       String(voucher.from_store_id) === String(voucher.to_store_id))) {
    throw badReference("Store transfer requires two different company-owned stores");
  }

  const metadata = await loadVoucherMetadata(client, companyId, voucher.id);
  if (metadata) {
    await validateVoucherMetadata(
      client,
      companyId,
      voucher.voucher_type,
      metadata,
    );
  }
  const related = await validateRelatedVoucher(client, companyId, voucher, {
    currentVoucherId: voucher.id,
    lines: linesWithElements,
    lock: true,
    validateRemaining: true,
  });
  return { lines: linesWithElements, related };
}

module.exports = { validatePostingReferences };
