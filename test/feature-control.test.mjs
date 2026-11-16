import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createDispatcher } from "../server/trigger-dispatcher.mjs";
import { loadTopology } from "../server/topology.mjs";
import { createUnleashEvaluator } from "../server/unleash-evaluator.mjs";

// 기능제어(시나리오 1)의 Feature 값은 Operation Web이 `feature` 이벤트에 실어 보낸 값이 전부다.
// dispatcher에는 Unleash가 없고, p1이 다시 시작되거나 초기화되어도 마지막 웹 값으로 맞춘다.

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

async function createHarness({ unleash = createUnleashEvaluator({ mode: "off" }) } = {}) {
  // p1처럼 동작하는 화면 서버: Feature는 모두 ON으로 시작하고, `reset`은 Feature 값을 바꾸지 않는다.
  const features = { "FEAT-00189": true, "FEAT-00187": true, "FEAT-00188": true };
  const received = [];
  let reachable = true;
  const screen = http.createServer(async (request, response) => {
    if (!reachable) {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: false }));
      return;
    }
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ state: "default", view: "3d", rcLink: null, features }));
      return;
    }
    const body = await readJson(request);
    received.push(body);
    if (body.event === "feature") features[body.featureId] = body.enabled;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: true, state: "default" }));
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
  const dispatcher = createDispatcher({ topology, rcUrl: "off", unleash, featureReconcileMs: 20 });
  await dispatcher.listen();
  const dispatcherPort = dispatcher.servers[0].server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${dispatcherPort}`,
    features,
    received,
    setReachable(next) {
      reachable = next;
    },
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

const health = async (baseUrl) => (await fetch(`${baseUrl}/health`)).json();

test("a feature event reaches p1 at once and its value is the only value", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  const { response, payload } = await postTrigger(harness.baseUrl, {
    event: "feature",
    featureId: "FEAT-00189",
    enabled: false,
  });
  assert.equal(response.status, 200);
  assert.equal(payload.featureId, "FEAT-00189");
  assert.equal(payload.enabled, false);
  assert.equal(payload.applied, true);
  assert.equal(payload.source, "push");
  assert.equal(harness.features["FEAT-00189"], false);
  // 정책 단위 이벤트는 보내지 않는다(Feature 하나만 바뀐다).
  assert.equal(harness.received.some((body) => body.event === "deactivate" || body.event === "offer"), false);

  await delay(120);
  assert.equal(harness.features["FEAT-00189"], false, "no later source overrides the web value");
  const status = await health(harness.baseUrl);
  const entry = status.features.find((item) => item.featureId === "FEAT-00189");
  assert.equal(entry.enabled, false);
  assert.equal(entry.source, "push");
});

test("feature values never come from the Unleash SDK, even when it is ready and every flag is off", async (t) => {
  // A/B Test용 SDK가 준비되어 있고 어떤 평가를 해도 "꺼짐"을 돌려주는 상황을 만든다.
  // 기능제어 Feature는 이 평가기를 전혀 보지 않으므로 값은 웹이 보낸 값(기본 ON)만 따라야 한다.
  const calls = [];
  const hostileUnleash = {
    mode: "server",
    status: () => ({ mode: "server", ready: true, url: "http://127.0.0.1:1", lastSyncAt: new Date().toISOString(), lastError: null }),
    assignAb: async (...args) => { calls.push(["assignAb", args]); return { source: "ratio", aCount: 0, bCount: 9, perScreen: [] }; },
    evaluateFeature: async (...args) => { calls.push(["evaluateFeature", args]); return { available: true, enabled: false, reason: null }; },
    onChange: (...args) => { calls.push(["onChange", args]); return () => {}; },
    close: () => {},
  };
  const harness = await createHarness({ unleash: hostileUnleash });
  t.after(() => harness.close());

  await delay(150);
  assert.deepEqual(harness.features, { "FEAT-00189": true, "FEAT-00187": true, "FEAT-00188": true });
  const status = await health(harness.baseUrl);
  assert.deepEqual(status.features.map((item) => [item.featureId, item.enabled, item.source]), [
    ["FEAT-00189", true, "default"],
    ["FEAT-00187", true, "default"],
    ["FEAT-00188", true, "default"],
  ]);
  assert.equal(calls.some(([name]) => name === "evaluateFeature" || name === "onChange"), false);

  await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: false });
  await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: true });
  await delay(100);
  assert.equal(harness.features["FEAT-00189"], true);
});

test("health reports the feature and A/B capabilities", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());
  const status = await health(harness.baseUrl);
  assert.deepEqual(status.capabilities, ["ab-flag", "ab-policy", "ab-stop", "ab-follow", "ab-preload", "feature-flag", "kill-feature"]);
  assert.equal(status.unleash.mode, "off");
  assert.deepEqual(status.features.map((item) => [item.featureId, item.enabled, item.source]), [
    ["FEAT-00189", true, "default"],
    ["FEAT-00187", true, "default"],
    ["FEAT-00188", true, "default"],
  ]);
});

test("feature validation rejects unknown IDs, non-boolean values and other fields", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  const unknown = await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-99999", enabled: true });
  assert.equal(unknown.response.status, 400);
  assert.equal(unknown.payload.error, "UNKNOWN_FEATURE");
  const badId = await postTrigger(harness.baseUrl, { event: "feature", featureId: "nope", enabled: true });
  assert.equal(badId.response.status, 400);
  const notBoolean = await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: "off" });
  assert.equal(notBoolean.response.status, 400);
  const withPolicy = await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: true, policyName: "x" });
  assert.equal(withPolicy.response.status, 400);
  const withFlag = await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: true, flag: "AB.FEAT-00187.001" });
  assert.equal(withFlag.response.status, 400, "flag belongs to the ab event only");
  const offerWithFeature = await postTrigger(harness.baseUrl, { event: "offer", featureId: "FEAT-00189" });
  assert.equal(offerWithFeature.response.status, 400);
  assert.equal(harness.received.length, 0, "nothing invalid reaches p1");
});

test("kill may name the Kill Switch Feature and rejects other extras", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  const named = await postTrigger(harness.baseUrl, {
    event: "kill",
    featureId: "FEAT-00026",
    featureName: "  차선 중앙 \n유지  ",
  });
  assert.equal(named.response.status, 200);
  const forwarded = harness.received.at(-1);
  assert.equal(forwarded.event, "notification");
  assert.equal(forwarded.featureId, "FEAT-00026");
  assert.equal(forwarded.featureName, "차선 중앙 유지");

  const plain = await postTrigger(harness.baseUrl, { event: "kill" });
  assert.equal(plain.response.status, 200);
  assert.deepEqual(harness.received.at(-1), { event: "notification" });

  const badId = await postTrigger(harness.baseUrl, { event: "kill", featureId: "nope" });
  assert.equal(badId.response.status, 400);
  const withEnabled = await postTrigger(harness.baseUrl, { event: "kill", featureId: "FEAT-00026", enabled: true });
  assert.equal(withEnabled.response.status, 400);
  const tooLong = await postTrigger(harness.baseUrl, { event: "kill", featureName: "가".repeat(61) });
  assert.equal(tooLong.response.status, 400);
  const offerWithName = await postTrigger(harness.baseUrl, { event: "offer", featureName: "x" });
  assert.equal(offerWithName.response.status, 400);
});

test("p1 that restarts with every Feature ON is brought back to the last web value", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00188", enabled: false });
  assert.equal(harness.features["FEAT-00188"], false);

  // p1 재시작을 흉내 낸다: 모든 Feature가 ON으로 돌아온다.
  harness.features["FEAT-00188"] = true;
  await waitFor(() => harness.features["FEAT-00188"] === false, "p1 restored to the web value");
});

test("a Feature command while p1 is down is remembered and applied when p1 is back", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  harness.setReachable(false);
  const failed = await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: false });
  assert.equal(failed.response.status, 502);
  assert.equal(failed.payload.applied, false);

  harness.setReachable(true);
  await waitFor(() => harness.features["FEAT-00189"] === false, "remembered value applied after p1 returns");
});

test("demo reset returns every Feature to ON", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00189", enabled: false });
  await postTrigger(harness.baseUrl, { event: "feature", featureId: "FEAT-00187", enabled: false });
  assert.equal(harness.features["FEAT-00189"], false);

  const reset = await postTrigger(harness.baseUrl, { event: "reset" });
  assert.equal(reset.response.status, 200);
  await waitFor(
    () => harness.features["FEAT-00189"] === true && harness.features["FEAT-00187"] === true,
    "features back to ON after reset",
  );
  const status = await health(harness.baseUrl);
  assert.deepEqual(status.features.map((item) => [item.enabled, item.source]), [
    [true, "default"],
    [true, "default"],
    [true, "default"],
  ]);
});
