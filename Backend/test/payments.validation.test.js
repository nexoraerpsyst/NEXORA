const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validatePaymentAccountInput,
  validatePaymentInput,
  validatePaymentListQuery,
  validatePaymentMethodInput,
} = require("../src/modules/payments/payment.validation");

test("payment methods validate supported types and reference settings", () => {
  assert.equal(validatePaymentMethodInput({
    methodCode: "LOCAL_WALLET",
    methodName: "Local Wallet",
    methodType: "MOBILE_MONEY",
    requiresReference: true,
    displayOrder: 20,
  }), null);
  assert.match(validatePaymentMethodInput({
    methodCode: "INVALID CODE",
    methodName: "Invalid",
    methodType: "BANK",
  }), /Method code/);
});

test("company payment accounts require an account type and ISO-style currency code", () => {
  assert.equal(validatePaymentAccountInput({
    paymentMethodId: "5",
    accountName: "Main till",
    accountType: "CASH",
    currencyCode: "ETB",
  }), null);
  assert.match(validatePaymentAccountInput({
    paymentMethodId: "5",
    accountName: "Main till",
    accountType: "CASH",
    currencyCode: "ET",
  }), /three-letter/);
});

test("payments accept exact multi-voucher allocations and reject malformed amounts", () => {
  assert.equal(validatePaymentInput({
    direction: "INCOMING",
    amount: "100.00",
    paymentMethodId: "5",
    paymentAccountId: "9",
    allocations: [
      { voucherId: "20", amount: "40.00" },
      { voucherId: "21", amount: "60.00" },
    ],
  }), null);
  assert.match(validatePaymentInput({
    direction: "INCOMING",
    amount: "10.001",
    paymentMethodId: "5",
    paymentAccountId: "9",
    allocations: [{ voucherId: "20", amount: "10.00" }],
  }), /Payment amount/);
  assert.match(validatePaymentInput({
    direction: "INCOMING",
    amount: "10.00",
    paymentMethodId: "5",
    paymentAccountId: "9",
    allocations: [
      { voucherId: "20", amount: "5.00" },
      { voucherId: "20", amount: "5.00" },
    ],
  }), /once/);
});

test("account transfers require a distinct destination and do not accept voucher allocations", () => {
  assert.equal(validatePaymentInput({
    direction: "TRANSFER",
    amount: "25.50",
    paymentAccountId: "8",
    transferToAccountId: "9",
    allocations: [],
  }), null);
  assert.match(validatePaymentInput({
    direction: "TRANSFER",
    amount: "25.50",
    paymentAccountId: "8",
    transferToAccountId: "9",
    allocations: [{ voucherId: "20", amount: "25.50" }],
  }), /cannot be allocated/);
});

test("payment list filters validate date and page bounds", () => {
  assert.equal(validatePaymentListQuery({ from: "2026-01-01", page: "2", limit: "50" }), null);
  assert.match(validatePaymentListQuery({ from: "2026-13-40" }), /YYYY-MM-DD/);
  assert.match(validatePaymentListQuery({ limit: "101" }), /between 1 and 100/);
});
