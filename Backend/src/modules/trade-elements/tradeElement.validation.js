const ELEMENT_TYPES = ["item", "product", "service"];
const STATUSES = ["ACTIVE", "INACTIVE"];
const PRICE_TYPES = ["BEFORE_VAT", "AFTER_VAT"];
const MAX_BIGINT = 9223372036854775807n;
const DECIMAL = /^(?:0|[1-9]\d{0,13})(?:\.\d{1,4})?$/;

function validId(value) {
  const text = String(value ?? "");
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    return true;
  }
  return /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= MAX_BIGINT;
}

function validateTradeElementId(value) {
  return validId(value);
}

function validateListQuery(query) {
  if (query.page !== undefined &&
      (!/^[1-9]\d*$/.test(String(query.page)) ||
        !Number.isSafeInteger(Number(query.page)))) {
    return "page must be a positive integer";
  }
  if (query.limit !== undefined &&
      (!/^[1-9]\d*$/.test(String(query.limit)) ||
        Number(query.limit) > 100)) {
    return "limit must be between 1 and 100";
  }
  if (query.element_type && !ELEMENT_TYPES.includes(String(query.element_type).toLowerCase())) {
    return "element_type must be item, product, or service";
  }
  if (query.category_id && !validId(query.category_id)) return "category_id is invalid";
  if (query.status && !STATUSES.includes(String(query.status).toUpperCase())) {
    return "status must be ACTIVE or INACTIVE";
  }
  if (query.search !== undefined &&
      (typeof query.search !== "string" || query.search.trim().length > 100)) {
    return "search must be 100 characters or fewer";
  }
  return null;
}

function validateTradeElementCategoryInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) =>
        !["categoryName", "elementType", "description"].includes(key)
      )) {
    return "Category details are invalid or contain unsupported fields";
  }
  if (!ELEMENT_TYPES.includes(String(body.elementType || "").trim().toLowerCase())) {
    return "Element type must be item, product, or service";
  }
  return validateTradeElementCategoryUpdateInput({
    categoryName: body.categoryName,
    ...(body.description === undefined ? {} : { description: body.description }),
  });
}

function validateTradeElementCategoryUpdateInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== "categoryName")) {
    return "Category details are invalid or contain unsupported fields";
  }
  if (typeof body.categoryName !== "string" ||
      !body.categoryName.trim() || body.categoryName.trim().length > 150) {
    return "Category name is required and must be 150 characters or fewer";
  }
  return null;
}

function validateTradeElementCategoryStatusInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== "status") ||
      typeof body.status !== "string" ||
      !STATUSES.includes(body.status.trim().toUpperCase())) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return null;
}

function validOptionalText(value, label, max) {
  if (value === undefined || value === null || value === "") return null;
  return typeof value === "string" && value.trim().length <= max
    ? null
    : `${label} must be ${max} characters or fewer`;
}

function validateOpeningBalance(balance) {
  if (!balance || typeof balance !== "object" || Array.isArray(balance)) {
    return "Opening balance must include a store, quantity, and unit cost";
  }
  const allowed = new Set(["storeId", "openingQuantity", "unitCost"]);
  if (Object.keys(balance).some((key) => !allowed.has(key))) {
    return "Opening balance contains unsupported fields";
  }
  if (!validId(balance.storeId)) return "Select a valid store";
  for (const [field, label] of [
    ["openingQuantity", "Opening quantity"],
    ["unitCost", "Unit cost"],
  ]) {
    if (typeof balance[field] !== "string" && typeof balance[field] !== "number") {
      return `${label} must be a non-negative decimal`;
    }
    if (!DECIMAL.test(String(balance[field]))) {
      return `${label} must be a non-negative decimal with up to four decimal places`;
    }
    if (field === "openingQuantity" && /^0(?:\.0{1,4})?$/.test(String(balance[field]))) {
      return "Opening quantity must be greater than zero";
    }
  }
  return null;
}

function validateTradeElementInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Trade element details are required";
  }
  const allowed = new Set([
    "elementType", "elementName", "barcode", "categoryId", "uomId", "taxId",
    "purchasePrice", "sellingPrice", "priceType", "trackInventory", "status",
    "description", "openingBalance",
  ]);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    return "Trade element contains unsupported fields";
  }
  if (!ELEMENT_TYPES.includes(String(body.elementType || "").trim().toLowerCase())) {
    return "Element type must be item, product, or service";
  }
  if (typeof body.elementName !== "string" ||
      !body.elementName.trim() || body.elementName.trim().length > 255) {
    return "Element name is required and must be 255 characters or fewer";
  }
  for (const [field, label, max] of [
    ["barcode", "Barcode", 100],
    ["description", "Description", 5000],
  ]) {
    const error = validOptionalText(body[field], label, max);
    if (error) return error;
  }
  if (!validId(body.categoryId)) return "Select a valid category";
  if (!validId(body.uomId)) return "Select a valid unit of measurement";
  if (body.taxId !== null && body.taxId !== "" && !validId(body.taxId)) {
    return "Select a valid tax rate";
  }
  if (body.taxId === undefined) return "Select a valid tax rate";
  for (const field of ["purchasePrice", "sellingPrice"]) {
    const value = body[field] === undefined ? "0" : String(body[field]);
    if (!DECIMAL.test(value)) {
      return `${field === "purchasePrice" ? "Purchase price" : "Selling price"} must be a non-negative decimal with up to four decimal places`;
    }
  }
  if (!PRICE_TYPES.includes(String(body.priceType || "").trim().toUpperCase())) {
    return "Price type must be BEFORE_VAT or AFTER_VAT";
  }
  if (body.trackInventory !== undefined && typeof body.trackInventory !== "boolean") {
    return "Inventory tracking must be true or false";
  }
  if (body.status !== undefined &&
      !STATUSES.includes(String(body.status).trim().toUpperCase())) {
    return "Status must be ACTIVE or INACTIVE";
  }
  const type = String(body.elementType).trim().toLowerCase();
  if (type === "service") {
    if (body.trackInventory === true) return "Services cannot track inventory";
    if (Object.prototype.hasOwnProperty.call(body, "openingBalance")) {
      return "Services cannot have a store assignment or opening balance";
    }
  } else if (body.openingBalance !== undefined) {
    const balanceError = validateOpeningBalance(body.openingBalance);
    if (balanceError) return balanceError;
    if (body.trackInventory === false) {
      return "An element with an opening balance must track inventory";
    }
  }
  return null;
}

function validateOpeningBalanceInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Opening balance details are required";
  }
  const allowed = new Set(["tradeElementId", "storeId", "openingQuantity", "unitCost"]);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    return "Opening balance contains unsupported fields";
  }
  if (!validId(body.tradeElementId)) return "Select a valid item or product";
  return validateOpeningBalance({
    storeId: body.storeId,
    openingQuantity: body.openingQuantity,
    unitCost: body.unitCost,
  });
}

module.exports = {
  ELEMENT_TYPES,
  STATUSES,
  PRICE_TYPES,
  validateTradeElementId,
  validateListQuery,
  validateTradeElementCategoryInput,
  validateTradeElementCategoryUpdateInput,
  validateTradeElementCategoryStatusInput,
  validateTradeElementInput,
  validateOpeningBalanceInput,
};
