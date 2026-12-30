const crypto = require("crypto");

function secureSegment(length = 4) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(length);
  let segment = "";

  for (let index = 0; index < length; index += 1) {
    segment += alphabet[bytes[index] % alphabet.length];
  }

  return segment;
}

function generateVerificationCode(companyCode) {
  return `NXR-${secureSegment(4)}-${secureSegment(4)}-${companyCode}`;
}

module.exports = { generateVerificationCode };
