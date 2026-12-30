const BUSINESS_TYPES = [
  "Private Limited Company (PLC)",
  "Sole Proprietorship (SP)",
  "Share Company (SC)",
  "General Partnership (GP)",
  "Non-Governmental Organization (NGO)",
];

function validateCreateCompany(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "A company details object is required";
  }

  const requiredFields = [
    ["companyName", "Company name", 2, 200],
    ["email", "Email", 3, 255],
    ["phoneNumber", "Phone number", 1, 30],
    ["address", "Address", 1, 1000],
    ["country", "Country", 1, 100],
    ["businessType", "Business type", 1, 100],
    ["subscriptionPlan", "Subscription plan", 1, 50],
  ];

  for (const [field, label, minimum, maximum] of requiredFields) {
    if (typeof body[field] !== "string") {
      return `${label} is required`;
    }

    const admin = body.systemAdmin;
    if (!admin || typeof admin !== "object" || Array.isArray(admin)) {
      return "Company System Administrator details are required";
    }
    const adminFields = [
      ["fullName", "System Administrator full name", 2, 150],
      ["username", "System Administrator username", 3, 100],
      ["email", "System Administrator email", 3, 255],
    ];
    for (const [field, label, minimum, maximum] of adminFields) {
      if (typeof admin[field] !== "string") return `${label} is required`;
      const value = admin[field].trim();
      if (value.length < minimum) return `${label} must contain at least ${minimum} characters`;
      if (value.length > maximum) return `${label} must be ${maximum} characters or fewer`;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.email.trim())) {
      return "System Administrator email must be a valid email address";
    }
    if (
      admin.phoneNumber !== undefined &&
      admin.phoneNumber !== null &&
      (typeof admin.phoneNumber !== "string" || admin.phoneNumber.trim().length > 30)
    ) {
      return "System Administrator phone number must be 30 characters or fewer";
    }
    if (
      typeof admin.initialPassword !== "string" ||
      admin.initialPassword.trim().length < 4
    ) {
      return "Initial password must contain at least 4 non-space characters";
    }
    if (Buffer.byteLength(admin.initialPassword, "utf8") > 72) {
      return "Initial password must be 72 bytes or fewer";
    }
    if (admin.initialPassword !== admin.confirmInitialPassword) {
      return "Initial password confirmation does not match";
    }

    const value = body[field].trim();
    if (value.length < minimum) {
      return `${label} is required`;
    }
    if (value.length > maximum) {
      return `${label} must be ${maximum} characters or fewer`;
    }
  }

  if (!BUSINESS_TYPES.includes(body.businessType)) {
    return "Business type is invalid";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
    return "Email must be a valid email address";
  }

  if (body.tinNumber !== undefined && body.tinNumber !== null) {
    if (typeof body.tinNumber !== "string") {
      return "TIN number must be text";
    }
    if (body.tinNumber.trim().length > 50) {
      return "TIN number must be 50 characters or fewer";
    }
  }

  const logoUrlError = validateCompanyLogoUrl(body.logoUrl);
  if (logoUrlError) return logoUrlError;

  const optionalDates = [
    ["subscriptionStartDate", "Subscription start date"],
    ["subscriptionExpiryDate", "Subscription expiry date"],
  ];
  for (const [field, label] of optionalDates) {
    if (body[field] === undefined || body[field] === null || body[field] === "") {
      continue;
    }
    if (
      typeof body[field] !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body[field]) ||
      !isValidDate(body[field])
    ) {
      return `${label} must be a valid YYYY-MM-DD date`;
    }
  }

  if (
    body.subscriptionStartDate &&
    body.subscriptionExpiryDate &&
    body.subscriptionExpiryDate < body.subscriptionStartDate
  ) {
    return "Subscription expiry date must be on or after the start date";
  }

  const companyStatuses = ["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"];
  if (
    body.companyStatus !== undefined &&
    !companyStatuses.includes(String(body.companyStatus).trim().toUpperCase())
  ) {
    return "Company status is invalid";
  }

  const subscriptionStatuses = [
    "PENDING",
    "ACTIVE",
    "EXPIRED",
    "CANCELLED",
    "SUSPENDED",
  ];
  if (
    body.subscriptionStatus !== undefined &&
    !subscriptionStatuses.includes(
      String(body.subscriptionStatus).trim().toUpperCase(),
    )
  ) {
    return "Subscription status is invalid";
  }

  return null;
}

