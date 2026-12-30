const { performance } = require("node:perf_hooks");

const instrumentedPools = new WeakSet();
const instrumentedClients = new WeakSet();

function getPoolStats(pool) {
  const count = value => (Number.isFinite(value) ? value : null);
  return {
    totalCount: count(pool.totalCount),
    idleCount: count(pool.idleCount),
    waitingCount: count(pool.waitingCount),
  };
}

function isDatabaseTimeout(error) {
  return Boolean(
    error &&
      (error.code === "57014" ||
        (typeof error.message === "string" && /timeout|timed out/i.test(error.message))),
  );
}

function getErrorCode(error) {
  return error && typeof error.code === "string" && /^[A-Za-z0-9_]{1,16}$/.test(error.code)
    ? error.code
    : null;
}

function report(logger, pool, event, details) {
  logger({
    timestamp: new Date().toISOString(),
    event,
    ...details,
    pool: getPoolStats(pool),
  });
}

function instrumentClient(client, pool, logger, slowQueryMs) {
  if (instrumentedClients.has(client)) return;
  instrumentedClients.add(client);

  const originalQuery = client.query;
  client.query = function instrumentedQuery(...args) {
    const startedAt = performance.now();
    const finish = error => {
      const durationMs = Math.round(performance.now() - startedAt);
      if (error || durationMs >= slowQueryMs) {
        report(logger, pool, error ? "db.query.error" : "db.query.slow", {
          durationMs,
          errorCode: getErrorCode(error),
          timeout: isDatabaseTimeout(error),
        });
      }
    };

    const callbackIndex = args.findIndex(argument => typeof argument === "function");
    if (callbackIndex !== -1) {
      const callback = args[callbackIndex];
      args[callbackIndex] = function instrumentedQueryCallback(error, ...results) {
        finish(error);
        return callback.call(this, error, ...results);
      };
      try {
        return originalQuery.apply(this, args);
      } catch (error) {
        finish(error);
        throw error;
      }
    }

    let result;
    try {
      result = originalQuery.apply(this, args);
    } catch (error) {
      finish(error);
      throw error;
    }

    if (result && typeof result.then === "function") {
      return result.then(
        value => {
          finish();
          return value;
        },
        error => {
          finish(error);
          throw error;
        },
      );
    }
    return result;
  };
}

function instrumentPool(pool, options = {}) {
  if (instrumentedPools.has(pool)) return pool;
  instrumentedPools.add(pool);

  const slowAcquireMs = options.slowAcquireMs === undefined ? 1000 : options.slowAcquireMs;
  const slowQueryMs = options.slowQueryMs === undefined ? 1000 : options.slowQueryMs;
  const logger =
    options.logger ||
    (record => {
      const write = record.event.endsWith(".error") ? console.error : console.warn;
      write("Database diagnostic", record);
    });
  const originalConnect = pool.connect;

  pool.connect = function instrumentedConnect(...args) {
    const startedAt = performance.now();
    const finish = (error, client) => {
      const durationMs = Math.round(performance.now() - startedAt);
      if (error || durationMs >= slowAcquireMs) {
        report(logger, pool, error ? "db.pool.acquire.error" : "db.pool.acquire.slow", {
          durationMs,
          errorCode: getErrorCode(error),
          timeout: isDatabaseTimeout(error),
        });
      }
      if (client) instrumentClient(client, pool, logger, slowQueryMs);
    };
    const callbackIndex = args.findIndex(argument => typeof argument === "function");

    if (callbackIndex !== -1) {
      const callback = args[callbackIndex];
      args[callbackIndex] = function instrumentedConnectCallback(error, client, release) {
        finish(error, client);
        return callback.call(this, error, client, release);
      };
      try {
        return originalConnect.apply(this, args);
      } catch (error) {
        finish(error);
        throw error;
      }
    }

    let result;
    try {
      result = originalConnect.apply(this, args);
    } catch (error) {
      finish(error);
      throw error;
    }
    return Promise.resolve(result).then(
      client => {
        finish(null, client);
        return client;
      },
      error => {
        finish(error);
        throw error;
      },
    );
  };

  pool.on("error", error => {
    report(logger, pool, "db.pool.error", {
      errorCode: getErrorCode(error),
      timeout: isDatabaseTimeout(error),
    });
  });

  return pool;
}

module.exports = {
  getPoolStats,
  instrumentPool,
  isDatabaseTimeout,
};
