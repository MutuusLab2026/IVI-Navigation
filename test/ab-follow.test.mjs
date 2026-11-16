import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { loadTopology } from "../server/topology.mjs";
import { controlAssignment } from "../server/unleash-evaluator.mjs";
import { evaluatePolicy, normalizePolicy } from "../server/ab-policy-local.mjs";

// A/B 정책의 켜짐·종료·대상 그룹·적용 기간(2026-11-11).
//  - Unleash(SDK)를 쓸 수 있으면 dispatcher가 Flag 상태를 따른다: 꺼지면 스스로 끝내고, 새로 켜지면 스스로 시작한다.
//  - 쓸 수 없으면 웹이 보내는 `ab`(정책 요약 policy 포함)와 `ab-stop`으로 dispatcher가 스스로 판단한다.

// 감시 간격을 짧게 하려면 dispatcher를 불러오기 전에 정해야 한다.
process.env.IVI_AB_WATCH_MS = "40";
const { createDispatcher } = await import("../server/trigger-dispatcher.mjs");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, label, timeoutMs = 3_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(20);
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

// 화면 서버 흉내 + 바꿔 끼울 수 있는 Unleash 평가기 흉내.
function fakeUnleash({ mode = "server" } = {}) {
  const flags = new Map(); // 이름 → { enabled, weights:{a,b} }
  const evaluator = {
    mode,
    ready: mode !== "off",
    properties: { ageGroup: "20대", drivingYears: "0", customerGroup: "" },
    flags,
    status: () => ({ mode, ready: evaluator.ready, url: null, lastSyncAt: null, lastError: null }),
    enabledAbFlags: () => (mode === "off" || !evaluator.ready ? null : [...flags].filter(([, v]) => v.enabled).map(([name]) => name)),
    flagState: (flag) => (mode === "off" || !evaluator.ready ? null : { known: flags.has(flag), enabled: Boolean(flags.get(flag)?.enabled) }),
    ratioOf: (flag) => flags.get(flag)?.weights ?? null,
    async assignAb({ flag, slots, ratio }) {
      const state = flags.get(flag);
      if (!state) return { source: "ratio", reason: "flag-missing", flag, aCount: 0, bCount: 0, perScreen: [] };
      if (!state.enabled) return controlAssignment({ flag, slots, reason: "flag-disabled" });
      if (state.segmentMismatch) return controlAssignment({ flag, slots, reason: "segment-not-matched" });
      const aCount = Math.round(slots.length * ratio.a / 100);
      return {
        source: "sdk",
        flag,
        aCount,
        bCount: slots.length - aCount,
        perScreen: slots.map((instance, index) => ({ instance, variant: index < aCount ? "A" : "B", view: index < aCount ? "2d" : "3d" })),
      };
    },
    close() {},
  };
  return evaluator;
}

async function createHarness(unleash, options = {}) {
  const received = [];
  const screen = http.createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ state: "default", view: "2d", rcLink: null, features: {} }));
      return;
    }
    const body = await readJson(request);
    received.push(body);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ state: body.event === "start" ? "driving" : "default" }));
  });
  const screenUrl = `http://127.0.0.1:${await listen(screen)}`;
  const base = loadTopology();
  const instances = base.instances.map((instance) => ({ ...instance, url: screenUrl }));
  const topology = {
    ...base,
    dispatcher: { ...base.dispatcher, host: "127.0.0.1", controlPort: 0 },
    primary: { ...base.primary, url: screenUrl },
    instances,
    all: instances,
  };
  const dispatcher = createDispatcher({ topology, unleash, rcUrl: "off", ...options });
  await dispatcher.listen();
  const baseUrl = `http://127.0.0.1:${dispatcher.servers[0].server.address().port}`;
  const post = async (body) => {
    const response = await fetch(`${baseUrl}/mock/trigger`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, payload: await response.json() };
  };
  const health = async () => (await fetch(`${baseUrl}/health`)).json();
  return {
    baseUrl,
    received,
    post,
    health,
    starts: () => received.filter((body) => body.event === "start"),
    resets: () => received.filter((body) => body.event === "reset"),
    async close() {
      await dispatcher.close();
      await new Promise((resolve) => screen.close(resolve));
    },
  };
}


