const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateAccessControlRoles,
  validateAccessControlSync,
  validateAccessControlUsers,
} = require("../src/modules/access-control/accessControl.validation");

const payload = {
  roles: [{ name: "HR Manager" }],
  users: [{
    username: "hruser",
    fullName: "HR User",
    roleNames: ["HR Manager"],
    personId: "42",
  }],
};

test("accepts a user linked to an existing person ID", () => {
  assert.equal(validateAccessControlSync(payload), null);
});

test("rejects invalid or out-of-range linked employee IDs", () => {
  assert.match(
    validateAccessControlSync({
      ...payload,
      users: [{ ...payload.users[0], personId: "0" }],
    }),
    /person ID/,
  );
  assert.match(
    validateAccessControlSync({
      ...payload,
      users: [{ ...payload.users[0], personId: "9223372036854775808" }],
    }),
    /person ID/,
  );
});

test("validates scoped role and user synchronization payloads", () => {
  assert.equal(
    validateAccessControlRoles({
      roles: [{
        id: "3",
        name: "HR Manager",
        permissions: { employees: { view: true, edit: false } },
      }],
    }),
    null,
  );
  assert.equal(validateAccessControlUsers({ users: payload.users }), null);
  assert.match(
    validateAccessControlRoles({ roles: [], users: [] }),
    /roles array/,
  );
  assert.match(
    validateAccessControlUsers({ users: payload.users, roles: [] }),
    /users array/,
  );
});

test("accepts sparse permission maps when synchronizing roles", () => {
  assert.equal(
    validateAccessControlRoles({
      roles: [{
        name: "Test Admin",
        permissions: { dashboard: { view: true } },
      }],
    }),
    null,
  );
});

test("accepts company role IDs and rejects invalid IDs", () => {
  const user = {
    username: "hruser",
    fullName: "HR User",
    roleIds: ["3", "4"],
    personId: "42",
  };
  assert.equal(validateAccessControlUsers({ users: [user] }), null);
  assert.match(
    validateAccessControlUsers({
      users: [{ ...user, roleIds: ["0"] }],
    }),
    /valid role names or IDs/,
  );
  assert.match(
    validateAccessControlUsers({
      users: [{ ...user, roleIds: ["3", "3"] }],
    }),
    /valid role names or IDs/,
  );
});
