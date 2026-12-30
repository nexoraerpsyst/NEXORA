const authService = require("./auth.service");
const {
  validateLogin,
  validateRefresh,
  validateForgotPassword,
  validatePasswordReset,
  validateChangePassword,
} = require("./auth.validation");

function validationResponse(res, message) {
  return res.status(400).json({ success: false, message });
}

async function login(req, res, next) {
  const error = validateLogin(req.body);
  if (error) return validationResponse(res, error);
  try {
    const result = await authService.login(req.body.username, req.body.password, {
      ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
      userAgent: req.get("user-agent") || null,
    });
    return res.status(200).json({ success: true, data: result });
  } catch (caught) {
    return next(caught);
  }
}

async function refresh(req, res, next) {
  const error = validateRefresh(req.body);
  if (error) return validationResponse(res, error);
  try {
    const result = await authService.refresh(req.body.refreshToken);
    return res.status(200).json({ success: true, data: result });
  } catch (caught) {
    return next(caught);
  }
}

async function logout(req, res, next) {
  try {
    await authService.logout(req.superAdmin.id, req.body?.refreshToken);
    return res.status(200).json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (caught) {
    return next(caught);
  }
}

async function forgotPassword(req, res, next) {
  const error = validateForgotPassword(req.body);
  if (error) return validationResponse(res, error);
  try {
    await authService.forgotPassword(req.body.email);
  } catch (caught) {
    return next(caught);
  }

  return res.status(200).json({
    success: true,
    message: "If the account exists, password reset instructions have been sent.",
  });
}

async function resetPassword(req, res, next) {
  const error = validatePasswordReset(req.body);
  if (error) return validationResponse(res, error);
  try {
    await authService.resetPassword(req.body.token, req.body.newPassword);
    return res.status(200).json({
      success: true,
      message: "Password reset successfully",
    });
  } catch (caught) {
    return next(caught);
  }
}

async function changePassword(req, res, next) {
  const error = validateChangePassword(req.body);
  if (error) return validationResponse(res, error);
  try {
    await authService.changePassword(
      req.superAdmin.id,
      req.body.currentPassword,
      req.body.newPassword,
    );
    return res.status(200).json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (caught) {
    return next(caught);
  }
}

async function me(req, res) {
  return res.status(200).json({
    success: true,
    data: {
      id: req.superAdmin.id,
      fullName: req.superAdmin.full_name,
      username: req.superAdmin.username,
      email: req.superAdmin.email,
      role: req.superAdmin.role,
    },
  });
}

module.exports = {
  login,
  refresh,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
  me,
};