test("Unleash: 시작한 A/B의 Flag가 꺼지면 dispatcher가 9화면을 스스로 끝낸다", async (t) => {
  const unleash = fakeUnleash();
  unleash.flags.set("AB.FEAT-00187.001", { enabled: true, weights: { a: 50, b: 50 } });
  const harness = await createHarness(unleash);
  t.after(() => harness.close());

  const started = await harness.post({ event: "ab", ratio: { a: 50, b: 50 }, flag: "AB.FEAT-00187.001" });
  assert.equal(started.status, 200);
  assert.equal(started.payload.assignment.source, "sdk");
  assert.equal(harness.starts().length, 9);
  let health = await harness.health();
  assert.equal(health.displayMode, "ab");
  assert.equal(health.abSession.flag, "AB.FEAT-00187.001");

  const resetsBefore = harness.resets().length;
  unleash.flags.get("AB.FEAT-00187.001").enabled = false; // Unleash에서 끈다(웹이든 관리 화면이든 같다)
  await waitFor(async () => (await harness.health()).abSession === null, "the A/B session to end");
  health = await harness.health();
  assert.equal(health.displayMode, "single");
  assert.equal(health.lastAbAssignment, null);
  assert.ok(harness.resets().length - resetsBefore >= 9, "the nine A/B screens were reset");
});

test("Unleash: Flag가 지워져도 끝나고, 같은 Flag를 다시 켜면 스스로 다시 시작한다", async (t) => {
  const unleash = fakeUnleash();
  unleash.flags.set("AB.FEAT-00187.001", { enabled: true, weights: { a: 30, b: 70 } });
  const harness = await createHarness(unleash);
  t.after(() => harness.close());
  await delay(120); // 감시가 지금 켜진 Flag를 기준으로 삼는다(이때 이미 켜져 있던 것은 자동 시작하지 않는다)
  assert.equal(harness.starts().length, 0, "a flag that was already on at startup does not start by itself");

  await harness.post({ event: "ab", ratio: { a: 30, b: 70 }, flag: "AB.FEAT-00187.001" });
  unleash.flags.delete("AB.FEAT-00187.001");
  await waitFor(async () => (await harness.health()).abSession === null, "the session to end when the flag is gone");

  const startsBefore = harness.starts().length;
  unleash.flags.set("AB.FEAT-00187.001", { enabled: true, weights: { a: 30, b: 70 } }); // Unleash 관리 화면에서 다시 켠다
  await waitFor(async () => (await harness.health()).abSession?.flag === "AB.FEAT-00187.001", "the A/B to start by itself");
  const health = await harness.health();
  assert.equal(health.abSession.source, "sdk");
  assert.deepEqual(health.abSession.ratio, { a: 30, b: 70 }, "the ratio comes from the flag's variant weights");
  assert.equal(health.lastAbAssignment.aCount, 3);
  assert.equal(harness.starts().length - startsBefore, 9);
});

test("Unleash: 웹의 ab가 먼저 시작한 Flag를 감시가 또 시작하지 않는다", async (t) => {
  const unleash = fakeUnleash();
  const harness = await createHarness(unleash);
  t.after(() => harness.close());
  await delay(120);

  unleash.flags.set("AB.FEAT-00187.002", { enabled: true, weights: { a: 50, b: 50 } });
  const started = await harness.post({ event: "ab", ratio: { a: 50, b: 50 }, flag: "AB.FEAT-00187.002" });
  assert.equal(started.status, 200);
  await delay(250); // 감시가 몇 번 돈다
  assert.equal(harness.starts().length, 9, "started exactly once");
});

test("Unleash에서 꺼져 있는 Flag로 ab가 오면 시작하지 않고 9화면을 처음 상태로 둔다", async (t) => {
  const unleash = fakeUnleash();
  unleash.flags.set("AB.FEAT-00187.003", { enabled: false, weights: { a: 50, b: 50 } });
  const harness = await createHarness(unleash);
  t.after(() => harness.close());

  const result = await harness.post({ event: "ab", ratio: { a: 50, b: 50 }, flag: "AB.FEAT-00187.003" });
  assert.equal(result.status, 200);
  assert.equal(result.payload.assignment.reason, "flag-disabled");
  assert.equal(harness.starts().length, 0);
  const health = await harness.health();
  assert.equal(health.abSession, null);
  assert.equal(health.displayMode, "single");
});

test("대상 그룹이 아니면(Unleash 판단) 모든 화면이 대조군 A로 시작한다", async (t) => {
  const unleash = fakeUnleash();
  unleash.flags.set("AB.FEAT-00187.004", { enabled: true, weights: { a: 50, b: 50 }, segmentMismatch: true });
  const harness = await createHarness(unleash);
  t.after(() => harness.close());

  const result = await harness.post({ event: "ab", ratio: { a: 50, b: 50 }, flag: "AB.FEAT-00187.004" });
  assert.equal(result.payload.assignment.reason, "segment-not-matched");
  assert.equal(result.payload.assignment.bCount, 0);
  assert.equal(harness.starts().length, 9);
  assert.ok(harness.starts().every((body) => body.view === "2d"));
});

