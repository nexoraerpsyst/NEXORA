const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const service = require("../src/modules/vouchers/voucher.service");

function empty(rows = []) {
  return { rows, rowCount: rows.length };
}

function withClient(queryHandler, run) {
  const originalConnect = pool.connect;
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      return queryHandler(sql, values);
    },
    release() {},
  };
  pool.connect = async () => client;
  return Promise.resolve()
    .then(() => run(calls))
    .finally(() => {
      pool.connect = originalConnect;
    });
}

test("creates voucher lines with one value per column and keeps receiving fields aligned", async () => {
  let lineInsert;
  const header = {
    id: "9",
    company_code: "C001",
    voucher_type: "PURCHASE_ORDER",
    voucher_number: "POV-C001-00001",
    voucher_date: "2026-01-10",
    due_date: null,
    business_entity_id: null,
    store_id: null,
    from_store_id: null,
    to_store_id: null,
    payment_method: null,
    payment_reference: null,
    related_voucher_id: null,
    reference_number: null,
    remarks: null,
    currency_code: "ETB",
    subtotal: "10.00",
    discount_amount: "0.00",
    tax_amount: "0.00",
    grand_total: "10.00",
    status: "draft",
    prepared_by: null,
    approved_by: null,
    created_at: null,
    updated_at: null,
    approved_at: null,
    posted_at: null,
  };
  await withClient((sql, values) => {
    if (sql === "BEGIN" || sql === "COMMIT") return empty();
    if (sql.includes("SELECT company_code FROM public.companies")) {
      return empty([{ company_code: "C001" }]);
    }
    if (sql.includes("FROM public.trade_elements")) {
      return empty([{
        id: "2",
        element_type: "item",
        track_inventory: true,
        price_type: "BEFORE_VAT",
        tax_id: null,
      }]);
    }
    if (sql.includes("FROM public.units_of_measure")) return empty([{ id: "3" }]);
    if (sql.includes("pg_advisory_xact_lock")) return empty();
    if (sql.includes("regexp_match(voucher_number")) return empty([{ maximum: "0" }]);
    if (sql.includes("INSERT INTO public.business_vouchers")) {
      return empty([{ id: "9" }]);
    }
    if (sql.includes("INSERT INTO public.business_voucher_lines")) {
      lineInsert = { sql, values };
      return empty();
    }
    if (sql.includes("FROM public.business_vouchers")) return empty([header]);
    if (sql.includes("FROM public.business_voucher_metadata")) return empty();
    if (sql.includes("FROM public.business_voucher_payments")) {
      return sql.includes("COALESCE(SUM(applied_amount) FILTER")
        ? empty([{
          amount_paid: "0",
          outstanding_balance: "10",
          change_amount: "0",
          pending_amount: "0",
        }])
        : empty();
    }
    if (sql.includes("FROM public.business_voucher_lines")) return empty();
    if (sql.includes("FROM public.company_admins")) {
      return empty([{ id: "12", username: "admin" }]);
    }
    if (sql.includes("INSERT INTO activity_logs")) {
      return empty([{ id: "90", createdAt: new Date() }]);
    }
    return empty();
  }, async () => {
    await service.saveVoucher("1", {
      voucherType: "PURCHASE_ORDER",
      lines: [{
        tradeElementId: "2",
        uomId: "3",
        quantity: "1",
        unitPrice: "10",
        batchNumber: "LOT-A",
        description: "Test line",
      }],
    }, null, { userId: "12", username: "admin" });

    assert.ok(lineInsert);
    assert.match(lineInsert.sql, /\$21::numeric,\s*\$22\s+FROM taxed/);
    assert.doesNotMatch(lineInsert.sql, /\$23/);
    assert.deepEqual(lineInsert.values.slice(14), [
      null,
      null,
      null,
      "LOT-A",
      null,
      null,
      null,
      "Test line",
    ]);
    assert.equal(lineInsert.values.length, 22);
  });
});

