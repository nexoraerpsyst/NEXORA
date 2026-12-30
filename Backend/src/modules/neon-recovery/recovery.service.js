const CONFIGURATION_VARIABLES = Object.freeze({
  apiKey: "NEON_API_KEY",
  projectId: "NEON_PROJECT_ID",
  parentBranchId: "NEXORA_NEON_RECOVERY_PARENT_BRANCH_ID",
});

function createServiceError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function readConfiguration(env) {
  const config = {
    apiKey: String(env[CONFIGURATION_VARIABLES.apiKey] || "").trim(),
    projectId: String(env[CONFIGURATION_VARIABLES.projectId] || "").trim(),
    parentBranchId: String(
      env[CONFIGURATION_VARIABLES.parentBranchId] || "",
    ).trim(),
  };
  const missingConfiguration = Object.entries(CONFIGURATION_VARIABLES)
    .filter(([key]) => !config[key])
    .map(([, variable]) => variable);

  if (
    config.projectId &&
    !/^[A-Za-z0-9_-]{1,128}$/.test(config.projectId)
  ) {
    throw createServiceError("Neon project configuration is invalid.", 503);
  }
  if (
    config.parentBranchId &&
    !/^br-[A-Za-z0-9_-]{1,128}$/.test(config.parentBranchId)
  ) {
    throw createServiceError("Neon recovery branch configuration is invalid.", 503);
  }

  return {
    ...config,
    configured: missingConfiguration.length === 0,
    missingConfiguration,
  };
}

function sanitizeBranch(branch) {
  return {
    id: branch.id,
    name: branch.name,
    parentId: branch.parent_id || null,
    parentTimestamp: branch.parent_timestamp || null,
    currentState: branch.current_state || "unknown",
    createdAt: branch.created_at || null,
    isDefault: Boolean(branch.default),
    isPrimary: Boolean(branch.primary),
  };
}

async function requestNeon(config, path, options = {}, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetchImpl(`https://console.neon.tech/api/v2${path}`, {
      method: options.method || "GET",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });
  } catch (error) {
    throw createServiceError(
      error && error.name === "AbortError"
        ? "Neon recovery request timed out. Check the recovery branch list before retrying."
        : "Neon recovery service could not be reached.",
      503,
    );
  } finally {
    clearTimeout(timeout);
  }

  let result;
  try {
    result = await response.json();
  } catch {
    result = null;
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw createServiceError(
        "Neon rejected the configured API credential or its permissions.",
        503,
      );
    }
    if (response.status === 404) {
      throw createServiceError(
        "The configured Neon project or recovery branch was not found.",
        503,
      );
    }
    throw createServiceError(
      `Neon recovery request failed with status ${response.status}.`,
      502,
    );
  }

  return result;
}

async function listBranches(config, fetchImpl) {
  const projectPath = `/projects/${encodeURIComponent(config.projectId)}/branches`;
  const branches = [];
  const seenCursors = new Set();
  let cursor = null;

  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const result = await requestNeon(
      config,
      `${projectPath}?${query.toString()}`,
      {},
      fetchImpl,
    );
    if (!result || !Array.isArray(result.branches)) {
      throw createServiceError("Neon returned an invalid branch list.", 502);
    }
    branches.push(...result.branches.map(sanitizeBranch));

    const nextCursor = result.pagination && result.pagination.next;
    if (!nextCursor) return branches;
    if (seenCursors.has(nextCursor)) {
      throw createServiceError("Neon returned invalid branch pagination.", 502);
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  throw createServiceError(
    "Neon returned too many branch pages to safely display.",
    502,
  );
}

async function getRecoveryStatus({
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const config = readConfiguration(env);
  if (!config.configured) {
    return {
      configured: false,
      missingConfiguration: config.missingConfiguration,
      projectId: null,
      sourceBranch: null,
      branches: [],
    };
  }

  const branches = await listBranches(config, fetchImpl);
  return {
    configured: true,
    missingConfiguration: [],
    projectId: config.projectId,
    sourceBranch:
      branches.find((branch) => branch.id === config.parentBranchId) || null,
    branches,
  };
}

async function createRecoveryBranch() {
  throw createServiceError(
    "Neon recovery branch creation is disabled; no database branches may be created by this application.",
    410,
  );
}

module.exports = {
  createRecoveryBranch,
  getRecoveryStatus,
};
