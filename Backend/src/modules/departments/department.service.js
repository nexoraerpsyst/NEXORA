const pool = require("../../config/database");
const { recordSettingsAudit } = require("../system-settings/settings.service");

const STANDARD_DEPARTMENT_NAMES = [
  "Administration",
  "Sales",
  "Store",
  "Finance",
  "Human Resources",
];

const DEPARTMENT_SELECT = `
  SELECT department.id, department.company_id, department.department_code,
         department.department_name, department.manager_person_id,
         manager.person_name AS manager_name, department.description,
         department.status, department.created_at, department.updated_at,
         (
           SELECT COUNT(*)::INT
           FROM employee_details employee
           WHERE employee.company_id = department.company_id
             AND employee.department_id = department.id
         ) AS employee_count,
         COALESCE((
           SELECT JSON_AGG(
             JSON_BUILD_OBJECT(
               'id', role.id::TEXT,
               'roleCode', role.role_code,
               'roleName', role.role_name,
               'status', role.status
             ) ORDER BY role.role_name
           )
           FROM department_default_roles assignment
           JOIN roles role
             ON role.id = assignment.role_id
            AND role.company_id = assignment.company_id
           WHERE assignment.company_id = department.company_id
             AND assignment.department_id = department.id
         ), '[]'::JSON) AS default_roles
  FROM departments department
  LEFT JOIN persons manager
    ON manager.id = department.manager_person_id
   AND manager.company_id = department.company_id
`;

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function mapDepartment(row) {
  const defaultRoles = row.default_roles || [];
  return {
    id: String(row.id),
    departmentCode: row.department_code,
    departmentName: row.department_name,
    managerPersonId: row.manager_person_id == null ? "" : String(row.manager_person_id),
    managerName: row.manager_name || "",
    description: row.description || "",
    status: row.status,
    employeeCount: Number(row.employee_count || 0),
    defaultRoles,
    defaultRoleIds: defaultRoles.map(role => String(role.id)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEmployee(row) {
  return {
    id: String(row.person_id),
    personId: String(row.person_id),
    employeeDetailsId: row.employee_details_id == null
      ? null
      : String(row.employee_details_id),
    employeeCode: row.employee_code || "",
    fullName: row.person_name,
    phone: row.phone || "",
    email: row.email || "",
    personStatus: row.person_status,
    employmentStatus: row.employment_status,
    departmentId: row.department_id == null ? "" : String(row.department_id),
    departmentName: row.department_name || "",
  };
}

async function listDepartments(companyId, options = {}) {
  const filters = ["department.company_id = $1"];
  const values = [companyId];
  if (options.search) {
    values.push(`%${options.search.trim()}%`);
    filters.push(
      `(department.department_name ILIKE $${values.length} OR department.department_code ILIKE $${values.length})`,
    );
  }
  if (options.status) {
    values.push(String(options.status).trim().toUpperCase());
    filters.push(`department.status = $${values.length}`);
  }
  const whereClause = `WHERE ${filters.join(" AND ")}`;
  const count = await pool.query(
    `SELECT COUNT(*)::INT AS total FROM departments department ${whereClause}`,
    values,
  );
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 100);
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `${DEPARTMENT_SELECT}
     ${whereClause}
     ORDER BY department.department_name, department.id
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues,
  );
  const total = count.rows[0].total;
  return {
    departments: result.rows.map(mapDepartment),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getDepartmentRow(companyId, departmentId, client = pool, lock = false) {
  const result = await client.query(
    `${DEPARTMENT_SELECT}
     WHERE department.company_id = $1 AND department.id = $2
     ${lock ? "FOR UPDATE OF department" : ""}`,
    [companyId, departmentId],
  );
  if (result.rowCount === 0) throw fail("Department not found", 404);
  return result.rows[0];
}

async function getDepartment(companyId, departmentId) {
  return mapDepartment(await getDepartmentRow(companyId, departmentId));
}

async function getCompanyCode(client, companyId) {
  const result = await client.query(
    "SELECT company_code FROM companies WHERE id = $1",
    [companyId],
  );
  if (result.rowCount === 0) throw fail("Company not found", 404);
  return result.rows[0].company_code;
}

async function nextDepartmentCode(client, companyId, companyCode) {
  await client.query(
    `
      INSERT INTO department_code_sequences (company_id, last_number)
      SELECT $1, COALESCE(
        MAX(SUBSTRING(department_code FROM '([0-9]+)$')::BIGINT),
        0
      )
      FROM departments
      WHERE company_id = $1
        AND department_code ~ '^DEP-[A-Z0-9]+-[0-9]+$'
      ON CONFLICT (company_id) DO UPDATE
      SET last_number = GREATEST(
        department_code_sequences.last_number,
        EXCLUDED.last_number
      )
    `,
    [companyId],
  );
  const sequence = await client.query(
    `
      UPDATE department_code_sequences
      SET last_number = last_number + 1
      WHERE company_id = $1
      RETURNING last_number
    `,
    [companyId],
  );
  return `DEP-${companyCode}-${String(sequence.rows[0].last_number).padStart(5, "0")}`;
}

async function validateManager(client, companyId, managerPersonId, existingManagerId = null) {
  if (managerPersonId === undefined || managerPersonId === null || managerPersonId === "") {
    return null;
  }
  const requiresActive = String(managerPersonId) !== String(existingManagerId || "");
  const manager = await client.query(
    `
      SELECT person.id
      FROM persons person
      JOIN employee_details employee
        ON employee.person_id = person.id
       AND employee.company_id = person.company_id
      JOIN person_business_roles business_role
        ON business_role.person_id = person.id
       AND business_role.company_id = person.company_id
       AND business_role.role_type = 'EMPLOYEE'
      WHERE person.company_id = $1 AND person.id = $2
        AND (
          $3::BOOLEAN = FALSE
          OR (
            person.status = 'ACTIVE'
            AND business_role.status = 'ACTIVE'
            AND employee.employment_status <> 'TERMINATED'
          )
        )
    `,
    [companyId, managerPersonId, requiresActive],
  );
  if (manager.rowCount === 0) {
    throw fail("Department manager must be an employee in this company");
  }
}

async function ensureUniqueDepartmentName(client, companyId, departmentName, exceptId = null) {
  const result = await client.query(
    `
      SELECT id FROM departments
      WHERE company_id = $1
        AND LOWER(BTRIM(department_name)) = LOWER(BTRIM($2))
        AND ($3::BIGINT IS NULL OR id <> $3)
      LIMIT 1
    `,
    [companyId, departmentName, exceptId],
  );
  if (result.rowCount > 0) {
    throw fail("A department with this name already exists", 409);
  }
}

async function replaceDefaultRoles(client, companyId, departmentId, roleIds) {
  const current = await client.query(
    `SELECT role_id FROM department_default_roles
     WHERE company_id = $1 AND department_id = $2`,
    [companyId, departmentId],
  );
  const existingIds = current.rows.map(row => String(row.role_id));
  if (roleIds.length > 0) {
    const valid = await client.query(
      `
        SELECT id FROM roles
        WHERE company_id = $1 AND id = ANY($2::BIGINT[])
          AND (status = 'ACTIVE' OR id = ANY($3::BIGINT[]))
      `,
      [companyId, roleIds, existingIds],
    );
    if (valid.rowCount !== roleIds.length) {
      throw fail("Default roles must be active roles belonging to this company");
    }
  }
  await client.query(
    "DELETE FROM department_default_roles WHERE company_id = $1 AND department_id = $2",
    [companyId, departmentId],
  );
  for (const roleId of roleIds) {
    await client.query(
      `
        INSERT INTO department_default_roles (company_id, department_id, role_id)
        VALUES ($1, $2, $3)
      `,
      [companyId, departmentId, roleId],
    );
  }
}

async function createDepartment(companyId, input, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const departmentName = input.departmentName.trim();
    await ensureUniqueDepartmentName(client, companyId, departmentName);
    await validateManager(client, companyId, input.managerPersonId);
    const companyCode = await getCompanyCode(client, companyId);
    const departmentCode = await nextDepartmentCode(client, companyId, companyCode);
    const inserted = await client.query(
      `
        INSERT INTO departments (
          company_id, department_code, department_name, manager_person_id,
          description, status
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id
      `,
      [
        companyId,
        departmentCode,
        departmentName,
        input.managerPersonId || null,
        input.description?.trim() || "",
        String(input.status || "ACTIVE").toUpperCase(),
      ],
    );
    const departmentId = inserted.rows[0].id;
    if (input.defaultRoleIds !== undefined) {
      await replaceDefaultRoles(client, companyId, departmentId, input.defaultRoleIds);
    }
    const result = mapDepartment(
      await getDepartmentRow(companyId, departmentId, client),
    );
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "DEPARTMENT_MANAGEMENT",
      action: "CREATED",
      recordId: departmentId,
      newValues: result,
      ipAddress: audit.ipAddress,
    });
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "Department code or name conflicts with an existing department";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function addStandardDepartments(companyId, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const companyCode = await getCompanyCode(client, companyId);
    const existing = await client.query(
      `
        SELECT LOWER(BTRIM(department_name)) AS normalized_name
        FROM departments
        WHERE company_id = $1
          AND LOWER(BTRIM(department_name)) = ANY($2::TEXT[])
      `,
      [companyId, STANDARD_DEPARTMENT_NAMES.map(name => name.toLowerCase())],
    );
    const existingNames = new Set(
      existing.rows.map(row => row.normalized_name),
    );
    const added = [];

    for (const departmentName of STANDARD_DEPARTMENT_NAMES) {
      if (existingNames.has(departmentName.toLowerCase())) continue;
      const departmentCode = await nextDepartmentCode(
        client,
        companyId,
        companyCode,
      );
      const inserted = await client.query(
        `
          INSERT INTO departments (
            company_id, department_code, department_name, manager_person_id,
            description, status
          )
          VALUES ($1, $2, $3, NULL, '', 'ACTIVE')
          RETURNING id
        `,
        [companyId, departmentCode, departmentName],
      );
      const departmentId = inserted.rows[0].id;
      const department = mapDepartment(
        await getDepartmentRow(companyId, departmentId, client),
      );
      await recordSettingsAudit(client, {
        companyId,
        userId: audit.userId,
        module: "DEPARTMENT_MANAGEMENT",
        action: "CREATED",
        recordId: departmentId,
        newValues: department,
        ipAddress: audit.ipAddress,
      });
      added.push(department);
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return {
      departments: added,
      addedCount: added.length,
      skippedCount: STANDARD_DEPARTMENT_NAMES.length - added.length,
    };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "A standard department conflicts with an existing department";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function updateDepartment(companyId, departmentId, input, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const existing = await getDepartmentRow(companyId, departmentId, client, true);
    const before = mapDepartment(existing);
    const departmentName = input.departmentName.trim();
    await ensureUniqueDepartmentName(client, companyId, departmentName, departmentId);
    const managerPersonId = input.managerPersonId === undefined
      ? existing.manager_person_id
      : input.managerPersonId;
    await validateManager(
      client,
      companyId,
      managerPersonId,
      existing.manager_person_id,
    );
    await client.query(
      `
        UPDATE departments
        SET department_name = $1, manager_person_id = $2, description = $3,
            status = $4, updated_at = NOW()
        WHERE company_id = $5 AND id = $6
      `,
      [
        departmentName,
        managerPersonId || null,
        input.description === undefined
          ? existing.description
          : input.description?.trim() || "",
        String(input.status || existing.status).toUpperCase(),
        companyId,
        departmentId,
      ],
    );
    if (input.defaultRoleIds !== undefined) {
      await replaceDefaultRoles(client, companyId, departmentId, input.defaultRoleIds);
    }
    const result = mapDepartment(
      await getDepartmentRow(companyId, departmentId, client),
    );
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "DEPARTMENT_MANAGEMENT",
      action: "UPDATED",
      recordId: departmentId,
      oldValues: before,
      newValues: result,
      ipAddress: audit.ipAddress,
    });
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      error.statusCode = 409;
      error.message = "Department name conflicts with an existing department";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function setDepartmentStatus(companyId, departmentId, status, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const row = await getDepartmentRow(companyId, departmentId, client, true);
    const before = mapDepartment(row);
    await client.query(
      `
        UPDATE departments
        SET status = $1, updated_at = NOW()
        WHERE company_id = $2 AND id = $3
      `,
      [status, companyId, departmentId],
    );
    const updated = mapDepartment(
      await getDepartmentRow(companyId, departmentId, client),
    );
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "DEPARTMENT_MANAGEMENT",
      action: "STATUS_UPDATED",
      recordId: departmentId,
      oldValues: before,
      newValues: updated,
      ipAddress: audit.ipAddress,
    });
    await client.query("COMMIT");
    transactionStarted = false;
    return updated;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function deleteDepartment(companyId, departmentId, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const department = await getDepartmentRow(companyId, departmentId, client, true);
    const employees = await client.query(
      "SELECT 1 FROM employee_details WHERE company_id = $1 AND department_id = $2 LIMIT 1",
      [companyId, departmentId],
    );
    if (employees.rowCount > 0) {
      throw fail("Department cannot be deleted while employees are assigned to it", 409);
    }
    await client.query(
      "DELETE FROM department_default_roles WHERE company_id = $1 AND department_id = $2",
      [companyId, departmentId],
    );
    await client.query(
      "DELETE FROM departments WHERE company_id = $1 AND id = $2",
      [companyId, departmentId],
    );
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "DEPARTMENT_MANAGEMENT",
      action: "DELETED",
      recordId: departmentId,
      oldValues: mapDepartment(department),
      ipAddress: audit.ipAddress,
    });
    await client.query("COMMIT");
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 409;
      error.message = "Department is still referenced and cannot be deleted";
    }
    throw error;
  } finally {
    client.release();
  }
}

async function getDepartmentDefaultRoles(companyId, departmentId) {
  await getDepartmentRow(companyId, departmentId);
  return queryDepartmentDefaultRoles(companyId, departmentId);
}

async function queryDepartmentDefaultRoles(companyId, departmentId, client = pool) {
  const result = await client.query(
    `
      SELECT role.id, role.role_code, role.role_name, role.description, role.status
      FROM department_default_roles assignment
      JOIN roles role
        ON role.id = assignment.role_id
       AND role.company_id = assignment.company_id
      WHERE assignment.company_id = $1 AND assignment.department_id = $2
      ORDER BY role.role_name, role.id
    `,
    [companyId, departmentId],
  );
  return result.rows.map(role => ({
    id: String(role.id),
    roleCode: role.role_code,
    roleName: role.role_name,
    description: role.description || "",
    status: role.status,
  }));
}

async function updateDepartmentDefaultRoles(companyId, departmentId, roleIds, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const department = await getDepartmentRow(companyId, departmentId, client, true);
    const before = await queryDepartmentDefaultRoles(companyId, departmentId, client);
    await replaceDefaultRoles(client, companyId, departmentId, roleIds);
    const result = await queryDepartmentDefaultRoles(companyId, departmentId, client);
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "DEPARTMENT_MANAGEMENT",
      action: "DEFAULT_ROLES_UPDATED",
      recordId: departmentId,
      oldValues: { departmentName: department.department_name, roles: before },
      newValues: { departmentName: department.department_name, roles: result },
      ipAddress: audit.ipAddress,
    });
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getDepartmentEmployees(companyId, departmentId) {
  await getDepartmentRow(companyId, departmentId);
  const result = await pool.query(
    `
      SELECT person.id AS person_id, employee.id AS employee_details_id,
             person.person_name, person.phone, person.email,
             person.status AS person_status, employee.employment_status,
             employee.department_id, role.role_code AS employee_code,
             department.department_name
      FROM employee_details employee
      JOIN persons person
        ON person.id = employee.person_id
       AND person.company_id = employee.company_id
      JOIN person_business_roles role
        ON role.person_id = person.id
       AND role.company_id = person.company_id
       AND role.role_type = 'EMPLOYEE'
      LEFT JOIN departments department
        ON department.id = employee.department_id
       AND department.company_id = employee.company_id
      WHERE employee.company_id = $1 AND employee.department_id = $2
      ORDER BY person.person_name, person.id
    `,
    [companyId, departmentId],
  );
  return result.rows.map(mapEmployee);
}

async function getAvailableEmployees(companyId) {
  const result = await pool.query(
    `
      SELECT person.id AS person_id, employee.id AS employee_details_id,
             person.person_name, person.phone, person.email,
             person.status AS person_status, employee.employment_status,
             employee.department_id, role.role_code AS employee_code,
             department.department_name
      FROM employee_details employee
      JOIN persons person
        ON person.id = employee.person_id
       AND person.company_id = employee.company_id
      JOIN person_business_roles role
        ON role.person_id = person.id
       AND role.company_id = person.company_id
       AND role.role_type = 'EMPLOYEE'
       AND role.status = 'ACTIVE'
      LEFT JOIN departments department
        ON department.id = employee.department_id
       AND department.company_id = employee.company_id
      WHERE employee.company_id = $1
        AND person.status = 'ACTIVE'
        AND employee.employment_status <> 'TERMINATED'
      ORDER BY person.person_name, person.id
    `,
    [companyId],
  );
  return result.rows.map(mapEmployee);
}

async function assignEmployeeToDepartment(companyId, employeeId, departmentId, audit = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    if (departmentId !== null && departmentId !== "") {
      const department = await client.query(
        "SELECT status FROM departments WHERE company_id = $1 AND id = $2",
        [companyId, departmentId],
      );
      if (department.rowCount === 0) throw fail("Department not found", 404);
      if (department.rows[0].status !== "ACTIVE") {
        throw fail("Employees can only be assigned to active departments", 409);
      }
    }
    const employee = await client.query(
      `
        SELECT employee.person_id, employee.department_id
        FROM employee_details employee
        JOIN persons person
          ON person.id = employee.person_id
         AND person.company_id = employee.company_id
        JOIN person_business_roles role
          ON role.person_id = person.id
         AND role.company_id = person.company_id
         AND role.role_type = 'EMPLOYEE'
        WHERE employee.company_id = $1 AND employee.person_id = $2
          AND (
            $3::BOOLEAN = FALSE
            OR (
              person.status = 'ACTIVE'
              AND role.status = 'ACTIVE'
              AND employee.employment_status <> 'TERMINATED'
            )
          )
        FOR UPDATE OF employee
      `,
      [companyId, employeeId, departmentId !== null && departmentId !== ""],
    );
    if (employee.rowCount === 0) {
      throw fail("Employee not found in this company or does not have the Employee role", 404);
    }
    const oldDepartmentId = employee.rows[0].department_id;
    await client.query(
      `
        UPDATE employee_details
        SET department_id = $1, updated_at = NOW()
        WHERE company_id = $2 AND person_id = $3
      `,
      [departmentId || null, companyId, employeeId],
    );
    const updated = await client.query(
      `
        SELECT person.id AS person_id, person.person_name, person.phone, person.email,
               person.status AS person_status, employee.employment_status,
               employee.department_id, role.role_code AS employee_code,
               department.department_name
        FROM employee_details employee
        JOIN persons person
          ON person.id = employee.person_id
         AND person.company_id = employee.company_id
        JOIN person_business_roles role
          ON role.person_id = person.id
         AND role.company_id = person.company_id
         AND role.role_type = 'EMPLOYEE'
        LEFT JOIN departments department
          ON department.id = employee.department_id
         AND department.company_id = employee.company_id
        WHERE employee.company_id = $1 AND employee.person_id = $2
      `,
      [companyId, employeeId],
    );
    await recordSettingsAudit(client, {
      companyId,
      userId: audit.userId,
      module: "DEPARTMENT_MANAGEMENT",
      action: "EMPLOYEE_ASSIGNED",
      recordId: employeeId,
      oldValues: { departmentId: oldDepartmentId == null ? null : String(oldDepartmentId) },
      newValues: { departmentId: departmentId ? String(departmentId) : null },
      ipAddress: audit.ipAddress,
    });
    await client.query("COMMIT");
    transactionStarted = false;
    return mapEmployee(updated.rows[0]);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23503") {
      error.statusCode = 400;
      error.message = "Employee or department must belong to this company";
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  listDepartments,
  getDepartment,
  createDepartment,
  addStandardDepartments,
  updateDepartment,
  setDepartmentStatus,
  deleteDepartment,
  getDepartmentEmployees,
  getAvailableEmployees,
  assignEmployeeToDepartment,
  getDepartmentDefaultRoles,
  updateDepartmentDefaultRoles,
};
