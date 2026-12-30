const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateLogin(body) {
  if (!body || typeof body.username !== "string" || !body.username.trim()) {
    return "username is required";
  }
  if (!body.password || typeof body.password !== "string") {
    return "password is required";
  }
  return null;
}

function validateRefresh(body) {
  if (!body || typeof body.refreshToken !== "string" || !body.refreshToken.trim()) {
    return "refreshToken is required";
  }
  return null;
}

function validateForgotPassword(body) {
  if (!body || typeof body.email !== "string" || !emailPattern.test(body.email.trim())) {
    return "A valid email is required";
  }
  return null;
}

function validatePasswordReset(body) {
  if (!body || typeof body.token !== "string" || !body.token.trim()) {
    return "token is required";
  }
  if (!body.newPassword || typeof body.newPassword !== "string") {
    return "newPassword is required";
  }
  if (body.newPassword.length < 4) {
    return "newPassword must contain at least 4 characters";
  }
  if (Buffer.byteLength(body.newPassword, "utf8") > 72) {
    return "newPassword must not exceed 72 UTF-8 bytes";
  }
  return null;
}

function validateChangePassword(body) {
  if (!body || typeof body.currentPassword !== "string") {
    return "currentPassword is required";
  }
  if (!body.newPassword || typeof body.newPassword !== "string") {
    return "newPassword is required";
  }
  if (body.newPassword.length < 4) {
    return "newPassword must contain at least 4 characters";
  }
  if (Buffer.byteLength(body.newPassword, "utf8") > 72) {
    return "newPassword must not exceed 72 UTF-8 bytes";
  }
  if (body.currentPassword === body.newPassword) {
    return "newPassword must differ from currentPassword";
  }
  return null;
}

module.exports = {
  validateLogin,
  validateRefresh,
  validateForgotPassword,
  validatePasswordReset,
  validateChangePassword,
};