test("rejects posted voucher updates and deletions through service operations", async () => {
  await withClient((sql) => {
    if (sql.includes("SELECT status, voucher_type")) {
      return empty([{ status: "posted", voucher_type: "GOODS_RECEIVING" }]);
    }
    if (sql.includes("SELECT id, voucher_number, voucher_type, status")) {
      return empty([{
        id: "9",
        voucher_number: "GRV-C001-00001",
        voucher_type: "GOODS_RECEIVING",
        status: "posted",
      }]);
    }
    return empty();
  }, async (calls) => {
    await assert.rejects(
      service.saveVoucher("1", { voucherType: "GOODS_RECEIVING" }, "9", {
        userId: "2",
      }),
      { statusCode: 409 },
    );
    await assert.rejects(
      service.deleteDraftVoucher("1", "9", { userId: "2" }),
      { statusCode: 409 },
    );
    assert.equal(calls.filter((call) => call.sql === "ROLLBACK").length, 2);
  });
});

test("duplicate posting returns the existing posted voucher without new stock or audit writes", async () => {
  const posted = {
    id: "9",
    company_code: "C001",
    voucher_type: "GOODS_RECEIVING",
    voucher_number: "GRV-C001-00001",
    voucher_date: "2026-01-10",
    due_date: null,
    business_entity_id: null,
    store_id: "4",
    from_store_id: null,
    to_store_id: null,
    payment_method: null,
    payment_reference: null,
    related_voucher_id: null,
    reference_number: null,
    remarks: null,
    currency_code: "ETB",
    subtotal: "20.00",
    discount_amount: "0.00",
    tax_amount: "0.00",
    grand_total: "20.00",
    status: "posted",
    prepared_by: null,
    approved_by: null,
    created_at: null,
    updated_at: null,
    approved_at: null,
    posted_at: null,
  };
  await withClient((sql) => {
    if (sql.includes("FROM public.business_vouchers")) return empty([posted]);
    if (sql.includes("FROM public.business_voucher_lines")) return empty();
    if (sql.includes("FROM public.business_voucher_metadata")) return empty([]);
    if (sql.includes("FROM public.business_voucher_payments") &&
        sql.includes("COALESCE(SUM(applied_amount) FILTER")) {
      return empty([{
        amount_paid: "0",
        outstanding_balance: "20",
        change_amount: "0",
        pending_amount: "0",
      }]);
    }
    if (sql.includes("FROM public.business_voucher_payments")) return empty([]);
    return empty();
  }, async (calls) => {
    const saved = await service.postVoucher("1", "9", { userId: "2" });
    assert.equal(saved.status, "posted");
    assert.equal(calls.filter((call) => call.sql.includes("pg_advisory_xact_lock")).length, 0);
    assert.equal(calls.some((call) => call.sql.includes("INSERT INTO activity_logs")), false);
    assert.equal(calls.filter((call) => call.sql === "COMMIT").length, 1);
  });
});

