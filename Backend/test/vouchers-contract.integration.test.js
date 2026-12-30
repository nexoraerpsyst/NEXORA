const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createDatabasePool } = require("../src/config/createDatabasePool");
const {
  configureIsolatedTestDatabase,
  verifyIsolatedTestDatabase,
} = require("../src/config/isolatedTestDatabase");
const runIntegration = process.env.NEXORA_RUN_DB_INTEGRATION === "1";
const integrationTarget = runIntegration
  ? configureIsolatedTestDatabase({ required: true })
  : null;

function milliunits(value) {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0"));
}

test("stock balance API uses accepted receipts, posted movements, and both transfer stores", {
  skip: !integrationTarget,
}, async (context) => {
  const pool = createDatabasePool();
  let client;
  let transactionStarted = false;
  try {
    await verifyIsolatedTestDatabase(pool);
    const voucherService = require("../src/modules/vouchers/voucher.service");
    client = await pool.connect();
    await client.query("BEGIN");
    transactionStarted = true;
    const references = await client.query(
      `SELECT company.id AS company_id, company.company_code,
              element.id AS element_id, uom.id AS uom_id,
              store.id AS store_id, store.store_type
       FROM public.companies company
       JOIN public.trade_elements element
         ON element.company_id = company.id
        AND element.element_type IN ('item', 'product')
        AND element.track_inventory = TRUE
        AND element.status = 'active'
       JOIN public.units_of_measure uom
         ON uom.company_id = company.id AND uom.status = 'ACTIVE'
       JOIN public.stores store
         ON store.company_id = company.id AND store.status = 'ACTIVE'
       ORDER BY company.id, element.id, store.id, uom.id
       LIMIT 1`,
    );
    if (references.rowCount === 0) {
      context.skip("An active company, tracked element, UOM, and store fixture are required");
      return;
    }
    const fixture = references.rows[0];
    const destination = await client.query(
      `INSERT INTO public.stores (
         company_id, store_code, store_name, store_type, status
       )
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       RETURNING id`,
      [
        fixture.company_id,
        `T-${randomUUID().replace(/-/g, "").slice(0, 20)}`,
        `Contract Test ${randomUUID()}`,
        fixture.store_type,
      ],
    );
    const destinationStoreId = destination.rows[0].id;

    const before = await voucherService.getStockBalances(
      String(fixture.company_id),
      {
        trade_element_id: String(fixture.element_id),
        store_id: String(fixture.store_id),
      },
      client,
    );
    const beforeRow = before.stockBalances[0];
    const beforeQuantity = beforeRow ? milliunits(beforeRow.current_quantity) : 0n;
    const beforeIn = beforeRow ? milliunits(beforeRow.total_stock_in) : 0n;
    const beforeOut = beforeRow ? milliunits(beforeRow.total_stock_out) : 0n;

    const receivingId = await insertVoucher(client, fixture, {
      type: "GOODS_RECEIVING",
      storeId: fixture.store_id,
    });
    await client.query(
      `INSERT INTO public.business_voucher_lines (
         company_id, voucher_id, line_number, trade_element_id, uom_id,
         quantity, unit_price, accepted_quantity, damaged_quantity
       )
       VALUES ($1, $2, 1, $3, $4, 10.000, 0, 7.000, 3.000)`,
      [fixture.company_id, receivingId, fixture.element_id, fixture.uom_id],
    );
    await client.query(
      "UPDATE public.business_vouchers SET status = 'posted' WHERE id = $1",
      [receivingId],
    );

    const transferId = await insertVoucher(client, fixture, {
      type: "STORE_TRANSFER",
      fromStoreId: fixture.store_id,
      toStoreId: destinationStoreId,
    });
    await client.query(
      `INSERT INTO public.business_voucher_lines (
         company_id, voucher_id, line_number, trade_element_id, uom_id,
         quantity, unit_price
       )
       VALUES ($1, $2, 1, $3, $4, 2.000, 0)`,
      [fixture.company_id, transferId, fixture.element_id, fixture.uom_id],
    );
    await client.query(
      "UPDATE public.business_vouchers SET status = 'posted' WHERE id = $1",
      [transferId],
    );

    const after = await voucherService.getStockBalances(
      String(fixture.company_id),
      { trade_element_id: String(fixture.element_id) },
      client,
    );
    const source = after.stockBalances.find((row) => row.store_id === String(fixture.store_id));
    const target = after.stockBalances.find((row) => row.store_id === String(destinationStoreId));
    assert.ok(source);
    assert.ok(target);
    assert.equal(milliunits(source.total_stock_in) - beforeIn, 7000n);
    assert.equal(milliunits(source.total_stock_out) - beforeOut, 2000n);
    assert.equal(milliunits(source.current_quantity) - beforeQuantity, 5000n);
    assert.equal(milliunits(target.total_stock_in), 2000n);
    assert.equal(milliunits(target.total_stock_out), 0n);
    assert.equal(milliunits(target.current_quantity), 2000n);
  } finally {
    try {
      if (transactionStarted && client) await client.query("ROLLBACK");
    } finally {
      if (client) client.release();
      await pool.end();
    }
  }
});

