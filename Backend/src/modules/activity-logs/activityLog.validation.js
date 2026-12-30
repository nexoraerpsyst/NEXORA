const COMPANY_ID_PATTERN = /^[1-9]\d{0,18}$/;

function validateListActivityLogsQuery(query) {
  const page = parsePositiveInteger(query.page, 1, "page");
  if (page.error) return page.error;

  const limit = parsePositiveInteger(query.limit, 25, "limit");
  if (limit.error) return limit.error;
  if (limit.value > 100) return "limit must be 100 or fewer";

  if (
    query.companyId !== undefined &&
    (typeof query.companyId !== "string" ||
      !COMPANY_ID_PATTERN.test(query.companyId))
  ) {
    return "companyId must be a valid company ID";
  }

  const textFilters = [
    ["search", "search", 100],
    ["module", "module", 100],
    ["role", "role", 100],
    ["action", "action", 100],
  ];
  for (const [field, label, maximum] of textFilters) {
    if (query[field] !== undefined && typeof query[field] !== "string") {
      return `${label} must be text`;
    }
    if (query[field] && query[field].trim().length > maximum) {
      return `${label} must be ${maximum} characters or fewer`;
    }
  }

  for (const [field, label] of [
    ["from", "from"],
    ["to", "to"],
  ]) {
    if (
      query[field] !== undefined &&
      (typeof query[field] !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(query[field]) ||
        !isValidDate(query[field]))
    ) {
      return `${label} must be a valid YYYY-MM-DD date`;
    }
  }
  if (query.from && query.to && query.from > query.to) {
    return "from must be on or before to";
  }

  return null;
}

function validateCompanyActivityLogsQuery(query) {
  const allowed = new Set([
    "search",
    "user",
    "department",
    "module",
    "action",
    "status",
    "from",
    "to",
    "page",
    "limit",
  ]);
  if (Object.keys(query).some((field) => !allowed.has(field))) {
    return "Activity log filters contain unsupported fields";
  }
  const page = parsePositiveInteger(query.page, 1, "page");
  if (page.error) return page.error;
  const limit = parsePositiveInteger(query.limit, 50, "limit");
  if (limit.error) return limit.error;
  if (limit.value > 100) return "limit must be 100 or fewer";

  for (const [field, maximum] of [
    ["search", 200],
    ["user", 100],
    ["department", 150],
    ["module", 100],
    ["action", 100],
  ]) {
    if (query[field] !== undefined && typeof query[field] !== "string") {
      return `${field} must be text`;
    }
    if (query[field] && query[field].trim().length > maximum) {
      return `${field} must be ${maximum} characters or fewer`;
    }
  }
  if (query.status && query.status !== "Success") {
    return "status is not supported";
  }
  for (const field of ["from", "to"]) {
    if (
      query[field] !== undefined &&
      (typeof query[field] !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(query[field]) ||
        !isValidDate(query[field]))
    ) {
      return `${field} must be a valid YYYY-MM-DD date`;
    }
  }
  if (query.from && query.to && query.from > query.to) {
    return "from must be on or before to";
  }
  return null;
}

function parsePositiveInteger(value, defaultValue, field) {
  if (value === undefined || value === "") {
    return { value: defaultValue };
  }
  if (!/^[1-9]\d*$/.test(String(value))) {
    return { error: `${field} must be a positive integer` };
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    return { error: `${field} is too large` };
  }
  return { value: parsed };
}

function isValidDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

module.exports = {
  validateListActivityLogsQuery,
  validateCompanyActivityLogsQuery,
};
