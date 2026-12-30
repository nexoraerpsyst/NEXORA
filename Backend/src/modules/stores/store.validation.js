const STORE_TYPES = [
  "OUTLET",
  "WAREHOUSE",
  "RETAIL_STORE",
  "DISTRIBUTION_CENTER",
  "PRODUCTION_STORE",
];

function validateStoreInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Store details are required";
  }
  const allowed = new Set([
    "storeName",
    "storeType",
    "branchId",
    "storeLocation",
    "managerPersonId",
    "phone",
    "email",
    "description",
    "status",
  ]);
  if (Object.keys(body).some((field) => !allowed.has(field))) {
    return "Store details contain unsupported fields";
  }
  if (
    typeof body.storeName !== "string" ||
    body.storeName.trim().length < 2 ||
    body.storeName.trim().length > 150
  ) {
    return "Store name must contain 2 to 150 characters";
  }
  if (
    typeof body.storeType !== "string" ||
    !STORE_TYPES.includes(body.storeType.trim().toUpperCase())
  ) {
    return "Store type is invalid";
  }
  if (
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !["ACTIVE", "INACTIVE"].includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  for (const [field, label, maximum] of [
    ["storeLocation", "Store location", 1000],
    ["phone", "Phone number", 30],
    ["description", "Description", 1000],
  ]) {
    if (
      body[field] !== undefined &&
      body[field] !== null &&
      (typeof body[field] !== "string" ||
        body[field].trim().length > maximum)
    ) {
      return `${label} must be ${maximum} characters or fewer`;
    }
  }
  if (
    body.email !== undefined &&
    body.email !== null &&
    body.email !== "" &&
    (typeof body.email !== "string" ||
      body.email.trim().length > 150 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))
  ) {
    return "Email address is invalid";
  }
  for (const [field, label] of [
    ["branchId", "Branch ID"],
    ["managerPersonId", "Manager person ID"],
  ]) {
    if (
      body[field] !== undefined &&
      body[field] !== null &&
      body[field] !== "" &&
      !/^[1-9]\d{0,18}$/.test(String(body[field]))
    ) {
      return `${label} is invalid`;
    }
  }
  return null;
}

function validateStoreId(value) {
  return /^[1-9]\d{0,18}$/.test(String(value || ""));
}

function validateStoreQuery(query) {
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
    query.storeType &&
    !STORE_TYPES.includes(String(query.storeType).trim().toUpperCase())
  ) {
    return "storeType is invalid";
  }
  if (
    query.status &&
    !["ACTIVE", "INACTIVE"].includes(
      String(query.status).trim().toUpperCase(),
    )
  ) {
    return "status is invalid";
  }
  return null;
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

module.exports = {
  STORE_TYPES,
  validateStoreInput,
  validateStoreId,
  validateStoreQuery,
};
