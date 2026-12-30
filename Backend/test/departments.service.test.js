const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const { addStandardDepartments } = require("../src/modules/departments/department.service");

test("adds missing standard departments only for the current company", async () => {
  const originalConnect = pool.connect;
  const companyId = "company-1";
  const existingNames = new Set(["sales"]);
  const departmentsById = new Map();
  let departmentSequence = 0;
  let departmentId = 0;
  let releaseCount = 0;
  const client = {
    async query(sql, values = []) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim())) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("SELECT company_code FROM companies")) {
        assert.equal(values[0], companyId);
        return { rows: [{ company_code: "NXR001" }], rowCount: 1 };
      }
      if (sql.includes("SELECT LOWER(BTRIM(department_name))")) {
        assert.equal(values[0], companyId);
        return {
          rows: [...existingNames].map(normalized_name => ({ normalized_name })),
          rowCount: existingNames.size,
        };
      }
      if (sql.includes("INSERT INTO department_code_sequences")) {
        assert.equal(values[0], companyId);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("UPDATE department_code_sequences")) {
        assert.equal(values[0], companyId);
        departmentSequence += 1;
        return { rows: [{ last_number: departmentSequence }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO departments")) {
        assert.equal(values[0], companyId);
        departmentId += 1;
        const name = values[2];
        existingNames.add(name.toLowerCase());
        departmentsById.set(String(departmentId), {
          id: String(departmentId),
          department_code: values[1],
          department_name: name,
          manager_person_id: null,
          manager_name: null,
          description: "",
          status: "ACTIVE",
          employee_count: 0,
          default_roles: [],
        });
        return { rows: [{ id: String(departmentId) }], rowCount: 1 };
      }
      if (sql.includes("SELECT department.id")) {
        assert.equal(values[0], companyId);
        const department = departmentsById.get(String(values[1]));
        return { rows: department ? [department] : [], rowCount: department ? 1 : 0 };
      }
      if (sql.includes("INSERT INTO settings_audit_logs")) {
        assert.equal(values[0], companyId);
        return { rows: [], rowCount: 1 };
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
    release() {
      releaseCount += 1;
    },
  };
  pool.connect = async () => client;

  try {
    const firstResult = await addStandardDepartments(companyId);
    assert.deepEqual(
      firstResult.departments.map(department => department.departmentName),
      ["Administration", "Store", "Finance", "Human Resources"],
    );
    assert.equal(firstResult.addedCount, 4);
    assert.equal(firstResult.skippedCount, 1);

    const secondResult = await addStandardDepartments(companyId);
    assert.equal(secondResult.addedCount, 0);
    assert.equal(secondResult.skippedCount, 5);
    assert.equal(releaseCount, 2);
  } finally {
    pool.connect = originalConnect;
  }
});
