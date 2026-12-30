const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const service = require("../src/modules/business-entities/entity.service");

test("organization code preview uses the higher sequence or existing role code", async () => {
  const originalQuery = pool.query;
  const queries = [];
  pool.query = async (sql, values = []) => {
    queries.push({ sql, values });
    if (sql.includes("SELECT company_code FROM companies")) {
      return { rows: [{ company_code: "C042" }], rowCount: 1 };
    }
    if (sql.includes("FROM organization_business_roles")) {
      return { rows: [{ highest_number: "27" }], rowCount: 1 };
    }
    if (sql.includes("FROM business_entity_code_sequences")) {
      return { rows: [{ last_number: "29" }], rowCount: 1 };
    }
    assert.fail(`Unexpected query: ${sql}`);
  };

  try {
    const result = await service.getNextOrganizationCode("42", "customer");

    assert.deepEqual(result, {
      roleType: "CUSTOMER",
      organizationCode: "CUS-C042-00030",
    });
    assert.equal(queries[1].values[0], "42");
    assert.match(queries[1].sql, /organization_code/);
    assert.match(queries[2].sql, /entity_type = 'ORGANIZATION'/);
  } finally {
    pool.query = originalQuery;
  }
});

test("organization code preview rejects roles that cannot be assigned to organizations", async () => {
  const originalQuery = pool.query;
  let queryCount = 0;
  pool.query = async () => {
    queryCount += 1;
    return { rows: [], rowCount: 0 };
  };

  try {
    await assert.rejects(
      service.getNextOrganizationCode("42", "EMPLOYEE"),
      error => error.statusCode === 400,
    );
    assert.equal(queryCount, 0);
  } finally {
    pool.query = originalQuery;
  }
});

test("concurrent organization creates allocate distinct sequential codes", async () => {
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  const organizationRows = new Map();
  const roleCodes = [];
  let nextId = 0;
  let lastNumber = 0n;
  let releaseCount = 0;

  pool.query = async (sql, values = []) => {
    assert.match(sql, /FROM organizations organization/);
    const row = organizationRows.get(String(values[1]));
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  };
  pool.connect = async () => ({
    async query(sql, values = []) {
      const query = sql.trim();
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) {
        return { rows: [], rowCount: 0 };
      }
      if (query.includes("SELECT company_code FROM companies")) {
        return { rows: [{ company_code: "C042" }], rowCount: 1 };
      }
      if (query.includes("FROM organization_business_roles") && query.includes("regexp_match")) {
        const highest = roleCodes.reduce((value, code) => {
          const number = BigInt(code.match(/([0-9]+)$/)[1]);
          return number > value ? number : value;
        }, 0n);
        return { rows: [{ highest_number: highest.toString() }], rowCount: 1 };
      }
      if (query.includes("INSERT INTO business_entity_code_sequences")) {
        return { rows: [], rowCount: 1 };
      }
      if (query.includes("UPDATE business_entity_code_sequences")) {
        assert.match(query, /GREATEST\(last_number, \$4::BIGINT\) \+ 1/);
        const highest = BigInt(values[3]);
        lastNumber = (lastNumber > highest ? lastNumber : highest) + 1n;
        return { rows: [{ last_number: lastNumber.toString() }], rowCount: 1 };
      }
      if (query.includes("INSERT INTO organizations")) {
        const id = String(++nextId);
        organizationRows.set(id, {
          id,
          company_id: values[0],
          organization_code: values[1],
          organization_name: values[2],
        });
        return { rows: [{ id }], rowCount: 1 };
      }
      if (query.includes("SELECT role_type, role_code FROM organization_business_roles")) {
        return { rows: [], rowCount: 0 };
      }
      if (query.includes("INSERT INTO organization_business_roles")) {
        roleCodes.push(values[3]);
        return { rows: [], rowCount: 1 };
      }
      if (query.includes("UPDATE organizations SET organization_code")) {
        organizationRows.get(String(values[1])).organization_code = values[0];
        return { rows: [], rowCount: 1 };
      }
      if (query.includes("UPDATE organization_business_roles")) {
        return { rows: [], rowCount: 0 };
      }
      if (query.includes("DELETE FROM business_entity_category_assignments")) {
        return { rows: [], rowCount: 0 };
      }
      assert.fail(`Unexpected query: ${query}`);
    },
    release() {
      releaseCount += 1;
    },
  });

  try {
    const results = await Promise.all([
      service.createOrganization("42", {
        organizationName: "First Organization",
        businessRoles: ["CUSTOMER"],
      }),
      service.createOrganization("42", {
        organizationName: "Second Organization",
        businessRoles: ["CUSTOMER"],
      }),
    ]);

    assert.deepEqual(
      results.map(result => result.organizationCode).sort(),
      ["CUS-C042-00001", "CUS-C042-00002"],
    );
    assert.equal(new Set(results.map(result => result.organizationCode)).size, 2);
    assert.equal(releaseCount, 2);
  } finally {
    pool.query = originalQuery;
    pool.connect = originalConnect;
  }
});
