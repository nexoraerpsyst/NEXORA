const service = require("./tradeElement.service");
const {
  ELEMENT_TYPES,
  STATUSES,
  validateTradeElementId,
  validateListQuery,
  validateTradeElementCategoryInput,
  validateTradeElementCategoryUpdateInput,
  validateTradeElementCategoryStatusInput,
  validateTradeElementInput,
  validateOpeningBalanceInput,
} = require("./tradeElement.validation");

function invalid(res, message) {
  return res.status(400).json({ success: false, message });
}

function identity(req) {
  return {
    companyId: req.companyAdmin.company_id,
    userId: req.companyAdmin.id,
  };
}

async function list(req, res, next) {
  const validationError = validateListQuery(req.query);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId } = identity(req);
    const data = await service.listTradeElements(companyId, req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function get(req, res, next) {
  if (!validateTradeElementId(req.params.id)) return invalid(res, "Trade element ID is invalid");
  try {
    const { companyId } = identity(req);
    const data = await service.getTradeElement(companyId, req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  const validationError = validateTradeElementInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId, userId } = identity(req);
    const data = await service.createTradeElement(companyId, userId, req.body);
    return res.status(201).json({
      success: true,
      message: "Trade element created successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function update(req, res, next) {
  if (!validateTradeElementId(req.params.id)) return invalid(res, "Trade element ID is invalid");
  const validationError = validateTradeElementInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId, userId } = identity(req);
    const data = await service.updateTradeElement(
      companyId,
      userId,
      req.params.id,
      req.body,
    );
    return res.status(200).json({
      success: true,
      message: "Trade element updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function setStatus(req, res, next) {
  if (!validateTradeElementId(req.params.id)) return invalid(res, "Trade element ID is invalid");
  if (!req.body || Object.keys(req.body).some((key) => key !== "status") ||
      typeof req.body.status !== "string" ||
      !STATUSES.includes(req.body.status.trim().toUpperCase())) {
    return invalid(res, "Status must be ACTIVE or INACTIVE");
  }
  try {
    const { companyId, userId } = identity(req);
    const data = await service.setTradeElementStatus(
      companyId,
      userId,
      req.params.id,
      req.body.status.trim().toUpperCase(),
    );
    return res.status(200).json({
      success: true,
      message: "Trade element status updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function options(req, res, next) {
  const elementType = String(req.query.element_type || "").toLowerCase();
  if (!ELEMENT_TYPES.includes(elementType)) {
    return invalid(res, "element_type must be item, product, or service");
  }
  try {
    const { companyId } = identity(req);
    const data = await service.listCategoriesAndTaxes(companyId, elementType);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function listCategories(req, res, next) {
  const elementType = String(req.query.element_type || "").toLowerCase();
  if (!ELEMENT_TYPES.includes(elementType)) {
    return invalid(res, "element_type must be item, product, or service");
  }
  try {
    const { companyId } = identity(req);
    const data = await service.listTradeElementCategories(companyId, elementType);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function createCategory(req, res, next) {
  const validationError = validateTradeElementCategoryInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId } = identity(req);
    const data = await service.createTradeElementCategory(companyId, req.body);
    return res.status(201).json({
      success: true,
      message: "Trade element category created successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateCategory(req, res, next) {
  if (!validateTradeElementId(req.params.categoryId)) {
    return invalid(res, "Trade element category ID is invalid");
  }
  const validationError = validateTradeElementCategoryUpdateInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId } = identity(req);
    const data = await service.updateTradeElementCategory(
      companyId,
      req.params.categoryId,
      req.body,
    );
    return res.status(200).json({
      success: true,
      message: "Trade element category updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function setCategoryStatus(req, res, next) {
  if (!validateTradeElementId(req.params.categoryId)) {
    return invalid(res, "Trade element category ID is invalid");
  }
  const validationError = validateTradeElementCategoryStatusInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId } = identity(req);
    const data = await service.setTradeElementCategoryStatus(
      companyId,
      req.params.categoryId,
      req.body.status.trim().toUpperCase(),
    );
    return res.status(200).json({
      success: true,
      message: "Trade element category status updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function deleteCategory(req, res, next) {
  if (!validateTradeElementId(req.params.categoryId)) {
    return invalid(res, "Trade element category ID is invalid");
  }
  try {
    const { companyId } = identity(req);
    const data = await service.deleteTradeElementCategory(
      companyId,
      req.params.categoryId,
    );
    return res.status(200).json({
      success: true,
      message: "Trade element category deleted successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function listOpeningBalances(req, res, next) {
  const elementType = String(req.query.element_type || "").toLowerCase();
  if (!["item", "product"].includes(elementType)) {
    return invalid(res, "element_type must be item or product");
  }
  try {
    const { companyId } = identity(req);
    const data = await service.listOpeningBalances(companyId, elementType);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function saveOpeningBalance(req, res, next) {
  const validationError = validateOpeningBalanceInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId, userId } = identity(req);
    const data = await service.saveOpeningBalance(companyId, userId, req.body);
    return res.status(201).json({
      success: true,
      message: "Opening balance saved successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateOpeningBalance(req, res, next) {
  if (!validateTradeElementId(req.params.balanceId)) return invalid(res, "Opening balance ID is invalid");
  const validationError = validateOpeningBalanceInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const { companyId, userId } = identity(req);
    const data = await service.saveOpeningBalance(
      companyId,
      userId,
      req.body,
      req.params.balanceId,
    );
    return res.status(200).json({
      success: true,
      message: "Opening balance updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function removeOpeningBalance(req, res, next) {
  if (!validateTradeElementId(req.params.balanceId)) return invalid(res, "Opening balance ID is invalid");
  try {
    const { companyId } = identity(req);
    const data = await service.deleteOpeningBalance(companyId, req.params.balanceId);
    return res.status(200).json({
      success: true,
      message: "Opening balance deleted successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list,
  get,
  create,
  update,
  setStatus,
  options,
  listCategories,
  createCategory,
  updateCategory,
  setCategoryStatus,
  deleteCategory,
  listOpeningBalances,
  saveOpeningBalance,
  updateOpeningBalance,
  removeOpeningBalance,
};