function validateUpdateCompany(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Company details are required";
  }

  const allowedFields = new Set([
    "companyName",
    "email",
    "phoneNumber",
    "address",
    "country",
    "businessType",
    "tinNumber",
    "logoUrl",
    "subscriptionPlan",
    "subscriptionStartDate",
    "subscriptionExpiryDate",
    "subscriptionStatus",
    "companyStatus",
  ]);
  if (Object.keys(body).some((field) => !allowedFields.has(field))) {
    return "Company details contain unsupported or read-only fields";
  }

  for (const [field, label, minimum, maximum] of [
    ["companyName", "Company name", 2, 255],
    ["email", "Email", 3, 255],
    ["phoneNumber", "Phone number", 1, 50],
    ["address", "Address", 1, 5000],
    ["country", "Country", 1, 100],
    ["businessType", "Business type", 1, 150],
    ["subscriptionPlan", "Subscription plan", 1, 100],
  ]) {
    if (typeof body[field] !== "string") return `${label} is required`;
    const value = body[field].trim();
    if (value.length < minimum || value.length > maximum) {
      return `${label} must contain ${minimum} to ${maximum} characters`;
    }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
    return "Email must be a valid email address";
  }
  if (!BUSINESS_TYPES.includes(body.businessType)) {
    return "Business type is invalid";
  }
  if (body.tinNumber !== undefined && body.tinNumber !== null) {
    if (typeof body.tinNumber !== "string" || body.tinNumber.trim().length > 100) {
      return "TIN number must be 100 characters or fewer";
    }
  }
  const logoUrlError = validateCompanyLogoUrl(body.logoUrl);
  if (logoUrlError) return logoUrlError;

  for (const [field, label] of [
    ["subscriptionStartDate", "Subscription start date"],
    ["subscriptionExpiryDate", "Subscription expiry date"],
  ]) {
    const value = body[field];
    if (
      value !== undefined &&
      value !== null &&
      value !== "" &&
      (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !isValidDate(value))
    ) {
      return `${label} must be a valid YYYY-MM-DD date`;
    }
  }
  if (
    body.subscriptionStartDate &&
    body.subscriptionExpiryDate &&
    body.subscriptionExpiryDate < body.subscriptionStartDate
  ) {
    return "Subscription expiry date must be on or after the start date";
  }

  const companyStatuses = ["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"];
  if (!companyStatuses.includes(body.companyStatus)) {
    return "Company status is invalid";
  }
  const subscriptionStatuses = [
    "PENDING",
    "ACTIVE",
    "EXPIRED",
    "CANCELLED",
    "SUSPENDED",
  ];
  if (!subscriptionStatuses.includes(body.subscriptionStatus)) {
    return "Subscription status is invalid";
  }
  return null;
}

function validateCompanyLogoUrl(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > 2048) {
    return "Company logo URL must be 2048 characters or fewer";
  }
  try {
    const logoUrl = new URL(value.trim());
    if (!["http:", "https:"].includes(logoUrl.protocol)) {
      return "Company logo URL must use HTTP or HTTPS";
    }
  } catch {
    return "Company logo URL must be a valid HTTP or HTTPS URL";
  }
  return null;
}

