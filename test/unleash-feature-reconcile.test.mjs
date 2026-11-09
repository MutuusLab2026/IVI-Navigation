import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createDispatcher } from "../server/trigger-dispatcher.mjs";
import { loadTopology } from "../server/topology.mjs";

const FEATURE_FLAGS = Object.freeze({
  "FEAT-00022": "care_00022_signal",
  "FEAT-00023": "care_00023_flag",
  "FEAT-00024": "ivi_00024_guide",
});
const FEATURE_BY_FLAG = new Map(Object.entries(FEATURE_FLAGS).map(([featureId, flagKey]) => [flagKey, featureId]));
const EMPTY_FEATURES = () => ({
  "FEAT-00022": true,
  "FEAT-00023": true,
  "FEAT-00024": true,
});

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitFor = async (predicate, label, timeoutMs = 1_500) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(10);
  }
  throw new Error(`Timed out waiting for ${label}`);
};

const readJson = async (request) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
};

const listen = (server) => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    server.off("error", reject);
    resolve(server.address().port);
  });
});

function createFakeEvaluator() {
  const values = new Map(Object.keys(FEATURE_FLAGS).map((featureId) => [featureId, true]));
  const listeners = new Set();
  let available = true;
  return {
    mode: "bootstrap",
    status: () => ({
      mode: "bootstrap",
      ready: available,
      url: null,
      lastSyncAt: new Date().toISOString(),
      lastError: null,
    }),
    assignAb: async () => ({
      source: "ratio",
      reason: "not-used",
      aCount: 0,
      bCount: 9,
      perScreen: [],
    }),
    evaluateFeature: async (flagKey) => {
      const featureId = FEATURE_BY_FLAG.get(flagKey);
      if (!available) return { available: false, enabled: true, reason: "sdk-not-ready" };
      return { available: true, enabled: values.get(featureId) === true, reason: null };
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setValue: (featureId, enabled) => {
      values.set(featureId, enabled);
      for (const listener of listeners) listener();
    },
    setAvailable: (next) => {
      available = next;
      for (const listener of listeners) listener();
    },
    close: () => listeners.clear(),
  };
}

async function createHarness(unleash) {
  const features = EMPTY_FEATURES();
  const received = [];
  const screen = http.createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ state: "driving", view: "3d", rcLink: null, features }));
      return;
    }
    const body = await readJson(request);
    received.push(body);
    if (body.event === "feature") features[body.featureId] = body.enabled;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: true, state: "driving" }));
  });
  const screenPort = await listen(screen);
  const screenUrl = `http://127.0.0.1:${screenPort}`;
  const base = loadTopology();
  const primary = { ...base.primary, url: screenUrl };
  const instances = base.instances.map((instance) => ({ ...instance, url: screenUrl }));
  const topology = {
    ...base,
    primary,
    dispatcher: { ...base.dispatcher, host: "127.0.0.1", controlPort: 0 },
    instances,
    all: base.primaryIsSeparate ? [primary, ...instances] : instances,
  };
  const dispatcher = createDispatcher({
    topology,
    unleash,
    featureReconcileMs: 20,
    featureSettleMs: 300,
  });
  await dispatcher.listen();
  const dispatcherPort = dispatcher.servers[0].server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${dispatcherPort}`,
    features,
    received,
    async close() {
      await dispatcher.close();
      await new Promise((resolve) => screen.close(resolve));
    },
  };
}

const postTrigger = async (baseUrl, body) => {
  const response = await fetch(`${baseUrl}/mock/trigger`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { response, payload: await response.json() };
};

test("web hint is immediate and shields the settle window from a stale SDK value", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  const { response, payload } = await postTrigger(harness.baseUrl, {
    event: "feature",
    featureId: "FEAT-00022",
    enabled: false,
  });
  assert.equal(response.status, 200);
  assert.equal(payload.featureId, "FEAT-00022");
  assert.equal(payload.enabled, false);
  assert.equal(payload.applied, true);
  assert.equal(payload.source, "push");
  assert.equal(harness.features["FEAT-00022"], false);

  evaluator.setValue("FEAT-00022", true);
  await delay(80);
  assert.equal(harness.features["FEAT-00022"], false);

  evaluator.setValue("FEAT-00022", false);
  await delay(350);
  assert.equal(harness.features["FEAT-00022"], false);
  assert.equal(
    harness.received.filter((body) => body.event === "feature" && body.featureId === "FEAT-00022" && body.enabled === true).length,
    0,
  );
  assert.equal(harness.received.some((body) => body.event === "deactivate" || body.event === "policy"), false);
});

test("an SDK-only change reaches p1 and the last value survives SDK loss", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  evaluator.setValue("FEAT-00024", false);
  await waitFor(() => harness.features["FEAT-00024"] === false, "SDK OFF delivery");

  const readHealth = async () => {
    const response = await fetch(`${harness.baseUrl}/health`);
    return response.json();
  };
  let health = await readHealth();
  const healthFeature = () => health.features.find((feature) => feature.featureId === "FEAT-00024");
  assert.equal(healthFeature().enabled, false);
  assert.equal(healthFeature().source, "sdk");

  evaluator.setAvailable(false);
  await waitFor(async () => {
    health = await readHealth();
    return healthFeature()?.reason === "sdk-stale";
  }, "stale reason");
  assert.equal(harness.features["FEAT-00024"], false);
});

test("p1 restart or lost state is restored from the final Feature value", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  evaluator.setValue("FEAT-00022", false);
  await waitFor(() => harness.features["FEAT-00022"] === false, "first OFF delivery");
  const firstCount = harness.received.filter((body) => body.event === "feature" && body.featureId === "FEAT-00022" && body.enabled === false).length;

  harness.features["FEAT-00022"] = true;
  await waitFor(() => harness.features["FEAT-00022"] === false, "restored OFF delivery");
  const secondCount = harness.received.filter((body) => body.event === "feature" && body.featureId === "FEAT-00022" && body.enabled === false).length;
  assert.ok(secondCount > firstCount);
});

test("feature validation rejects unknown IDs and fields outside the feature event", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  const unknown = await postTrigger(harness.baseUrl, {
    event: "feature",
    featureId: "FEAT-99999",
    enabled: false,
  });
  assert.equal(unknown.response.status, 400);
  assert.equal(unknown.payload.error, "UNKNOWN_FEATURE");

  const wrongEvent = await postTrigger(harness.baseUrl, {
    event: "offer",
    featureId: "FEAT-00022",
    enabled: false,
  });
  assert.equal(wrongEvent.response.status, 400);
  assert.equal(wrongEvent.payload.error, "INVALID_REQUEST");
});

// PoC 규칙(시연 안정성): Unleash가 끊겨도 옛 SDK 값으로 되돌아가지 않고 웹이 마지막으로 보낸 값을 따른다.
// 로컬 정책 캐시는 시연 범위 밖이라 실제 설계와 다르다(server/trigger-dispatcher.mjs의 resolveFeatureState 주석 참고).
test("Unleash가 끊겨도 웹이 마지막으로 보낸 값을 유지하고 옛 SDK 값으로 되돌아가지 않는다", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  await delay(80); // SDK가 한 번은 연결되어 값(ON)을 읽은 상태
  const { response } = await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00022", enabled: false });
  assert.equal(response.status, 200);
  evaluator.setAvailable(false);

  // settle 창(300ms)이 지난 뒤에도 OFF를 유지한다(이전에는 SDK 마지막 값 ON으로 되돌아갔다).
  await delay(700);
  assert.equal(harness.features["FEAT-00022"], false);
  const health = await (await fetch(`${harness.baseUrl}/health`)).json();
  const feature = health.features.find((entry) => entry.featureId === "FEAT-00022");
  assert.equal(feature.enabled, false);
  assert.equal(feature.source, "push");
  assert.equal(
    harness.received.filter((body) => body.event === "feature" && body.featureId === "FEAT-00022" && body.enabled === true).length,
    0,
  );
});

test("Unleash가 옛 값으로 다시 연결되어도 웹의 명령이 이기고, SDK 값이 바뀌면 그때부터 SDK를 따른다", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  await delay(80);
  await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00024", enabled: false });
  evaluator.setAvailable(false);
  await delay(500);
  assert.equal(harness.features["FEAT-00024"], false);

  // 웹이 Unleash에 쓰지 못한 채 다시 연결: Unleash에는 옛 값(ON)이 남아 있다.
  evaluator.setAvailable(true);
  await delay(700);
  assert.equal(harness.features["FEAT-00024"], false);

  // Unleash에서 직접 값이 바뀌면(OFF → ON) 그 값이 이후 결정이므로 따른다.
  evaluator.setValue("FEAT-00024", false);
  await delay(80);
  evaluator.setValue("FEAT-00024", true);
  await waitFor(() => harness.features["FEAT-00024"] === true, "SDK change after reconnect");
});

test("웹이 명령한 적이 없고 Unleash가 끊기면 마지막 SDK 값을 유지하고 처음부터 없으면 기본 ON이다", async (t) => {
  const evaluator = createFakeEvaluator();
  const harness = await createHarness(evaluator);
  t.after(async () => {
    await harness.close();
    evaluator.close();
  });

  evaluator.setValue("FEAT-00023", false);
  await waitFor(() => harness.features["FEAT-00023"] === false, "SDK OFF delivery");
  evaluator.setAvailable(false);
  await delay(500);
  assert.equal(harness.features["FEAT-00023"], false); // 화면에 보이던 상태를 연결이 끊겼다는 이유로 뒤집지 않는다

  const health = await (await fetch(`${harness.baseUrl}/health`)).json();
  assert.equal(health.features.find((entry) => entry.featureId === "FEAT-00022").enabled, true); // 값이 없는 Feature는 기본 ON
});
