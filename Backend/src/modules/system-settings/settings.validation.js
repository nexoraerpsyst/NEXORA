const MAX_BIGINT = 9223372036854775807n;

function isId(value) {
  const text = String(value ?? "");
  return /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= MAX_BIGINT;
}

function isDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    Number(value.slice(0, 4)) > 0 &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function validateCompanySettingsInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Company settings are required";
  }

  const allowed = new Set([
    "companyName",
    "businessType",
    "email",
    "phoneNumber",
    "address",
    "country",
    "tinNumber",
  ]);
  if (Object.keys(body).some((field) => !allowed.has(field))) {
    return "Company settings contain unsupported fields";
  }

  if (
    body.companyName !== undefined &&
    (typeof body.companyName !== "string" ||
      body.companyName.trim().length < 2 ||
      body.companyName.trim().length > 255)
  ) {
    return "Company name must contain 2 to 255 characters";
  }
  if (body.businessType !== undefined &&
      (typeof body.businessType !== "string" || body.businessType.trim().length > 150)) {
    return "Business type must be 150 characters or fewer";
  }
  if (body.email !== undefined) {
    if (
      typeof body.email !== "string" ||
      body.email.trim().length > 255 ||
      (body.email.trim() &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))
    ) {
      return "Company email must be a valid email address";
    }
  }
  for (const [field, label, max] of [
    ["phoneNumber", "Phone number", 50],
    ["address", "Address", 5000],
    ["country", "Country", 100],
    ["tinNumber", "TIN number", 100],
  ]) {
    if (
      body[field] !== undefined &&
      (typeof body[field] !== "string" || body[field].trim().length > max)
    ) {
      return `${label} must be ${max} characters or fewer`;
    }
  }
  return null;
}

function validateSecuritySettingsInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Security settings are required";
  }
  const allowed = new Set([
    "minPasswordLength",
    "requireUppercase",
    "requireLowercase",
    "requireNumber",
    "requireSpecialCharacter",
    "passwordExpiryDays",
    "sessionTimeoutMinutes",
  ]);
  const fields = Object.keys(body);
  if (!fields.length || fields.some((field) => !allowed.has(field))) {
    return "Security settings contain unsupported or no editable fields";
  }
  if (
    body.minPasswordLength !== undefined &&
    (!Number.isInteger(body.minPasswordLength) ||
      body.minPasswordLength < 8 ||
      body.minPasswordLength > 64)
  ) {
    return "Minimum password length must be an integer from 8 to 64";
  }
  for (const field of [
    "requireUppercase",
    "requireLowercase",
    "requireNumber",
    "requireSpecialCharacter",
  ]) {
    if (body[field] !== undefined && typeof body[field] !== "boolean") {
      return `${field} must be a boolean`;
    }
  }
  if (
    body.passwordExpiryDays !== undefined &&
    body.passwordExpiryDays !== null &&
    (!Number.isInteger(body.passwordExpiryDays) ||
      body.passwordExpiryDays < 0 ||
      body.passwordExpiryDays > 3650)
  ) {
    return "Password expiry days must be null or an integer from 0 to 3650";
  }
  if (
    body.sessionTimeoutMinutes !== undefined &&
    (!Number.isInteger(body.sessionTimeoutMinutes) ||
      body.sessionTimeoutMinutes < 5 ||
      body.sessionTimeoutMinutes > 10080)
  ) {
    return "Session timeout must be an integer from 5 to 10080 minutes";
  }
  return null;
}

function validateCompanyPreferencesInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Company preferences are required";
  }
  const allowed = new Set([
    "currency",
    "dateFormat",
    "timeZone",
    "language",
    "financialYearStart",
    "decimalPrecision",
    "theme",
    "logoDisplay",
    "notificationEnabled",
  ]);
  const fields = Object.keys(body);
  if (!fields.length || fields.some((field) => !allowed.has(field))) {
    return "Company preferences contain unsupported or no editable fields";
  }
  for (const [field, label, max] of [
    ["currency", "Currency", 3],
    ["dateFormat", "Date format", 30],
    ["timeZone", "Time zone", 100],
    ["language", "Language", 10],
  ]) {
    if (
      body[field] !== undefined &&
      (typeof body[field] !== "string" ||
        body[field].trim().length === 0 ||
        body[field].trim().length > max)
    ) {
      return `${label} must contain 1 to ${max} characters`;
    }
  }
  if (
    body.currency !== undefined &&
    !/^[A-Za-z]{3}$/.test(body.currency.trim())
  ) {
    return "Currency must be a three-letter code";
  }
  if (body.timeZone !== undefined) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: body.timeZone.trim() });
    } catch {
      return "Time zone is invalid";
    }
  }
  if (
    body.financialYearStart !== undefined &&
    body.financialYearStart !== null &&
    body.financialYearStart !== "" &&
    !isDateOnly(body.financialYearStart)
  ) {
    return "Financial year start must be a valid YYYY-MM-DD date or null";
  }
  if (
    body.decimalPrecision !== undefined &&
    (!Number.isInteger(body.decimalPrecision) ||
      body.decimalPrecision < 0 ||
      body.decimalPrecision > 4)
  ) {
    return "Decimal precision must be an integer from 0 to 4";
  }
  if (
    body.theme !== undefined &&
    !["light", "dark", "system"].includes(body.theme)
  ) {
    return "Theme must be light, dark, or system";
  }
  for (const field of ["logoDisplay", "notificationEnabled"]) {
    if (body[field] !== undefined && typeof body[field] !== "boolean") {
      return `${field} must be a boolean`;
    }
  }
  return null;
}

function validateCompanyNotificationSettingsInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Notification settings are required";
  }
  const allowed = new Set(["lowStock", "expiry", "pendingTasks"]);
  const fields = Object.keys(body);
  if (!fields.length || fields.some((field) => !allowed.has(field))) {
    return "Notification settings contain unsupported or no editable fields";
  }
  if (fields.some((field) => typeof body[field] !== "boolean")) {
    return "Notification preferences must be boolean values";
  }
  return null;
}

function validateCompanyLicenseId(value) {
  return isId(value);
}

function validateCompanyLicenseInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "License settings are required";
  }
  const allowed = new Set([
    "subscriptionPlan",
    "status",
    "activationDate",
    "expiryDate",
  ]);
  if (Object.keys(body).some((field) => !allowed.has(field))) {
    return "License settings contain unsupported fields";
  }
  if (
    typeof body.subscriptionPlan !== "string" ||
    body.subscriptionPlan.trim().length < 1 ||
    body.subscriptionPlan.trim().length > 100
  ) {
    return "Subscription plan must contain 1 to 100 characters";
  }
  if (
    typeof body.status !== "string" ||
    !["PENDING", "ACTIVE", "EXPIRED", "SUSPENDED", "CANCELLED"].includes(
      body.status.trim().toUpperCase(),
    )
  ) {
    return "Status must be PENDING, ACTIVE, EXPIRED, or SUSPENDED";
  }
  for (const [field, label] of [
    ["activationDate", "Activation date"],
    ["expiryDate", "Expiry date"],
  ]) {
    const value = body[field];
    if (
      value !== undefined &&
      value !== null &&
      value !== "" &&
      !isDateOnly(value)
    ) {
      return `${label} must be a valid YYYY-MM-DD date or null`;
    }
  }
  if (
    body.activationDate &&
    body.expiryDate &&
    body.expiryDate < body.activationDate
  ) {
    return "Expiry date must be on or after the activation date";
  }
  return null;
}

module.exports = {
  validateCompanySettingsInput,
  validateSecuritySettingsInput,
  validateCompanyPreferencesInput,
  validateCompanyNotificationSettingsInput,
  validateCompanyLicenseId,
  validateCompanyLicenseInput,
};
