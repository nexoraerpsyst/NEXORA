const VOUCHER_TYPES = Object.freeze([
  "CASH_SALE",
  "CREDIT_SALE",
  "SALES_RETURN",
  "PURCHASE_ORDER",
  "GOODS_RECEIVING",
  "STORE_REQUEST",
  "STORE_ISSUE",
  "STORE_TRANSFER",
  "STORE_RETURN",
  "STOCK_ADJUSTMENT",
  "ITEM_CONSUMPTION",
]);

const VOUCHER_MODULES = Object.freeze({
  CASH_SALE: "cash-sales",
  CREDIT_SALE: "credit-sales",
  SALES_RETURN: "sales-return",
  PURCHASE_ORDER: "purchase-order",
  GOODS_RECEIVING: "goods-receiving",
  STORE_REQUEST: "store-request",
  STORE_ISSUE: "store-issue",
  STORE_TRANSFER: "store-transfer",
  STORE_RETURN: "store-return",
  STOCK_ADJUSTMENT: "stock-adjustment",
  ITEM_CONSUMPTION: "item-consumption",
});

const ID_PATTERN = /^\d+$/;
const DECIMAL_PATTERN = /^(\d+)(?:\.(\d+))?$/;
const MAX_BIGINT = 9223372036854775807n;
const HEADER_FIELDS = new Set([
  "voucherType",
  "voucherDate",
  "dueDate",
  "relatedVoucherId",
  "businessEntityId",
  "storeId",
  "fromStoreId",
  "toStoreId",
  "paymentMethod",
  "paymentReference",
  "referenceNumber",
  "remarks",
  "currencyCode",
  "metadata",
  "initialPayment",
  "lines",
]);
const LINE_FIELDS = new Set([
  "tradeElementId",
  "uomId",
  "storeId",
  "quantity",
  "unitPrice",
  "acceptedQuantity",
  "damagedQuantity",
  "batchNumber",
  "expiryDate",
  "systemQuantity",
  "physicalQuantity",
  "discountPercent",
  "discountAmount",
  "taxId",
  "adjustmentDirection",
  "description",
]);
const LINKED_VOUCHER_TYPES = Object.freeze({
  SALES_RETURN: new Set(["CASH_SALE", "CREDIT_SALE"]),
  GOODS_RECEIVING: new Set(["PURCHASE_ORDER"]),
  STORE_ISSUE: new Set(["STORE_REQUEST"]),
  STORE_RETURN: new Set(["STORE_ISSUE"]),
});
const METADATA_FIELDS_BY_TYPE = Object.freeze({
  CASH_SALE: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose"]),
  CREDIT_SALE: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose"]),
  SALES_RETURN: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "conditionCode"]),
  PURCHASE_ORDER: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose", "orderDate", "expectedDate"]),
  GOODS_RECEIVING: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "conditionCode", "receivingDate"]),
  STORE_REQUEST: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose", "expectedDate"]),
  STORE_ISSUE: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose"]),
  STORE_TRANSFER: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose"]),
  STORE_RETURN: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "conditionCode"]),
  STOCK_ADJUSTMENT: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "conditionCode"]),
  ITEM_CONSUMPTION: new Set(["departmentId", "responsibleEmployeeId", "authorizedEmployeeId", "reason", "purpose"]),
});

function validId(value) {
  if (value === null || value === undefined || value === "") return true;
  return validateVoucherId(value);
}

function decimalUnits(value, scale) {
  const match = DECIMAL_PATTERN.exec(String(value));
  if (!match || (match[2] || "").length > scale) return null;
  const fraction = (match[2] || "").padEnd(scale, "0");
  return BigInt(match[1]) * (10n ** BigInt(scale)) + BigInt(fraction || "0");
}