test("posting acquires the same stock-dimension lock and records the company-admin actor", async () => {
  const header = {
    id: "9",
    company_id: "1",
    company_code: "C001",
    voucher_type: "GOODS_RECEIVING",
    voucher_number: "GRV-C001-00001",
    voucher_date: "2026-01-10",
    due_date: null,
    business_entity_id: null,
    store_id: "4",
    from_store_id: null,
    to_store_id: null,
    payment_method: null,
    payment_reference: null,
    related_voucher_id: "10",
    reference_number: null,
    remarks: null,
    currency_code: "ETB",
    subtotal: "20.00",
    discount_amount: "0.00",
    tax_amount: "0.00",
    grand_total: "20.00",
    status: "approved",
    prepared_by: null,
    approved_by: null,
    created_at: null,
    updated_at: null,
    approved_at: null,
    posted_at: null,
  };
  const line = {
    id: "8",
    company_id: "1",
    voucher_id: "9",
    line_number: 1,
    trade_element_id: "2",
    element_code: "ITEM-C001-00001",
    element_name: "Test Item",
    element_type: "item",
    uom_id: "3",
    store_id: "4",
    quantity: "2",
    unit_price: "10",
    discount_percent: "0",
    discount_amount: "0",
    tax_id: null,
    tax_rate: "0",
    tax_amount: "0",
    line_subtotal: "20",
    line_total: "20",
    adjustment_direction: null,
    accepted_quantity: "2",
    damaged_quantity: "0",
    batch_number: null,
    expiry_date: null,
    system_quantity: null,
    physical_quantity: null,
    description: null,
  };
  await withClient((sql) => {
    if (sql.includes("SELECT id, company_id, voucher_type, voucher_number") &&
        sql.includes("FOR UPDATE")) {
      return empty([{
        id: "10",
        company_id: "1",
        voucher_type: "PURCHASE_ORDER",
        voucher_number: "POV-C001-00001",
        status: "posted",
        business_entity_id: null,
        store_id: "4",
      }]);
    }
    if (sql.includes("SELECT trade_element_id, uom_id, quantity")) {
      return empty([{ trade_element_id: "2", uom_id: "3", quantity: "10" }]);
    }
    if (sql.includes("SELECT line.trade_element_id, line.uom_id, SUM(line.quantity)")) {
      return empty([]);
    }
    if (sql.includes("FROM public.business_voucher_metadata")) return empty([]);
    if (sql.includes("FROM public.business_voucher_payments") &&
        sql.includes("SELECT COALESCE(SUM(applied_amount) FILTER")) {
      return empty([{
        amount_paid: "0",
        outstanding_balance: "20",
        change_amount: "0",
        pending_amount: "0",
      }]);
    }
    if (sql.includes("FROM public.business_voucher_payments")) return empty([]);
    if (sql.includes("FROM public.business_voucher_lines") &&
        sql.includes("SELECT id, company_id")) return empty([line]);
    if (sql.includes("FROM public.business_voucher_lines")) return empty([line]);
    if (sql.includes("FROM public.trade_elements")) {
      return empty([{
        id: "2",
        company_id: "1",
        element_type: "item",
        track_inventory: true,
        status: "active",
      }]);
    }
    if (sql.includes("FROM public.units_of_measure")) {
      return empty([{ id: "3", company_id: "1", status: "ACTIVE" }]);
    }
    if (sql.includes("FROM public.stores")) {
      return empty([{ id: "4", company_id: "1", status: "ACTIVE" }]);
    }
    if (sql.includes("FROM public.company_admins")) {
      return empty([{ id: "12", username: "admin" }]);
    }
    if (sql.includes("INSERT INTO activity_logs")) {
      return empty([{ id: "90", createdAt: new Date() }]);
    }
    if (sql.includes("pg_advisory_xact_lock")) return empty();
    if (sql.includes("SET status = 'posted'")) {
      header.status = "posted";
      return empty();
    }
    if (sql.includes("FROM public.business_vouchers")) return empty([header]);
    return empty();
  }, async (calls) => {
    const saved = await service.postVoucher("1", "9", {
      userId: "12",
      username: "admin",
    });
    const lock = calls.find((call) => call.sql.includes("pg_advisory_xact_lock"));
    const postedUpdate = calls.findIndex((call) => call.sql.includes("SET status = 'posted'"));
    const lockIndex = calls.indexOf(lock);
    const auditInsert = calls.find((call) =>
      call.sql.includes("INSERT INTO activity_logs") && call.values[2] === "POSTED");

    assert.equal(saved.status, "posted");
    assert.deepEqual(lock.values, ["1:2:4"]);
    assert.ok(lockIndex < postedUpdate);
    assert.equal(auditInsert.values[1], "12");
    assert.equal(auditInsert.values[2], "POSTED");
  });
});

