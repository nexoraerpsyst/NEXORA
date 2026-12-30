

const readline = require("node:readline");
const bcrypt = require("bcrypt");
const pool = require("../config/database");
const { logSanitizedDatabaseError } = require("../config/createDatabasePool");
const {
  assertProductionWriteAuthorization,
} = require("../config/productionWriteAuthorization");

const SAFE_RESET_ERRORS = new Set([
  "Run this command in an interactive terminal to enter the password securely",
  "Password reset cancelled",
  "Password must contain at least 4 characters",
  "Password must not exceed 72 UTF-8 bytes",
  "A username or email is required",
  "No Super Admin account matches that username or email",
  "More than one account matches; use a unique username",
  "The selected Super Admin account is not active",
  "The passwords do not match",
  "The selected Super Admin account is no longer active",
]);

function ask(question) {
  const prompt = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    prompt.question(question, (answer) => {
      prompt.close();
      resolve(answer.trim());
    });
  });
}

function askHidden(question) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    return Promise.reject(
      new Error("Run this command in an interactive terminal to enter the password securely"),
    );
  }

  process.stdin.setEncoding("utf8");
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdout.write(question);

  return new Promise((resolve, reject) => {
    let value = "";

    function finish(error) {
      process.stdin.removeListener("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    }

    function onData(chunk) {
      for (const character of chunk) {
        if (character === "\u0003") {
          finish(new Error("Password reset cancelled"));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u0008" || character === "\u007f") {
          const characters = Array.from(value);
          if (characters.length > 0) {
            characters.pop();
            value = characters.join("");
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (character >= " ") {
          value += character;
          process.stdout.write("*");
        }
      }
    }

    process.stdin.on("data", onData);
  });
}

function validatePassword(password) {
  if (password.length < 4) {
    return "Password must contain at least 4 characters";
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    return "Password must not exceed 72 UTF-8 bytes";
  }
  return null;
}

async function findAccount(identifier) {
  const result = await pool.query(
    `
      SELECT id, admin_code, full_name, username, status
      FROM super_admins
      WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)
    `,
    [identifier],
  );

  if (result.rowCount === 0) {
    throw new Error("No Super Admin account matches that username or email");
  }
  if (result.rowCount > 1) {
    throw new Error("More than one account matches; use a unique username");
  }
  if (result.rows[0].status !== "ACTIVE") {
    throw new Error("The selected Super Admin account is not active");
  }

  return result.rows[0];
}

async function updateAccountPassword(adminId, adminCode, password) {
  assertProductionWriteAuthorization();
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const account = await client.query(
      "SELECT id, status FROM super_admins WHERE id = $1 FOR UPDATE",
      [adminId],
    );
    if (account.rowCount === 0 || account.rows[0].status !== "ACTIVE") {
      throw new Error("The selected Super Admin account is no longer active");
    }

    await client.query(
      "UPDATE super_admins SET password_hash = $1, updated_at = NOW() WHERE id = $2",
      [passwordHash, adminId],
    );
    await client.query(
      `
        UPDATE super_admin_sessions
        SET revoked_at = NOW()
        WHERE super_admin_id = $1 AND revoked_at IS NULL
      `,
      [adminId],
    );
    await client.query(
      `
        UPDATE super_admin_password_reset_tokens
        SET used_at = NOW()
        WHERE super_admin_id = $1 AND used_at IS NULL
      `,
      [adminId],
    );
    await client.query(
      `
        INSERT INTO super_admin_audit_logs (action, module, description)
        VALUES (
          'PASSWORD_RESET',
          'AUTHENTICATION',
          'Local password reset for Super Admin account ' || $1
        )
      `,
      [adminCode],
    );

    await client.query("COMMIT");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
      transactionStarted = false;
    }
    throw error;
  } finally {
    client.release();
  }
}

async function run() {
  try {
    assertProductionWriteAuthorization();
    const identifier = await ask("Super Admin username or email: ");
    if (!identifier) throw new Error("A username or email is required");

    const account = await findAccount(identifier);
    console.log(
      `Selected active account: ${account.full_name} (${account.username}, ${account.admin_code})`,
    );
    const confirmation = await ask('Type RESET to confirm: ');
    if (confirmation !== "RESET") {
      throw new Error("Password reset cancelled");
    }

    const password = await askHidden("New password (minimum 4 characters): ");
    const validationError = validatePassword(password);
    if (validationError) throw new Error(validationError);

    const confirmationPassword = await askHidden("Confirm new password: ");
    if (password !== confirmationPassword) {
      throw new Error("The passwords do not match");
    }

    await updateAccountPassword(account.id, account.admin_code, password);
    console.log("Password updated. Existing sessions and reset links were revoked.");
  } catch (error) {
    if (SAFE_RESET_ERRORS.has(error.message)) {
      console.error(`Password reset failed: ${error.message}`);
    } else {
      logSanitizedDatabaseError("Password reset failed", error);
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  run();
}

module.exports = { validatePassword };
