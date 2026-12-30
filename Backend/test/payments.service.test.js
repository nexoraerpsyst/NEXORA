const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const service = require("../src/modules/payments/payment.service");

function fakeClient(handler) {
  const calls = [];
  return {
    calls,
    released: false,
    async query(sql, values = []) {
      calls.push({ sql, values });
      return handler(sql, values);
    },
    release() {
      this.released = true;
    },
  };
}

async function withClient(client, run) {
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  try {
    return await run();
  } finally {
    pool.connect = originalConnect;
  }
}

test("payment method creation rolls back and releases its client when the actor is unavailable", async () => {
  const client = fakeClient(async sql => {
    if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [], rowCount: 0 };
    if (sql.includes("FROM public.company_admins")) return { rows: [], rowCount: 0 };
    assert.fail(`Unexpected query: ${sql}`);
  });

  await withClient(client, async () => {
    await assert.rejects(
      service.createPaymentMethod("44", {
        methodCode: "LOCAL",
        methodName: "Local",
      }, { userId: "7" }),
      error => error.statusCode === 403,
    );
  });

  assert.equal(client.released, true);
  assert.ok(client.calls.some(call => call.sql === "ROLLBACK"));
  assert.equal(client.calls.some(call => call.sql.includes("INSERT INTO public.payment_methods")), false);
});

test("payment method listing is company-scoped while including shared global defaults", async () => {
  const originalQuery = pool.query;
  let observed;
  pool.query = async (sql, values) => {
    observed = { sql, values };
    return { rows: [], rowCount: 0 };
  };
  try {
    await service.listPaymentMethods("44", false);
  } finally {
    pool.query = originalQuery;
  }
  assert.deepEqual(observed.values, ["44", false]);
  assert.match(observed.sql, /company_id IS NULL OR company_id = \$1/);
  assert.match(observed.sql, /is_active = TRUE/);
});

test("payment creation locks same-company vouchers and stores all allocations in one transaction", async () => {
  const insertedAllocations = [];
  const client = fakeClient(async (sql, values) => {
    if (["BEGIN", "COMMIT"].includes(sql)) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM public.company_admins")) {
      return { rows: [{ id: values[0] }], rowCount: 1 };
    }
    if (sql.includes("FROM public.payment_accounts") && sql.includes("FOR SHARE")) {
      return {
        rows: [{ id: "9", payment_method_id: "5", currency_code: "ETB" }],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM public.payment_methods") && sql.includes("FOR SHARE")) {
      return {
        rows: [{
          id: "5",
          company_id: null,
          method_type: "BANK",
          is_active: true,
          requires_reference: false,
        }],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM public.business_vouchers") && sql.includes("FOR UPDATE")) {
      return {
        rows: [
          { id: "20", voucher_type: "CREDIT_SALE", status: "posted", grandTotal: "60.00" },
          { id: "21", voucher_type: "CREDIT_SALE", status: "posted", grandTotal: "80.00" },
        ],
        rowCount: 2,
      };
    }
    if (sql.includes("AS reserved_amount")) {
      return { rows: [{ reserved_amount: "0.00" }], rowCount: 1 };
    }
    if (sql.includes("AS allowed")) return { rows: [{ allowed: true }], rowCount: 1 };
    if (sql.includes("INSERT INTO public.business_voucher_payments")) {
      return { rows: [{ id: "77" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO public.payment_allocations")) {
      insertedAllocations.push(values);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO activity_logs")) {
      return { rows: [{ id: "900" }], rowCount: 1 };
    }
    if (sql.includes("LEFT JOIN public.payment_allocations allocation")) {
      return {
        rows: insertedAllocations.map((values, index) => ({
          id: String(index + 1),
          voucherId: values[2],
          voucherNumber: `V-${values[2]}`,
          amount: values[3],
          status: "pending",
        })),
        rowCount: insertedAllocations.length,
      };
    }
    if (sql.includes("FROM public.business_voucher_payments payment") &&
        sql.includes("WHERE payment.company_id = $1 AND payment.id = $2")) {
      return {
        rows: [{
          id: "77",
          direction: "INCOMING",
          status: "pending",
          amount: "100.00",
        }],
        rowCount: 1,
      };
    }
    assert.fail(`Unexpected query: ${sql}`);
  });

  const original = {
    connect: pool.connect,
  };
  pool.connect = async () => client;
  try {
    const result = await service.createPayment("44", {
      direction: "INCOMING",
      amount: "100.00",
      paymentMethodId: "5",
      paymentAccountId: "9",
      allocations: [
        { voucherId: "20", amount: "40.00" },
        { voucherId: "21", amount: "60.00" },
      ],
    }, { userId: "7" });
    assert.equal(result.id, "77");
    assert.equal(result.allocations.length, 2);
  } finally {
    pool.connect = original.connect;
  }
  assert.equal(client.released, true);
  assert.equal(insertedAllocations.length, 2);
  assert.ok(client.calls.some(call =>
    call.sql.includes("ORDER BY id") && call.sql.includes("FOR UPDATE")
  ));
});

test("over-allocation fails before insert and rolls back the payment transaction", async () => {
  let insertedPayment = false;
  const client = fakeClient(async (sql, values) => {
    if (["BEGIN", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM public.company_admins")) return { rows: [{ id: values[0] }], rowCount: 1 };
    if (sql.includes("FROM public.payment_accounts") && sql.includes("FOR SHARE")) {
      return { rows: [{ id: "9", payment_method_id: "5", currency_code: "ETB" }], rowCount: 1 };
    }
    if (sql.includes("FROM public.payment_methods") && sql.includes("FOR SHARE")) {
      return { rows: [{ id: "5", method_type: "CASH", is_active: true, requires_reference: false }], rowCount: 1 };
    }
    if (sql.includes("FROM public.business_vouchers") && sql.includes("FOR UPDATE")) {
      return { rows: [{ id: "20", voucher_type: "CREDIT_SALE", status: "posted", grandTotal: "100.00" }], rowCount: 1 };
    }
    if (sql.includes("AS reserved_amount")) return { rows: [{ reserved_amount: "90.00" }], rowCount: 1 };
    if (sql.includes("AS allowed")) return { rows: [{ allowed: false }], rowCount: 1 };
    if (sql.includes("INSERT INTO public.business_voucher_payments")) {
      insertedPayment = true;
      return { rows: [{ id: "80" }], rowCount: 1 };
    }
    assert.fail(`Unexpected query: ${sql}`);
  });
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  try {
    await assert.rejects(
      service.createPayment("44", {
        direction: "INCOMING",
        amount: "20.00",
        paymentMethodId: "5",
        paymentAccountId: "9",
        allocations: [{ voucherId: "20", amount: "20.00" }],
      }, { userId: "7" }),
      error => error.statusCode === 409,
    );
  } finally {
    pool.connect = originalConnect;
  }
  assert.equal(insertedPayment, false);
  assert.equal(client.released, true);
  assert.ok(client.calls.some(call => call.sql === "ROLLBACK"));
});
