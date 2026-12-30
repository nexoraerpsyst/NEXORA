const service = require("./payment.service");
const {
  validatePaymentMethodInput,
  validatePaymentAccountInput,
  validatePaymentInput,
  validatePaymentId,
  validatePaymentListQuery,
} = require("./payment.validation");

function companyId(req) {
  return String(req.companyAdmin.company_id);
}

function actor(req) {
  return {
    userId: String(req.companyAdmin.id),
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
    userAgent: req.get("user-agent") || null,
  };
}

function invalid(res, message) {
  return res.status(400).json({ success: false, message });
}

function includeInactive(req) {
  return req.query.include_inactive !== "false";
}

async function listMethods(req, res, next) {
  try {
    const data = await service.listPaymentMethods(companyId(req), includeInactive(req));
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function createMethod(req, res, next) {
  const error = validatePaymentMethodInput(req.body);
  if (error) return invalid(res, error);
  try {
    const id = await service.createPaymentMethod(companyId(req), req.body, actor(req));
    return res.status(201).json({
      success: true,
      message: "Company payment method created",
      data: { id },
    });
  } catch (failure) {
    return next(failure);
  }
}

async function updateMethod(req, res, next) {
  if (!validatePaymentId(req.params.id)) return invalid(res, "Payment method ID is invalid");
  const error = validatePaymentMethodInput(req.body, true);
  if (error) return invalid(res, error);
  try {
    const id = await service.updatePaymentMethod(
      companyId(req),
      req.params.id,
      req.body,
      actor(req),
    );
    return res.status(200).json({
      success: true,
      message: "Company payment method updated",
      data: { id },
    });
  } catch (failure) {
    return next(failure);
  }
}

async function listAccounts(req, res, next) {
  try {
    const data = await service.listPaymentAccounts(companyId(req), includeInactive(req));
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function createAccount(req, res, next) {
  const error = validatePaymentAccountInput(req.body);
  if (error) return invalid(res, error);
  try {
    const id = await service.createPaymentAccount(companyId(req), req.body, actor(req));
    return res.status(201).json({
      success: true,
      message: "Payment account created",
      data: { id },
    });
  } catch (failure) {
    return next(failure);
  }
}

async function updateAccount(req, res, next) {
  if (!validatePaymentId(req.params.id)) return invalid(res, "Payment account ID is invalid");
  const error = validatePaymentAccountInput(req.body, true);
  if (error) return invalid(res, error);
  try {
    const id = await service.updatePaymentAccount(
      companyId(req),
      req.params.id,
      req.body,
      actor(req),
    );
    return res.status(200).json({
      success: true,
      message: "Payment account updated",
      data: { id },
    });
  } catch (failure) {
    return next(failure);
  }
}

async function listPayments(req, res, next) {
  const error = validatePaymentListQuery(req.query);
  if (error) return invalid(res, error);
  try {
    const data = await service.listPayments(companyId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (failure) {
    return next(failure);
  }
}

async function eligibleVouchers(req, res, next) {
  const direction = String(req.query.direction || "").toUpperCase();
  if (!["INCOMING", "OUTGOING"].includes(direction)) {
    return invalid(res, "direction must be INCOMING or OUTGOING");
  }
  try {
    const data = await service.listEligibleVouchers(companyId(req), direction);
    return res.status(200).json({ success: true, data });
  } catch (failure) {
    return next(failure);
  }
}

async function createPayment(req, res, next) {
  const error = validatePaymentInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.createPayment(companyId(req), req.body, actor(req));
    return res.status(201).json({ success: true, message: "Payment created", data });
  } catch (failure) {
    return next(failure);
  }
}

async function approvePayment(req, res, next) {
  if (!validatePaymentId(req.params.id)) return invalid(res, "Payment ID is invalid");
  if (req.body && Object.keys(req.body).length) {
    return invalid(res, "Approval does not accept a request body");
  }
  try {
    const data = await service.updatePaymentStatus(
      companyId(req),
      req.params.id,
      "approve",
      actor(req),
    );
    return res.status(200).json({ success: true, message: "Payment approved", data });
  } catch (failure) {
    return next(failure);
  }
}

async function postPayment(req, res, next) {
  if (!validatePaymentId(req.params.id)) return invalid(res, "Payment ID is invalid");
  if (req.body && Object.keys(req.body).length) {
    return invalid(res, "Posting does not accept a request body");
  }
  try {
    const data = await service.updatePaymentStatus(
      companyId(req),
      req.params.id,
      "post",
      actor(req),
    );
    return res.status(200).json({ success: true, message: "Payment posted", data });
  } catch (failure) {
    return next(failure);
  }
}

async function reversePayment(req, res, next) {
  if (!validatePaymentId(req.params.id)) return invalid(res, "Payment ID is invalid");
  if (!req.body || typeof req.body.reason !== "string" ||
      !req.body.reason.trim() || req.body.reason.trim().length > 1000 ||
      Object.keys(req.body).some((key) => key !== "reason")) {
    return invalid(res, "A reversal reason of 1-1000 characters is required");
  }
  try {
    const data = await service.updatePaymentStatus(
      companyId(req),
      req.params.id,
      "reverse",
      actor(req),
      req.body.reason.trim(),
    );
    return res.status(200).json({ success: true, message: "Payment reversed", data });
  } catch (failure) {
    return next(failure);
  }
}

async function dashboard(req, res, next) {
  try {
    const data = await service.paymentDashboard(companyId(req));
    return res.status(200).json({ success: true, data });
  } catch (failure) {
    return next(failure);
  }
}

module.exports = {
  listMethods,
  createMethod,
  updateMethod,
  listAccounts,
  createAccount,
  updateAccount,
  listPayments,
  eligibleVouchers,
  createPayment,
  approvePayment,
  postPayment,
  reversePayment,
  dashboard,
};
