const test = require("node:test");
const assert = require("node:assert/strict");
const { errorHandler } = require("../src/middleware/errorHandler");

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("does not expose unexpected server error details", () => {
  const response = responseRecorder();
  errorHandler(new Error("database credentials or SQL details"), {}, response, () => {});

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    success: false,
    message: "Internal server error",
  });
});

test("exposes the actionable Cloudinary configuration error", () => {
  const response = responseRecorder();
  const originalError = console.error;
  console.error = () => {};
  try {
    errorHandler(
      Object.assign(
        new Error("Company logo uploads are not configured on this backend."),
        { code: "CLOUDINARY_NOT_CONFIGURED", statusCode: 503 },
      ),
      {},
      response,
      () => {},
    );
  } finally {
    console.error = originalError;
  }

  assert.equal(response.statusCode, 503);
  assert.equal(
    response.body.message,
    "Company logo uploads are not configured on this backend.",
  );
});

test("logs redacted server diagnostics without request data or database details", () => {
  const response = responseRecorder();
  const output = [];
  const originalError = console.error;
  console.error = (...args) => output.push(args);

  try {
    const error = Object.assign(
      new Error("query failed password=do-not-log"),
      { code: "42P01", detail: "row values must not be logged" },
    );
    errorHandler(
      error,
      {
        method: "POST",
        path: "/api/vouchers",
        body: { remarks: "private request data" },
      },
      response,
      () => {},
    );
  } finally {
    console.error = originalError;
  }

  assert.equal(output.length, 1);
  assert.equal(output[0][0], "Unhandled API error");
  assert.deepEqual(output[0][1], {
    method: "POST",
    path: "/api/vouchers",
    code: "42P01",
    message: "query failed password=[redacted]",
  });
  assert.equal(JSON.stringify(output).includes("do-not-log"), false);
  assert.equal(JSON.stringify(output).includes("private request data"), false);
  assert.equal(JSON.stringify(output).includes("row values"), false);
  assert.equal(response.body.message, "Internal server error");
});

test("returns safe client error messages without diagnostic fields", () => {
  const response = responseRecorder();
  errorHandler(
    Object.assign(new Error("Company not found"), { statusCode: 404 }),
    {},
    response,
    () => {},
  );

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, {
    success: false,
    message: "Company not found",
  });
});
