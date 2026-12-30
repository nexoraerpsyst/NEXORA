const service = require("./department.service");
const {
  validateDepartmentDefaultRoles,
  validateDepartmentId,
  validateDepartmentInput,
  validateDepartmentQuery,
  validateDepartmentStatus,
  validateEmployeeDepartmentInput,
} = require("./department.validation");

function companyId(req) {
  return req.companyAdmin.company_id;
}

function auditContext(req) {
  return {
    userId: req.companyAdmin.id,
    ipAddress: req.ip && req.ip !== "::1" ? req.ip : null,
  };
}

function invalid(res, message) {
  return res.status(400).json({ success: false, message });
}

async function list(req, res, next) {
  const validationError = validateDepartmentQuery(req.query);
  if (validationError) return invalid(res, validationError);
  try {
    const data = await service.listDepartments(companyId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  try {
    const data = await service.getDepartment(companyId(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  const validationError = validateDepartmentInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const data = await service.createDepartment(
      companyId(req),
      req.body,
      auditContext(req),
    );
    return res.status(201).json({
      success: true,
      message: "Department created successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function addStandard(req, res, next) {
  try {
    const data = await service.addStandardDepartments(
      companyId(req),
      auditContext(req),
    );
    return res.status(200).json({
      success: true,
      message: data.addedCount
        ? "Standard departments added successfully"
        : "Standard departments already exist",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function update(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  const validationError = validateDepartmentInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const data = await service.updateDepartment(
      companyId(req),
      req.params.id,
      req.body,
      auditContext(req),
    );
    return res.status(200).json({
      success: true,
      message: "Department updated successfully",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function setStatus(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  const validationError = validateDepartmentStatus(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const data = await service.setDepartmentStatus(
      companyId(req),
      req.params.id,
      req.body.status.trim().toUpperCase(),
      auditContext(req),
    );
    return res.status(200).json({
      success: true,
      message: "Department status updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function remove(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  try {
    await service.deleteDepartment(
      companyId(req),
      req.params.id,
      auditContext(req),
    );
    return res.status(200).json({
      success: true,
      message: "Department deleted successfully",
    });
  } catch (error) {
    return next(error);
  }
}

async function employees(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  try {
    const data = await service.getDepartmentEmployees(
      companyId(req),
      req.params.id,
    );
    return res.status(200).json({ success: true, data: { employees: data } });
  } catch (error) {
    return next(error);
  }
}

async function availableEmployees(req, res, next) {
  try {
    const data = await service.getAvailableEmployees(companyId(req));
    return res.status(200).json({ success: true, data: { employees: data } });
  } catch (error) {
    return next(error);
  }
}

async function defaultRoles(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  try {
    const data = await service.getDepartmentDefaultRoles(
      companyId(req),
      req.params.id,
    );
    return res.status(200).json({ success: true, data: { roles: data } });
  } catch (error) {
    return next(error);
  }
}

async function updateDefaultRoles(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Department ID is invalid");
  }
  const validationError = validateDepartmentDefaultRoles(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const data = await service.updateDepartmentDefaultRoles(
      companyId(req),
      req.params.id,
      req.body.roleIds,
      auditContext(req),
    );
    return res.status(200).json({
      success: true,
      message: "Department default roles updated",
      data: { roles: data },
    });
  } catch (error) {
    return next(error);
  }
}

async function assignEmployee(req, res, next) {
  if (!validateDepartmentId(req.params.id)) {
    return invalid(res, "Employee ID is invalid");
  }
  const validationError = validateEmployeeDepartmentInput(req.body);
  if (validationError) return invalid(res, validationError);
  try {
    const data = await service.assignEmployeeToDepartment(
      companyId(req),
      req.params.id,
      req.body.departmentId === "" ? null : req.body.departmentId,
      auditContext(req),
    );
    return res.status(200).json({
      success: true,
      message: "Employee department updated",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list,
  getById,
  create,
  addStandard,
  update,
  setStatus,
  remove,
  employees,
  availableEmployees,
  defaultRoles,
  updateDefaultRoles,
  assignEmployee,
};
