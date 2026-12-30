const service = require("./voucher.service");
const {
  VOUCHER_TYPES,
  validateVoucherId,
  validateVoucherListQuery,
  validateVoucherInput,
  validatePaymentInput,
  validateStockBalanceQuery,
} = require("./voucher.validation");

function identity(req) {
  return String(req.companyAdmin.company_id);
}

function actor(req) {
  return {
    userId: String(req.companyAdmin.id),
    username: req.companyAdmin.username,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
    userAgent: req.get("user-agent") || null,
  };
}

function invalid(res, message) {
  return res.status(400).json({ success: false, message });
}

async function list(req, res, next) {
  const error = validateVoucherListQuery(req.query);
  if (error) return invalid(res, error);
  try {
    const data = await service.listVouchers(
      identity(req),
      req.query,
      req.allowedVoucherTypes || VOUCHER_TYPES,
    );
    return res.status(200).json({ success: true, data });
  } catch (failure) {
    return next(failure);
  }
}

async function get(req, res, next) {
  if (!validateVoucherId(req.params.id)) return invalid(res, "Voucher ID is invalid");
  try {
    const data = await service.getVoucher(identity(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (failure) {
    return next(failure);
  }
}

async function create(req, res, next) {
  const error = validateVoucherInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.saveVoucher(identity(req), req.body, null, actor(req));
    return res.status(201).json({ success: true, message: "Voucher created", data });
  } catch (failure) {
    return next(failure);
  }
}

async function update(req, res, next) {
  if (!validateVoucherId(req.params.id)) return invalid(res, "Voucher ID is invalid");
  const error = validateVoucherInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.saveVoucher(
      identity(req),
      req.body,
      req.params.id,
      actor(req),
    );
    return res.status(200).json({ success: true, message: "Draft voucher updated", data });
  } catch (failure) {
    return next(failure);
  }
}

async function remove(req, res, next) {
  if (!validateVoucherId(req.params.id)) return invalid(res, "Voucher ID is invalid");
  try {
    const data = await service.deleteDraftVoucher(
      identity(req),
      req.params.id,
      actor(req),
    );
    return res.status(200).json({ success: true, message: "Draft voucher deleted", data });
  } catch (failure) {
    return next(failure);
  }
}

async function approve(req, res, next) {
  if (!validateVoucherId(req.params.id)) return invalid(res, "Voucher ID is invalid");
  if (req.body && Object.keys(req.body).length) return invalid(res, "Approval does not accept a request body");
  try {
    const data = await service.approveVoucher(
      identity(req),
      req.params.id,
      actor(req),
    );
    return res.status(200).json({ success: true, message: "Voucher approved", data });
  } catch (failure) {
    return next(failure);
  }
}

async function post(req, res, next) {
  if (!validateVoucherId(req.params.id)) return invalid(res, "Voucher ID is invalid");
  if (req.body && Object.keys(req.body).length) return invalid(res, "Posting does not accept a request body");
  try {
    const data = await service.postVoucher(
      identity(req),
      req.params.id,
      actor(req),
    );
    return res.status(200).json({ success: true, message: "Voucher posted", data });
  } catch (failure) {
    return next(failure);
  }
}

async function recordPayment(req, res, next) {
  if (!validateVoucherId(req.params.id)) return invalid(res, "Voucher ID is invalid");
  const error = validatePaymentInput(req.body);
  if (error) return invalid(res, error);
  try {
    const data = await service.recordVoucherPayment(
      identity(req),
      req.params.id,
      req.body,
      actor(req),
    );
    return res.status(201).json({ success: true, message: "Payment recorded", data });
  } catch (failure) {
    return next(failure);
  }
}

async function stockBalances(req, res, next) {
  const error = validateStockBalanceQuery(req.query);
  if (error) return invalid(res, error);
  try {
    const data = await service.getStockBalances(identity(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (failure) {
    return next(failure);
  }
}

module.exports = {
  list,
  get,
  create,
  update,
  remove,
  approve,
  post,
  recordPayment,
  stockBalances,
};
