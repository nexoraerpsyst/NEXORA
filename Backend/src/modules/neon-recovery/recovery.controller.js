const service = require("./recovery.service");

function handleFailure(error, res, next) {
  if (
    [400, 401, 410, 502, 503].includes(error.statusCode) &&
    typeof error.message === "string"
  ) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  return next(error);
}

async function getStatus(req, res, next) {
  try {
    const data = await service.getRecoveryStatus();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleFailure(error, res, next);
  }
}

async function createBranch(req, res, next) {
  try {
    const branch = await service.createRecoveryBranch({
      pointInTime: req.body && req.body.pointInTime,
      confirmed: req.body && req.body.confirmed,
      superAdmin: req.superAdmin,
      ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
      userAgent: req.get("user-agent") || null,
    });
    return res.status(201).json({
      success: true,
      message: "Isolated Neon recovery branch created.",
      data: { branch },
    });
  } catch (error) {
    return handleFailure(error, res, next);
  }
}

module.exports = { createBranch, getStatus };
