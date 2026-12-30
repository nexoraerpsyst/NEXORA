const bcrypt = require("bcrypt");
const pool = require("../../config/database");
const { assertPasswordPolicy } = require("../system-settings/settings.service");
const {
  assertAssignableCompanyRoles,
  getAssignableCompanyRoles,
} = require("../access-control/accessControl.service");

const PERSON_COLUMNS = `
  person.id, person.company_id, person.person_code, person.person_name,
  person.first_name, person.middle_name, person.last_name, person.gender,
  person.date_of_birth, person.phone, person.alternative_phone, person.email,
  person.tin_number, person.country, person.region, person.city,
  person.sub_city, person.woreda, person.address, person.photo_url,
  person.status, person.notes, person.created_at, person.updated_at,
  employee.employee_category_id, category.category_name AS employee_category_name,
  entity_category.id AS business_entity_category_id,
  entity_category.category_name AS business_entity_category_name,
  employee.hire_date, employee.department_id,
  employee.id AS employee_details_id,
  department.department_name AS department_name,
  employee.department, employee.job_title,
  employee.basic_salary, employee.employment_status, employee.notes AS employee_notes,
  COALESCE((
    SELECT JSON_AGG(
      JSON_BUILD_OBJECT(
        'roleType', role.role_type,
        'roleCode', role.role_code,
        'status', role.status
      ) ORDER BY role.role_type
    )
    FROM person_business_roles role
    WHERE role.company_id = person.company_id AND role.person_id = person.id
  ), '[]'::JSON) AS business_roles
`;

const ORGANIZATION_COLUMNS = `
  organization.id, organization.company_id, organization.organization_code,
  organization.organization_name, organization.trade_name,
  organization.organization_type, organization.tin_number,
  organization.registration_number, organization.contact_person,
  organization.phone, organization.alternative_phone, organization.email,
  organization.website, organization.country, organization.region,
  organization.city, organization.sub_city, organization.woreda,
  organization.address, organization.logo_url, organization.notes,
  organization.status, organization.created_at, organization.updated_at,
  entity_category.id AS business_entity_category_id,
  entity_category.category_name AS business_entity_category_name,
  COALESCE((
    SELECT JSON_AGG(
      JSON_BUILD_OBJECT(
        'roleType', role.role_type,
        'roleCode', role.role_code,
        'status', role.status
      ) ORDER BY role.role_type
    )
    FROM organization_business_roles role
    WHERE role.company_id = organization.company_id
      AND role.organization_id = organization.id
  ), '[]'::JSON) AS business_roles
`;

