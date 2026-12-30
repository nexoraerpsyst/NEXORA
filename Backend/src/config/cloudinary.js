const { createHash } = require("node:crypto");
const { readProductionEnvironment } = require("../scripts/productionServerEnvironment");

const COMPANY_LOGO_FOLDER = "nexora/company-logos";
const CLOUDINARY_ENVIRONMENT_KEYS = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];

function createCompanyLogoUploadSignature(
  environment = process.env,
  now = Date.now(),
  fallbackEnvironment,
) {
  const needsFallback = CLOUDINARY_ENVIRONMENT_KEYS.some(
    (key) => !environment[key]?.trim(),
  );
  const fileEnvironment =
    fallbackEnvironment ||
    (environment === process.env && needsFallback
      ? readProductionEnvironment()
      : {});
  const cloudName =
    environment.CLOUDINARY_CLOUD_NAME?.trim() ||
    fileEnvironment.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey =
    environment.CLOUDINARY_API_KEY?.trim() ||
    fileEnvironment.CLOUDINARY_API_KEY?.trim();
  const apiSecret =
    environment.CLOUDINARY_API_SECRET?.trim() ||
    fileEnvironment.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw Object.assign(
      new Error(
        "Company logo uploads are not configured on this backend. Configure the Cloudinary environment variables and restart the backend.",
      ),
      { code: "CLOUDINARY_NOT_CONFIGURED", statusCode: 503 },
    );
  }

  const timestamp = Math.floor(now / 1000);
  const parameters = {
    folder: COMPANY_LOGO_FOLDER,
    timestamp,
  };
  const signatureString = Object.entries(parameters)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const signature = createHash("sha1")
    .update(`${signatureString}${apiSecret}`)
    .digest("hex");

  return {
    cloudName,
    apiKey,
    folder: COMPANY_LOGO_FOLDER,
    timestamp,
    signature,
  };
}

module.exports = {
  createCompanyLogoUploadSignature,
};
