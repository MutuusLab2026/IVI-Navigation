import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { InMemStorageProvider, Unleash, UnleashEvents } from "unleash-client";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DEFAULT_CONTEXT_FILE = "config/unleash-context.json";
const DEFAULT_BOOTSTRAP_FILE = "config/unleash-bootstrap.json";
const DEFAULT_SERVER_URL = "http://localhost:4242/unleash/api/";
const DEFAULT_APP_NAME = "ivi-ccs-gateway";
const DEFAULT_REFRESH_MS = 2_000;
const DEFAULT_METRICS_MS = 5_000;
const DEFAULT_READY_TIMEOUT_MS = 3_000;
const MAX_SEED_ATTEMPTS = 5_000;
const VIEW_BY_VARIANT = Object.freeze({ A: "2d", B: "3d" });

const unquote = (value) => {
  const text = value.trim();
  if (text.length >= 2 && text.startsWith("\"") && text.endsWith("\"")) {
    return text.slice(1, -1).replace(/\\n/g, "\n").replace(/\\r/g, "\r");
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1);
  }
  return text;
};

export function parseEnvText(text) {
  const values = {};
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    values[match[1]] = unquote(match[2]);
  }
  return values;
}

function readLocalEnvironment(root = ROOT) {
  const file = path.join(root, ".env.local");
  if (!existsSync(file)) return {};
  try {
    return parseEnvText(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return {};
  }
}

const positiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const resolveFile = (file, fallback) => {
  const value = typeof file === "string" && file.trim() ? file.trim() : fallback;
  return path.isAbsolute(value) ? value : path.resolve(ROOT, value);
};

const readContext = (file) => {
  try {
    const payload = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { properties: {} };
    const properties = payload.properties && typeof payload.properties === "object" && !Array.isArray(payload.properties)
      ? Object.fromEntries(Object.entries(payload.properties).map(([key, value]) => [key, String(value ?? "")]))
      : {};
    return { ...payload, properties };
  } catch {
    return { properties: {} };
  }
};

const normalizeMode = (value) => {
  const mode = String(value ?? "").trim().toLowerCase();
  return mode === "server" || mode === "bootstrap" ? mode : "off";
};

const normalizeRatio = (ratio) => {
  const a = Number(ratio?.a);
  const b = Number(ratio?.b);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || a > 100 || b > 100) {
    return { a: 50, b: 50 };
  }
  return { a, b };
};

const normalizeSlots = (slots) => {
  if (!Array.isArray(slots) || slots.length === 0) {
    return Array.from({ length: 9 }, (_, index) => `s${String(index + 1).padStart(2, "0")}`);
  }
  return slots
    .map((slot) => (typeof slot === "string" ? slot : slot?.id))
    .filter((slot) => typeof slot === "string" && slot.trim())
    .map((slot) => slot.trim());
};

const viewFor = (variant) => VIEW_BY_VARIANT[variant];

const ratioAssignment = ({ flag, slots, ratio, reason }) => {
  const normalizedRatio = normalizeRatio(ratio);
  const targetSlots = normalizeSlots(slots);
  const aCount = Math.max(0, Math.min(targetSlots.length, Math.round(targetSlots.length * normalizedRatio.a / 100)));
  return {
    source: "ratio",
    reason,
    ...(flag ? { flag } : {}),
    aCount,
    bCount: targetSlots.length - aCount,
    perScreen: targetSlots.map((instance, index) => ({
      instance,
      variant: index < aCount ? "A" : "B",
      view: index < aCount ? "2d" : "3d",
    })),
  };
};

const constraintMatches = (constraint, context) => {
  if (!constraint || typeof constraint.contextName !== "string") return true;
  const raw = constraint.contextName === "currentTime"
    ? new Date().toISOString()
    : context?.[constraint.contextName] ?? context?.properties?.[constraint.contextName];
  const actual = String(raw ?? "");
  const values = Array.isArray(constraint.values) ? constraint.values.map((value) => String(value)) : [];
  const expected = constraint.value === undefined ? "" : String(constraint.value);
  const actualNumber = Number(actual);
  const expectedNumber = Number(expected);
  let matches = false;

  switch (constraint.operator) {
    case "IN":
      matches = values.includes(actual);
      break;
    case "NOT_IN":
      matches = !values.includes(actual);
      break;
    case "STR_ENDS_WITH":
      matches = values.some((value) => actual.endsWith(value));
      break;
    case "STR_STARTS_WITH":
      matches = values.some((value) => actual.startsWith(value));
      break;
    case "STR_CONTAINS":
      matches = values.some((value) => actual.includes(value));
      break;
    case "NUM_EQ":
      matches = Number.isFinite(actualNumber) && Number.isFinite(expectedNumber) && actualNumber === expectedNumber;
      break;
    case "NUM_GT":
      matches = Number.isFinite(actualNumber) && Number.isFinite(expectedNumber) && actualNumber > expectedNumber;
      break;
    case "NUM_GTE":
      matches = Number.isFinite(actualNumber) && Number.isFinite(expectedNumber) && actualNumber >= expectedNumber;
      break;
    case "NUM_LT":
      matches = Number.isFinite(actualNumber) && Number.isFinite(expectedNumber) && actualNumber < expectedNumber;
      break;
    case "NUM_LTE":
      matches = Number.isFinite(actualNumber) && Number.isFinite(expectedNumber) && actualNumber <= expectedNumber;
      break;
    case "DATE_AFTER":
      matches = !Number.isNaN(Date.parse(actual)) && !Number.isNaN(Date.parse(expected)) && Date.parse(actual) > Date.parse(expected);
      break;
    case "DATE_BEFORE":
      matches = !Number.isNaN(Date.parse(actual)) && !Number.isNaN(Date.parse(expected)) && Date.parse(actual) < Date.parse(expected);
      break;
    default:
      matches = true;
  }
  return constraint.inverted ? !matches : matches;
};

