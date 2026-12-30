const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const backendRoot = path.resolve(__dirname, "..");

function runPoolModule(env, script) {
  const childEnv = {
    NODE_ENV: "production",
    NEXORA_DATABASE_VERIFICATION: "1",
    NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE: "test_runtime",
    NEXORA_EXPECTED_PRODUCTION_HOST: "prod.example",
    NEXORA_EXPECTED_PRODUCTION_DATABASE: "main",
  };
  for (const name of ["PATH", "SystemRoot", "TEMP", "TMP"]) {
    if (process.env[name]) {
      childEnv[name] = process.env[name];
    }
  }
  Object.assign(childEnv, env);

  return spawnSync(process.execPath, ["-e", script], {
    cwd: backendRoot,
    env: childEnv,
    encoding: "utf8",
  });
}

function loadFailureScript() {
  return `
    try {
      require("./src/config/database");
      console.log(JSON.stringify({ loaded: true }));
      process.exitCode = 1;
    } catch (error) {
      console.log(JSON.stringify({ loaded: false, message: error.message }));
    }
  `;
}

test("shared pool requires an explicit supported target", () => {
  const missingTarget = runPoolModule(
    { DATABASE_URL: "postgresql://fake:fake@prod.example/main" },
    loadFailureScript(),
  );
  assert.equal(missingTarget.status, 0);
  assert.match(JSON.parse(missingTarget.stdout).message, /NEXORA_DATABASE_TARGET/);

  const invalidTarget = runPoolModule(
    {
      NEXORA_DATABASE_TARGET: "preview",
      DATABASE_URL: "postgresql://fake:fake@prod.example/main",
    },
    loadFailureScript(),
  );
  assert.equal(invalidTarget.status, 0);
  assert.match(JSON.parse(invalidTarget.stdout).message, /NEXORA_DATABASE_TARGET/);
});

test("runtime role verification fails before constructing a pool when role is absent", () => {
  const result = runPoolModule(
    {
      NEXORA_DATABASE_VERIFICATION: "1",
      NEXORA_DATABASE_TARGET: "production",
      DATABASE_URL: "postgresql://fake-user:fake-password@prod.example/main",
      NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE: "",
    },
    `
      const pg = require("pg");
      let constructionCount = 0;
      const OriginalPool = pg.Pool;
      const SpyPool = new Proxy(OriginalPool, {
        construct(target, args, newTarget) {
          constructionCount += 1;
          return Reflect.construct(target, args, newTarget);
        },
      });
      Object.defineProperty(pg, "Pool", {
        configurable: true,
        writable: true,
        value: SpyPool,
      });

      try {
        require("./src/config/createDatabasePool").createDatabasePool();
      } catch (error) {
        console.log(JSON.stringify({
          constructionCount,
          message: error.message,
          spyInstalled: pg.Pool === SpyPool,
        }));
      }
    `,
  );

  assert.equal(result.status, 0);
  const resultObject = JSON.parse(result.stdout);
  assert.equal(resultObject.spyInstalled, true);
  assert.equal(resultObject.constructionCount, 0);
  assert.match(
    resultObject.message,
    /NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE is required/,
  );
});

test("shared pool uses a 15-second default connection timeout", () => {
  const result = runPoolModule(
    {
      NEXORA_DATABASE_TARGET: "production",
      DATABASE_URL: "postgresql://fake-user:fake-password@prod.example/main",
    },
    `
      const pool = require("./src/config/database");
      const timeout = pool.options.connectionTimeoutMillis;
      pool.end().then(() => console.log(JSON.stringify({ timeout })));
    `,
  );

  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { timeout: 15000 });
});

test("connectivity probe releases its client after success and query failure", async () => {
  const result = runPoolModule(
    {
      NEXORA_DATABASE_TARGET: "production",
      DATABASE_URL: "postgresql://fake-user:fake-password@prod.example/main",
    },
    `
      (async () => {
        const pool = require("./src/config/database");
        let releases = 0;
        let shouldFail = false;
        pool.connect = async () => ({
          query: async () => {
            if (shouldFail) throw new Error("simulated query failure");
          },
          release: () => { releases += 1; },
        });

        await pool.testDatabaseConnection();
        shouldFail = true;
        let failureMessage = "";
        try {
          await pool.testDatabaseConnection();
        } catch (error) {
          failureMessage = error.message;
        }
        await pool.end();
        console.log(JSON.stringify({ releases, failureMessage }));
      })().catch(() => {
        console.log(JSON.stringify({ unexpectedFailure: true }));
        process.exitCode = 1;
      });
    `,
  );

  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    releases: 2,
    failureMessage: "Database connectivity check failed.",
  });
});

test("production pool refuses an expected identity mismatch before connection", () => {
  const result = runPoolModule(
    {
      NEXORA_DATABASE_TARGET: "production",
      DATABASE_URL:
        "postgresql://fake-user:fake-password@prod.example/main",
      NEXORA_EXPECTED_PRODUCTION_HOST: "different.example",
    },
    loadFailureScript(),
  );

  assert.equal(result.status, 0);
  assert.match(
    JSON.parse(result.stdout).message,
    /production URL host does not match NEXORA_EXPECTED_PRODUCTION_HOST/,
  );
});

test("pool and connectivity-check errors do not log connection details", async () => {
  const result = runPoolModule(
    {
      NEXORA_DATABASE_TARGET: "production",
      DATABASE_URL: "postgresql://fake-user:fake-password@prod.example/main",
    },
    `
      (async () => {
        const pool = require("./src/config/database");
        const output = [];
        console.error = (...args) => output.push(args);
        const error = new Error("postgresql://private-user:private-password@hidden.example/db");
        error.code = "ECONNREFUSED";
        pool.emit("error", error);
        pool.connect = async () => { throw error; };

        let probeMessage = "";
        let probeCode = "";
        try {
          await pool.testDatabaseConnection();
        } catch (probeError) {
          probeMessage = probeError.message;
          probeCode = probeError.code;
        }
        await pool.end();
        console.log(JSON.stringify({ output, probeMessage, probeCode }));
      })().catch(() => {
        console.log(JSON.stringify({ unexpectedFailure: true }));
        process.exitCode = 1;
      });
    `,
  );

  assert.equal(result.status, 0);
  const resultObject = JSON.parse(result.stdout);
  assert.equal(resultObject.output.length, 1);
  assert.equal(resultObject.output[0][0], "Database diagnostic");
  assert.equal(resultObject.output[0][1].event, "db.pool.error");
  assert.equal(resultObject.output[0][1].errorCode, "ECONNREFUSED");
  assert.deepEqual(resultObject.output[0][1].pool, {
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
  });
  assert.equal(resultObject.probeMessage, "Database connectivity check failed.");
  assert.equal(resultObject.probeCode, "ECONNREFUSED");
  assert.equal(result.stdout.includes("private-password"), false);
  assert.equal(result.stdout.includes("hidden.example"), false);
});
