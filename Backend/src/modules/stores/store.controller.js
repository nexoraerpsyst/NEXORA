const service = require("./store.service");
const {
  validateStoreInput,
  validateStoreId,
  validateStoreQuery,
} = require("./store.validation");

async function dropdowns(req, res, next) {
  try {
    const data = await service.listDropdowns(req.companyAdmin.company_id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function list(req, res, next) {
  const validationError = validateStoreQuery(req.query);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.listStores(req.companyAdmin.company_id, req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  if (!validateStoreId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Store ID is invalid" });
  }
  try {
    const data = await service.getStore(
      req.companyAdmin.company_id,
      req.params.id,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  const validationError = validateStoreInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.createStore(
      req.companyAdmin.company_id,
      req.body,
    );
    return res.status(201).json({
      success: true,
      message: "Store registered successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function update(req, res, next) {
  if (!validateStoreId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Store ID is invalid" });
  }
  const validationError = validateStoreInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.updateStore(
      req.companyAdmin.company_id,
      req.params.id,
      req.body,
    );
    return res.status(200).json({
      success: true,
      message: "Store updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function setStatus(req, res, next) {
  if (!validateStoreId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Store ID is invalid" });
  }
  if (
    !req.body ||
    typeof req.body.status !== "string" ||
    !["ACTIVE", "INACTIVE"].includes(req.body.status.trim().toUpperCase())
  ) {
    return res.status(400).json({
      success: false,
      message: "Status must be ACTIVE or INACTIVE",
    });
  }
  try {
    const data = await service.setStoreStatus(
      req.companyAdmin.company_id,
      req.params.id,
      req.body.status.trim().toUpperCase(),
    );
    return res.status(200).json({
      success: true,
      message: "Store status updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function remove(req, res, next) {
  if (!validateStoreId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Store ID is invalid" });
  }
  try {
    await service.deleteStore(req.companyAdmin.company_id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Store deleted successfully",
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { dropdowns, list, getById, create, update, setStatus, remove };
