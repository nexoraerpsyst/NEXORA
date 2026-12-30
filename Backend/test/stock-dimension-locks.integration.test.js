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

test("serializes stock operations sharing a company, element, and store lock", {
  skip: !integrationTarget,
}, async () => {
  const pool = createDatabasePool({ max: 2 });
  let first;
  let second;
  let firstTransaction = false;
  let secondTransaction = false;
  try {
    await verifyIsolatedTestDatabase(pool);
    first = await pool.connect();
    second = await pool.connect();
    const dimension = `integration:${process.pid}:${Date.now()}:element:store`;
    const lock = "SELECT pg_advisory_xact_lock(hashtext('nexora-voucher-stock'), hashtext($1))";
    await first.query("BEGIN");
    firstTransaction = true;
    await first.query(lock, [dimension]);
    await second.query("BEGIN");
    secondTransaction = true;
    let secondAcquired = false;
    const waiting = second.query(lock, [dimension]).then(() => {
      secondAcquired = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(secondAcquired, false);
    await first.query("COMMIT");
    firstTransaction = false;
    await waiting;
    assert.equal(secondAcquired, true);
    await second.query("COMMIT");
    secondTransaction = false;
  } finally {
    try {
      if (firstTransaction && first) await first.query("ROLLBACK");
      if (secondTransaction && second) await second.query("ROLLBACK");
    } finally {
      if (first) first.release();
      if (second) second.release();
      await pool.end();
    }
  }
});

test("database triggers reject mutation of posted vouchers and their lines", {
  skip: !integrationTarget,
}, async () => {
  const pool = createDatabasePool({ max: 1 });
  let client;
  let transactionStarted = false;
  try {
    await verifyIsolatedTestDatabase(pool);
    client = await pool.connect();
    await client.query("BEGIN");
    transactionStarted = true;
    const companyResult = await client.query(
      "SELECT id, company_code FROM public.companies ORDER BY id LIMIT 1",
    );
    assert.equal(companyResult.rowCount, 1, "a company fixture is required");
    const company = companyResult.rows[0];
    const insertedVoucher = await client.query(
      `INSERT INTO public.business_vouchers (
         company_id, company_code, voucher_type, voucher_number, status
       )
       VALUES ($1, $2, 'GOODS_RECEIVING', $3, 'draft')
       RETURNING id`,
      [company.id, company.company_code, `HARDEN-TEST-${randomUUID()}`],
    );
    const voucherId = insertedVoucher.rows[0].id;
    const references = await client.query(
      `SELECT element.id AS element_id, uom.id AS uom_id
       FROM public.trade_elements element
       JOIN public.units_of_measure uom
         ON uom.company_id = element.company_id
       WHERE element.company_id = $1
         AND element.element_type IN ('item', 'product')
       ORDER BY element.id, uom.id
       LIMIT 1`,
      [company.id],
    );
    let lineId = null;
    if (references.rowCount) {
      const line = await client.query(
        `INSERT INTO public.business_voucher_lines (
           company_id, voucher_id, line_number, trade_element_id, uom_id, quantity
         )
         VALUES ($1, $2, 1, $3, $4, 1)
         RETURNING id`,
        [
          company.id,
          voucherId,
          references.rows[0].element_id,
          references.rows[0].uom_id,
        ],
      );
      lineId = line.rows[0].id;
    }
    await client.query(
      "UPDATE public.business_vouchers SET status = 'posted', posted_at = NOW() WHERE id = $1",
      [voucherId],
    );

    for (const [savepoint, mutation] of [
      ["posted_header_update", () => client.query(
        "UPDATE public.business_vouchers SET remarks = 'forbidden' WHERE id = $1",
        [voucherId],
      )],
      ["posted_header_delete", () => client.query(
        "DELETE FROM public.business_vouchers WHERE id = $1",
        [voucherId],
      )],
      ["posted_line_insert", () => client.query(
        `INSERT INTO public.business_voucher_lines (
           company_id, voucher_id, line_number, trade_element_id, uom_id, quantity
         )
         VALUES ($1, $2, 2, $3, $4, 1)`,
        [
          company.id,
          voucherId,
          references.rows[0] ? references.rows[0].element_id : "0",
          references.rows[0] ? references.rows[0].uom_id : "0",
        ],
      )],
    ]) {
      await client.query(`SAVEPOINT ${savepoint}`);
      await assert.rejects(mutation, (error) => error.code === "55000");
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    }

    if (lineId) {
      for (const [savepoint, mutation] of [
        ["posted_line_update", () => client.query(
          "UPDATE public.business_voucher_lines SET quantity = 2 WHERE id = $1",
          [lineId],
        )],
        ["posted_line_delete", () => client.query(
          "DELETE FROM public.business_voucher_lines WHERE id = $1",
          [lineId],
        )],
      ]) {
        await client.query(`SAVEPOINT ${savepoint}`);
        await assert.rejects(mutation, (error) => error.code === "55000");
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      }
    }
  } finally {
    try {
      if (transactionStarted && client) await client.query("ROLLBACK");
    } finally {
      if (client) client.release();
      await pool.end();
    }
  }
});
