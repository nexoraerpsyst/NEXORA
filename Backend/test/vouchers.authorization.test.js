const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");
const pool = require("../src/config/database");
const { authorizeVoucherAction } = require("../src/modules/vouchers/voucher.authorization");

test("approval and posting check their own permissions instead of edit permission", async () => {
  const originalQuery = pool.query;
  const observed = [];
  pool.query = async (_sql, values) => {
    observed.push(values[2]);
    return { rows: [{ "?column?": 1 }], rowCount: 1 };
  };
  try {
    for (const action of ["view", "create", "edit", "delete", "approve", "post"]) {
      const req = {
        companyAdmin: { role: "COMPANY_USER", company_id: "1", id: "2" },
        params: {},
        query: {},
        body: {},
      };
      await new Promise((resolve, reject) => {
        authorizeVoucherAction(action)(req, {
          status(code) {
            return { json: (body) => reject(new Error(`${code}: ${body.message}`)) };
          },
        }, (error) => error ? reject(error) : resolve());
      });
    }
  } finally {
    pool.query = originalQuery;
  }
  assert.deepEqual(observed, [
    "voucher:view",
    "voucher:create",
    "voucher:edit",
    "voucher:delete",
    "voucher:approve",
    "voucher:post",
  ]);
  assert.notEqual(observed[4], observed[2]);
  assert.notEqual(observed[5], observed[2]);
});
