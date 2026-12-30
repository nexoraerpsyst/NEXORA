const PAYMENT_METHOD_TYPES = new Set([
  "CASH",
  "BANK",
  "MOBILE_MONEY",
  "CARD",
  "CHEQUE",
  "OTHER",
]);
const PAYMENT_DIRECTIONS = new Set(["INCOMING", "OUTGOING", "TRANSFER"]);
const PAYMENT_ACCOUNT_TYPES = new Set(["CASH", "BANK", "MOBILE_MONEY"]);

function isPositiveId(value) {
  return typeof value === "string" || typeof value === "number"
    ? /^[1-9]\d*$/.test(String(value))
    : false;
}

function isMoney(value) {
  return /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(String(value));
}

function isDateOnly(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === String(value);
}

function validatePaymentMethodInput(input, partial = false) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Payment method details are required";
  }
  const allowed = new Set([
    "methodCode", "methodName", "description", "methodType",
    "requiresReference", "displayOrder", "isActive",
  ]);
  const unsupported = Object.keys(input).filter((key) => !allowed.has(key));
  if (unsupported.length) return `Unsupported payment method fields: ${unsupported.join(", ")}`;
  if (!partial || input.methodCode !== undefined) {
    if (typeof input.methodCode !== "string" ||
        !/^[A-Z0-9][A-Z0-9_-]{1,49}$/.test(input.methodCode.trim().toUpperCase())) {
      return "Method code must contain 2-50 letters, numbers, underscores, or hyphens";
    }
  }
  if (!partial || input.methodName !== undefined) {
    if (typeof input.methodName !== "string" ||
        !input.methodName.trim() || input.methodName.trim().length > 120) {
      return "Method name is required and must be 120 characters or fewer";
    }
  }
  if (input.methodType !== undefined &&
      !PAYMENT_METHOD_TYPES.has(String(input.methodType).toUpperCase())) {
    return "Payment method type is not supported";
  }
  if (input.requiresReference !== undefined &&
      typeof input.requiresReference !== "boolean") {
    return "Reference requirement must be true or false";
  }
  if (input.displayOrder !== undefined &&
      (!Number.isInteger(input.displayOrder) || input.displayOrder < 0)) {
    return "Display order must be a non-negative integer";
  }
  if (input.isActive !== undefined && typeof input.isActive !== "boolean") {
    return "Active status must be true or false";
  }
  if (input.description !== undefined &&
      (typeof input.description !== "string" || input.description.length > 500)) {
    return "Description must be 500 characters or fewer";
  }
  return null;
}

function validatePaymentAccountInput(input, partial = false) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Payment account details are required";
  }
  const allowed = new Set([
    "paymentMethodId", "accountName", "accountType", "currencyCode", "status",
  ]);
  const unsupported = Object.keys(input).filter((key) => !allowed.has(key));
  if (unsupported.length) return `Unsupported payment account fields: ${unsupported.join(", ")}`;
  if (!partial || input.paymentMethodId !== undefined) {
    if (!isPositiveId(input.paymentMethodId)) return "Payment method is required";
  }
  if (!partial || input.accountName !== undefined) {
    if (typeof input.accountName !== "string" ||
        !input.accountName.trim() || input.accountName.trim().length > 150) {
      return "Account name is required and must be 150 characters or fewer";
    }
  }
  if (!partial || input.accountType !== undefined) {
    if (!PAYMENT_ACCOUNT_TYPES.has(String(input.accountType).toUpperCase())) {
      return "Payment account type is not supported";
    }
  }
  if (input.currencyCode !== undefined &&
      !/^[A-Z]{3}$/.test(String(input.currencyCode).toUpperCase())) {
    return "Currency must be a three-letter code";
  }
  if (input.status !== undefined &&
      !["ACTIVE", "INACTIVE"].includes(String(input.status).toUpperCase())) {
    return "Payment account status is not supported";
  }
  return null;
}

function validatePaymentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Payment details are required";
  }
  const allowed = new Set([
    "direction", "amount", "paymentMethodId", "paymentAccountId",
    "transferToAccountId", "currencyCode", "paymentDate", "reference",
    "allocations",
  ]);
  const unsupported = Object.keys(input).filter((key) => !allowed.has(key));
  if (unsupported.length) return `Unsupported payment fields: ${unsupported.join(", ")}`;
  const direction = String(input.direction).toUpperCase();
  if (!PAYMENT_DIRECTIONS.has(direction)) {
    return "Payment direction must be INCOMING, OUTGOING, or TRANSFER";
  }
  if (!isMoney(input.amount) || Number(input.amount) <= 0) {
    return "Payment amount must be greater than zero and have at most two decimal places";
  }
  if (direction !== "TRANSFER" && !isPositiveId(input.paymentMethodId)) {
    return "Payment method is required";
  }
  if (!isPositiveId(input.paymentAccountId)) return "Payment account is required";
  if (input.currencyCode !== undefined &&
      !/^[A-Z]{3}$/.test(String(input.currencyCode).toUpperCase())) {
    return "Currency must be a three-letter code";
  }
  if (input.paymentDate !== undefined &&
      !isDateOnly(input.paymentDate)) {
    return "Payment date must use YYYY-MM-DD format";
  }
  if (input.reference !== undefined &&
      (typeof input.reference !== "string" || input.reference.length > 150)) {
    return "Payment reference must be 150 characters or fewer";
  }
  const allocations = input.allocations ?? [];
  if (!Array.isArray(allocations) ||
      (direction !== "TRANSFER" && allocations.length === 0) ||
      allocations.length > 100) {
    return "Allocate the payment to at least one and no more than 100 eligible vouchers";
  }
  if (direction === "TRANSFER" && !isPositiveId(input.transferToAccountId)) {
    return "A transfer destination account is required";
  }
  if (direction === "TRANSFER" && allocations.length > 0) {
    return "Account transfers cannot be allocated to vouchers";
  }
  if (direction !== "TRANSFER" && input.transferToAccountId !== undefined) {
    return "A transfer destination account is only valid for transfers";
  }
  const seenVoucherIds = new Set();
  for (const allocation of allocations) {
    if (!allocation || !isPositiveId(allocation.voucherId)) {
      return "Each allocation requires a valid voucher ID";
    }
    if (seenVoucherIds.has(String(allocation.voucherId))) {
      return "A voucher can only appear once in the payment allocations";
    }
    seenVoucherIds.add(String(allocation.voucherId));
    if (!isMoney(allocation.amount) || Number(allocation.amount) <= 0) {
      return "Each allocation amount must be greater than zero and have at most two decimal places";
    }
  }
  return null;
}

function validatePaymentId(id) {
  return isPositiveId(id);
}

function validatePaymentListQuery(query) {
  if (query.direction && !PAYMENT_DIRECTIONS.has(String(query.direction).toUpperCase())) {
    return "Payment direction is not supported";
  }
  if (query.status &&
      !["pending", "approved", "posted", "rejected", "reversed"].includes(
        String(query.status).toLowerCase(),
      )) {
    return "Payment status is not supported";
  }
  if (query.page !== undefined &&
      (!/^\d+$/.test(String(query.page)) || Number(query.page) < 1)) {
    return "Page must be a positive integer";
  }
  if (query.limit !== undefined &&
      (!/^\d+$/.test(String(query.limit)) ||
       Number(query.limit) < 1 || Number(query.limit) > 100)) {
    return "Limit must be between 1 and 100";
  }
  for (const key of ["from", "to"]) {
    if (query[key] !== undefined && !isDateOnly(query[key])) {
      return `${key} must use YYYY-MM-DD format`;
    }
  }
  return null;
}

module.exports = {
  validatePaymentMethodInput,
  validatePaymentAccountInput,
  validatePaymentInput,
  validatePaymentId,
  validatePaymentListQuery,
};
