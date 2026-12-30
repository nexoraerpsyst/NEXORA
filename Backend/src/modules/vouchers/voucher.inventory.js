const OUTBOUND_TYPES = new Set([
  "CASH_SALE",
  "CREDIT_SALE",
  "STORE_ISSUE",
  "ITEM_CONSUMPTION",
]);
const STOCK_EFFECT_TYPES = new Set([
  ...OUTBOUND_TYPES,
  "GOODS_RECEIVING",
  "SALES_RETURN",
  "STORE_RETURN",
  "STOCK_ADJUSTMENT",
]);

function requiresStoreForStockMovement(type, element) {
  return STOCK_EFFECT_TYPES.has(type) &&
    element.element_type !== "service" &&
    element.track_inventory === true;
}

async function lockStockDimensions(client, companyId, dimensions) {
  const keys = [...new Set(dimensions.map(
    ({ elementId, storeId }) => `${companyId}:${elementId}:${storeId}`,
  ))].sort();
  for (const key of keys) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('nexora-voucher-stock'), hashtext($1))",
      [key],
    );
  }
}

function buildStockDeltas(voucher, lines) {
  const type = voucher.voucher_type;
  const deltas = [];
  for (const line of lines) {
    if (line.element_type === "service" || !line.track_inventory) continue;
    const quantity = String(
      type === "GOODS_RECEIVING"
        ? (line.accepted_quantity ?? line.quantity)
        : line.quantity,
    );
    if (type === "STORE_TRANSFER") {
      deltas.push({ elementId: String(line.trade_element_id), storeId: String(voucher.from_store_id), delta: `-${quantity}` });
      deltas.push({ elementId: String(line.trade_element_id), storeId: String(voucher.to_store_id), delta: quantity });
      continue;
    }
    let delta = null;
    if (["GOODS_RECEIVING", "SALES_RETURN", "STORE_RETURN"].includes(type)) delta = quantity;
    if (OUTBOUND_TYPES.has(type)) delta = `-${quantity}`;
    if (type === "STOCK_ADJUSTMENT") {
      delta = line.adjustment_direction === "increase" ? quantity : `-${quantity}`;
    }
    const storeId = line.store_id || voucher.store_id;
    if (delta && storeId) {
      deltas.push({ elementId: String(line.trade_element_id), storeId: String(storeId), delta });
    }
  }
  return deltas;
}

module.exports = {
  buildStockDeltas,
  OUTBOUND_TYPES,
  requiresStoreForStockMovement,
  lockStockDimensions,
};
