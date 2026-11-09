import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createDispatcher } from "../server/trigger-dispatcher.mjs";
import { loadTopology } from "../server/topology.mjs";
import { createUnleashEvaluator } from "../server/unleash-evaluator.mjs";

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

async function createHarness(unleash) {
  const received = [];
  const screen = http.createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ state: "default", view: "2d", rcLink: null }));
      return;
    }
    const body = await readJson(request);
    received.push(body);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ state: body.event === "start" ? "active" : "default" }));
  });
  const screenPort = await listen(screen);
  const base = loadTopology();
  const instances = base.instances.map((instance) => ({
    ...instance,
    url: `http://127.0.0.1:${screenPort}`,
  }));
  // primary도 테스트 화면으로 돌린다. 그렇지 않으면 feature·notification 같은 primary 대상 이벤트가
  // 같은 PC에서 실행 중인 실제 IVI(4200)로 나간다.
  const topology = {
    ...base,
    dispatcher: { ...base.dispatcher, host: "127.0.0.1", controlPort: 0 },
    primary: { ...base.primary, url: `http://127.0.0.1:${screenPort}` },
    instances,
    all: instances,
  };
  const dispatcher = createDispatcher({ topology, unleash });
  await dispatcher.listen();
  const dispatcherPort = dispatcher.servers[0].server.address().port;
  return {
    received,
    baseUrl: `http://127.0.0.1:${dispatcherPort}`,
    async close() {
      await dispatcher.close();
      await new Promise((resolve) => screen.close(resolve));
      unleash.close();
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

test("off mode preserves every legacy response field and adds only assignment", async (t) => {
  const unleasher = createUnleashEvaluator({ mode: "off" });
  const harness = await createHarness(unleasher);
  t.after(() => harness.close());

  const { response, payload } = await postTrigger(harness.baseUrl, {
    event: "ab",
    ratio: { a: 70, b: 30 },
  });
  assert.equal(response.status, 200);
  for (const field of ["ok", "event", "internalEvent", "target", "requested", "delivered", "failed", "results"]) {
    assert.ok(field in payload, `missing legacy field ${field}`);
  }
  assert.equal(payload.delivered, 9);
  assert.equal(payload.failed, 0);
  assert.deepEqual(payload.assignment.perScreen.map((screen) => screen.variant), ["A", "A", "A", "A", "A", "A", "B", "B", "B"]);

  const starts = harness.received.filter((body) => body.event === "start");
  assert.equal(starts.filter((body) => body.view === "2d").length, 6);
  assert.equal(starts.filter((body) => body.view === "3d").length, 3);
});

test("SDK assignment is mapped to screen views and exposed on health", async (t) => {
  const topology = loadTopology();
  const perScreen = topology.instances.map((instance, index) => ({
    instance: instance.id,
    variant: index < 5 ? "A" : "B",
    view: index < 5 ? "2d" : "3d",
    userId: `ivi-${instance.id}-0`,
  }));
  const fakeUnleash = {
    mode: "bootstrap",
    status: () => ({ mode: "bootstrap", ready: true, url: null, lastSyncAt: "2026-11-05T00:00:00.000Z", lastError: null }),
    assignAb: async ({ flag }) => ({
      source: "sdk",
      flag,
      aCount: 5,
      bCount: 4,
      perScreen,
    }),
    close: () => {},
  };
  const harness = await createHarness(fakeUnleash);
  t.after(() => harness.close());

  const { response, payload } = await postTrigger(harness.baseUrl, {
    event: "ab",
    ratio: { a: 50, b: 50 },
    flag: "AB.FEAT-99999.1",
  });
  assert.equal(response.status, 200);
  assert.equal(payload.assignment.source, "sdk");
  assert.equal(payload.assignment.aCount, 5);
  assert.equal(payload.assignment.bCount, 4);

  const starts = harness.received.filter((body) => body.event === "start");
  assert.equal(starts.filter((body) => body.view === "2d").length, 5);
  assert.equal(starts.filter((body) => body.view === "3d").length, 4);

  const healthResponse = await fetch(`${harness.baseUrl}/health`);
  const health = await healthResponse.json();
  assert.deepEqual(health.capabilities, ["ab-flag", "feature-flag", "kill-feature"]);
  assert.equal(health.unleash.ready, true);
  assert.equal(health.lastAbAssignment.source, "sdk");
  assert.equal(health.lastAbAssignment.flag, "AB.FEAT-99999.1");
});

test("flag is rejected outside ab and accepts only the AB namespace", async (t) => {
  const unleasher = createUnleashEvaluator({ mode: "off" });
  const harness = await createHarness(unleasher);
  t.after(() => harness.close());

  const wrongEvent = await postTrigger(harness.baseUrl, {
    event: "offer",
    flag: "AB.FEAT-99999.1",
  });
  assert.equal(wrongEvent.response.status, 400);
  assert.equal(wrongEvent.payload.error, "INVALID_REQUEST");

  const wrongFlag = await postTrigger(harness.baseUrl, {
    event: "ab",
    ratio: { a: 50, b: 50 },
    flag: "FEAT-99999.1",
  });
  assert.equal(wrongFlag.response.status, 400);
  assert.equal(wrongFlag.payload.error, "INVALID_REQUEST");
});

test("notification may name the Kill Switch Feature and rejects other extras", async (t) => {
  const unleasher = createUnleashEvaluator({ mode: "off" });
  const harness = await createHarness(unleasher);
  t.after(() => harness.close());

  const named = await postTrigger(harness.baseUrl, {
    event: "notification",
    featureId: "FEAT-00026",
    featureName: "  차선 중앙 \n유지  ",
  });
  assert.equal(named.response.status, 200);
  const forwarded = harness.received.at(-1);
  assert.equal(forwarded.event, "notification");
  assert.equal(forwarded.featureId, "FEAT-00026");
  assert.equal(forwarded.featureName, "차선 중앙 유지");

  const plain = await postTrigger(harness.baseUrl, { event: "notification" });
  assert.equal(plain.response.status, 200);
  assert.deepEqual(harness.received.at(-1), { event: "notification" });

  const badId = await postTrigger(harness.baseUrl, { event: "notification", featureId: "nope" });
  assert.equal(badId.response.status, 400);
  const withEnabled = await postTrigger(harness.baseUrl, { event: "notification", featureId: "FEAT-00026", enabled: true });
  assert.equal(withEnabled.response.status, 400);
  const tooLong = await postTrigger(harness.baseUrl, { event: "notification", featureName: "가".repeat(61) });
  assert.equal(tooLong.response.status, 400);
  const offerWithName = await postTrigger(harness.baseUrl, { event: "offer", featureName: "x" });
  assert.equal(offerWithName.response.status, 400);
});
