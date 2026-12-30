function notFound(req, res) {
  return res.status(404).json({
    success: false,
    message: "Route not found",
  });
}

function safeErrorMessage(error) {
  return String(error.message || "Unknown error")
    .replace(
      /(\b(?:password|passphrase|token|secret|authorization|api[_ -]?key)\b\s*[:=]\s*)[^\s,;]+/gi,
      "$1[redacted]",
    )
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email redacted]")
    .replace(/\b((?:postgres|postgresql):\/\/)[^@\s]+@/gi, "$1[redacted]@")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 300);
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const statusCode =
    Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode <= 599
      ? error.statusCode
      : 500;

  if (statusCode >= 500) {
    const path = req.path || String(req.originalUrl || "").split("?")[0];
    console.error("Unhandled API error", {
      method: typeof req.method === "string" ? req.method : "UNKNOWN",
      path: String(path).slice(0, 200),
      code: /^[0-9A-Z]{5}$/.test(error.code || "") ? error.code : null,
      message: safeErrorMessage(error),
    });
  }

  const message =
    statusCode === 503 && error.code === "CLOUDINARY_NOT_CONFIGURED"
      ? error.message
      : statusCode >= 500
        ? "Internal server error"
        : error.message;

  return res.status(statusCode).json({
    success: false,
    message,
  });
}

module.exports = { notFound, errorHandler };
