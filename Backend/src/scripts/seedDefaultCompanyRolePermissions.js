const path = require("node:path");
const { pathToFileURL } = require("node:url");
const pool = require("../config/database");
const { logSanitizedDatabaseError } = require("../config/createDatabasePool");
const {
  assertProductionWriteAuthorization,
} = require("../config/productionWriteAuthorization");

function seedError(message) {
  const error = new Error(message);
  error.name = "DefaultCompanyRolePermissionSeedError";
  return error;
}

async function loadDefaultRolePermissions() {
  const templatePath = path.resolve(
    __dirname,
    "../../../Frontend/src/utils/companyRoleTemplates.js",
  );
  const { getStandardCompanyRolePayload } = await import(
    pathToFileURL(templatePath).href
  );
  const roles = getStandardCompanyRolePayload();
  const assignments = [];

  for (const role of roles) {
    for (const [moduleName, actions] of Object.entries(role.permissions)) {
      for (const [action, enabled] of Object.entries(actions)) {
        if (enabled === true) {
          assignments.push({
            roleName: role.name,
            permissionCode: `${moduleName}:${action}`,
          });
        }
      }
    }
  }

  return {
    roleNames: roles.map((role) => role.name),
    assignments,
  };
}

async function seedDefaultCompanyRolePermissions() {
  assertProductionWriteAuthorization();
  let client;
  let transactionStarted = false;

  try {
    const { roleNames, assignments } = await loadDefaultRolePermissions();
    if (
      roleNames.length === 0 ||
      roleNames.some((name) =>
        ["Super Administrator", "System Administrator"].includes(name),
      )
    ) {
      throw seedError("The default templates include an administrator role that must remain protected.");
    }

    client = await pool.connect();
    await client.query("BEGIN");
    transactionStarted = true;

    const companiesResult = await client.query(
      "SELECT COUNT(*)::INT AS total FROM companies",
    );
    const companyCount = companiesResult.rows[0].total;
    if (companyCount === 0) {
      throw seedError("No companies exist; default role permissions were not inserted.");
    }

    const rolesResult = await client.query(
      `
        WITH expected(role_name) AS (
          SELECT UNNEST($1::TEXT[])
        )
        SELECT company.id, expected.role_name
        FROM companies company
        CROSS JOIN expected
        LEFT JOIN roles role
          ON role.company_id = company.id
         AND LOWER(BTRIM(role.role_name)) = LOWER(BTRIM(expected.role_name))
        GROUP BY company.id, expected.role_name
        HAVING COUNT(role.id) <> 1
            OR COUNT(role.id) FILTER (
                 WHERE role.status = 'ACTIVE'
                   AND role.is_system_role = TRUE
               ) <> 1
      `,
      [roleNames],
    );
    if (rolesResult.rowCount > 0) {
      throw seedError(
        `Default role verification failed for ${rolesResult.rowCount} company-role pair(s).`,
      );
    }

    const permissionCodes = [...new Set(
      assignments.map((assignment) => assignment.permissionCode),
    )];
    const catalogResult = await client.query(
      `
        SELECT permission_code
        FROM public.permissions
        WHERE permission_code = ANY($1::TEXT[])
      `,
      [permissionCodes],
    );
    const catalogCodes = new Set(
      catalogResult.rows.map((permission) => permission.permission_code),
    );
    const missingPermissions = permissionCodes.filter(
      (permissionCode) => !catalogCodes.has(permissionCode),
    );
    if (missingPermissions.length > 0) {
      throw seedError(
        `Approved permission catalog is missing ${missingPermissions.length} default role permission(s).`,
      );
    }

    const values = [];
    const assignmentValues = assignments.map((assignment, index) => {
      const offset = index * 2;
      values.push(assignment.roleName, assignment.permissionCode);
      return `($${offset + 1}::TEXT, $${offset + 2}::TEXT)`;
    });

    const insertResult = await client.query(
      `
        WITH default_role_permissions(role_name, permission_code) AS (
          VALUES ${assignmentValues.join(",\n")}
        )
        INSERT INTO role_permissions (role_id, permission_id, company_id)
        SELECT role.id, permission.id, role.company_id
        FROM roles role
        JOIN default_role_permissions expected
          ON LOWER(BTRIM(role.role_name)) = LOWER(BTRIM(expected.role_name))
        JOIN public.permissions permission
          ON permission.permission_code = expected.permission_code
        WHERE role.status = 'ACTIVE'
          AND role.is_system_role = TRUE
        ON CONFLICT (role_id, permission_id, company_id) DO NOTHING
        RETURNING role_id
      `,
      values,
    );

    const verification = await client.query(
      `
        WITH default_role_permissions(role_name, permission_code) AS (
          VALUES ${assignmentValues.join(",\n")}
        ),
        expected AS (
          SELECT role.company_id, role.id AS role_id, permission.id AS permission_id
          FROM companies company
          JOIN roles role ON role.company_id = company.id
          JOIN default_role_permissions requested
            ON LOWER(BTRIM(role.role_name)) = LOWER(BTRIM(requested.role_name))
          JOIN public.permissions permission
            ON permission.permission_code = requested.permission_code
          WHERE role.status = 'ACTIVE'
            AND role.is_system_role = TRUE
        )
        SELECT COUNT(*)::INT AS missing_count
        FROM expected
        LEFT JOIN role_permissions assignment
          ON assignment.company_id = expected.company_id
         AND assignment.role_id = expected.role_id
         AND assignment.permission_id = expected.permission_id
        WHERE assignment.role_id IS NULL
      `,
      values,
    );
    const missingCount = verification.rows[0].missing_count;
    if (missingCount !== 0) {
      throw seedError(
        `Default role permission verification found ${missingCount} missing link(s).`,
      );
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return {
      companies: companyCount,
      standardRoles: roleNames.length,
      templatePermissionLinksPerCompany: assignments.length,
      insertedLinks: insertResult.rowCount,
      verifiedLinks: companyCount * assignments.length,
    };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

if (require.main === module) {
  seedDefaultCompanyRolePermissions()
    .then((result) => {
      console.log(JSON.stringify(result));
    })
    .catch((error) => {
      if (error.name === "DefaultCompanyRolePermissionSeedError") {
        console.error(error.message);
      } else {
        logSanitizedDatabaseError("Default company role permission seed failed", error);
      }
      process.exitCode = 1;
    });
}

module.exports = {
  loadDefaultRolePermissions,
  seedDefaultCompanyRolePermissions,
};
