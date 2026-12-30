const MAX_BIGINT = 9223372036854775807n;

function validateCategoryId(value) {
  const text = String(value || "");
  return /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= MAX_BIGINT;
}

function validateCategoryInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Category details are required";
  }
  const allowed = new Set([
    "categoryName",
    "entityType",
    "parentCategoryId",
    "description",
    "status",
  ]);
  if (Object.keys(body).some((field) => !allowed.has(field))) {
    return "Category details contain unsupported fields";
  }
  if (
    typeof body.categoryName !== "string" ||
    body.categoryName.trim().length < 2 ||
    body.categoryName.trim().length > 150
  ) {
    return "Category name must contain 2 to 150 characters";
  }
  if (
    typeof body.entityType !== "string" ||
    !["PERSON", "ORGANIZATION"].includes(body.entityType.trim().toUpperCase())
  ) {
    return "Entity type must be PERSON or ORGANIZATION";
  }
  if (
    body.status !== undefined &&
    (typeof body.status !== "string" ||
      !["ACTIVE", "INACTIVE"].includes(body.status.trim().toUpperCase()))
  ) {
    return "Status must be ACTIVE or INACTIVE";
  }
  if (
    body.description !== undefined &&
    body.description !== null &&
    (typeof body.description !== "string" ||
      body.description.trim().length > 1000)
  ) {
    return "Description must be 1000 characters or fewer";
  }
  if (
    body.parentCategoryId !== undefined &&
    body.parentCategoryId !== null &&
    body.parentCategoryId !== "" &&
    !validateCategoryId(body.parentCategoryId)
  ) {
    return "Parent category ID is invalid";
  }
  return null;
}

module.exports = { validateCategoryInput, validateCategoryId };