const strategyContextMatches = (strategy, context) => {
  for (const constraint of strategy?.constraints ?? []) {
    if (!constraintMatches(constraint, context)) return false;
  }
  for (const segment of strategy?.segments ?? []) {
    if (!segment) return false;
    for (const constraint of segment.constraints ?? []) {
      if (!constraintMatches(constraint, context)) return false;
    }
  }
  return true;
};

const variantDefinitions = (feature) => [
  ...(Array.isArray(feature?.variants) ? feature.variants : []),
  ...(Array.isArray(feature?.strategies)
    ? feature.strategies.flatMap((strategy) => Array.isArray(strategy?.variants) ? strategy.variants : [])
    : []),
];

const hasOnlyUserIdStickiness = (feature) => {
  const strategies = Array.isArray(feature?.strategies) ? feature.strategies : [];
  for (const strategy of strategies) {
    const variants = Array.isArray(strategy?.variants) ? strategy.variants : [];
    if (!variants.length) continue;
    const stickiness = variants[0]?.stickiness || strategy?.parameters?.stickiness || "default";
    if (stickiness !== "userId") return false;
  }
  const featureVariants = Array.isArray(feature?.variants) ? feature.variants : [];
  if (featureVariants.length && (featureVariants[0]?.stickiness ?? "default") !== "userId") return false;
  return true;
};

const contextMatchesAnyStrategy = (feature, context) => {
  const strategies = Array.isArray(feature?.strategies) ? feature.strategies : [];
  return strategies.some((strategy) => strategyContextMatches(strategy, context));
};

const safeHost = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

const messageOf = (error) => error instanceof Error ? error.message : String(error);

