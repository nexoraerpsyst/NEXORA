const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const service = require("../src/modules/vouchers/voucher.service");

function cents(value) {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function money(value) {
  const amount = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${amount / 100n}.${String(amount % 100n).padStart(2, "0")}`;
}

function createPaymentPool(voucherType = "CREDIT_SALE", grandTotal = "100.00") {
  const header = {
    id: "9",
    company_id: "1",
    company_code: "C001",
    voucher_type: voucherType,
    voucher_number: "SALE-TEST-1",
    voucher_date: "2026-12-27",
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
    subtotal: grandTotal,
    discount_amount: "0.00",
    tax_amount: "0.00",
    grand_total: grandTotal,
    status: "posted",
    prepared_by: null,
    approved_by: null,
    created_at: null,
    updated_at: null,
    approved_at: null,
    posted_at: null,
  };
  const payments = [];
  let nextPaymentId = 1;
  let isLocked = false;
  const waiters = [];
  const acquire = async () => {
    if (!isLocked) {
      isLocked = true;
      return;
    }
    await new Promise((resolve) => waiters.push(resolve));
  };
  const unlock = () => {
    const next = waiters.shift();
    if (next) next();
    else isLocked = false;
  };
  const poolStub = {
    async connect() {
      let transactionPayment = null;
      let locked = false;
      const visiblePayments = () => transactionPayment
        ? [...payments, transactionPayment]
        : payments;
      return {
        async query(sql, values = []) {
          if (sql === "BEGIN") return { rows: [], rowCount: 0 };
          if (sql === "COMMIT") {
            if (transactionPayment) payments.push(transactionPayment);
            if (locked) {
              locked = false;
              unlock();
            }
            return { rows: [], rowCount: 0 };
          }
          if (sql === "ROLLBACK") {
            transactionPayment = null;
            if (locked) {
              locked = false;
              unlock();
            }
            return { rows: [], rowCount: 0 };
          }
          if (sql.includes("FROM public.business_vouchers") && sql.includes("FOR UPDATE")) {
            await acquire();
            locked = true;
            return { rows: [{ ...header }], rowCount: 1 };
          }
          if (sql.includes("AS outstanding_balance")) {
            const visible = visiblePayments();
            const paid = visible
              .filter((payment) => payment.status === "posted")
              .reduce((sum, payment) => sum + cents(payment.applied_amount), 0n);
            const change = visible
              .filter((payment) => payment.status === "posted")
              .reduce((sum, payment) => sum + cents(payment.change_amount), 0n);
            return {
              rows: [{
                amount_paid: money(paid),
                outstanding_balance: money(cents(grandTotal) > paid ? cents(grandTotal) - paid : 0n),
                change_amount: money(change),
                pending_amount: "0.00",
              }],
              rowCount: 1,
            };
          }
          if (sql.includes("AS outstanding")) {
            const paid = payments
              .filter((payment) => payment.status === "posted")
              .reduce((sum, payment) => sum + cents(payment.applied_amount), 0n);
            const outstanding = cents(grandTotal) - paid;
            return {
              rows: [{ outstanding: money(outstanding > 0n ? outstanding : 0n) }],
              rowCount: 1,
            };
          }
          if (sql.includes("AS has_balance")) {
            const available = cents(values[0]);
            const requested = cents(values[1]);
            return {
              rows: [{
                has_balance: available > 0n,
                fits: requested <= available,
              }],
              rowCount: 1,
            };
          }
          if (sql.includes("INSERT INTO public.business_voucher_payments")) {
            const amount = cents(values[3]);
            const outstanding = cents(values[5]);
            const cash = values[4] === "CASH_SALE";
            const applied = cash && amount > outstanding ? outstanding : amount;
            const change = cash && amount > outstanding ? amount - outstanding : 0n;
            transactionPayment = {
              id: String(nextPaymentId++),
              payment_date: values[2] || "2026-12-27",
              amount: money(amount),
              applied_amount: money(applied),
              change_amount: money(change),
              payment_method: values[6],
              payment_reference: values[7],
              status: "posted",
              created_by: values[8],
              created_at: null,
            };
            return { rows: [transactionPayment], rowCount: 1 };
          }
          if (sql.includes("INSERT INTO public.payment_allocations")) {
            return { rows: [], rowCount: 1 };
          }
          if (sql.includes("FROM public.company_admins")) {
            return { rows: [{ id: values[0], username: "test-admin" }], rowCount: 1 };
          }
          if (sql.includes("INSERT INTO activity_logs")) {
            return { rows: [{ id: "100", createdAt: new Date() }], rowCount: 1 };
          }
          if (sql.includes("SELECT * FROM public.business_vouchers")) {
            return { rows: [{ ...header }], rowCount: 1 };
          }
          if (sql.includes("FROM public.business_voucher_lines")) {
            return { rows: [], rowCount: 0 };
          }
          if (sql.includes("FROM public.business_voucher_metadata")) {
            return { rows: [], rowCount: 0 };
          }
          if (sql.includes("FROM public.business_voucher_payments") &&
              sql.includes("ORDER BY payment_date")) {
            const visible = visiblePayments();
            return { rows: visible, rowCount: visible.length };
          }
          throw new Error(`Unexpected query: ${sql}`);
        },
        release() {
          if (locked) {
            locked = false;
            unlock();
          }
        },
      };
    },
  };
  return { poolStub, payments };
}

function paymentRequest(amount) {
  return {
    amount,
    paymentMethod: "Bank Transfer",
    paymentReference: "TEST",
    paymentDate: "2026-12-27",
  };
}

async function withPaymentPool(poolStub, run) {
  const originalConnect = pool.connect;
  pool.connect = poolStub.connect;
  try {
    return await run();
  } finally {
    pool.connect = originalConnect;
  }
}

test("Credit Sale accepts partial payments and rejects overpayment", async () => {
  const { poolStub, payments } = createPaymentPool();
  await withPaymentPool(poolStub, async () => {
    const first = await service.recordVoucherPayment("1", "9", paymentRequest("40.00"), {
      userId: "12",
      username: "test-admin",
    });
    assert.equal(first.paymentSummary.amountPaid, "40.00");
    assert.equal(first.paymentSummary.outstandingBalance, "60.00");

    await assert.rejects(
      service.recordVoucherPayment("1", "9", paymentRequest("60.01"), {
        userId: "12",
        username: "test-admin",
      }),
      { statusCode: 409 },
    );
    assert.equal(payments.length, 1);

    const second = await service.recordVoucherPayment("1", "9", paymentRequest("60.00"), {
      userId: "12",
      username: "test-admin",
    });
    assert.equal(second.paymentSummary.amountPaid, "100.00");
    assert.equal(second.paymentSummary.outstandingBalance, "0.00");
  });
});

test("Cash Sale overpayment records change without a negative balance", async () => {
  const { poolStub } = createPaymentPool("CASH_SALE");
  await withPaymentPool(poolStub, async () => {
    const saved = await service.recordVoucherPayment("1", "9", paymentRequest("125.00"), {
      userId: "12",
      username: "test-admin",
    });
    assert.equal(saved.payments[0].appliedAmount, "100.00");
    assert.equal(saved.payments[0].changeAmount, "25.00");
    assert.equal(saved.paymentSummary.amountPaid, "100.00");
    assert.equal(saved.paymentSummary.outstandingBalance, "0.00");
    assert.equal(saved.paymentSummary.changeAmount, "25.00");
  });
});

test("concurrent Credit Sale payments cannot overpay the outstanding amount", async () => {
  const { poolStub, payments } = createPaymentPool();
  await withPaymentPool(poolStub, async () => {
    const results = await Promise.allSettled([
      service.recordVoucherPayment("1", "9", paymentRequest("70.00"), {
        userId: "12",
        username: "test-admin",
      }),
      service.recordVoucherPayment("1", "9", paymentRequest("70.00"), {
        userId: "12",
        username: "test-admin",
      }),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(results.filter((result) => result.status === "rejected").length, 1);
    assert.equal(payments.reduce((sum, payment) => sum + cents(payment.applied_amount), 0n), 7000n);
  });
});
