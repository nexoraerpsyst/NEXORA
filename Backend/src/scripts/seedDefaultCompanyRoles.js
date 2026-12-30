const pool = require("../config/database");
const { logSanitizedDatabaseError } = require("../config/createDatabasePool");
const {
  assertProductionWriteAuthorization,
} = require("../config/productionWriteAuthorization");

const defaultRoles = [
  "Super Administrator",
  "System Administrator",
  "General Manager",
  "Finance Manager",
  "Accountant",
  "Sales Manager",
  "Sales Officer",
  "Inventory Manager",
  "Inventory Officer",
  "HR Manager",
  "Auditor",
  "Custom Role",
].map((roleName) => ({
  roleCode: `ROLE-${roleName.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
  roleName,
  description:
    roleName === "Custom Role"
      ? "Configure this role for your organization."
      : `${roleName} access profile`,
}));

function seedError(message) {
  const error = new Error(message);
  error.name = "DefaultCompanyRoleSeedError";
  return error;
}

async function seedDefaultCompanyRoles() {
  assertProductionWriteAuthorization();
  let client;
  let transactionStarted = false;

  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionStarted = true;

    const columnResult = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'roles'
    `);
    const columns = new Set(columnResult.rows.map((row) => row.column_name));
    const requiredColumns = [
      "company_id",
      "role_code",
      "role_name",
      "description",
      "is_system_role",
      "status",
    ];
    const missingColumns = requiredColumns.filter((column) => !columns.has(column));
    if (missingColumns.length > 0) {
      throw seedError("The roles table is missing required columns for the default role seed.");
    }

    const companiesResult = await client.query(
      "SELECT COUNT(*)::INT AS total FROM companies",
    );
    const companyCount = companiesResult.rows[0].total;
    if (companyCount === 0) {
      throw seedError("No companies exist; default roles were not inserted.");
    }

    const values = [];
    const roleValues = defaultRoles.map((role, index) => {
      const offset = index * 3;
      values.push(role.roleCode, role.roleName, role.description);
      return `($${offset + 1}::TEXT, $${offset + 2}::TEXT, $${offset + 3}::TEXT)`;
    });

    const insertResult = await client.query(
      `
        WITH default_roles(role_code, role_name, description) AS (
          VALUES ${roleValues.join(",\n")}
        )
        INSERT INTO roles (
          company_id, role_code, role_name, description, is_system_role, status
        )
        SELECT company.id, default_roles.role_code, default_roles.role_name,
               default_roles.description, TRUE, 'ACTIVE'
        FROM companies company
        CROSS JOIN default_roles
        WHERE NOT EXISTS (
          SELECT 1
          FROM roles existing
          WHERE existing.company_id = company.id
            AND LOWER(BTRIM(existing.role_name)) =
                LOWER(BTRIM(default_roles.role_name))
        )
        ON CONFLICT (company_id, role_code) DO NOTHING
        RETURNING company_id, role_name
      `,
      values,
    );

    const verification = await client.query(
      `
        WITH default_roles(role_name) AS (
          SELECT UNNEST($1::TEXT[])
        )
        SELECT company.id, default_roles.role_name
        FROM companies company
        CROSS JOIN default_roles
        LEFT JOIN roles existing
          ON existing.company_id = company.id
         AND LOWER(BTRIM(existing.role_name)) =
             LOWER(BTRIM(default_roles.role_name))
        GROUP BY company.id, default_roles.role_name
        HAVING COUNT(existing.id) <> 1
            OR COUNT(existing.id) FILTER (
                 WHERE existing.status = 'ACTIVE'
                   AND existing.is_system_role = TRUE
               ) <> 1
      `,
      [defaultRoles.map((role) => role.roleName)],
    );
    if (verification.rowCount > 0) {
      throw seedError(
        `Default role verification failed for ${verification.rowCount} company-role pair(s); the transaction was rolled back.`,
      );
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return {
      companies: companyCount,
      rolesPerCompany: defaultRoles.length,
      insertedRows: insertResult.rowCount,
      verifiedRows: companyCount * defaultRoles.length,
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
  seedDefaultCompanyRoles()
    .then((result) => {
      console.log(JSON.stringify(result));
    })
    .catch((error) => {
      if (error.name === "DefaultCompanyRoleSeedError") {
        console.error(error.message);
      } else {
        logSanitizedDatabaseError("Default company role seed failed", error);
      }
      process.exitCode = 1;
    });
}

module.exports = { defaultRoles, seedDefaultCompanyRoles };
