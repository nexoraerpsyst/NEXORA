const { LINKED_VOUCHER_TYPES } = require("./voucher.validation");

const LINK_DETAILS = Object.freeze({
  SALES_RETURN: {
    parentTypes: LINKED_VOUCHER_TYPES.SALES_RETURN,
    eligibleStatuses: new Set(["posted"]),
    label: "sale",
  },
  GOODS_RECEIVING: {
    parentTypes: LINKED_VOUCHER_TYPES.GOODS_RECEIVING,
    eligibleStatuses: new Set(["draft", "approved", "posted", "partially_received"]),
    label: "purchase order",
  },
  STORE_ISSUE: {
    parentTypes: LINKED_VOUCHER_TYPES.STORE_ISSUE,
    eligibleStatuses: new Set(["approved", "posted", "partially_received"]),
    label: "store request",
  },
  STORE_RETURN: {
    parentTypes: LINKED_VOUCHER_TYPES.STORE_RETURN,
    eligibleStatuses: new Set(["posted"]),
    label: "store issue",
  },
});

function linkedError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function milliunits(value) {
  const [whole, fraction = ""] = String(value).split(".");
  if (fraction.length > 3) throw linkedError("Voucher quantities may have at most 3 decimal places");
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0") || "0");
}

async function validateRelatedVoucher(client, companyId, voucher, options = {}) {
  const details = LINK_DETAILS[voucher.voucher_type || voucher.voucherType];
  const relatedVoucherId = voucher.related_voucher_id ?? voucher.relatedVoucherId;
  if (!details) {
    if (relatedVoucherId) throw linkedError("This voucher type cannot reference another voucher");
    return null;
  }
  const childType = voucher.voucher_type || voucher.voucherType;
  if (!relatedVoucherId) {
    if (childType === "GOODS_RECEIVING") return null;
    throw linkedError(`${voucher.voucher_type || voucher.voucherType} requires a related voucher`);
  }
  if (options.currentVoucherId &&
      String(options.currentVoucherId) === String(relatedVoucherId)) {
    throw linkedError("A voucher cannot reference itself");
  }

  const parentResult = await client.query(
    `SELECT id, company_id, voucher_type, voucher_number, status,
            business_entity_id, store_id
     FROM public.business_vouchers
     WHERE id = $1 AND company_id = $2
     ${options.lock ? "FOR UPDATE" : ""}`,
    [relatedVoucherId, companyId],
  );
  if (parentResult.rowCount === 0) {
    throw linkedError("Related voucher is missing or belongs to another company");
  }
  const parent = parentResult.rows[0];
  if (!details.parentTypes.has(parent.voucher_type)) {
    throw linkedError(`${childType} must reference ${[...details.parentTypes].join(" or ")}`);
  }
  if (!details.eligibleStatuses.has(parent.status)) {
    throw linkedError(`Related ${details.label} is not eligible in status ${parent.status}`, 409);
  }

  const childEntityId = voucher.business_entity_id ?? voucher.businessEntityId;
  const childStoreId = voucher.store_id ?? voucher.storeId;
  if (childType === "SALES_RETURN" &&
      String(childEntityId || "") !== String(parent.business_entity_id || "")) {
    throw linkedError("A sales return must use the same business entity as its source sale");
  }
  if (childType === "GOODS_RECEIVING" &&
      String(childEntityId || "") !== String(parent.business_entity_id || "")) {
    throw linkedError("Goods receiving must use the same supplier as its purchase order");
  }
  if (["GOODS_RECEIVING", "STORE_ISSUE", "STORE_RETURN"].includes(childType) &&
      parent.store_id !== null && parent.store_id !== undefined &&
      String(childStoreId || "") !== String(parent.store_id)) {
    throw linkedError(`The related ${details.label} is assigned to a different store`);
  }

  const parentLinesResult = await client.query(
    `SELECT trade_element_id, uom_id, quantity
     FROM public.business_voucher_lines
     WHERE company_id = $1 AND voucher_id = $2`,
    [companyId, relatedVoucherId],
  );
  const parentQuantities = new Map();
  for (const line of parentLinesResult.rows) {
    const key = `${line.trade_element_id}:${line.uom_id}`;
    parentQuantities.set(key, (parentQuantities.get(key) || 0n) + milliunits(line.quantity));
  }
  if (parentQuantities.size === 0) {
    throw linkedError(`Related ${details.label} has no lines`, 409);
  }

  const candidateLines = options.lines || [];
  for (const line of candidateLines) {
    const elementId = line.tradeElementId ?? line.trade_element_id;
    const uomId = line.uomId ?? line.uom_id;
    if (!parentQuantities.has(`${elementId}:${uomId}`)) {
      throw linkedError("Every linked voucher line must match a source trade element and UOM");
    }
  }

  if (!options.validateRemaining) {
    return { parent, parentQuantities };
  }

  const priorResult = await client.query(
    `SELECT line.trade_element_id, line.uom_id, SUM(line.quantity)::text AS quantity
     FROM public.business_vouchers child
     JOIN public.business_voucher_lines line
       ON line.company_id = child.company_id AND line.voucher_id = child.id
     WHERE child.company_id = $1
       AND child.related_voucher_id = $2
       AND child.voucher_type = $3
       AND child.status = 'posted'
       AND child.id <> $4
     GROUP BY line.trade_element_id, line.uom_id`,
    [companyId, relatedVoucherId, childType, options.currentVoucherId || 0],
  );
  const received = new Map(priorResult.rows.map((line) => [
    `${line.trade_element_id}:${line.uom_id}`,
    milliunits(line.quantity),
  ]));
  const requested = new Map();
  for (const line of candidateLines) {
    const key = `${line.tradeElementId ?? line.trade_element_id}:${line.uomId ?? line.uom_id}`;
    requested.set(key, (requested.get(key) || 0n) + milliunits(line.quantity));
  }
  for (const [key, quantity] of requested) {
    const ordered = parentQuantities.get(key);
    const prior = received.get(key) || 0n;
    if (prior + quantity > ordered) {
      throw linkedError(
        `Linked quantity exceeds the remaining quantity for source line ${key}`,
        409,
      );
    }
  }

  return {
    parent,
    parentQuantities,
    priorQuantities: received,
    requestedQuantities: requested,
  };
}

function purchaseOrderReceiptStatus(related) {
  return [...related.parentQuantities].every(([key, ordered]) =>
    (related.priorQuantities.get(key) || 0n) +
      (related.requestedQuantities.get(key) || 0n) >= ordered)
    ? "completed"
    : "partially_received";
}

module.exports = {
  validateRelatedVoucher,
  purchaseOrderReceiptStatus,
  LINK_DETAILS,
  milliunits,
};