test("Unleash 없이(off): ab-stop으로 9화면을 끝낸다", async (t) => {
  const harness = await createHarness(fakeUnleash({ mode: "off" }));
  t.after(() => harness.close());

  await harness.post({ event: "ab", ratio: { a: 50, b: 50 } });
  assert.equal((await harness.health()).displayMode, "ab");
  const stopped = await harness.post({ event: "ab-stop" });
  assert.equal(stopped.status, 200);
  const health = await harness.health();
  assert.equal(health.displayMode, "single");
  assert.equal(health.abSession, null);
  assert.equal(health.lastAbAssignment, null);
});

test("Unleash 없이(off): 정책 요약(policy)으로 대상 그룹과 적용 기간을 스스로 판단한다", async (t) => {
  const harness = await createHarness(fakeUnleash({ mode: "off" }));
  t.after(() => harness.close());
  const base = { event: "ab", ratio: { a: 40, b: 60 } };
  const today = new Date().toISOString().slice(0, 10);

  // 화면의 사용자 정보(20대, 운전 경력 0년)가 조건에 맞고 기간 안이면 비율대로(A 4 · B 5)
  const inside = await harness.post({
    ...base,
    policy: { conditions: [{ field: "ageGroup", operator: "IN", value: "20대" }, { field: "drivingYears", operator: "NUM_LT", value: "1" }], validFrom: "2000-01-01", validTo: "2999-12-31" },
  });
  assert.equal(inside.status, 200);
  assert.equal(inside.payload.assignment.source, "local");
  assert.equal(inside.payload.assignment.aCount, 4);
  assert.equal(inside.payload.assignment.bCount, 5);

  // 대상 그룹이 아니면 모두 A
  const mismatch = await harness.post({ ...base, policy: { conditions: [{ field: "ageGroup", operator: "IN", value: "30대" }] } });
  assert.equal(mismatch.payload.assignment.reason, "segment-mismatch");
  assert.equal(mismatch.payload.assignment.bCount, 0);

  // 기간이 아직 시작 전이거나 이미 끝났으면 모두 A
  const future = await harness.post({ ...base, policy: { conditions: [], validFrom: "2999-01-01", validTo: "2999-12-31" } });
  assert.equal(future.payload.assignment.reason, "out-of-period");
  const past = await harness.post({ ...base, policy: { conditions: [], validFrom: "2000-01-01", validTo: "2000-12-31" } });
  assert.equal(past.payload.assignment.reason, "out-of-period");
  // 마지막 날은 그날 끝까지 포함한다
  const lastDay = await harness.post({ ...base, policy: { conditions: [], validFrom: "2000-01-01", validTo: today } });
  assert.equal(lastDay.payload.assignment.source, "local");
  assert.equal(lastDay.payload.assignment.aCount, 4);

  // 정책 요약이 없으면 예전처럼 비율만
  const plain = await harness.post(base);
  assert.equal(plain.payload.assignment.source, "ratio");
});

test("SDK가 평가하지 못한 정책(Unleash에 없음)도 정책 요약이 있으면 스스로 판단한다", async (t) => {
  const unleash = fakeUnleash();
  const harness = await createHarness(unleash);
  t.after(() => harness.close());

  const result = await harness.post({
    event: "ab",
    ratio: { a: 70, b: 30 },
    flag: "AB.FEAT-00187.005",
    policy: { conditions: [{ field: "ageGroup", operator: "IN", value: "20대" }] },
  });
  assert.equal(result.payload.assignment.source, "local");
  assert.equal(result.payload.assignment.aCount, 6);
  // Unleash가 정한 세션이 아니라서 감시가 끝내지 않는다.
  await delay(200);
  assert.equal((await harness.health()).abSession.source, "local");
});

test("policy 필드 검증과 ab 이외 이벤트에서의 거절", async (t) => {
  const harness = await createHarness(fakeUnleash({ mode: "off" }));
  t.after(() => harness.close());
  const bad = async (policy) => (await harness.post({ event: "ab", ratio: { a: 50, b: 50 }, policy })).status;
  assert.equal(await bad("x"), 400);
  assert.equal(await bad({ conditions: [{ field: "age group", operator: "IN", value: "20대" }] }), 400);
  assert.equal(await bad({ conditions: [{ field: "ageGroup", operator: "LIKE", value: "20대" }] }), 400);
  assert.equal(await bad({ validFrom: "2026/11/01" }), 400);
  assert.equal(await bad({ extra: 1 }), 400);
  assert.equal((await harness.post({ event: "reset", policy: { conditions: [] } })).status, 400);
});

