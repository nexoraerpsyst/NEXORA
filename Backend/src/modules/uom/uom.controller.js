const service = require("./uom.service");
const {
  validateUomInput,
  validateUomId,
  validateUomQuery,
  validateConversionInput,
} = require("./uom.validation");

function companyId(req) {
  return req.companyAdmin.company_id;
}

async function list(req, res, next) {
  const validationError = validateUomQuery(req.query);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.listUoms(companyId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  if (!validateUomId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Unit of measurement ID is invalid",
    });
  }
  try {
    const data = await service.getUom(companyId(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  const validationError = validateUomInput(req.body, { creating: true });
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.createUom(companyId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Unit of measurement created successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function update(req, res, next) {
  if (!validateUomId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Unit of measurement ID is invalid",
    });
  }
  const validationError = validateUomInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.updateUom(
      companyId(req),
      req.params.id,
      req.body,
    );
    return res.status(200).json({
      success: true,
      message: "Unit of measurement updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function setStatus(req, res, next) {
  if (!validateUomId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Unit of measurement ID is invalid",
    });
  }
  if (
    !req.body ||
    Object.keys(req.body).some((key) => key !== "status") ||
    typeof req.body.status !== "string" ||
    !["ACTIVE", "INACTIVE"].includes(req.body.status.trim().toUpperCase())
  ) {
    return res.status(400).json({
      success: false,
      message: "Status must be ACTIVE or INACTIVE",
    });
  }
  try {
    const data = await service.setUomStatus(
      companyId(req),
      req.params.id,
      req.body.status.trim().toUpperCase(),
    );
    return res.status(200).json({
      success: true,
      message: "Unit status updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function remove(req, res, next) {
  if (!validateUomId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Unit of measurement ID is invalid",
    });
  }
  try {
    await service.deleteUom(companyId(req), req.params.id);
    return res.status(200).json({
      success: true,
      message: "Unit of measurement deleted successfully",
    });
  } catch (error) {
    return next(error);
  }
}

async function convert(req, res, next) {
  const validationError = validateConversionInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.convertUom(companyId(req), req.body);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

module.exports = { list, getById, create, update, setStatus, remove, convert };
