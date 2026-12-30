const UOM_CATEGORIES = [
  "QUANTITY",
  "WEIGHT",
  "LENGTH",
  "AREA",
  "VOLUME",
  "TIME",
];
const UOM_STATUSES = ["ACTIVE", "INACTIVE"];
const MAX_BIGINT = 9223372036854775807n;
const FACTOR_PATTERN = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,8})?$/;
const QUANTITY_PATTERN = /^\d{1,30}(?:\.\d{1,12})?$/;

function isPositiveBigint(value) {
  const text = String(value ?? "");
  if (!/^[1-9]\d{0,18}$/.test(text)) return false;
  return BigInt(text) <= MAX_BIGINT;
}

function isOne(value) {
  return /^1(?:\.0{1,8})?$/.test(value);
}

function validateUomInput(body, { creating = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Unit details are required";
  }

  const allowed = new Set([
    "unitName",
    "unitSymbol",
    "unitCategory",
    "baseUnitId",
    "conversionFactor",
    "isBaseUnit",
    "description",
    ...(creating ? ["status"] : []),
  ]);
  if (Object.keys(body).some((field) => !allowed.has(field))) {
    return "Unit details contain unsupported fields";
  }
  if (
    typeof body.unitName !== "string" ||
    body.unitName.trim().length < 1 ||
    body.unitName.trim().length > 100
  ) {
    return "Unit name is required and must be 100 characters or fewer";
  }
  if (
    typeof body.unitSymbol !== "string" ||
    body.unitSymbol.trim().length < 1 ||
    body.unitSymbol.trim().length > 20
  ) {
    return "Unit symbol is required and must be 20 characters or fewer";
  }
  if (
    typeof body.unitCategory !== "string" ||
    !UOM_CATEGORIES.includes(body.unitCategory.trim().toUpperCase())
  ) {
    return "Unit category is invalid";
  }
  if (typeof body.isBaseUnit !== "boolean") {
    return "isBaseUnit must be true or false";
  }
  if (
    typeof body.conversionFactor !== "string" ||
    !FACTOR_PATTERN.test(body.conversionFactor.trim()) ||
    !/[1-9]/.test(body.conversionFactor)
  ) {
    return "Conversion factor must be a positive decimal with up to 12 integer and 8 fractional digits";
  }
  if (body.isBaseUnit) {
    if (
      body.baseUnitId !== undefined &&
      body.baseUnitId !== null &&
      body.baseUnitId !== ""
    ) {
      return "A base unit cannot reference another unit";
    }
    if (!isOne(body.conversionFactor.trim())) {
      return "A base unit must have a conversion factor of 1";
    }
  } else if (!isPositiveBigint(body.baseUnitId)) {
    return "Select a valid base unit";
  }
  if (
    body.description !== undefined &&
    body.description !== null &&
    (typeof body.description !== "string" || body.description.length > 2000)
  ) {
    return "Description must be 2000 characters or fewer";
  }
  if (
    creating &&
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !UOM_STATUSES.includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  return null;
}

function validateUomId(value) {
  return isPositiveBigint(value);
}

function parsePositiveInteger(value, defaultValue, field) {
  if (value === undefined || value === "") return { value: defaultValue };
  if (!/^[1-9]\d*$/.test(String(value))) {
    return { error: `${field} must be a positive integer` };
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return { error: `${field} is too large` };
  return { value: parsed };
}

function validateUomQuery(query) {
  const page = parsePositiveInteger(query.page, 1, "page");
  if (page.error) return page.error;
  const limit = parsePositiveInteger(query.limit, 20, "limit");
  if (limit.error) return limit.error;
  if (limit.value > 100) return "limit must be 100 or fewer";
  if (query.search !== undefined && typeof query.search !== "string") {
    return "search must be text";
  }
  if (query.search && query.search.trim().length > 100) {
    return "search must be 100 characters or fewer";
  }
  if (
    query.category &&
    !UOM_CATEGORIES.includes(String(query.category).trim().toUpperCase())
  ) {
    return "category is invalid";
  }
  if (
    query.status &&
    !UOM_STATUSES.includes(String(query.status).trim().toUpperCase())
  ) {
    return "status is invalid";
  }
  return null;
}

function validateConversionInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Conversion details are required";
  }
  const allowed = new Set(["sourceUomId", "targetUomId", "quantity"]);
  if (Object.keys(body).some((field) => !allowed.has(field))) {
    return "Conversion details contain unsupported fields";
  }
  if (!validateUomId(body.sourceUomId) || !validateUomId(body.targetUomId)) {
    return "Source and target units are required";
  }
  if (
    typeof body.quantity !== "string" ||
    !QUANTITY_PATTERN.test(body.quantity.trim())
  ) {
    return "Quantity must be a non-negative decimal with up to 30 integer and 12 fractional digits";
  }
  return null;
}

module.exports = {
  UOM_CATEGORIES,
  validateUomInput,
  validateUomId,
  validateUomQuery,
  validateConversionInput,
};
