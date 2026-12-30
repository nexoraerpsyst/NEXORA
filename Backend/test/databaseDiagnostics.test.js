const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { instrumentPool } = require("../src/config/databaseDiagnostics");

function createPool(connect) {
  const pool = new EventEmitter();
  pool.totalCount = 2;
  pool.idleCount = 1;
  pool.waitingCount = 0;
  pool.connect = connect;
  return pool;
}

test("connection acquisition timeout is logged with pool counters and propagated", async () => {
  const records = [];
  const error = new Error("Connection terminated due to connection timeout");
  error.cause = new Error("connection failure details");
  let connectCount = 0;
  const pool = createPool(async () => {
    connectCount += 1;
    throw error;
  });
  instrumentPool(pool, { logger: record => records.push(record) });

  await assert.rejects(pool.connect(), error);

  assert.equal(connectCount, 1);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0], {
    timestamp: records[0].timestamp,
    event: "db.pool.acquire.error",
    durationMs: records[0].durationMs,
    errorCode: null,
    timeout: true,
    pool: { totalCount: 2, idleCount: 1, waitingCount: 0 },
  });
  assert.equal(JSON.stringify(records).includes("connection failure details"), false);
});

test("callback-based acquisition failures are diagnosed and passed to callers", async () => {
  const records = [];
  const failure = new Error("Connection terminated due to connection timeout");
  const pool = createPool(callback => callback(failure));
  instrumentPool(pool, { logger: record => records.push(record) });

  const received = await new Promise(resolve => {
    pool.connect(error => resolve(error));
  });

  assert.equal(received, failure);
  assert.equal(records.length, 1);
  assert.equal(records[0].event, "db.pool.acquire.error");
  assert.equal(records[0].timeout, true);
});

test("query diagnostics report failures and slow execution without query text", async () => {
  const records = [];
  let releases = 0;
  const client = {
    query: async sql => {
      if (sql === "private query text") {
        const error = new Error("statement timeout");
        error.code = "57014";
        throw error;
      }
      return { rows: [] };
    },
    release() {
      releases += 1;
    },
  };
  const pool = createPool(async () => client);
  instrumentPool(pool, {
    logger: record => records.push(record),
    slowQueryMs: 0,
  });

  const successfulClient = await pool.connect();
  try {
    await successfulClient.query("SELECT 1");
  } finally {
    successfulClient.release();
  }

  const failingClient = await pool.connect();
  try {
    await assert.rejects(failingClient.query("private query text"), /statement timeout/);
  } finally {
    failingClient.release();
  }

  assert.equal(releases, 2);
  assert.deepEqual(
    records.map(record => record.event),
    ["db.query.slow", "db.query.error"],
  );
  assert.equal(records[1].errorCode, "57014");
  assert.equal(records[1].timeout, true);
  assert.equal(JSON.stringify(records).includes("private query text"), false);
});

test("pool error events include safe counters without exposing error messages", () => {
  const records = [];
  const pool = createPool(async () => ({}));
  instrumentPool(pool, { logger: record => records.push(record) });
  const error = new Error("postgresql://private-user:private-password@hidden.example/db");
  error.code = "ECONNRESET";

  pool.emit("error", error);

  assert.equal(records.length, 1);
  assert.equal(records[0].event, "db.pool.error");
  assert.equal(records[0].errorCode, "ECONNRESET");
  assert.deepEqual(records[0].pool, {
    totalCount: 2,
    idleCount: 1,
    waitingCount: 0,
  });
  assert.equal(JSON.stringify(records).includes("private-password"), false);
  assert.equal(JSON.stringify(records).includes("hidden.example"), false);
});
