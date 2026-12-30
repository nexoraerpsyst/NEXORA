const nodemailer = require("nodemailer");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function createEmailTransport() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || "true") === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

async function sendPasswordResetEmail(email, fullName, resetUrl) {
  if (!process.env.EMAIL_FROM) {
    throw Object.assign(new Error("A verified EMAIL_FROM sender is required"), {
      code: "EMAIL_FROM_NOT_CONFIGURED",
      statusCode: 503,
    });
  }

  const transport = createEmailTransport();
  if (!transport) {
    throw Object.assign(new Error("Email service is not configured"), {
      statusCode: 503,
    });
  }

  const safeName = escapeHtml(fullName || "Super Admin");
  const safeResetUrl = escapeHtml(resetUrl);

  try {
    await transport.sendMail({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: "NEXORA Super Admin Password Reset",
      text: [
        `Hello ${fullName || "Super Admin"},`,
        "",
        "We received a request to reset your NEXORA Super Admin password.",
        `Reset your password: ${resetUrl}`,
        "",
        "This link expires in 15 minutes.",
        "If you did not request this reset, you can ignore this email.",
      ].join("\n"),
      html: `
        <div style="background:#f3f6f8;padding:32px 16px;font-family:Arial,sans-serif;color:#1d3046">
          <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
            <div style="background:#1d3046;padding:24px 32px">
              <div style="color:#c6ff33;font-size:13px;font-weight:700;letter-spacing:3px">NEXORA</div>
              <div style="color:#ffffff;font-size:13px;margin-top:6px">SECURE ADMINISTRATION</div>
            </div>
            <div style="padding:32px">
              <h1 style="font-size:22px;margin:0 0 18px">Reset your password</h1>
              <p>Hello ${safeName},</p>
              <p>We received a request to reset your NEXORA Super Admin password. Use the button below to choose a new password.</p>
              <p style="margin:28px 0">
                <a href="${safeResetUrl}" style="display:inline-block;background:#c6ff33;color:#1a250d;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:7px">Password Reset</a>
              </p>
              <p>This link expires in <strong>15 minutes</strong>.</p>
              <p style="color:#64748b;font-size:13px">If you did not request this reset, you can ignore this email. Your password will not change.</p>
            </div>
          </div>
        </div>
      `,
    });
  } finally {
    transport.close();
  }
}

async function sendCompanyPasswordResetEmail(email, fullName, companyName, resetUrl) {
  if (!process.env.EMAIL_FROM) {
    throw Object.assign(new Error("A verified EMAIL_FROM sender is required"), {
      code: "EMAIL_FROM_NOT_CONFIGURED",
      statusCode: 503,
    });
  }

  const transport = createEmailTransport();
  if (!transport) {
    throw Object.assign(new Error("Email service is not configured"), {
      statusCode: 503,
    });
  }

  const safeName = escapeHtml(fullName || "Company user");
  const safeCompanyName = escapeHtml(companyName);
  const safeResetUrl = escapeHtml(resetUrl);

  try {
    await transport.sendMail({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: "NEXORA Company Account Password Reset",
      text: [
        `Hello ${fullName || "Company user"},`,
        "",
        `We received a request to reset your password for ${companyName}.`,
        `Reset your password: ${resetUrl}`,
        "",
        "This link expires in 15 minutes.",
        "If you did not request this reset, you can ignore this email.",
      ].join("\n"),
      html: `
        <div style="background:#f3f6f8;padding:32px 16px;font-family:Arial,sans-serif;color:#1d3046">
          <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
            <div style="background:#1d3046;padding:24px 32px">
              <div style="color:#c6ff33;font-size:13px;font-weight:700;letter-spacing:3px">NEXORA</div>
              <div style="color:#ffffff;font-size:13px;margin-top:6px">SECURE COMPANY ACCESS</div>
            </div>
            <div style="padding:32px">
              <h1 style="font-size:22px;margin:0 0 18px">Reset your password</h1>
              <p>Hello ${safeName},</p>
              <p>We received a request to reset the password for your account at <strong>${safeCompanyName}</strong>.</p>
              <p style="margin:28px 0">
                <a href="${safeResetUrl}" style="display:inline-block;background:#c6ff33;color:#1a250d;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:7px">Reset Password</a>
              </p>
              <p>This link expires in <strong>15 minutes</strong>.</p>
              <p style="color:#64748b;font-size:13px">If you did not request this reset, you can ignore this email. Your password will not change.</p>
            </div>
          </div>
        </div>
      `,
    });
  } finally {
    transport.close();
  }
}

