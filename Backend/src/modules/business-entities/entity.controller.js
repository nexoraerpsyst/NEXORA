const service = require("./entity.service");
const {
  validateId,
  validateStatus,
  validateQuery,
  validatePersonInput,
  validateOrganizationInput,
  validateEmployeeCategoryInput,
  PERSON_ROLES,
  ORGANIZATION_ROLES,
} = require("./entity.validation");

function companyId(req) {
  return req.companyAdmin.company_id;
}

function invalid(res, message) {
  return res.status(400).json({ success: false, message });
}

function makeController({ list, get, create, update, setStatus, remove, validateInput, roles, label }) {
  return {
    async list(req, res, next) {
      const validationError = validateQuery(req.query, roles);
      if (validationError) return invalid(res, validationError);
      try {
        const data = await list(companyId(req), req.query);
        return res.status(200).json({ success: true, data });
      } catch (error) {
        return next(error);
      }
    },
    async get(req, res, next) {
      if (!validateId(req.params.id)) return invalid(res, `${label} ID is invalid`);
      try {
        const data = await get(companyId(req), req.params.id);
        return res.status(200).json({ success: true, data });
      } catch (error) {
        return next(error);
      }
    },
    async create(req, res, next) {
      const validationError = validateInput(req.body);
      if (validationError) return invalid(res, validationError);
      try {
        const data = await create(
          companyId(req),
          req.body,
          req.companyAdmin,
        );
        return res.status(201).json({
          success: true,
          message: `${label} created successfully`,
          data,
        });
      } catch (error) {
        return next(error);
      }
    },
    async update(req, res, next) {
      if (!validateId(req.params.id)) return invalid(res, `${label} ID is invalid`);
      const validationError = validateInput(req.body);
      if (validationError) return invalid(res, validationError);
      try {
        const data = await update(
          companyId(req),
          req.params.id,
          req.body,
          req.companyAdmin,
        );
        return res.status(200).json({
          success: true,
          message: `${label} updated successfully`,
          data,
        });
      } catch (error) {
        return next(error);
      }
    },
    async setStatus(req, res, next) {
      if (!validateId(req.params.id)) return invalid(res, `${label} ID is invalid`);
      const validationError = validateStatus(req.body);
      if (validationError) return invalid(res, validationError);
      try {
        const data = await setStatus(
          companyId(req),
          req.params.id,
          req.body.status.trim().toUpperCase(),
        );
        return res.status(200).json({
          success: true,
          message: `${label} status updated`,
          data,
        });
      } catch (error) {
        return next(error);
      }
    },
    async remove(req, res, next) {
      if (!validateId(req.params.id)) return invalid(res, `${label} ID is invalid`);
      try {
        await remove(companyId(req), req.params.id);
        return res.status(200).json({
          success: true,
          message: `${label} deleted successfully`,
        });
      } catch (error) {
        return next(error);
      }
    },
  };
}

const person = makeController({
  list: service.listPersons,
  get: service.getPerson,
  create: service.createPerson,
  update: service.updatePerson,
  setStatus: service.setPersonStatus,
  remove: service.deletePerson,
  validateInput: validatePersonInput,
  roles: PERSON_ROLES,
  label: "Person",
});

const organization = makeController({
  list: service.listOrganizations,
  get: service.getOrganization,
  create: service.createOrganization,
  update: service.updateOrganization,
  setStatus: service.setOrganizationStatus,
  remove: service.deleteOrganization,
  validateInput: validateOrganizationInput,
  roles: ORGANIZATION_ROLES,
  label: "Organization",
});
organization.nextCode = async (req, res, next) => {
  const roleType = String(req.query.roleType || "").trim().toUpperCase();
  if (!ORGANIZATION_ROLES.includes(roleType)) {
    return invalid(res, "A valid organization business role is required");
  }
  try {
    const data = await service.getNextOrganizationCode(companyId(req), roleType);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

const employeeCategory = makeController({
  list: async (id, options) => ({
    categories: await service.listEmployeeCategories(id, options),
  }),
  get: service.getEmployeeCategory,
  create: service.createEmployeeCategory,
  update: service.updateEmployeeCategory,
  setStatus: service.setEmployeeCategoryStatus,
  remove: service.deleteEmployeeCategory,
  validateInput: validateEmployeeCategoryInput,
  roles: [],
  label: "Employee category",
});

module.exports = { person, organization, employeeCategory };