async function saveInitialCreditSale({ companyId = "1", reference = "TX-25", methodAvailable = true } = {}) {
  const paymentRow = {
    id: "77",
    payment_date: "2026-12-27",
    amount: "25.00",
    applied_amount: "25.00",
    change_amount: "0.00",
    payment_method: "Telebirr",
    payment_method_id: "5",
    payment_account_id: null,
    payment_reference: reference,
    status: "pending",
    created_by: "12",
    created_at: null,
  };
  const header = {
    id: "9",
    company_code: "C001",
    voucher_type: "CREDIT_SALE",
    voucher_number: "CRS-C001-00001",
    voucher_date: "2026-12-27",
    due_date: null,
    business_entity_id: null,
    store_id: null,
    from_store_id: null,
    to_store_id: null,
    payment_method: "Telebirr",
    payment_reference: reference,
    related_voucher_id: null,
    reference_number: null,
    remarks: null,
    currency_code: "ETB",
    subtotal: "100.00",
    discount_amount: "0.00",
    tax_amount: "0.00",
    grand_total: "100.00",
    status: "draft",
    prepared_by: null,
    approved_by: null,
    created_at: null,
    updated_at: null,
    approved_at: null,
    posted_at: null,
  };
  let methodScopeQuery;
  let insertedPayment;

  const result = await withClient((sql, values) => {
    if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return empty();
    if (sql.includes("SELECT company_code FROM public.companies")) return empty([{ company_code: "C001" }]);
    if (sql.includes("FROM public.trade_elements")) {
      return empty([{
        id: "2",
        element_type: "service",
        track_inventory: false,
        price_type: "BEFORE_VAT",
        tax_id: null,
      }]);
    }
    if (sql.includes("FROM public.units_of_measure")) return empty([{ id: "3" }]);
    if (sql.includes("pg_advisory_xact_lock")) return empty();
    if (sql.includes("regexp_match(voucher_number")) return empty([{ maximum: "0" }]);
    if (sql.includes("INSERT INTO public.business_vouchers")) return empty([{ id: "9" }]);
    if (sql.includes("WITH source AS")) return empty();
    if (sql.includes("SELECT grand_total, currency_code")) {
      return empty([{ grand_total: "100.00", currency_code: "ETB", has_total: true }]);
    }
    if (sql.includes("SELECT $1::numeric <= $2::numeric")) return empty([{ valid: true }]);
    if (sql.includes("FROM public.payment_methods") && sql.includes("FOR SHARE")) {
      methodScopeQuery = { sql, values };
      return methodAvailable
        ? empty([{ id: "5", method_name: "Telebirr", requires_reference: true }])
        : empty();
    }
    if (sql.includes("INSERT INTO public.business_voucher_payments")) {
      insertedPayment = { sql, values };
      return empty([paymentRow]);
    }
    if (sql.includes("INSERT INTO public.payment_allocations")) return empty();
    if (sql.includes("SELECT * FROM public.business_vouchers")) return empty([header]);
    if (sql.includes("SELECT id, payment_date")) return empty([paymentRow]);
    if (sql.includes("COALESCE(SUM(applied_amount) FILTER")) {
      return empty([{
        amount_paid: "0.00",
        outstanding_balance: "100.00",
        change_amount: "0.00",
        pending_amount: insertedPayment ? "25.00" : "0.00",
      }]);
    }
    if (sql.includes("FROM public.business_voucher_lines")) return empty();
    if (sql.includes("FROM public.business_voucher_metadata")) return empty();
    if (sql.includes("FROM public.company_admins")) return empty([{ id: "12", username: "admin" }]);
    if (sql.includes("INSERT INTO activity_logs")) return empty([{ id: "90", createdAt: new Date() }]);
    return empty();
  }, async calls => {
    try {
      const voucher = await service.saveVoucher(companyId, {
        voucherType: "CREDIT_SALE",
        voucherDate: "2026-12-27",
        paymentMethod: "Telebirr",
        initialPayment: {
          amount: "25.00",
          paymentMethodId: "5",
          paymentReference: reference,
        },
        lines: [{
          tradeElementId: "2",
          uomId: "3",
          quantity: "1",
          unitPrice: "100.00",
        }],
      }, null, { userId: "12", username: "admin" });
      return { voucher, calls, methodScopeQuery, insertedPayment };
    } catch (error) {
      return { error, calls, methodScopeQuery, insertedPayment };
    }
  });
  return result;
}

test("initial Credit Sale payment persists a scoped method reference without requiring an account", async () => {
  const { voucher, methodScopeQuery, insertedPayment } = await saveInitialCreditSale();

  assert.equal(voucher.payments[0].paymentMethodId, "5");
  assert.equal(voucher.payments[0].paymentAccountId, null);
  assert.equal(voucher.payments[0].paymentReference, "TX-25");
  assert.equal(voucher.paymentSummary.amountPaid, "0.00");
  assert.equal(voucher.paymentSummary.pendingAmount, "25.00");
  assert.match(methodScopeQuery.sql, /is_active = TRUE/);
  assert.match(methodScopeQuery.sql, /company_id IS NULL OR company_id = \$2/);
  assert.deepEqual(methodScopeQuery.values, ["5", "1"]);
  assert.equal(insertedPayment.values[7], "5");
  assert.equal(insertedPayment.values[8], null);
});

test("initial sale payments reject missing required references and methods outside the company", async () => {
  const missingReference = await saveInitialCreditSale({ reference: "" });
  assert.match(missingReference.error.message, /reference is required/);
  assert.equal(missingReference.insertedPayment, undefined);

  const otherCompanyMethod = await saveInitialCreditSale({
    companyId: "2",
    methodAvailable: false,
  });
  assert.match(otherCompanyMethod.error.message, /must belong to this company/);
  assert.equal(otherCompanyMethod.insertedPayment, undefined);
  assert.ok(otherCompanyMethod.calls.some(call => call.sql === "ROLLBACK"));
});