async function sendCompanyAdminWelcomeEmail({
  email,
  fullName,
  companyName,
  companyCode,
  verificationCode,
  username,
  temporaryPassword,
  loginUrl,
}) {
  if (!process.env.EMAIL_FROM) {
    throw Object.assign(new Error("A verified EMAIL_FROM sender is required"), {
      code: "EMAIL_FROM_NOT_CONFIGURED",
      statusCode: 503,
    });
  }

  const transport = createEmailTransport();
  if (!transport) {
    throw Object.assign(new Error("Email service is not configured"), {
      statusCode: 503,
    });
  }

  const safeName = escapeHtml(fullName);
  const safeCompanyName = escapeHtml(companyName);
  const safeCompanyCode = escapeHtml(companyCode);
  const safeVerificationCode = escapeHtml(verificationCode);
  const safeUsername = escapeHtml(username);
  const safeTemporaryPassword = escapeHtml(temporaryPassword);
  const safeLoginUrl = escapeHtml(loginUrl);

  try {
    await transport.sendMail({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: "Your NEXORA Company System Administrator account",
      text: [
        `Hello ${fullName},`,
        "",
        `Your Company System Administrator account for ${companyName} is ready.`,
        `Company Code: ${companyCode}`,
        `Company Verification Code: ${verificationCode}`,
        `Username: ${username}`,
        `Temporary password: ${temporaryPassword}`,
        `Sign in: ${loginUrl}`,
        "",
        "You will be required to change this temporary password after signing in.",
        "Sign-in access is available after the company and subscription are activated.",
      ].join("\n"),
      html: `
        <div style="background:#f3f6f8;padding:32px 16px;font-family:Arial,sans-serif;color:#1d3046">
          <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
            <div style="background:#1d3046;padding:24px 32px">
              <div style="color:#c6ff33;font-size:13px;font-weight:700;letter-spacing:3px">NEXORA</div>
              <div style="color:#ffffff;font-size:13px;margin-top:6px">COMPANY SYSTEM ADMINISTRATOR</div>
            </div>
            <div style="padding:32px">
              <h1 style="font-size:22px;margin:0 0 18px">Welcome, ${safeName}</h1>
              <p>Your administrator account for <strong>${safeCompanyName}</strong> is ready.</p>
              <p><strong>Company Code:</strong> ${safeCompanyCode}<br><strong>Company Verification Code:</strong> ${safeVerificationCode}</p>
              <p><strong>Username:</strong> ${safeUsername}<br><strong>Temporary password:</strong> ${safeTemporaryPassword}</p>
              <p style="margin:28px 0"><a href="${safeLoginUrl}" style="display:inline-block;background:#c6ff33;color:#1a250d;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:7px">Sign in to NEXORA</a></p>
              <p>You will be required to change your temporary password the first time you sign in.</p>
              <p>Sign-in access is available after the company and subscription are activated.</p>
              <p style="color:#64748b;font-size:13px">Keep this message private. The Company Verification Code identifies your company; it is not a password.</p>
            </div>
          </div>
        </div>
      `,
    });
  } finally {
    transport.close();
  }
}

module.exports = {
  createEmailTransport,
  sendPasswordResetEmail,
  sendCompanyPasswordResetEmail,
  sendCompanyAdminWelcomeEmail,
};