export function createUnleashEvaluator(options = {}) {
  const localEnvironment = readLocalEnvironment();
  const mode = normalizeMode(options.mode ?? process.env.IVI_UNLEASH_MODE ?? localEnvironment.IVI_UNLEASH_MODE);
  const serverUrl = options.url ?? process.env.IVI_UNLEASH_URL ?? localEnvironment.IVI_UNLEASH_URL ?? DEFAULT_SERVER_URL;
  const clientToken = options.clientToken ?? process.env.IVI_UNLEASH_CLIENT_TOKEN ?? localEnvironment.IVI_UNLEASH_CLIENT_TOKEN ?? "";
  const appName = options.appName ?? process.env.IVI_UNLEASH_APP_NAME ?? localEnvironment.IVI_UNLEASH_APP_NAME ?? DEFAULT_APP_NAME;
  const refreshInterval = positiveInteger(
    options.refreshMs ?? process.env.IVI_UNLEASH_REFRESH_MS ?? localEnvironment.IVI_UNLEASH_REFRESH_MS,
    DEFAULT_REFRESH_MS,
  );
  const metricsInterval = positiveInteger(
    options.metricsMs ?? process.env.IVI_UNLEASH_METRICS_MS ?? localEnvironment.IVI_UNLEASH_METRICS_MS,
    DEFAULT_METRICS_MS,
  );
  const readyTimeoutMs = positiveInteger(
    options.readyTimeoutMs ?? process.env.IVI_UNLEASH_READY_TIMEOUT_MS ?? localEnvironment.IVI_UNLEASH_READY_TIMEOUT_MS,
    DEFAULT_READY_TIMEOUT_MS,
  );
  const contextFile = resolveFile(
    options.contextFile ?? process.env.IVI_UNLEASH_CONTEXT_FILE ?? localEnvironment.IVI_UNLEASH_CONTEXT_FILE,
    DEFAULT_CONTEXT_FILE,
  );
  const bootstrapFile = resolveFile(
    options.bootstrapFile ?? process.env.IVI_UNLEASH_BOOTSTRAP_FILE ?? localEnvironment.IVI_UNLEASH_BOOTSTRAP_FILE,
    DEFAULT_BOOTSTRAP_FILE,
  );
  const context = options.context ?? readContext(contextFile);

  let client = null;
  let ready = false;
  let closed = false;
  let lastSyncAt = null;
  let lastError = null;
  let resolveReady;
  const readyPromise = new Promise((resolve) => { resolveReady = resolve; });
  const cache = new Map();
  const sanitize = (message) => {
    const text = String(message ?? "Unknown Unleash error");
    return clientToken ? text.split(clientToken).join("[redacted]") : text;
  };
  const markReady = () => {
    ready = true;
    lastSyncAt = new Date().toISOString();
    resolveReady(true);
  };

  if (mode !== "off") {
    if (mode === "server" && !clientToken) {
      lastError = "IVI_UNLEASH_CLIENT_TOKEN is required in server mode";
    } else {
      try {
        client = new Unleash({
          appName,
          environment: "production",
          url: serverUrl,
          refreshInterval: mode === "bootstrap" ? 0 : refreshInterval,
          metricsInterval,
          disableMetrics: false,
          bootstrap: mode === "bootstrap" ? { filePath: bootstrapFile } : {},
          bootstrapOverride: true,
          storageProvider: new InMemStorageProvider(),
          disableAutoStart: true,
          ...(mode === "server" ? { customHeaders: { Authorization: clientToken } } : {}),
        });
        client.on(UnleashEvents.Ready, markReady);
        client.on(UnleashEvents.Synchronized, markReady);
        client.on(UnleashEvents.Changed, () => { lastSyncAt = new Date().toISOString(); });
        client.on(UnleashEvents.Error, (error) => { lastError = sanitize(messageOf(error)); });
        client.on(UnleashEvents.Warn, (warning) => { lastError = sanitize(messageOf(warning)); });
        void client.start().catch((error) => {
          lastError = sanitize(messageOf(error));
        });
      } catch (error) {
        client = null;
        lastError = sanitize(messageOf(error));
      }
    }
  }

  const status = () => ({
    mode,
    ready,
    url: mode === "bootstrap" ? null : safeHost(serverUrl),
    lastSyncAt,
    lastError,
  });

  const waitUntilReady = async () => {
    if (mode === "off" || !client) return false;
    if (ready) return true;
    let timer;
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), readyTimeoutMs);
      timer.unref?.();
    });
    try {
      return await Promise.race([readyPromise, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  };

  const assignAb = async ({ flag, slots, ratio } = {}) => {
    const normalizedRatio = normalizeRatio(ratio);
    const targetSlots = normalizeSlots(slots);
    if (mode === "off") return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "sdk-off" });
    if (!(await waitUntilReady())) {
      return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "sdk-not-ready" });
    }

    try {
      const feature = client.getFeatureToggleDefinitions(true).find((entry) => entry.name === flag);
      if (!feature || !feature.enabled) {
        return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "flag-missing" });
      }
      if (!variantDefinitions(feature).length) {
        return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "variant-not-found" });
      }
      if (!hasOnlyUserIdStickiness(feature)) {
        return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "stickiness-not-userid" });
      }
      if (!contextMatchesAnyStrategy(feature, context)) {
        return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "context-not-matched" });
      }

      const aCount = Math.max(0, Math.min(targetSlots.length, Math.round(targetSlots.length * normalizedRatio.a / 100)));
      const perScreen = [];
      for (let index = 0; index < targetSlots.length; index += 1) {
        const instance = targetSlots[index];
        const desired = index < aCount ? "A" : "B";
        const cacheKey = `${flag}|${normalizedRatio.a}|${normalizedRatio.b}|${instance}|${desired}`;
        const cached = cache.get(cacheKey);
        if (cached) {
          perScreen.push({ instance, variant: cached.variant, view: viewFor(cached.variant), userId: cached.userId });
          continue;
        }

        let found = null;
        let sawEnabled = false;
        let sawVariant = false;
        for (let attempt = 0; attempt <= MAX_SEED_ATTEMPTS; attempt += 1) {
          const userId = `ivi-${instance}-${attempt}`;
          const result = client.getVariant(flag, { userId, properties: context.properties });
          if (result.feature_enabled !== true) continue;
          sawEnabled = true;
          if (result.enabled !== true || typeof result.name !== "string" || !result.name) continue;
          sawVariant = true;
          if (result.name === desired) {
            found = { variant: desired, userId };
            break;
          }
          if (result.name !== "A" && result.name !== "B") break;
        }

        if (!found) {
          const reason = !sawEnabled ? "context-not-matched" : !sawVariant ? "variant-not-found" : "seed-search-failed";
          return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason });
        }
        cache.set(cacheKey, found);
        perScreen.push({ instance, variant: found.variant, view: viewFor(found.variant), userId: found.userId });
      }

      return {
        source: "sdk",
        flag,
        aCount,
        bCount: targetSlots.length - aCount,
        perScreen,
      };
    } catch (error) {
      lastError = sanitize(messageOf(error));
      return ratioAssignment({ flag, slots: targetSlots, ratio: normalizedRatio, reason: "evaluation-error" });
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    resolveReady(false);
    if (client) client.destroy();
    client = null;
  };

  return { mode, status, assignAb, close };
}
