const test = require("node:test");
const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");
const {
  sendCompanyAdminWelcomeEmail,
  sendCompanyPasswordResetEmail,
  sendPasswordResetEmail,
} = require("../src/config/email");

const smtpKeys = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "EMAIL_FROM",
];

function saveEnvironment() {
  return Object.fromEntries(
    smtpKeys.map((key) => [key, process.env[key]]),
  );
}

function restoreEnvironment(previous) {
  for (const key of smtpKeys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
}

test("requires an explicit verified sender address", async () => {
  const previous = saveEnvironment();
  delete process.env.EMAIL_FROM;

  try {
    await assert.rejects(
      sendPasswordResetEmail(
        "admin@example.com",
        "Admin",
        "https://example.com/super-admin/reset-password?token=secret",
      ),
      (error) => error.code === "EMAIL_FROM_NOT_CONFIGURED",
    );
  } finally {
    restoreEnvironment(previous);
  }
});

test("sends a branded reset email from the configured sender", async () => {
  const previous = saveEnvironment();
  const previousCreateTransport = nodemailer.createTransport;
  let transportOptions;
  let message;
  let transportClosed = false;
  Object.assign(process.env, {
    SMTP_HOST: "smtp-relay.brevo.com",
    SMTP_PORT: "465",
    SMTP_SECURE: "true",
    SMTP_USER: "smtp-login",
    SMTP_PASS: "smtp-secret",
    EMAIL_FROM: "verified@example.com",
  });
  nodemailer.createTransport = (options) => {
    transportOptions = options;
    return {
      sendMail: async (outgoingMessage) => {
        message = outgoingMessage;
      },
      close: () => {
        transportClosed = true;
      },
    };
  };

  try {
    await sendPasswordResetEmail(
      "admin@example.com",
      "<Admin>",
      "https://example.com/super-admin/reset-password?token=sample",
    );

    assert.equal(transportOptions.host, "smtp-relay.brevo.com");
    assert.equal(transportOptions.port, 465);
    assert.equal(transportOptions.secure, true);
    assert.equal(message.from, "verified@example.com");
    assert.equal(message.subject, "NEXORA Super Admin Password Reset");
    assert.match(message.html, /15 minutes/);
    assert.match(message.html, /&lt;Admin&gt;/);
    assert.equal(transportClosed, true);
  } finally {
    nodemailer.createTransport = previousCreateTransport;
    restoreEnvironment(previous);
  }
});

test("sends initial credentials only to the provided Company System Admin address", async () => {
  const previous = saveEnvironment();
  const previousCreateTransport = nodemailer.createTransport;
  let message;
  Object.assign(process.env, {
    SMTP_HOST: "smtp-relay.brevo.com",
    SMTP_PORT: "465",
    SMTP_SECURE: "true",
    SMTP_USER: "smtp-login",
    SMTP_PASS: "smtp-secret",
    EMAIL_FROM: "verified@example.com",
  });
  nodemailer.createTransport = () => ({
    sendMail: async (outgoingMessage) => {
      message = outgoingMessage;
    },
    close: () => {},
  });

  try {
    await sendCompanyAdminWelcomeEmail({
      email: "admin@example.com",
      fullName: "<Admin>",
      companyName: "Example & Co",
      companyCode: "C001",
      verificationCode: "NXR-ABCD-EFGH-C001",
      username: "sysadmin",
      temporaryPassword: "Temp-Password-123",
      loginUrl: "http://localhost:5173/login",
    });

    assert.equal(message.to, "admin@example.com");
    assert.equal(message.from, "verified@example.com");
    assert.match(message.text, /Temp-Password-123/);
    assert.match(message.html, /&lt;Admin&gt;/);
    assert.match(message.html, /Example &amp; Co/);
    assert.match(message.text, /change this temporary password/);
  } finally {
    nodemailer.createTransport = previousCreateTransport;
    restoreEnvironment(previous);
  }
});

test("sends a branded Company password reset email with escaped content", async () => {
  const previous = saveEnvironment();
  const previousCreateTransport = nodemailer.createTransport;
  let message;
  Object.assign(process.env, {
    SMTP_HOST: "smtp-relay.brevo.com",
    SMTP_PORT: "465",
    SMTP_SECURE: "true",
    SMTP_USER: "smtp-login",
    SMTP_PASS: "smtp-secret",
    EMAIL_FROM: "verified@example.com",
  });
  nodemailer.createTransport = () => ({
    sendMail: async (outgoingMessage) => {
      message = outgoingMessage;
    },
    close: () => {},
  });

  try {
    await sendCompanyPasswordResetEmail(
      "admin@example.com",
      "<Admin>",
      "Example & Co",
      "https://example.com/company/reset-password?token=sample",
    );

    assert.equal(message.to, "admin@example.com");
    assert.equal(message.subject, "NEXORA Company Account Password Reset");
    assert.match(message.text, /Example & Co/);
    assert.match(message.html, /&lt;Admin&gt;/);
    assert.match(message.html, /Example &amp; Co/);
    assert.match(message.html, /15 minutes/);
  } finally {
    nodemailer.createTransport = previousCreateTransport;
    restoreEnvironment(previous);
  }
});
