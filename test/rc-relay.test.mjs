import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createDispatcher, rcEventBody } from "../server/trigger-dispatcher.mjs";
import { loadTopology } from "../server/topology.mjs";
import { createUnleashEvaluator } from "../server/unleash-evaluator.mjs";

// RC카가 SSE(`/ivi/events`)로 보낸 이벤트가 dispatcher의 공개 명령으로 바뀌어 p1에 전달되는지 확인한다.
// offer·notification(LED 연출 뒤), deactivate·feature(LED 없이 즉시)와 그 추가 필드가 대상이다.

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, label, timeoutMs = 2_000) => {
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

// RC카 Jetson의 /ivi/events 흉내: 연결된 구독자에게 원하는 `ivi` 이벤트를 보낸다.
async function createFakeRc() {
  const clients = new Set();
  const server = http.createServer((request, response) => {
    if (request.url !== "/ivi/events") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    response.write(": connected\n\n");
    clients.add(response);
    response.on("close", () => clients.delete(response));
  });
  const port = await listen(server);
  return {
    url: `http://127.0.0.1:${port}/ivi/events`,
    subscribers: () => clients.size,
    publish(payload) {
      for (const client of clients) client.write(`event: ivi\ndata: ${JSON.stringify(payload)}\n\n`);
    },
    async close() {
      for (const client of clients) client.end();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function createHarness() {
  const features = { "FEAT-00022": true, "FEAT-00023": true, "FEAT-00024": true };
  const received = [];
  const screen = http.createServer(async (request, response) => {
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
  const screenUrl = `http://127.0.0.1:${await listen(screen)}`;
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
  const rc = await createFakeRc();
  const dispatcher = createDispatcher({
    topology,
    rcUrl: rc.url,
    unleash: createUnleashEvaluator({ mode: "off" }),
    featureReconcileMs: 20,
  });
  await dispatcher.listen();
  await waitFor(() => rc.subscribers() === 1, "dispatcher to connect to the RC SSE stream");
  const baseUrl = `http://127.0.0.1:${dispatcher.servers[0].server.address().port}`;
  return {
    baseUrl,
    rc,
    features,
    received,
    async health() {
      return (await fetch(`${baseUrl}/health`)).json();
    },
    async close() {
      await dispatcher.close();
      await rc.close();
      await new Promise((resolve) => screen.close(resolve));
    },
  };
}

test("rcEventBody maps RC events to public commands and keeps only the fields each event allows", () => {
  assert.deepEqual(rcEventBody({ event: "offer", requestId: 3 }), { event: "offer" });
  assert.deepEqual(rcEventBody({ event: "notification", requestId: 4 }), { event: "kill" });
  assert.deepEqual(
    rcEventBody({ event: "notification", featureId: "FEAT-00022", featureName: "전방 안전거리 3단계", policyName: "ignored" }),
    { event: "kill", featureId: "FEAT-00022", featureName: "전방 안전거리 3단계" },
  );
  assert.deepEqual(rcEventBody({ event: "deactivate", policyName: "Beginner Care Pass", featureId: "ignored" }), { event: "deactivate", policyName: "Beginner Care Pass" });
  assert.deepEqual(rcEventBody({ event: "feature", featureId: "FEAT-00024", enabled: false }), { event: "feature", featureId: "FEAT-00024", enabled: false });
  assert.deepEqual(rcEventBody({ event: "offer", featureId: "FEAT-00022" }), { event: "offer" });
});

test("RC offer and notification reach p1; the Kill notification carries the Feature name", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  harness.rc.publish({ event: "offer", requestId: 1 });
  await waitFor(() => harness.received.some((body) => body.event === "offer"), "offer at p1");

  harness.rc.publish({ event: "notification", requestId: 2, featureId: "FEAT-00022", featureName: "전방 안전거리 3단계" });
  await waitFor(() => harness.received.some((body) => body.event === "notification"), "notification at p1");
  const kill = harness.received.find((body) => body.event === "notification");
  assert.equal(kill.featureId, "FEAT-00022");
  assert.equal(kill.featureName, "전방 안전거리 3단계");

  // 필드 없는 notification(옛 RC카 서버)도 그대로 동작한다.
  harness.rc.publish({ event: "notification", requestId: 3 });
  await waitFor(() => harness.received.filter((body) => body.event === "notification").length === 2, "plain notification at p1");
  assert.deepEqual(harness.received.filter((body) => body.event === "notification")[1], { event: "notification" });
});

test("RC deactivate reaches p1 with the policy name", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  harness.rc.publish({ event: "deactivate", requestId: 5, policyName: "Beginner Care Pass" });
  await waitFor(() => harness.received.some((body) => body.event === "deactivate"), "deactivate at p1");
  assert.equal(harness.received.find((body) => body.event === "deactivate").policyName, "Beginner Care Pass");
});

test("RC feature sets the Feature value exactly like a feature event sent straight to the dispatcher", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  harness.rc.publish({ event: "feature", requestId: 6, featureId: "FEAT-00024", enabled: false });
  await waitFor(() => harness.features["FEAT-00024"] === false, "FEAT-00024 off at p1");
  const status = await harness.health();
  const entry = status.features.find((item) => item.featureId === "FEAT-00024");
  assert.equal(entry.enabled, false);
  assert.equal(entry.source, "push");

  harness.rc.publish({ event: "feature", requestId: 7, featureId: "FEAT-00024", enabled: true });
  await waitFor(() => harness.features["FEAT-00024"] === true, "FEAT-00024 back on at p1");
});

test("invalid or unknown RC events never reach p1", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  harness.rc.publish({ event: "feature", featureId: "nope", enabled: false });
  harness.rc.publish({ event: "feature", featureId: "FEAT-00022", enabled: "off" });
  harness.rc.publish({ event: "feature", featureId: "FEAT-99999", enabled: false });
  harness.rc.publish({ event: "fault" });
  harness.rc.publish({ event: "reset" });
  harness.rc.publish({ event: "policy" });
  await delay(200);
  assert.deepEqual(harness.received, []);
  assert.deepEqual(harness.features, { "FEAT-00022": true, "FEAT-00023": true, "FEAT-00024": true });
});

test("RC events and direct web events end in the same state", async (t) => {
  const harness = await createHarness();
  t.after(() => harness.close());

  // 같은 명령을 RC로 보냈을 때와 웹이 직접 보냈을 때 p1이 받는 값이 같아야 한다(직접 경로는 RC가 없을 때의 폴백이다).
  harness.rc.publish({ event: "feature", featureId: "FEAT-00022", enabled: false });
  await waitFor(() => harness.features["FEAT-00022"] === false, "RC feature");
  const viaRc = await harness.health();

  const direct = await fetch(`${harness.baseUrl}/mock/trigger`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: "feature", featureId: "FEAT-00023", enabled: false }),
  });
  assert.equal(direct.status, 200);
  const both = await harness.health();
  assert.deepEqual(
    both.features.map((item) => [item.featureId, item.enabled, item.source]),
    [["FEAT-00022", false, "push"], ["FEAT-00023", false, "push"], ["FEAT-00024", true, "default"]],
  );
  assert.equal(viaRc.features.find((item) => item.featureId === "FEAT-00022").source, "push");
});
