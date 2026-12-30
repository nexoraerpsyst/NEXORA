const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const {
  createCompanyLogoUploadSignature,
} = require("../src/config/cloudinary");

test("creates a signed upload configuration without returning the API secret", () => {
  const configuration = createCompanyLogoUploadSignature(
    {
      CLOUDINARY_CLOUD_NAME: "example-cloud",
      CLOUDINARY_API_KEY: "example-key",
      CLOUDINARY_API_SECRET: "example-secret",
    },
    1_700_000_000_000,
  );
  const expectedSignature = createHash("sha1")
    .update(
      "folder=nexora/company-logos&timestamp=1700000000example-secret",
    )
    .digest("hex");

  assert.deepEqual(configuration, {
    cloudName: "example-cloud",
    apiKey: "example-key",
    folder: "nexora/company-logos",
    timestamp: 1700000000,
    signature: expectedSignature,
  });
  assert.equal("apiSecret" in configuration, false);
});

test("refuses to sign uploads when Cloudinary credentials are incomplete", () => {
  assert.throws(
    () => createCompanyLogoUploadSignature({
      CLOUDINARY_CLOUD_NAME: "example-cloud",
      CLOUDINARY_API_KEY: "example-key",
    }),
    error => error.statusCode === 503 &&
      error.code === "CLOUDINARY_NOT_CONFIGURED" &&
      /not configured/.test(error.message),
  );
});

test("fills missing process credentials from the allowlisted environment file", () => {
  const configuration = createCompanyLogoUploadSignature(
    {
      CLOUDINARY_CLOUD_NAME: "example-cloud",
      CLOUDINARY_API_KEY: "example-key",
    },
    1_700_000_000_000,
    { CLOUDINARY_API_SECRET: "example-secret" },
  );

  assert.equal(configuration.cloudName, "example-cloud");
  assert.equal(configuration.apiKey, "example-key");
  assert.equal(configuration.timestamp, 1700000000);
  assert.ok(configuration.signature);
});
