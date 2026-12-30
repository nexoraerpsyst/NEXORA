const jwt = require("jsonwebtoken");
const pool = require("../config/database");

async function authenticateSuperAdmin(req, res, next) {
  const authorization = req.get("authorization");
  const token =
    authorization && authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Super Admin authentication required",
    });
  }

  const accessSecret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!accessSecret) {
    return res.status(503).json({
      success: false,
      message: "Authentication service is not configured",
    });
  }

  try {
    const payload = jwt.verify(token, accessSecret);
    if (payload.principalType !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Super Admin access required",
      });
    }

    const result = await pool.query(
      "SELECT id, full_name, username, email, role, status FROM super_admins WHERE id = $1",
      [payload.sub],
    );

    if (
      result.rowCount === 0 ||
      result.rows[0].role !== "SUPER_ADMIN" ||
      result.rows[0].status !== "ACTIVE"
    ) {
      return res.status(403).json({
        success: false,
        message: "Super Admin account is unavailable",
      });
    }

    req.superAdmin = result.rows[0];
    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired access token",
      });
    }
    return next(error);
  }
}

module.exports = { authenticateSuperAdmin };
