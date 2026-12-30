const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateInitialSuperAdmin(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "A JSON request body is required";
  }
  if (typeof body.full_name !== "string" || !body.full_name.trim()) {
    return "full_name is required";
  }
  if (body.full_name.trim().length > 150) {
    return "full_name must not exceed 150 characters";
  }
  if (typeof body.username !== "string" || !body.username.trim()) {
    return "username is required";
  }
  if (body.username.trim().length > 80) {
    return "username must not exceed 80 characters";
  }
  if (
    typeof body.email !== "string" ||
    body.email.trim().length > 255 ||
    !emailPattern.test(body.email.trim())
  ) {
    return "A valid email of 255 characters or fewer is required";
  }
  if (typeof body.password !== "string" || body.password.length < 14) {
    return "password must contain at least 14 characters";
  }
  if (Buffer.byteLength(body.password, "utf8") > 72) {
    return "password must not exceed 72 UTF-8 bytes";
  }

  return null;
}

module.exports = { validateInitialSuperAdmin };
