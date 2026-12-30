const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const lockName = `nexora-test-${crypto
  .createHash("sha256")
  .update(path.resolve(__dirname, "..", ".."))
  .digest("hex")
  .slice(0, 20)}.lock`;
const lockPath = path.join(os.tmpdir(), lockName);

function acquireSharedTestDatabaseLock() {
  try {
    fs.mkdirSync(lockPath);
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error(
        "The shared nexora_test database is already in use. Stop the other local database process before continuing.",
      );
    }
    throw new Error("Could not acquire the shared nexora_test database lock.");
  }

  const ownerPath = path.join(lockPath, "owner");
  let descriptor;
  try {
    descriptor = fs.openSync(ownerPath, "wx", 0o600);
    fs.writeFileSync(
      descriptor,
      JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
    );
    fs.closeSync(descriptor);
    descriptor = undefined;
  } catch {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try {
      fs.rmdirSync(lockPath);
    } catch {
      // Preserve the lock directory if cleanup cannot safely complete.
    }
    throw new Error("Could not initialize the shared nexora_test database lock.");
  }

  let released = false;
  return function releaseSharedTestDatabaseLock() {
    if (released) return;
    released = true;
    try {
      fs.unlinkSync(ownerPath);
      fs.rmdirSync(lockPath);
    } catch {
      throw new Error(
        "Could not release the shared nexora_test database lock; inspect the local lock before retrying.",
      );
    }
  };
}

module.exports = { acquireSharedTestDatabaseLock };
