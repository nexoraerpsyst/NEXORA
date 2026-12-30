const service = require("./category.service");
const {
  validateCategoryInput,
  validateCategoryId,
} = require("./category.validation");

function companyId(req) {
  return req.companyAdmin.company_id;
}

function requestAudit(req) {
  return {
    userId: req.companyAdmin.id,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
  };
}

async function list(req, res, next) {
  try {
    const data = await service.listCategories(companyId(req), requestAudit(req));
    return res.status(200).json({ success: true, data: { categories: data } });
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  if (!validateCategoryId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Category ID is invalid" });
  }
  try {
    const data = await service.getCategory(
      companyId(req),
      req.params.id,
      requestAudit(req),
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  const validationError = validateCategoryInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.createCategory(
      companyId(req),
      req.body,
      requestAudit(req),
    );
    return res.status(201).json({ success: true, message: "Category created successfully", data });
  } catch (error) {
    return next(error);
  }
}

async function update(req, res, next) {
  if (!validateCategoryId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Category ID is invalid" });
  }
  const validationError = validateCategoryInput(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  try {
    const data = await service.updateCategory(
      companyId(req),
      req.params.id,
      req.body,
      requestAudit(req),
    );
    return res.status(200).json({ success: true, message: "Category updated successfully", data });
  } catch (error) {
    return next(error);
  }
}

async function setStatus(req, res, next) {
  if (!validateCategoryId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Category ID is invalid" });
  }
  if (
    !req.body ||
    typeof req.body.status !== "string" ||
    !["ACTIVE", "INACTIVE"].includes(req.body.status.trim().toUpperCase())
  ) {
    return res.status(400).json({ success: false, message: "Status must be ACTIVE or INACTIVE" });
  }
  try {
    const data = await service.setCategoryStatus(
      companyId(req),
      req.params.id,
      req.body.status.trim().toUpperCase(),
      requestAudit(req),
    );
    return res.status(200).json({ success: true, message: "Category status updated", data });
  } catch (error) {
    return next(error);
  }
}

async function remove(req, res, next) {
  if (!validateCategoryId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Category ID is invalid" });
  }
  try {
    await service.deleteCategory(
      companyId(req),
      req.params.id,
      requestAudit(req),
    );
    return res.status(200).json({ success: true, message: "Category deleted successfully" });
  } catch (error) {
    return next(error);
  }
}

module.exports = { list, getById, create, update, setStatus, remove };