function mapPerson(row) {
  const businessRoles = row.business_roles || [];
  return {
    id: String(row.id),
    personCode: row.person_code || "",
    firstName: row.first_name || row.person_name || "",
    middleName: row.middle_name || "",
    lastName: row.last_name || "",
    fullName: row.person_name,
    gender: row.gender || "",
    dateOfBirth: row.date_of_birth || "",
    phone: row.phone || "",
    alternativePhone: row.alternative_phone || "",
    email: row.email || "",
    tinNumber: row.tin_number || "",
    country: row.country || "",
    region: row.region || "",
    city: row.city || "",
    subCity: row.sub_city || "",
    woreda: row.woreda || "",
    address: row.address || "",
    photoUrl: row.photo_url || "",
    businessRoles,
    businessEntityCategoryId: row.business_entity_category_id
      ? String(row.business_entity_category_id)
      : "",
    businessEntityCategoryName: row.business_entity_category_name || "",
    status: row.status,
    notes: row.notes || "",
    employee: row.employee_category_id
      ? {
          employeeDetailsId: row.employee_details_id == null
            ? ""
            : String(row.employee_details_id),
          employeeCode:
            businessRoles.find(role => role.roleType === "EMPLOYEE")?.roleCode || "",
          employeeCategoryId: String(row.employee_category_id),
          employeeCategoryName: row.employee_category_name || "",
          hireDate: row.hire_date || "",
          departmentId: row.department_id == null ? "" : String(row.department_id),
          department: row.department_name || row.department || "",
          jobTitle: row.job_title || "",
          basicSalary: row.basic_salary == null ? "" : String(row.basic_salary),
          employmentStatus: row.employment_status || "ACTIVE",
          notes: row.employee_notes || "",
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOrganization(row) {
  return {
    id: String(row.id),
    organizationCode: row.organization_code,
    organizationName: row.organization_name,
    tradeName: row.trade_name || "",
    organizationType: row.organization_type || "",
    tinNumber: row.tin_number || "",
    registrationNumber: row.registration_number || "",
    contactPerson: row.contact_person || "",
    phone: row.phone || "",
    alternativePhone: row.alternative_phone || "",
    email: row.email || "",
    website: row.website || "",
    country: row.country || "",
    region: row.region || "",
    city: row.city || "",
    subCity: row.sub_city || "",
    woreda: row.woreda || "",
    address: row.address || "",
    logoUrl: row.logo_url || "",
    businessRoles: row.business_roles || [],
    businessEntityCategoryId: row.business_entity_category_id
      ? String(row.business_entity_category_id)
      : "",
    businessEntityCategoryName: row.business_entity_category_name || "",
    status: row.status,
    notes: row.notes || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEmployeeCategory(row) {
  return {
    id: String(row.id),
    categoryCode: row.category_code,
    categoryName: row.category_name,
    description: row.description || "",
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getCompanyCode(client, companyId) {
  const result = await client.query(
    "SELECT company_code FROM companies WHERE id = $1",
    [companyId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Company not found"), { statusCode: 404 });
  }
  return result.rows[0].company_code;
}

function roleCodePrefix(roleType) {
  const prefixes = {
    EMPLOYEE: "EMP",
    CUSTOMER: "CUS",
    SUPPLIER: "SUP",
  };
  const prefix = prefixes[roleType];
  if (!prefix) {
    throw Object.assign(new Error("Business role is invalid"), { statusCode: 400 });
  }
  return prefix;
}

async function highestExistingRoleNumber(client, companyId, entityType, roleType) {
  const prefix = roleCodePrefix(roleType);
  const pattern = `^${prefix}-[A-Z0-9]+-([0-9]+)$`;
  const roleTable = entityType === "PERSON"
    ? "person_business_roles"
    : "organization_business_roles";
  const entityTable = entityType === "PERSON" ? "persons" : "organizations";
  const entityCodeColumn = entityType === "PERSON" ? "person_code" : "organization_code";
  const result = await client.query(
    `
      SELECT COALESCE(MAX(code_number), 0)::TEXT AS highest_number
      FROM (
        SELECT (regexp_match(role_code, $3))[1]::BIGINT AS code_number
        FROM ${roleTable}
        WHERE company_id = $1 AND role_type = $2 AND role_code ~ $3
        UNION ALL
        SELECT (regexp_match(${entityCodeColumn}, $3))[1]::BIGINT AS code_number
        FROM ${entityTable}
        WHERE company_id = $1 AND ${entityCodeColumn} ~ $3
      ) existing_codes
    `,
    [companyId, roleType, pattern],
  );
  return BigInt(result.rows[0]?.highest_number || "0");
}

async function nextRoleCode(client, companyId, companyCode, entityType, roleType) {
  const highestNumber = await highestExistingRoleNumber(
    client,
    companyId,
    entityType,
    roleType,
  );
  await client.query(
    `
      INSERT INTO business_entity_code_sequences (
        company_id, entity_type, role_type, last_number
      )
      VALUES ($1, $2, $3, 0)
      ON CONFLICT (company_id, entity_type, role_type) DO NOTHING
    `,
    [companyId, entityType, roleType],
  );
  const sequence = await client.query(
    `
      UPDATE business_entity_code_sequences
      SET last_number = GREATEST(last_number, $4::BIGINT) + 1,
          updated_at = NOW()
      WHERE company_id = $1 AND entity_type = $2 AND role_type = $3
      RETURNING last_number
    `,
    [companyId, entityType, roleType, highestNumber.toString()],
  );
  const prefix = roleCodePrefix(roleType);
  return `${prefix}-${companyCode}-${String(sequence.rows[0].last_number).padStart(5, "0")}`;
}

async function getNextOrganizationCode(companyId, roleType) {
  const normalizedRoleType = String(roleType || "").trim().toUpperCase();
  const prefix = roleCodePrefix(normalizedRoleType);
  if (!["CUSTOMER", "SUPPLIER"].includes(normalizedRoleType)) {
    throw Object.assign(new Error("Organization business role is invalid"), {
      statusCode: 400,
    });
  }
  const companyCode = await getCompanyCode(pool, companyId);
  const highestNumber = await highestExistingRoleNumber(
    pool,
    companyId,
    "ORGANIZATION",
    normalizedRoleType,
  );
  const sequence = await pool.query(
    `
      SELECT last_number::TEXT AS last_number
      FROM business_entity_code_sequences
      WHERE company_id = $1 AND entity_type = 'ORGANIZATION' AND role_type = $2
    `,
    [companyId, normalizedRoleType],
  );
  const storedNumber = BigInt(sequence.rows[0]?.last_number || "0");
  const nextNumber = (storedNumber > highestNumber ? storedNumber : highestNumber) + 1n;
  return {
    roleType: normalizedRoleType,
    organizationCode: `${prefix}-${companyCode}-${String(nextNumber).padStart(5, "0")}`,
  };
}

async function nextEmployeeCategoryCode(client, companyId, companyCode) {
  const existing = await client.query(
    `
      SELECT COALESCE(
        MAX((regexp_match(category_code, '^EC-[A-Z0-9]+-([0-9]+)$'))[1]::BIGINT),
        0
      )::TEXT AS highest_number
      FROM employee_categories
      WHERE company_id = $1
        AND category_code ~ '^EC-[A-Z0-9]+-([0-9]+)$'
    `,
    [companyId],
  );
  await client.query(
    `
      INSERT INTO employee_category_sequences (company_id, last_number)
      VALUES ($1, 0)
      ON CONFLICT (company_id) DO NOTHING
    `,
    [companyId],
  );
  const sequence = await client.query(
    `
      UPDATE employee_category_sequences
      SET last_number = GREATEST(last_number, $2::BIGINT) + 1,
          updated_at = NOW()
      WHERE company_id = $1
      RETURNING last_number
    `,
    [companyId, existing.rows[0]?.highest_number || "0"],
  );
  return `EC-${companyCode}-${String(sequence.rows[0].last_number).padStart(5, "0")}`;
}

async function getPersonRow(companyId, personId, client = pool, lock = false) {
  const result = await client.query(
    `
      SELECT ${PERSON_COLUMNS}
      FROM persons person
      LEFT JOIN employee_details employee
        ON employee.company_id = person.company_id
       AND employee.person_id = person.id
      LEFT JOIN employee_categories category
        ON category.company_id = employee.company_id
       AND category.id = employee.employee_category_id
      LEFT JOIN departments department
        ON department.company_id = employee.company_id
       AND department.id = employee.department_id
      LEFT JOIN business_entity_category_assignments entity_assignment
        ON entity_assignment.company_id = person.company_id
       AND entity_assignment.entity_type = 'PERSON'
       AND entity_assignment.entity_id = person.id::TEXT
      LEFT JOIN business_entity_categories entity_category
        ON entity_category.company_id = entity_assignment.company_id
       AND entity_category.id = entity_assignment.category_id
      WHERE person.company_id = $1 AND person.id = $2
      ${lock ? "FOR UPDATE OF person" : ""}
    `,
    [companyId, personId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Person not found"), { statusCode: 404 });
  }
  return result.rows[0];
}

async function listPersons(companyId, options = {}) {
  const filters = ["person.company_id = $1"];
  const values = [companyId];
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    const parameter = `$${values.length}`;
    filters.push(
      `(person.person_code ILIKE ${parameter} OR person.person_name ILIKE ${parameter} OR person.email ILIKE ${parameter} OR person.phone ILIKE ${parameter})`,
    );
  }
  if (options.role) {
    values.push(String(options.role).toUpperCase());
    filters.push(
      `EXISTS (SELECT 1 FROM person_business_roles role_filter WHERE role_filter.person_id = person.id AND role_filter.company_id = person.company_id AND role_filter.role_type = $${values.length} AND role_filter.status = 'ACTIVE')`,
    );
  }
  if (options.status) {
    values.push(String(options.status).toUpperCase());
    filters.push(`person.status = $${values.length}`);
  }
  const whereClause = `WHERE ${filters.join(" AND ")}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM persons person ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `
      SELECT ${PERSON_COLUMNS}
      FROM persons person
      LEFT JOIN employee_details employee
        ON employee.company_id = person.company_id
       AND employee.person_id = person.id
      LEFT JOIN employee_categories category
        ON category.company_id = employee.company_id
       AND category.id = employee.employee_category_id
      LEFT JOIN departments department
        ON department.company_id = employee.company_id
       AND department.id = employee.department_id
      LEFT JOIN business_entity_category_assignments entity_assignment
        ON entity_assignment.company_id = person.company_id
       AND entity_assignment.entity_type = 'PERSON'
       AND entity_assignment.entity_id = person.id::TEXT
      LEFT JOIN business_entity_categories entity_category
        ON entity_category.company_id = entity_assignment.company_id
       AND entity_category.id = entity_assignment.category_id
      ${whereClause}
      ORDER BY person.created_at DESC, person.id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );
  const total = count.rows[0].total;
  return {
    persons: result.rows.map(mapPerson),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getPerson(companyId, personId) {
  return mapPerson(await getPersonRow(companyId, personId));
}

async function validateEmployeeCategory(client, companyId, employeeCategoryId, existingCategoryId = null) {
  const result = await client.query(
    `
      SELECT id, status, category_name FROM employee_categories
      WHERE company_id = $1 AND id = $2
    `,
    [companyId, employeeCategoryId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Employee category does not belong to this company"), {
      statusCode: 400,
    });
  }
  if (
    result.rows[0].status !== "ACTIVE" &&
    String(employeeCategoryId) !== String(existingCategoryId)
  ) {
    throw Object.assign(new Error("Select an active employee category"), {
      statusCode: 400,
    });
  }
  return result.rows[0].category_name;
}

async function validateDepartment(client, companyId, departmentId, existingDepartmentId = null) {
  if (!departmentId) return null;
  const result = await client.query(
    `SELECT department_name, status FROM departments
     WHERE company_id = $1 AND id = $2`,
    [companyId, departmentId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Department does not belong to this company"), {
      statusCode: 400,
    });
  }
  if (
    result.rows[0].status !== "ACTIVE" &&
    String(departmentId) !== String(existingDepartmentId)
  ) {
    throw Object.assign(new Error("Select an active department"), {
      statusCode: 400,
    });
  }
  return result.rows[0].department_name;
}

async function persistPersonRoles(client, companyId, companyCode, personId, roleTypes) {
  const current = await client.query(
    `
      SELECT role_type, role_code FROM person_business_roles
      WHERE company_id = $1 AND person_id = $2
      FOR UPDATE
    `,
    [companyId, personId],
  );
  const codes = new Map(current.rows.map(row => [row.role_type, row.role_code]));
  for (const roleType of roleTypes) {
    let roleCode = codes.get(roleType);
    if (!roleCode) {
      roleCode = await nextRoleCode(
        client,
        companyId,
        companyCode,
        "PERSON",
        roleType,
      );
    }
    await client.query(
      `
        INSERT INTO person_business_roles (
          company_id, person_id, role_type, role_code, status
        )
        VALUES ($1, $2, $3, $4, 'ACTIVE')
        ON CONFLICT (person_id, role_type) DO UPDATE
        SET role_code = EXCLUDED.role_code, status = 'ACTIVE', updated_at = NOW()
      `,
      [companyId, personId, roleType, roleCode],
    );
    codes.set(roleType, roleCode);
  }
  await client.query(
    `
      UPDATE person_business_roles
      SET status = 'INACTIVE', updated_at = NOW()
      WHERE company_id = $1 AND person_id = $2
        AND NOT (role_type = ANY($3::VARCHAR[]))
        AND status <> 'INACTIVE'
    `,
    [companyId, personId, roleTypes],
  );
  const primaryRole = roleTypes.includes("EMPLOYEE") ? "EMPLOYEE" : roleTypes[0];
  await client.query(
    "UPDATE persons SET person_code = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3",
    [codes.get(primaryRole), personId, companyId],
  );
  return codes;
}

async function persistEmployeeDetails(
  client,
  companyId,
  personId,
  info,
  existingCategoryId = null,
  existingDepartmentId = null,
) {
  const categoryName = await validateEmployeeCategory(
    client,
    companyId,
    info.employeeCategoryId,
    existingCategoryId,
  );
  const departmentId = info.departmentId || null;
  const departmentName = await validateDepartment(
    client,
    companyId,
    departmentId,
    existingDepartmentId,
  ) || info.department?.trim() || null;
  await client.query(
    `
      INSERT INTO employee_details (
        company_id, person_id, employee_category_id, hire_date, department_id,
        department, job_title, basic_salary, employment_status, notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (person_id) DO UPDATE SET
        employee_category_id = EXCLUDED.employee_category_id,
        hire_date = EXCLUDED.hire_date,
        department_id = EXCLUDED.department_id,
        department = EXCLUDED.department,
        job_title = EXCLUDED.job_title,
        basic_salary = EXCLUDED.basic_salary,
        employment_status = EXCLUDED.employment_status,
        notes = EXCLUDED.notes,
        updated_at = NOW()
    `,
    [
      companyId,
      personId,
      info.employeeCategoryId,
      info.hireDate || null,
      departmentId,
      departmentName,
      info.jobTitle?.trim() || null,
      info.basicSalary || null,
      String(info.employmentStatus || "ACTIVE").trim().toUpperCase().replace(/\s+/g, "_"),
      info.notes?.trim() || null,
    ],
  );
  return {
    categoryName,
    departmentName,
  };
}

async function persistEmployeeUserAccount(
  client,
  companyId,
  personId,
  accountInput,
  personFullName,
  departmentName,
  actor,
) {
  if (!accountInput) {
    throw Object.assign(
      new Error("User account details are required for employees in the User category"),
      { statusCode: 400 },
    );
  }

  const current = await client.query(
    `
      SELECT id, username, role, password_hash
      FROM company_admins
      WHERE company_id = $1 AND employee_id = $2
      FOR UPDATE
    `,
    [companyId, personId],
  );
  if (current.rowCount > 1) {
    throw Object.assign(
      new Error("More than one company user account is linked to this employee"),
      { statusCode: 409 },
    );
  }
  const existing = current.rows[0] || null;
  if (existing && existing.role !== "COMPANY_USER") {
    throw Object.assign(
      new Error("Company System Administrator accounts cannot be changed here"),
      { statusCode: 409 },
    );
  }

  const username = accountInput.username.trim();
  if (existing && username.toLowerCase() !== existing.username.trim().toLowerCase()) {
    throw Object.assign(
      new Error("An existing employee account username cannot be changed here"),
      { statusCode: 400 },
    );
  }
  if (existing && accountInput.initialPassword) {
    throw Object.assign(
      new Error("Existing passwords can only be changed through the secure password-update workflow"),
      { statusCode: 400 },
    );
  }
  if (!existing && !accountInput.initialPassword) {
    throw Object.assign(
      new Error("An initial password is required when creating a user account"),
      { statusCode: 400 },
    );
  }

  const assignableRoles = await assertAssignableCompanyRoles(
    client,
    companyId,
    actor?.id,
    actor?.role === "COMPANY_SYSTEM_ADMIN",
    accountInput.roleIds,
  );
  const assignableIds = assignableRoles.map((role) => String(role.id));

  let userId;
  if (existing) {
    userId = existing.id;
    await client.query(
      `
        UPDATE company_admins
        SET full_name = $1, account_status = $2, department = $3,
            updated_at = NOW()
        WHERE id = $4 AND company_id = $5 AND role = 'COMPANY_USER'
      `,
      [
        personFullName,
        String(accountInput.status || "ACTIVE").toUpperCase(),
        departmentName || null,
        userId,
        companyId,
      ],
    );
    if (String(accountInput.status || "ACTIVE").toUpperCase() === "INACTIVE") {
      await client.query(
        "UPDATE company_admin_sessions SET revoked_at = NOW() WHERE company_admin_id = $1 AND revoked_at IS NULL",
        [userId],
      );
      await client.query(
        "UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND company_id = $2 AND revoked_at IS NULL",
        [userId, companyId],
      );
    }
  } else {
    const duplicate = await client.query(
      `
        SELECT 1 FROM company_admins
        WHERE company_id = $1
          AND LOWER(BTRIM(username)) = LOWER(BTRIM($2))
        LIMIT 1
      `,
      [companyId, username],
    );
    if (duplicate.rowCount > 0) {
      throw Object.assign(
        new Error("A user account with this username already exists in this company"),
        { statusCode: 409 },
      );
    }
    await assertPasswordPolicy(companyId, accountInput.initialPassword, client);
    const passwordHash = await bcrypt.hash(accountInput.initialPassword, 12);
    const inserted = await client.query(
      `
        INSERT INTO company_admins (
          company_id, full_name, username, email, password_hash,
          role, account_status, must_change_password, department, employee_id,
          initial_password_created_at
        )
        VALUES ($1, $2, $3, NULL, $4, 'COMPANY_USER', $5, FALSE, $6, $7, NOW())
        RETURNING id
      `,
      [
        companyId,
        personFullName,
        username,
        passwordHash,
        String(accountInput.status || "ACTIVE").toUpperCase(),
        departmentName || null,
        personId,
      ],
    );
    userId = inserted.rows[0].id;
  }

  const existingAssignments = existing
    ? await client.query(
        "SELECT role_id::TEXT AS role_id FROM user_roles WHERE company_id = $1 AND user_id = $2",
        [companyId, userId],
      )
    : { rows: [] };
  const preservedRoleIds = existingAssignments.rows
    .map((assignment) => String(assignment.role_id))
    .filter(roleId => !assignableIds.includes(roleId));
  if (assignableIds.length) {
    await client.query(
      "DELETE FROM user_roles WHERE company_id = $1 AND user_id = $2 AND role_id = ANY($3::BIGINT[])",
      [companyId, userId, assignableIds],
    );
  }
  for (const roleId of [...new Set([...preservedRoleIds, ...accountInput.roleIds.map(String)])]) {
    await client.query(
      `
        INSERT INTO user_roles (user_id, role_id, company_id)
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id, role_id, company_id) DO NOTHING
      `,
      [userId, roleId, companyId],
    );
  }
}

async function ensureUniquePersonTin(client, companyId, tinNumber, excludedPersonId = null) {
  const normalizedTin = tinNumber?.trim();
  if (!normalizedTin) return;
  const result = await client.query(
    `SELECT 1 FROM persons
     WHERE company_id = $1
       AND LOWER(BTRIM(tin_number)) = LOWER(BTRIM($2))
       AND ($3::BIGINT IS NULL OR id <> $3)
     LIMIT 1`,
    [companyId, normalizedTin, excludedPersonId],
  );
  if (result.rowCount > 0) {
    throw Object.assign(new Error("A person with this TIN already exists in this company"), {
      statusCode: 409,
    });
  }
}

async function persistBusinessEntityCategory(
  client,
  companyId,
  entityType,
  entityId,
  categoryId,
  existingCategoryId = null,
) {
  if (categoryId === undefined) return;
  if (categoryId === null || categoryId === "") {
    await client.query(
      `DELETE FROM business_entity_category_assignments
       WHERE company_id = $1 AND entity_type = $2 AND entity_id = $3`,
      [companyId, entityType, String(entityId)],
    );
    return;
  }

  const category = await client.query(
    `SELECT id, status FROM business_entity_categories
     WHERE id = $1 AND company_id = $2 AND entity_type = $3`,
    [categoryId, companyId, entityType],
  );
  if (category.rowCount === 0) {
    throw Object.assign(
      new Error("Business entity category must belong to this company and entity type"),
      { statusCode: 400 },
    );
  }
  if (
    category.rows[0].status !== "ACTIVE" &&
    String(categoryId) !== String(existingCategoryId)
  ) {
    throw Object.assign(new Error("Select an active business entity category"), {
      statusCode: 400,
    });
  }
  await client.query(
    `INSERT INTO business_entity_category_assignments (
       company_id, category_id, entity_type, entity_id
     )
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (company_id, entity_type, entity_id) DO UPDATE
     SET category_id = EXCLUDED.category_id`,
    [companyId, categoryId, entityType, String(entityId)],
  );
}

function personName(input) {
  return [input.firstName, input.middleName, input.lastName]
    .map(value => String(value || "").trim())
    .filter(Boolean)
    .join(" ");
}

async function createPerson(companyId, input, actor = null) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const companyCode = await getCompanyCode(client, companyId);
    await ensureUniquePersonTin(client, companyId, input.tinNumber);
    const result = await client.query(
      `
        INSERT INTO persons (
          company_id, person_name, first_name, middle_name, last_name, gender,
          date_of_birth, phone, alternative_phone, email, tin_number, country,
          region, city, sub_city, woreda, address, photo_url, status, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
        RETURNING id
      `,
      [
        companyId,
        personName(input),
        input.firstName.trim(),
        input.middleName?.trim() || null,
        input.lastName?.trim() || null,
        input.gender?.trim() || null,
        input.dateOfBirth || null,
        input.phone?.trim() || null,
        input.alternativePhone?.trim() || null,
        input.email?.trim().toLowerCase() || null,
        input.tinNumber?.trim() || null,
        input.country?.trim() || null,
        input.region?.trim() || null,
        input.city?.trim() || null,
        input.subCity?.trim() || null,
        input.woreda?.trim() || null,
        input.address?.trim() || null,
        input.photoUrl?.trim() || null,
        String(input.status || "ACTIVE").toUpperCase(),
        input.notes?.trim() || null,
      ],
    );
    const personId = result.rows[0].id;
    const roleTypes = input.businessRoles.map(role => role.trim().toUpperCase());
    await persistPersonRoles(client, companyId, companyCode, personId, roleTypes);
    await persistBusinessEntityCategory(
      client,
      companyId,
      "PERSON",
      personId,
      input.businessEntityCategoryId,
    );
    if (roleTypes.includes("EMPLOYEE")) {
      const employee = await persistEmployeeDetails(
        client,
        companyId,
        personId,
        input.employee,
      );
      if (employee.categoryName.trim().toLowerCase() === "user") {
        await persistEmployeeUserAccount(
          client,
          companyId,
          personId,
          input.userAccount,
          personName(input),
          employee.departmentName,
          actor,
        );
      } else if (input.userAccount !== undefined) {
        throw Object.assign(
          new Error("User accounts can only be created for employees in the User category"),
          { statusCode: 400 },
        );
      }
    } else if (input.userAccount !== undefined) {
      throw Object.assign(
        new Error("User account details are only allowed for employees"),
        { statusCode: 400 },
      );
    }
    await client.query("COMMIT");
    transactionStarted = false;
    return await getPerson(companyId, personId);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505" && error.constraint === "uq_persons_company_tin") {
      error.statusCode = 409;
      error.message = "A person with this TIN already exists in this company";
    } else if (error.code === "23505" && /company_admins.*username/i.test(error.constraint || "")) {
      error.statusCode = 409;
      error.message = "A user account with this username already exists in this company";
    } else if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A person role or code conflicts with an existing record";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updatePerson(companyId, personId, input, actor = null) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await getPersonRow(companyId, personId, client, true);
    await ensureUniquePersonTin(client, companyId, input.tinNumber, personId);
    await client.query(
      `
        UPDATE persons SET
          person_name = $1, first_name = $2, middle_name = $3, last_name = $4,
          gender = $5, date_of_birth = $6, phone = $7, alternative_phone = $8,
          email = $9, tin_number = $10, country = $11, region = $12, city = $13,
          sub_city = $14, woreda = $15, address = $16, photo_url = $17,
          status = $18, notes = $19, updated_at = NOW()
        WHERE id = $20 AND company_id = $21
      `,
      [
        personName(input),
        input.firstName.trim(),
        input.middleName?.trim() || null,
        input.lastName?.trim() || null,
        input.gender?.trim() || null,
        input.dateOfBirth || null,
        input.phone?.trim() || null,
        input.alternativePhone?.trim() || null,
        input.email?.trim().toLowerCase() || null,
        input.tinNumber?.trim() || null,
        input.country?.trim() || null,
        input.region?.trim() || null,
        input.city?.trim() || null,
        input.subCity?.trim() || null,
        input.woreda?.trim() || null,
        input.address?.trim() || null,
        input.photoUrl?.trim() || null,
        String(input.status || "ACTIVE").toUpperCase(),
        input.notes?.trim() || null,
        personId,
        companyId,
      ],
    );
    const companyCode = await getCompanyCode(client, companyId);
    const roleTypes = input.businessRoles.map(role => role.trim().toUpperCase());
    await persistPersonRoles(client, companyId, companyCode, personId, roleTypes);
    await persistBusinessEntityCategory(
      client,
      companyId,
      "PERSON",
      personId,
      input.businessEntityCategoryId,
      existing.business_entity_category_id,
    );
    if (roleTypes.includes("EMPLOYEE")) {
      const employee = await persistEmployeeDetails(
        client,
        companyId,
        personId,
        input.employee,
        existing.employee_category_id,
        existing.department_id,
      );
      if (employee.categoryName.trim().toLowerCase() === "user") {
        await persistEmployeeUserAccount(
          client,
          companyId,
          personId,
          input.userAccount,
          personName(input),
          employee.departmentName,
          actor,
        );
      } else if (input.userAccount !== undefined) {
        throw Object.assign(
          new Error("User accounts can only be managed for employees in the User category"),
          { statusCode: 400 },
        );
      }
    } else if (input.userAccount !== undefined) {
      throw Object.assign(
        new Error("User account details are only allowed for employees"),
        { statusCode: 400 },
      );
    }
    await client.query("COMMIT");
    transactionStarted = false;
    return await getPerson(companyId, personId);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505" && error.constraint === "uq_persons_company_tin") {
      error.statusCode = 409;
      error.message = "A person with this TIN already exists in this company";
    } else if (error.code === "23505" && /company_admins.*username/i.test(error.constraint || "")) {
      error.statusCode = 409;
      error.message = "A user account with this username already exists in this company";
    } else if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A person role or code conflicts with an existing record";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function setPersonStatus(companyId, personId, status) {
  const result = await pool.query(
    `
      UPDATE persons SET status = $1, updated_at = NOW()
      WHERE company_id = $2 AND id = $3
      RETURNING id
    `,
    [status, companyId, personId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Person not found"), { statusCode: 404 });
  }
  return getPerson(companyId, personId);
}

async function deletePerson(companyId, personId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const person = await client.query(
      "SELECT id FROM persons WHERE company_id = $1 AND id = $2 FOR UPDATE",
      [companyId, personId],
    );
    if (person.rowCount === 0) {
      throw Object.assign(new Error("Person not found"), { statusCode: 404 });
    }
    const linkedUser = await client.query(
      "SELECT 1 FROM company_admins WHERE company_id = $1 AND employee_id = $2 LIMIT 1",
      [companyId, personId],
    );
    if (linkedUser.rowCount > 0) {
      throw Object.assign(new Error("This person is linked to a user account and cannot be deleted"), {
        statusCode: 409,
      });
    }
    const storeManager = await client.query(
      "SELECT 1 FROM stores WHERE company_id = $1 AND manager_person_id = $2 LIMIT 1",
      [companyId, personId],
    );
    if (storeManager.rowCount > 0) {
      throw Object.assign(new Error("This person is assigned as a store manager and cannot be deleted"), {
        statusCode: 409,
      });
    }
    await client.query(
      `DELETE FROM business_entity_category_assignments
       WHERE company_id = $1 AND entity_type = 'PERSON' AND entity_id = $2`,
      [companyId, String(personId)],
    );
    await client.query(
      "DELETE FROM persons WHERE company_id = $1 AND id = $2",
      [companyId, personId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 409;
      error.message = "This person is referenced by business history and cannot be deleted";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function listOrganizations(companyId, options = {}) {
  const filters = ["organization.company_id = $1"];
  const values = [companyId];
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    const parameter = `$${values.length}`;
    filters.push(
      `(organization.organization_code ILIKE ${parameter} OR organization.organization_name ILIKE ${parameter} OR organization.trade_name ILIKE ${parameter} OR organization.tin_number ILIKE ${parameter})`,
    );
  }
  if (options.role) {
    values.push(String(options.role).toUpperCase());
    filters.push(
      `EXISTS (SELECT 1 FROM organization_business_roles role_filter WHERE role_filter.organization_id = organization.id AND role_filter.company_id = organization.company_id AND role_filter.role_type = $${values.length} AND role_filter.status = 'ACTIVE')`,
    );
  }
  if (options.status) {
    values.push(String(options.status).toUpperCase());
    filters.push(`organization.status = $${values.length}`);
  }
  const whereClause = `WHERE ${filters.join(" AND ")}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM organizations organization ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 20);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `
      SELECT ${ORGANIZATION_COLUMNS}
      FROM organizations organization
      LEFT JOIN business_entity_category_assignments entity_assignment
        ON entity_assignment.company_id = organization.company_id
       AND entity_assignment.entity_type = 'ORGANIZATION'
       AND entity_assignment.entity_id = organization.id::TEXT
      LEFT JOIN business_entity_categories entity_category
        ON entity_category.company_id = entity_assignment.company_id
       AND entity_category.id = entity_assignment.category_id
      ${whereClause}
      ORDER BY organization.created_at DESC, organization.id DESC
      LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
    `,
    listValues,
  );
  const total = count.rows[0].total;
  return {
    organizations: result.rows.map(mapOrganization),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getOrganizationRow(companyId, organizationId, client = pool, lock = false) {
  const result = await client.query(
    `
      SELECT ${ORGANIZATION_COLUMNS}
      FROM organizations organization
      LEFT JOIN business_entity_category_assignments entity_assignment
        ON entity_assignment.company_id = organization.company_id
       AND entity_assignment.entity_type = 'ORGANIZATION'
       AND entity_assignment.entity_id = organization.id::TEXT
      LEFT JOIN business_entity_categories entity_category
        ON entity_category.company_id = entity_assignment.company_id
       AND entity_category.id = entity_assignment.category_id
      WHERE organization.company_id = $1 AND organization.id = $2
      ${lock ? "FOR UPDATE OF organization" : ""}
    `,
    [companyId, organizationId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Organization not found"), { statusCode: 404 });
  }
  return result.rows[0];
}

async function getOrganization(companyId, organizationId) {
  return mapOrganization(await getOrganizationRow(companyId, organizationId));
}

async function persistOrganizationRoles(
  client,
  companyId,
  companyCode,
  organizationId,
  roleTypes,
  initialCodes = new Map(),
) {
  const current = await client.query(
    `
      SELECT role_type, role_code FROM organization_business_roles
      WHERE company_id = $1 AND organization_id = $2
      FOR UPDATE
    `,
    [companyId, organizationId],
  );
  const codes = new Map(current.rows.map(row => [row.role_type, row.role_code]));
  for (const roleType of roleTypes) {
    let roleCode = codes.get(roleType) || initialCodes.get(roleType);
    if (!roleCode) {
      roleCode = await nextRoleCode(
        client,
        companyId,
        companyCode,
        "ORGANIZATION",
        roleType,
      );
    }
    await client.query(
      `
        INSERT INTO organization_business_roles (
          company_id, organization_id, role_type, role_code, status
        )
        VALUES ($1, $2, $3, $4, 'ACTIVE')
        ON CONFLICT (organization_id, role_type) DO UPDATE
        SET role_code = EXCLUDED.role_code, status = 'ACTIVE', updated_at = NOW()
      `,
      [companyId, organizationId, roleType, roleCode],
    );
    codes.set(roleType, roleCode);
  }
  await client.query(
    `
      UPDATE organization_business_roles
      SET status = 'INACTIVE', updated_at = NOW()
      WHERE company_id = $1 AND organization_id = $2
        AND NOT (role_type = ANY($3::VARCHAR[]))
        AND status <> 'INACTIVE'
    `,
    [companyId, organizationId, roleTypes],
  );
  await client.query(
    "UPDATE organizations SET organization_code = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3",
    [codes.get(roleTypes[0]), organizationId, companyId],
  );
  return codes;
}

async function createOrganization(companyId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const companyCode = await getCompanyCode(client, companyId);
    const roleTypes = input.businessRoles.map(role => role.trim().toUpperCase());
    const primaryCode = await nextRoleCode(
      client,
      companyId,
      companyCode,
      "ORGANIZATION",
      roleTypes[0],
    );
    const result = await client.query(
      `
        INSERT INTO organizations (
          company_id, organization_code, organization_name, trade_name, organization_type,
          tin_number, registration_number, contact_person, phone,
          alternative_phone, email, website, country, region, city, sub_city,
          woreda, address, logo_url, notes, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
        RETURNING id
      `,
      [
        companyId,
        primaryCode,
        input.organizationName.trim(),
        input.tradeName?.trim() || null,
        input.organizationType?.trim() || null,
        input.tinNumber?.trim() || null,
        input.registrationNumber?.trim() || null,
        input.contactPerson?.trim() || null,
        input.phone?.trim() || null,
        input.alternativePhone?.trim() || null,
        input.email?.trim().toLowerCase() || null,
        input.website?.trim() || null,
        input.country?.trim() || null,
        input.region?.trim() || null,
        input.city?.trim() || null,
        input.subCity?.trim() || null,
        input.woreda?.trim() || null,
        input.address?.trim() || null,
        input.logoUrl?.trim() || null,
        input.notes?.trim() || null,
        String(input.status || "ACTIVE").toUpperCase(),
      ],
    );
    const organizationId = result.rows[0].id;
    await persistOrganizationRoles(
      client,
      companyId,
      companyCode,
      organizationId,
      roleTypes,
      new Map([[roleTypes[0], primaryCode]]),
    );
    await persistBusinessEntityCategory(
      client,
      companyId,
      "ORGANIZATION",
      organizationId,
      input.businessEntityCategoryId,
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return await getOrganization(companyId, organizationId);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "An organization role or code conflicts with an existing record";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateOrganization(companyId, organizationId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await getOrganizationRow(companyId, organizationId, client, true);
    await client.query(
      `
        UPDATE organizations SET
          organization_name = $1, trade_name = $2, organization_type = $3,
          tin_number = $4, registration_number = $5, contact_person = $6,
          phone = $7, alternative_phone = $8, email = $9, website = $10,
          country = $11, region = $12, city = $13, sub_city = $14, woreda = $15,
          address = $16, logo_url = $17, notes = $18, status = $19,
          updated_at = NOW()
        WHERE id = $20 AND company_id = $21
      `,
      [
        input.organizationName.trim(),
        input.tradeName?.trim() || null,
        input.organizationType?.trim() || null,
        input.tinNumber?.trim() || null,
        input.registrationNumber?.trim() || null,
        input.contactPerson?.trim() || null,
        input.phone?.trim() || null,
        input.alternativePhone?.trim() || null,
        input.email?.trim().toLowerCase() || null,
        input.website?.trim() || null,
        input.country?.trim() || null,
        input.region?.trim() || null,
        input.city?.trim() || null,
        input.subCity?.trim() || null,
        input.woreda?.trim() || null,
        input.address?.trim() || null,
        input.logoUrl?.trim() || null,
        input.notes?.trim() || null,
        String(input.status || "ACTIVE").toUpperCase(),
        organizationId,
        companyId,
      ],
    );
    const companyCode = await getCompanyCode(client, companyId);
    const roleTypes = input.businessRoles.map(role => role.trim().toUpperCase());
    await persistOrganizationRoles(client, companyId, companyCode, organizationId, roleTypes);
    await persistBusinessEntityCategory(
      client,
      companyId,
      "ORGANIZATION",
      organizationId,
      input.businessEntityCategoryId,
      existing.business_entity_category_id,
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return await getOrganization(companyId, organizationId);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "An organization role or code conflicts with an existing record";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function setOrganizationStatus(companyId, organizationId, status) {
  const result = await pool.query(
    `
      UPDATE organizations SET status = $1, updated_at = NOW()
      WHERE company_id = $2 AND id = $3
      RETURNING id
    `,
    [status, companyId, organizationId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Organization not found"), { statusCode: 404 });
  }
  return getOrganization(companyId, organizationId);
}

async function deleteOrganization(companyId, organizationId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const organization = await client.query(
      "SELECT id FROM organizations WHERE company_id = $1 AND id = $2 FOR UPDATE",
      [companyId, organizationId],
    );
    if (organization.rowCount === 0) {
      throw Object.assign(new Error("Organization not found"), { statusCode: 404 });
    }
    await client.query(
      `DELETE FROM business_entity_category_assignments
       WHERE company_id = $1 AND entity_type = 'ORGANIZATION' AND entity_id = $2`,
      [companyId, String(organizationId)],
    );
    await client.query(
      "DELETE FROM organizations WHERE company_id = $1 AND id = $2",
      [companyId, organizationId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 409;
      error.message = "This organization is referenced by business history and cannot be deleted";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function seedEmployeeCategories(companyId, client) {
  const companyCode = await getCompanyCode(client, companyId);
  const defaults = [
    "Full-Time Employee",
    "Part-Time Employee",
    "Contract",
    "Temporary",
    "Permanent",
  ];
  for (const categoryName of defaults) {
    const existing = await client.query(
      `
        SELECT id FROM employee_categories
        WHERE company_id = $1 AND LOWER(BTRIM(category_name)) = LOWER(BTRIM($2))
      `,
      [companyId, categoryName],
    );
    if (existing.rowCount > 0) continue;
    const categoryCode = await nextEmployeeCategoryCode(
      client,
      companyId,
      companyCode,
    );
    await client.query(
      `
        INSERT INTO employee_categories (
          company_id, category_code, category_name, description, status
        )
        VALUES ($1, $2, $3, '', 'ACTIVE')
        ON CONFLICT DO NOTHING
      `,
      [companyId, categoryCode, categoryName],
    );
  }
}

async function listEmployeeCategories(companyId, options = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await seedEmployeeCategories(companyId, client);
    const filters = ["company_id = $1"];
    const values = [companyId];
    if (options.search) {
      values.push(`%${options.search.trim()}%`);
      filters.push(
        `(category_code ILIKE $${values.length} OR category_name ILIKE $${values.length})`,
      );
    }
    if (options.status) {
      values.push(String(options.status).toUpperCase());
      filters.push(`status = $${values.length}`);
    }
    const result = await client.query(
      `
        SELECT id, category_code, category_name, description, status,
               created_at, updated_at
        FROM employee_categories
        WHERE ${filters.join(" AND ")}
        ORDER BY category_name, id
      `,
      values,
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return result.rows.map(mapEmployeeCategory);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getEmployeeCategory(companyId, categoryId, client = pool, lock = false) {
  const result = await client.query(
    `
      SELECT id, category_code, category_name, description, status,
             created_at, updated_at
      FROM employee_categories
      WHERE company_id = $1 AND id = $2
      ${lock ? "FOR UPDATE" : ""}
    `,
    [companyId, categoryId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Employee category not found"), { statusCode: 404 });
  }
  return result.rows[0];
}

async function getEmployeeCategoryById(companyId, categoryId) {
  return mapEmployeeCategory(
    await getEmployeeCategory(companyId, categoryId),
  );
}

async function createEmployeeCategory(companyId, input) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const companyCode = await getCompanyCode(client, companyId);
    const categoryCode = await nextEmployeeCategoryCode(client, companyId, companyCode);
    const result = await client.query(
      `
        INSERT INTO employee_categories (
          company_id, category_code, category_name, description, status
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id
      `,
      [
        companyId,
        categoryCode,
        input.categoryName.trim(),
        input.description?.trim() || "",
        String(input.status || "ACTIVE").toUpperCase(),
      ],
    );
    const category = await getEmployeeCategory(
      companyId,
      result.rows[0].id,
      client,
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return mapEmployeeCategory(category);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "An employee category with this name already exists";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateEmployeeCategory(companyId, categoryId, input) {
  const result = await pool.query(
    `
      UPDATE employee_categories
      SET category_name = $1, description = $2, status = $3, updated_at = NOW()
      WHERE company_id = $4 AND id = $5
      RETURNING id
    `,
    [
      input.categoryName.trim(),
      input.description?.trim() || "",
      String(input.status || "ACTIVE").toUpperCase(),
      companyId,
      categoryId,
    ],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Employee category not found"), { statusCode: 404 });
  }
  return mapEmployeeCategory(await getEmployeeCategory(companyId, categoryId));
}

async function setEmployeeCategoryStatus(companyId, categoryId, status) {
  const result = await pool.query(
    `
      UPDATE employee_categories
      SET status = $1, updated_at = NOW()
      WHERE company_id = $2 AND id = $3
      RETURNING id
    `,
    [status, companyId, categoryId],
  );
  if (result.rowCount === 0) {
    throw Object.assign(new Error("Employee category not found"), { statusCode: 404 });
  }
  return mapEmployeeCategory(await getEmployeeCategory(companyId, categoryId));
}

async function deleteEmployeeCategory(companyId, categoryId) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await getEmployeeCategory(companyId, categoryId, client, true);
    const assigned = await client.query(
      `
        SELECT 1 FROM employee_details
        WHERE company_id = $1 AND employee_category_id = $2
        LIMIT 1
      `,
      [companyId, categoryId],
    );
    if (assigned.rowCount > 0) {
      throw Object.assign(
        new Error("This category is assigned to employees and cannot be deleted"),
        { statusCode: 409 },
      );
    }
    await client.query(
      "DELETE FROM employee_categories WHERE company_id = $1 AND id = $2",
      [companyId, categoryId],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 409;
      error.message = "This category is referenced by employee records and cannot be deleted";
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  listPersons,
  getPerson,
  createPerson,
  updatePerson,
  setPersonStatus,
  deletePerson,
  listOrganizations,
  getOrganization,
  getNextOrganizationCode,
  createOrganization,
  updateOrganization,
  setOrganizationStatus,
  deleteOrganization,
  listEmployeeCategories,
  getEmployeeCategory: getEmployeeCategoryById,
  createEmployeeCategory,
  updateEmployeeCategory,
  setEmployeeCategoryStatus,
  deleteEmployeeCategory,
  persistEmployeeUserAccount,
};
