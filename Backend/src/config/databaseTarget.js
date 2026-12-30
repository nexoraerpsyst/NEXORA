const { isIP } = require("node:net");

const PRODUCTION_URL_VARIABLE = "DATABASE_URL";

const SUPPORTED_SSL_MODES = new Set(["require", "verify-full"]);
const SUPPORTED_SSL_NEGOTIATION = new Set(["postgres", "direct"]);
const IDENTITY_QUERY_PARAMETERS = new Set([
  "host",
  "database",
  "user",
  "password",
  "port",
]);

function unwrapHost(host) {
  return host.replace(/^\[(.+)\]$/, "$1");
}

function normalizeUrlHost(host) {
  const unwrappedHost = unwrapHost(host);
  const isIpv6 = isIP(unwrappedHost) === 6;
  const urlHost = isIpv6 ? `[${unwrappedHost}]` : unwrappedHost;
  let canonicalHost;
  try {
    canonicalHost = new URL(`http://${urlHost}/`).hostname;
  } catch {
    throw new Error("Database host must be a valid hostname or IP address.");
  }
  const normalizedHost = unwrapHost(canonicalHost).toLowerCase();
  return normalizedHost.replace(/\.$/, "");
}

function normalizeExpectedHost(host, variableName) {
  const value = String(host || "").trim();
  if (!value) {
    throw new Error(`${variableName} is required.`);
  }

  let url;
  try {
    const unwrappedHost = unwrapHost(value);
    if (isIP(unwrappedHost) === 6) {
      url = new URL(`http://[${unwrappedHost}]/`);
    } else {
      url = new URL(`http://${unwrappedHost}/`);
    }
  } catch {
    throw new Error(`${variableName} must be a valid hostname or IP address.`);
  }

  if (
    !url.hostname ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${variableName} must contain only a hostname or IP address.`);
  }
  return normalizeUrlHost(url.hostname);
}

function readExpectedIdentity(env, hostVariable, databaseVariable) {
  const host = normalizeExpectedHost(env[hostVariable], hostVariable);
  const database = String(env[databaseVariable] || "").trim();
  if (!database) {
    throw new Error(`${databaseVariable} is required.`);
  }
  return {
    host,
    database,
  };
}

function isLoopbackHost(host) {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    (isIP(host) === 4 && host.startsWith("127."))
  );
}

function resolveTrustedDatabaseIdentities(env = process.env) {
  const production = readExpectedIdentity(
    env,
    "NEXORA_EXPECTED_PRODUCTION_HOST",
    "NEXORA_EXPECTED_PRODUCTION_DATABASE",
  );
  if (isLoopbackHost(production.host)) {
    throw new Error("NEXORA_EXPECTED_PRODUCTION_HOST must not be a loopback host.");
  }
  return { production };
}

function parseDatabaseUrl(connectionString, variableName) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${variableName} must be a valid PostgreSQL URL.`);
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error(`${variableName} must use PostgreSQL.`);
  }

  if (!url.hostname || !url.username || !url.password) {
    throw new Error(`${variableName} must include a host and explicit credentials.`);
  }

  let database;
  try {
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error(`${variableName} must include a valid database name.`);
  }
  if (!database) {
    throw new Error(`${variableName} must include a database name.`);
  }

  const tlsParameters = new Map();
  for (const [name, value] of url.searchParams.entries()) {
    const normalizedName = name.toLowerCase();
    if (IDENTITY_QUERY_PARAMETERS.has(normalizedName)) {
      throw new Error(`${variableName} must not override connection identity in query parameters.`);
    }
    if (normalizedName.startsWith("ssl") || normalizedName === "uselibpqcompat") {
      const entries = tlsParameters.get(normalizedName) || [];
      entries.push({ name, value });
      tlsParameters.set(normalizedName, entries);
    }
  }

  for (const [name, entries] of tlsParameters) {
    if (entries.length > 1) {
      throw new Error(`${variableName} must not contain duplicate TLS parameters.`);
    }
    if (
      name !== "ssl" &&
      name !== "sslmode" &&
      name !== "sslnegotiation"
    ) {
      throw new Error(
        `${variableName} uses unsupported custom TLS parameters; configure custom certificates separately.`,
      );
    }
  }

  const sslModeEntry = tlsParameters.get("sslmode")?.[0];
  const sslMode = sslModeEntry?.value.toLowerCase();
  if (sslModeEntry && !SUPPORTED_SSL_MODES.has(sslMode)) {
    throw new Error(`${variableName} requests an unsupported or disabled SSL mode.`);
  }

  const sslFlagEntry = tlsParameters.get("ssl")?.[0];
  const sslFlag = sslFlagEntry?.value.toLowerCase();
  if (sslFlagEntry && !["true", "1"].includes(sslFlag)) {
    throw new Error(`${variableName} must not disable TLS.`);
  }

  const sslNegotiationEntry = tlsParameters.get("sslnegotiation")?.[0];
  const sslNegotiation = sslNegotiationEntry?.value.toLowerCase();
  if (
    sslNegotiationEntry &&
    !SUPPORTED_SSL_NEGOTIATION.has(sslNegotiation)
  ) {
    throw new Error(`${variableName} uses an unsupported SSL negotiation mode.`);
  }

  for (const name of ["sslmode", "ssl"]) {
    for (const { name: originalName } of tlsParameters.get(name) || []) {
      url.searchParams.delete(originalName);
    }
  }
  if (sslNegotiation) {
    for (const { name: originalName } of tlsParameters.get("sslnegotiation")) {
      url.searchParams.delete(originalName);
    }
  }

  const host = normalizeUrlHost(url.hostname);
  if (isIP(host) !== 6) {
    url.hostname = host;
  }

  return {
    host,
    database,
    connectionString: url.toString(),
    sslNegotiation,
  };
}

function resolveDatabaseTarget(env = process.env) {
  const target = String(env.NEXORA_DATABASE_TARGET || "").trim().toLowerCase();
  if (target !== "production") {
    throw new Error(
      "NEXORA_DATABASE_TARGET must be explicitly set to production.",
    );
  }
  if (env.NODE_ENV !== "production") {
    throw new Error(
      "The production database target is available only in the production runtime.",
    );
  }

  const identities = resolveTrustedDatabaseIdentities(env);
  const variableName = PRODUCTION_URL_VARIABLE;
  const selectedUrl = env[variableName];
  if (!selectedUrl || !String(selectedUrl).trim()) {
    throw new Error(`${variableName} is required for the ${target} database target.`);
  }

  const parsed = parseDatabaseUrl(String(selectedUrl).trim(), variableName);
  const selectedIdentity = {
    host: parsed.host,
    database: parsed.database,
  };

  if (target === "production") {
    if (selectedIdentity.host !== identities.production.host) {
      throw new Error(
        "The production URL host does not match NEXORA_EXPECTED_PRODUCTION_HOST.",
      );
    }
    if (selectedIdentity.database !== identities.production.database) {
      throw new Error(
        "The production URL database name does not match NEXORA_EXPECTED_PRODUCTION_DATABASE.",
      );
    }
  }

  const ssl = { rejectUnauthorized: true };
  if (isIP(parsed.host) === 0) {
    ssl.servername = parsed.host;
  }

  return {
    target,
    urlVariable: variableName,
    connectionString: parsed.connectionString,
    host: parsed.host,
    database: parsed.database,
    sslnegotiation: parsed.sslNegotiation || "postgres",
    ssl,
  };
}

module.exports = {
  resolveTrustedDatabaseIdentities,
  resolveDatabaseTarget,
};