function validateListCompaniesQuery(query) {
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

  const companyStatuses = ["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"];
  if (
    query.companyStatus &&
    !companyStatuses.includes(String(query.companyStatus).trim().toUpperCase())
  ) {
    return "companyStatus is invalid";
  }

  const subscriptionStatuses = [
    "PENDING",
    "ACTIVE",
    "EXPIRED",
    "CANCELLED",
    "SUSPENDED",
  ];
  if (
    query.subscriptionStatus &&
    !subscriptionStatuses.includes(
      String(query.subscriptionStatus).trim().toUpperCase(),
    )
  ) {
    return "subscriptionStatus is invalid";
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

function isValidCompanyId(value) {
  if (!/^[1-9]\d{0,18}$/.test(String(value || ""))) {
    return false;
  }
  return BigInt(value) <= 9223372036854775807n;
}

function validateCompanyLogin(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Login details are required";
  }
  if (typeof body.verificationCode !== "string" || !body.verificationCode.trim()) return "verificationCode is required";
  if (body.verificationCode.trim().length > 100) return "verificationCode must be 100 characters or fewer";
  if (typeof body.username !== "string" || !body.username.trim()) return "username is required";
  if (body.username.trim().length > 255) return "username must be 255 characters or fewer";
  if (typeof body.password !== "string" || !body.password || Buffer.byteLength(body.password, "utf8") > 1024) return "password is required or too long";
  return null;
}

function validateCompanyVerificationCode(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Company Verification Code is required";
  }
  if (typeof body.verificationCode !== "string" || !body.verificationCode.trim()) {
    return "Company Verification Code is required";
  }
  if (body.verificationCode.trim().length > 100) {
    return "Company Verification Code must be 100 characters or fewer";
  }
  return null;
}

function validateCompanyAdminPasswordChange(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Password change details are required";
  }
  if (typeof body.currentPassword !== "string" || !body.currentPassword) {
    return "Current password is required";
  }
  if (Buffer.byteLength(body.currentPassword, "utf8") > 72) {
    return "Current password is invalid";
  }
  if (typeof body.newPassword !== "string" || body.newPassword.trim().length < 4) {
    return "New password must contain at least 4 non-space characters";
  }
  if (Buffer.byteLength(body.newPassword, "utf8") > 72) {
    return "New password must be 72 bytes or fewer";
  }
  if (body.newPassword !== body.confirmPassword) {
    return "New password confirmation does not match";
  }
  return null;
}

function validateCompanyAdminForgotPassword(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Password reset details are required";
  }
  if (typeof body.verificationCode !== "string" || !body.verificationCode.trim()) {
    return "Company Verification Code is required";
  }
  if (body.verificationCode.trim().length > 100) {
    return "Company Verification Code must be 100 characters or fewer";
  }
  if (
    typeof body.email !== "string" ||
    body.email.trim().length > 255 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
  ) {
    return "A valid email of 255 characters or fewer is required";
  }
  return null;
}

function validateCompanyAdminPasswordReset(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Password reset details are required";
  }
  if (typeof body.token !== "string" || !body.token.trim()) {
    return "token is required";
  }
  if (typeof body.newPassword !== "string" || body.newPassword.trim().length < 4) {
    return "New password must contain at least 4 non-space characters";
  }
  if (Buffer.byteLength(body.newPassword, "utf8") > 72) {
    return "New password must be 72 bytes or fewer";
  }
  return null;
}

function validateCompanyAdminStatus(body) {
  if (!body || !["ACTIVE", "INACTIVE", "SUSPENDED"].includes(body.status)) {
    return "Status must be ACTIVE, INACTIVE, or SUSPENDED";
  }
  return null;
}

module.exports = {
  validateCreateCompany,
  validateUpdateCompany,
  validateListCompaniesQuery,
  isValidCompanyId,
  validateCompanyLogin,
  validateCompanyVerificationCode,
  validateCompanyAdminPasswordChange,
  validateCompanyAdminForgotPassword,
  validateCompanyAdminPasswordReset,
  validateCompanyAdminStatus,
};
