function validateSystemAdminInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Company System Administrator details are required";
  }
  const allowedFields = new Set([
    "fullName",
    "username",
    "email",
    "phoneNumber",
  ]);
  if (Object.keys(body).some((field) => !allowedFields.has(field))) {
    return "Administrator details contain unsupported fields";
  }
  for (const [field, label, minimum, maximum] of [
    ["fullName", "Full name", 2, 150],
    ["username", "Username", 3, 100],
    ["email", "Email", 3, 255],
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
  if (
    body.phoneNumber !== undefined &&
    body.phoneNumber !== null &&
    (typeof body.phoneNumber !== "string" ||
      body.phoneNumber.trim().length > 30)
  ) {
    return "Phone number must be 30 characters or fewer";
  }
  return null;
}

module.exports = { validateSystemAdminInput };