test("company-scoped voucher links, metadata, payments, and permission catalog are installed", {
  skip: !integrationTarget,
}, async (context) => {
  const pool = createDatabasePool();
  let client;
  let transactionStarted = false;
  try {
    await verifyIsolatedTestDatabase(pool);
    client = await pool.connect();
    const columns = await client.query(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND (table_name, column_name) IN (
           ('business_voucher_lines', 'accepted_quantity'),
           ('business_voucher_lines', 'damaged_quantity'),
           ('business_voucher_lines', 'batch_number'),
           ('business_voucher_lines', 'expiry_date'),
           ('business_voucher_lines', 'system_quantity'),
           ('business_voucher_lines', 'physical_quantity')
         )`,
    );
    assert.equal(columns.rowCount, 6);
    const tables = await client.query(
      `SELECT to_regclass('public.business_voucher_metadata') AS metadata,
              to_regclass('public.business_voucher_payments') AS payments`,
    );
    assert.ok(tables.rows[0].metadata);
    assert.ok(tables.rows[0].payments);
    const permissions = await client.query(
      `SELECT permission_code FROM public.permissions
       WHERE permission_code = ANY($1::text[])`,
      [[
        "voucher:view",
        "voucher:create",
        "voucher:edit",
        "voucher:delete",
        "voucher:approve",
        "voucher:post",
      ]],
    );
    assert.equal(permissions.rowCount, 6);

    await client.query("BEGIN");
    transactionStarted = true;
    const companies = await client.query(
      "SELECT id, company_code FROM public.companies ORDER BY id LIMIT 2",
    );
    if (companies.rowCount < 2) {
      context.skip("Two company fixtures are required for cross-company FK verification");
      return;
    }
    const [owner, other] = companies.rows;
    const parent = await insertVoucher(client, other, { type: "PURCHASE_ORDER" });
    const child = await insertVoucher(client, owner, { type: "GOODS_RECEIVING" });
    await client.query("SAVEPOINT cross_company_reference");
    await assert.rejects(
      client.query(
        "UPDATE public.business_vouchers SET related_voucher_id = $1 WHERE id = $2",
        [parent, child],
      ),
      (error) => error.code === "23503",
    );
    await client.query("ROLLBACK TO SAVEPOINT cross_company_reference");
  } finally {
    try {
      if (transactionStarted && client) await client.query("ROLLBACK");
    } finally {
      if (client) client.release();
      await pool.end();
    }
  }
});

async function insertVoucher(client, company, { type, storeId = null, fromStoreId = null, toStoreId = null }) {
  const result = await client.query(
    `INSERT INTO public.business_vouchers (
       company_id, company_code, voucher_type, voucher_number,
       store_id, from_store_id, to_store_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      company.company_id || company.id,
      company.company_code,
      type,
      `CONTRACT-${randomUUID()}`,
      storeId,
      fromStoreId,
      toStoreId,
    ],
  );
  return result.rows[0].id;
}