function validDecimal(value, scale, precision, allowNull = false) {
  if (allowNull && (value === null || value === undefined || value === "")) return true;
  const match = DECIMAL_PATTERN.exec(String(value));
  if (!match || (match[2] || "").length > scale) return false;
  const wholeDigits = match[1].replace(/^0+/, "").length || 1;
  return wholeDigits <= precision - scale;
}

function isPositiveDecimal(value, scale, precision) {
  return validDecimal(value, scale, precision) && decimalUnits(value, scale) > 0n;
}

function isNonnegativeDecimal(value, scale, precision) {
  return validDecimal(value, scale, precision) && decimalUnits(value, scale) >= 0n;
}

function validDate(value, allowNull = false) {
  if (allowNull && (value === null || value === undefined || value === "")) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateVoucherId(id) {
  const value = String(id);
  if (!ID_PATTERN.test(value)) return false;
  try {
    const numericId = BigInt(value);
    return numericId > 0n && numericId <= MAX_BIGINT;
  } catch {
    return false;
  }
}

function validateVoucherListQuery(query) {
  if (query.voucher_type && !VOUCHER_TYPES.includes(String(query.voucher_type).toUpperCase())) {
    return "voucher_type is not supported";
  }
  if (query.status && !["draft", "pending", "approved", "posted", "partially_received", "completed", "rejected", "cancelled"].includes(String(query.status).toLowerCase())) {
    return "status is not supported";
  }
  if (query.store_id && !validateVoucherId(query.store_id)) return "store_id must be a positive integer";
  if (query.related_voucher_id && !validateVoucherId(query.related_voucher_id)) {
    return "related_voucher_id must be a positive integer";
  }
  if (query.page !== undefined && (!/^\d+$/.test(String(query.page)) || Number(query.page) < 1)) {
    return "page must be a positive integer";
  }
  if (query.limit !== undefined && (!/^\d+$/.test(String(query.limit)) || Number(query.limit) < 1 || Number(query.limit) > 100)) {
    return "limit must be between 1 and 100";
  }
  if (query.search !== undefined && (typeof query.search !== "string" || query.search.length > 200)) {
    return "search must be 200 characters or fewer";
  }
  return null;
}

function validateMetadata(metadata, voucherType) {
  if (metadata === undefined) return null;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return "metadata must be an object";
  }
  const allowedFields = METADATA_FIELDS_BY_TYPE[voucherType];
  const unsupported = Object.keys(metadata).filter((key) => !allowedFields.has(key));
  if (unsupported.length) return `Unsupported metadata fields for ${voucherType}: ${unsupported.join(", ")}`;

  for (const key of ["departmentId", "responsibleEmployeeId", "authorizedEmployeeId"]) {
    if (metadata[key] !== undefined && !validId(metadata[key])) {
      return `metadata.${key} must be a positive integer`;
    }
  }
  for (const key of ["reason", "purpose"]) {
    if (metadata[key] !== undefined &&
        (typeof metadata[key] !== "string" || metadata[key].length > 2000)) {
      return `metadata.${key} must be 2000 characters or fewer`;
    }
  }
  if (metadata.conditionCode !== undefined &&
      !["good", "damaged", "lost"].includes(String(metadata.conditionCode).toLowerCase())) {
    return "metadata.conditionCode must be good, damaged, or lost";
  }
  for (const key of ["orderDate", "expectedDate", "receivingDate"]) {
    if (metadata[key] !== undefined && !validDate(metadata[key])) {
      return `metadata.${key} must use YYYY-MM-DD`;
    }
  }
  if (metadata.orderDate && metadata.expectedDate &&
      metadata.expectedDate < metadata.orderDate) {
    return "metadata.expectedDate cannot be before metadata.orderDate";
  }
  return null;
}