test("reset과 offer(9화면 모드)는 진행 중이던 A/B 세션을 지운다", async (t) => {
  const unleash = fakeUnleash();
  unleash.flags.set("AB.FEAT-00187.001", { enabled: true, weights: { a: 50, b: 50 } });
  const harness = await createHarness(unleash);
  t.after(() => harness.close());

  await harness.post({ event: "ab", ratio: { a: 50, b: 50 }, flag: "AB.FEAT-00187.001" });
  assert.ok((await harness.health()).abSession);
  await harness.post({ event: "reset" });
  assert.equal((await harness.health()).abSession, null);
});

test("정책 요약 규칙: normalizePolicy와 evaluatePolicy", () => {
  const policy = normalizePolicy({
    conditions: [
      { field: "ageGroup", operator: "NOT_IN", value: "10대, 30대" },
      { field: "drivingYears", operator: "NUM_GTE", value: "0" },
      { field: "drivingYears", operator: "NUM_LTE", value: "2" },
      { field: "drivingYears", operator: "NUM_EQ", value: "0" },
    ],
    validFrom: "2026-11-10",
    validTo: "2026-11-16",
  });
  const props = { ageGroup: "20대", drivingYears: "0" };
  const at = (text) => Date.parse(`${text}T12:00:00+09:00`);
  assert.deepEqual(evaluatePolicy(policy, props, at("2026-11-10")), { active: true, reason: null });
  assert.deepEqual(evaluatePolicy(policy, props, at("2026-11-16")), { active: true, reason: null }, "the last day is included");
  assert.equal(evaluatePolicy(policy, props, at("2026-11-17")).reason, "out-of-period");
  assert.equal(evaluatePolicy(policy, props, at("2026-11-09")).reason, "out-of-period");
  assert.equal(evaluatePolicy(policy, { ...props, ageGroup: "30대" }, at("2026-11-12")).reason, "segment-mismatch");
  assert.equal(evaluatePolicy(policy, { ageGroup: "20대" }, at("2026-11-12")).reason, "segment-mismatch", "a missing property never matches");
  assert.equal(evaluatePolicy(policy, { ...props, drivingYears: "abc" }, at("2026-11-12")).reason, "segment-mismatch");
});

test("ab-preload: 9화면만 처음 상태로 돌려 미리 준비하고, 보이는 화면(displayMode)은 바꾸지 않는다", async (t) => {
  const harness = await createHarness(fakeUnleash({ mode: "off" }));
  t.after(() => harness.close());

  assert.equal((await harness.health()).abPrepared, false);
  const result = await harness.post({ event: "ab-preload" });
  assert.equal(result.status, 200);
  assert.equal(result.payload.requested.length, 9, "only the nine A/B screens");
  const health = await harness.health();
  assert.equal(health.displayMode, "single", "the viewer keeps showing p1");
  assert.equal(health.abPrepared, true);
  assert.ok(health.capabilities.includes("ab-preload"));
  assert.equal(harness.starts().length, 0);

  // 활성화(ab)가 오면 그때 9화면 모드로 바뀐다.
  await harness.post({ event: "ab", ratio: { a: 50, b: 50 } });
  assert.equal((await harness.health()).displayMode, "ab");
  assert.equal((await harness.health()).abPrepared, true);
});

test("ab-preload는 9화면이 이미 보이는 중이면 돌고 있는 화면을 건드리지 않고, reset·offer는 준비를 거둔다", async (t) => {
  const harness = await createHarness(fakeUnleash({ mode: "off" }));
  t.after(() => harness.close());

  await harness.post({ event: "ab", ratio: { a: 50, b: 50 } });
  const resetsBefore = harness.resets().length;
  const ignored = await harness.post({ event: "ab-preload" });
  assert.equal(ignored.status, 200);
  assert.equal(ignored.payload.ignored, true);
  assert.equal(harness.resets().length, resetsBefore, "the running screens were not reset");
  assert.equal((await harness.health()).displayMode, "ab");

  await harness.post({ event: "reset" });
  assert.equal((await harness.health()).abPrepared, false);
  await harness.post({ event: "ab-preload" });
  assert.equal((await harness.health()).abPrepared, true);
  await harness.post({ event: "offer" });
  assert.equal((await harness.health()).abPrepared, false);
});

test("뷰어 화면은 9화면 벽(abwall)을 따로 두어 보이기만 바꾼다", async (t) => {
  const harness = await createHarness(fakeUnleash({ mode: "off" }));
  t.after(() => harness.close());
  const base = harness.baseUrl;
  const html = await (await fetch(`${base}/`)).text();
  assert.ok(html.includes('id="abwall"'), "a separate wall for the nine screens");
  assert.ok(html.includes("abPrepared"), "the viewer reads abPrepared");
});
