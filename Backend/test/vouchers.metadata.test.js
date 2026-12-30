const test = require("node:test");
const assert = require("node:assert/strict");
const { validateVoucherInput } = require("../src/modules/vouchers/voucher.validation");
const { validateVoucherMetadata } = require("../src/modules/vouchers/voucher.metadata");

function client(records = {}) {
  return {
    async query(sql) {
      if (sql.includes("FROM public.departments")) {
        const rows = records.departments || [];
        return { rows, rowCount: rows.length };
      }
      if (sql.includes("FROM public.employee_details")) {
        const rows = records.employees || [];
        return { rows, rowCount: rows.length };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

test("validates operation-specific voucher metadata fields and date ordering", () => {
  const base = {
    voucherType: "PURCHASE_ORDER",
    voucherDate: "2026-12-27",
    relatedVoucherId: undefined,
    metadata: {
      orderDate: "2026-12-20",
      expectedDate: "2026-12-30",
      reason: "Scheduled replenishment",
    },
    lines: [{ tradeElementId: "3", uomId: "2", quantity: "1", unitPrice: "10.00" }],
  };
  assert.equal(validateVoucherInput(base), null);
  assert.match(validateVoucherInput({
    ...base,
    metadata: { receivingDate: "2026-12-25" },
  }), /Unsupported metadata fields for PURCHASE_ORDER/);
  assert.match(validateVoucherInput({
    ...base,
    metadata: { orderDate: "2026-12-30", expectedDate: "2026-12-20" },
  }), /cannot be before/);
});

test("validates metadata department and employee references within the authenticated company", async () => {
  const metadata = {
    departmentId: "5",
    responsibleEmployeeId: "8",
    authorizedEmployeeId: "9",
    reason: "Approved work",
    purpose: "Maintenance",
  };
  await assert.rejects(
    validateVoucherMetadata(client({ departments: [], employees: [] }), "1", "STORE_ISSUE", metadata),
    /Department is missing/,
  );
  await assert.rejects(
    validateVoucherMetadata(
      client({ departments: [{ id: "5" }], employees: [{ id: "8" }] }),
      "1",
      "STORE_ISSUE",
      metadata,
    ),
    /Every employee must be active and belong/,
  );
  const valid = await validateVoucherMetadata(
    client({
      departments: [{ id: "5" }],
      employees: [{ id: "8" }, { id: "9" }],
    }),
    "1",
    "STORE_ISSUE",
    metadata,
  );
  assert.equal(valid.departmentId, "5");
  assert.equal(valid.responsibleEmployeeId, "8");
});

test("validates initial sale payments in a typed decimal amount", () => {
  const cashSale = {
    voucherType: "CASH_SALE",
    voucherDate: "2026-12-27",
    paymentMethod: "Cash",
    initialPayment: {
      amount: "125.00",
      paymentDate: "2026-12-27",
      paymentMethodId: "5",
      paymentReference: "RECEIPT-1",
    },
    lines: [{ tradeElementId: "3", uomId: "2", quantity: "1", unitPrice: "100.00" }],
  };
  assert.equal(validateVoucherInput(cashSale), null);
  assert.match(validateVoucherInput({
    ...cashSale,
    initialPayment: { amount: "25.00", paymentMethod: "Cash" },
  }), /paymentMethodId must be a positive integer/);
  assert.match(validateVoucherInput({
    ...cashSale,
    voucherType: "CREDIT_SALE",
    initialPayment: { amount: "1e3", paymentMethod: "Cash", paymentMethodId: "5" },
  }), /positive amount/);
});