function validateInitialPayment(payment, header) {
  if (payment === undefined) return null;
  if (!payment || typeof payment !== "object" || Array.isArray(payment)) {
    return "initialPayment must be an object";
  }
  const unsupported = Object.keys(payment).filter((key) =>
    ![
      "amount",
      "paymentDate",
      "paymentMethod",
      "paymentReference",
      "paymentMethodId",
      "paymentAccountId",
    ].includes(key),
  );
  if (unsupported.length) return `Unsupported initialPayment fields: ${unsupported.join(", ")}`;
  if (!isPositiveDecimal(payment.amount, 2, 18)) {
    return "initialPayment.amount must be a positive amount with at most 2 decimal places";
  }
  if (payment.paymentDate !== undefined && !validDate(payment.paymentDate)) {
    return "initialPayment.paymentDate must use YYYY-MM-DD";
  }
  const method = payment.paymentMethod === undefined ? header.paymentMethod : payment.paymentMethod;
  if (method !== undefined &&
      (typeof method !== "string" || method.length > 100)) {
    return "initialPayment.paymentMethod must be 100 characters or fewer";
  }
  if (!validateVoucherId(payment.paymentMethodId)) {
    return "initialPayment.paymentMethodId must be a positive integer";
  }
  if (payment.paymentReference !== undefined &&
      (typeof payment.paymentReference !== "string" || payment.paymentReference.length > 150)) {
    return "initialPayment.paymentReference must be 150 characters or fewer";
  }
  for (const key of ["paymentAccountId"]) {
    if (payment[key] !== undefined && !validId(payment[key])) {
      return `initialPayment.${key} must be a positive integer`;
    }
  }
  return null;
}

function validateVoucherInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Request body must be an object";
  }
  const unsupported = Object.keys(input).filter((key) => !HEADER_FIELDS.has(key));
  if (unsupported.length) return `Unsupported fields: ${unsupported.join(", ")}`;
  if (!VOUCHER_TYPES.includes(String(input.voucherType || "").toUpperCase())) {
    return "voucherType is not supported";
  }
  if (!validDate(input.voucherDate, true)) return "voucherDate must use YYYY-MM-DD";
  if (!validDate(input.dueDate, true)) return "dueDate must use YYYY-MM-DD";
  for (const key of ["relatedVoucherId", "businessEntityId", "storeId", "fromStoreId", "toStoreId"]) {
    if (!validId(input[key])) return `${key} must be a positive integer`;
  }
  if (input.paymentMethod !== undefined && (typeof input.paymentMethod !== "string" || input.paymentMethod.length > 100)) {
    return "paymentMethod must be 100 characters or fewer";
  }
  if (input.paymentReference !== undefined && (typeof input.paymentReference !== "string" || input.paymentReference.length > 150)) {
    return "paymentReference must be 150 characters or fewer";
  }
  if (input.referenceNumber !== undefined && (typeof input.referenceNumber !== "string" || input.referenceNumber.length > 150)) {
    return "referenceNumber must be 150 characters or fewer";
  }
  if (input.remarks !== undefined && (typeof input.remarks !== "string" || input.remarks.length > 5000)) {
    return "remarks must be 5000 characters or fewer";
  }
  if (input.currencyCode !== undefined && (
    typeof input.currencyCode !== "string" || !/^[A-Za-z]{3}$/.test(input.currencyCode)
  )) {
    return "currencyCode must be a 3-letter currency code";
  }
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 500) {
    return "lines must contain between 1 and 500 entries";
  }

  const type = String(input.voucherType).toUpperCase();
  const linkTypes = LINKED_VOUCHER_TYPES[type];
  if (linkTypes && !input.relatedVoucherId && type !== "GOODS_RECEIVING") {
    return `${type} requires relatedVoucherId`;
  }
  if (!linkTypes && input.relatedVoucherId) {
    return `relatedVoucherId is not supported for ${type}`;
  }
  const metadataError = validateMetadata(input.metadata, type);
  if (metadataError) return metadataError;
  if (input.initialPayment !== undefined && !["CASH_SALE", "CREDIT_SALE"].includes(type)) {
    return "initialPayment is only supported for CASH_SALE and CREDIT_SALE";
  }
  const paymentError = validateInitialPayment(input.initialPayment, input);
  if (paymentError) return paymentError;

  for (const [index, line] of input.lines.entries()) {
    if (!line || typeof line !== "object" || Array.isArray(line)) {
      return `lines[${index}] must be an object`;
    }
    const invalidFields = Object.keys(line).filter((key) => !LINE_FIELDS.has(key));
    if (invalidFields.length) return `Unsupported fields in lines[${index}]: ${invalidFields.join(", ")}`;
    if (!validateVoucherId(line.tradeElementId)) return `lines[${index}].tradeElementId must be a positive integer`;
    if (!validateVoucherId(line.uomId)) return `lines[${index}].uomId must be a positive integer`;
    if (!validId(line.storeId)) return `lines[${index}].storeId must be a positive integer`;
    if (!validId(line.taxId)) return `lines[${index}].taxId must be a positive integer`;
    if (type === "STOCK_ADJUSTMENT") {
      if (!isNonnegativeDecimal(line.systemQuantity, 3, 18) ||
          !isNonnegativeDecimal(line.physicalQuantity, 3, 18)) {
        return `lines[${index}] requires nonnegative systemQuantity and physicalQuantity with at most 3 decimal places`;
      }
      const system = decimalUnits(line.systemQuantity, 3);
      const physical = decimalUnits(line.physicalQuantity, 3);
      if (system === physical) return `lines[${index}] cannot be a no-op stock adjustment`;
      const derived = system > physical ? system - physical : physical - system;
      if (line.quantity !== undefined &&
          (!isPositiveDecimal(line.quantity, 3, 18) || decimalUnits(line.quantity, 3) !== derived)) {
        return `lines[${index}].quantity must match the server-derived adjustment difference`;
      }
      const direction = physical > system ? "increase" : "decrease";
      if (line.adjustmentDirection !== undefined &&
          String(line.adjustmentDirection).toLowerCase() !== direction) {
        return `lines[${index}].adjustmentDirection does not match systemQuantity and physicalQuantity`;
      }
    } else if (!isPositiveDecimal(line.quantity, 3, 18)) {
      return `lines[${index}].quantity must be positive with at most 3 decimal places`;
    }
    if (type !== "GOODS_RECEIVING" &&
        ["acceptedQuantity", "damagedQuantity", "batchNumber", "expiryDate"].some((key) => line[key] !== undefined)) {
      return `Receiving fields are only supported for GOODS_RECEIVING lines`;
    }
    if (type === "GOODS_RECEIVING") {
      if ((line.acceptedQuantity === undefined) !== (line.damagedQuantity === undefined)) {
        return `lines[${index}] must provide acceptedQuantity and damagedQuantity together`;
      }
      if (line.acceptedQuantity !== undefined) {
        if (!isNonnegativeDecimal(line.acceptedQuantity, 3, 18) ||
            !isNonnegativeDecimal(line.damagedQuantity, 3, 18) ||
            decimalUnits(line.acceptedQuantity, 3) + decimalUnits(line.damagedQuantity, 3) !== decimalUnits(line.quantity, 3)) {
          return `lines[${index}] acceptedQuantity plus damagedQuantity must equal quantity`;
        }
      }
      if (line.batchNumber !== undefined &&
          (typeof line.batchNumber !== "string" || line.batchNumber.length > 100)) {
        return `lines[${index}].batchNumber must be 100 characters or fewer`;
      }
      if (line.expiryDate !== undefined && !validDate(line.expiryDate)) {
        return `lines[${index}].expiryDate must use YYYY-MM-DD`;
      }
    }
    if (type !== "STOCK_ADJUSTMENT" &&
        (line.systemQuantity !== undefined || line.physicalQuantity !== undefined)) {
      return `systemQuantity and physicalQuantity are only supported for STOCK_ADJUSTMENT`;
    }
    if (!validDecimal(line.unitPrice, 2, 18) || !isNonnegativeDecimal(line.unitPrice, 2, 18)) {
      return `lines[${index}].unitPrice must be a nonnegative amount with at most 2 decimal places`;
    }
    if (line.discountPercent !== undefined &&
        (!validDecimal(line.discountPercent, 3, 8) || decimalUnits(line.discountPercent, 3) > 100000n)) {
      return `lines[${index}].discountPercent must be between 0 and 100`;
    }
    if (line.discountAmount !== undefined &&
        !isNonnegativeDecimal(line.discountAmount, 2, 18)) {
      return `lines[${index}].discountAmount must be a nonnegative amount with at most 2 decimal places`;
    }
    if (line.adjustmentDirection !== undefined && type !== "STOCK_ADJUSTMENT") {
      return `lines[${index}].adjustmentDirection is only supported for STOCK_ADJUSTMENT`;
    }
    if (line.adjustmentDirection !== undefined &&
        !["increase", "decrease"].includes(String(line.adjustmentDirection).toLowerCase())) {
      return `lines[${index}].adjustmentDirection must be increase or decrease`;
    }
    if (line.description !== undefined &&
        (typeof line.description !== "string" || line.description.length > 1000)) {
      return `lines[${index}].description must be 1000 characters or fewer`;
    }
  }

  if (type === "STORE_TRANSFER" &&
      (!input.fromStoreId || !input.toStoreId || String(input.fromStoreId) === String(input.toStoreId))) {
    return "STORE_TRANSFER requires two different stores";
  }
  if (type === "STORE_TRANSFER" && input.storeId) {
    return "STORE_TRANSFER uses fromStoreId and toStoreId instead of storeId";
  }
  if (type !== "STORE_TRANSFER" && (input.fromStoreId || input.toStoreId)) {
    return "fromStoreId and toStoreId are only valid for STORE_TRANSFER";
  }
  return null;
}

function validatePaymentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Request body must be an object";
  }
  const allowed = new Set([
    "amount",
    "paymentDate",
    "paymentMethod",
    "paymentReference",
    "paymentMethodId",
    "paymentAccountId",
  ]);
  const unsupported = Object.keys(input).filter((key) => !allowed.has(key));
  if (unsupported.length) return `Unsupported fields: ${unsupported.join(", ")}`;
  if (!isPositiveDecimal(input.amount, 2, 18)) {
    return "amount must be positive with at most 2 decimal places";
  }
  if (input.paymentDate !== undefined && !validDate(input.paymentDate)) {
    return "paymentDate must use YYYY-MM-DD";
  }
  if (typeof input.paymentMethod !== "string" ||
      input.paymentMethod.trim().length === 0 || input.paymentMethod.length > 100) {
    return "paymentMethod is required and must be 100 characters or fewer";
  }
  if (input.paymentReference !== undefined &&
      (typeof input.paymentReference !== "string" || input.paymentReference.length > 150)) {
    return "paymentReference must be 150 characters or fewer";
  }
  for (const key of ["paymentMethodId", "paymentAccountId"]) {
    if (input[key] !== undefined && !validId(input[key])) {
      return `${key} must be a positive integer`;
    }
  }
  if ((input.paymentMethodId === undefined) !==
      (input.paymentAccountId === undefined)) {
    return "paymentMethodId and paymentAccountId must be supplied together";
  }
  return null;
}

function validateStockBalanceQuery(query) {
  for (const key of ["trade_element_id", "store_id"]) {
    if (query[key] !== undefined && !validateVoucherId(query[key])) {
      return `${key} must be a positive integer`;
    }
  }
  return null;
}

module.exports = {
  VOUCHER_TYPES,
  VOUCHER_MODULES,
  LINKED_VOUCHER_TYPES,
  METADATA_FIELDS_BY_TYPE,
  validateVoucherId,
  validateVoucherListQuery,
  validateVoucherInput,
  validatePaymentInput,
  validateStockBalanceQuery,
  decimalUnits,
};
