const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createRecoveryBranch,
  getRecoveryStatus,
} = require("../src/modules/neon-recovery/recovery.service");

const pointInTime = "2026-01-01T11:00:00.000Z";
const env = {
  NEON_API_KEY: "test-neon-api-key",
  NEON_PROJECT_ID: "test-project",
  NEXORA_NEON_RECOVERY_PARENT_BRANCH_ID: "br-main-test",
};

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    },
  };
}

test("reports only missing configuration names without calling Neon", async () => {
  let fetchCount = 0;
  const result = await getRecoveryStatus({
    env: { NEON_PROJECT_ID: "test-project" },
    fetchImpl: async () => {
      fetchCount += 1;
    },
  });

  assert.deepEqual(result, {
    configured: false,
    missingConfiguration: [
      "NEON_API_KEY",
      "NEXORA_NEON_RECOVERY_PARENT_BRANCH_ID",
    ],
    projectId: null,
    sourceBranch: null,
    branches: [],
  });
  assert.equal(fetchCount, 0);
});

test("lists sanitized Neon branch metadata and resolves the configured source", async () => {
  const calls = [];
  const pages = [
    {
      branches: [{
        id: "br-main-test",
        name: "main",
        current_state: "ready",
        default: true,
        endpoint: { connection_uri: "must-not-be-returned" },
      }],
      pagination: { next: "next-page" },
    },
    {
      branches: [{
        id: "br-recovery-test",
        name: "nexora-recovery-test",
        parent_id: "br-main-test",
        parent_timestamp: pointInTime,
        current_state: "ready",
        created_at: pointInTime,
      }],
    },
  ];
  const result = await getRecoveryStatus({
    env,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return jsonResponse(pages[calls.length - 1]);
    },
  });

  assert.equal(result.configured, true);
  assert.equal(result.projectId, "test-project");
  assert.deepEqual(result.sourceBranch, {
    id: "br-main-test",
    name: "main",
    parentId: null,
    parentTimestamp: null,
    currentState: "ready",
    createdAt: null,
    isDefault: true,
    isPrimary: false,
  });
  assert.equal(result.branches.length, 2);
  assert.equal("endpoint" in result.branches[0], false);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/projects\/test-project\/branches\?limit=100/);
  assert.match(calls[1].url, /cursor=next-page/);
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-neon-api-key");
});

test("refuses unconfirmed branch creation without side effects", async () => {
  let fetchCount = 0;
  await assert.rejects(
    createRecoveryBranch({
      pointInTime,
      confirmed: false,
      superAdmin: { id: "admin-1" },
      env,
      fetchImpl: async () => {
        fetchCount += 1;
      },
      pool: { query: async () => {} },
    }),
    /branch creation is disabled/,
  );
  assert.equal(fetchCount, 0);
});

test("refuses confirmed branch creation before audit or Neon requests", async () => {
  let auditCount = 0;
  let fetchCount = 0;
  await assert.rejects(
    createRecoveryBranch({
    pointInTime,
    confirmed: true,
    superAdmin: { id: "admin-1" },
    env,
    pool: {
      async query() {
        auditCount += 1;
      },
    },
    fetchImpl: async () => {
      fetchCount += 1;
    },
    }),
    (error) => {
      assert.equal(error.statusCode, 410);
      assert.match(error.message, /branch creation is disabled/);
      return true;
    },
  );
  assert.equal(auditCount, 0);
  assert.equal(fetchCount, 0);
});

test("does not expose provider response bodies or credentials in API errors", async () => {
  await assert.rejects(
    getRecoveryStatus({
      env,
      fetchImpl: async () => jsonResponse({
        message: "private provider detail",
        api_key: "test-neon-api-key",
      }, 403),
    }),
    error => {
      assert.match(error.message, /rejected the configured API credential/);
      assert.equal(error.message.includes("private provider detail"), false);
      assert.equal(error.message.includes("test-neon-api-key"), false);
      return true;
    },
  );
});
