import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createUnleashEvaluator } from "../server/unleash-evaluator.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FLAG = "AB.FEAT-99999.1";
const SLOTS = Array.from({ length: 9 }, (_, index) => `s${String(index + 1).padStart(2, "0")}`);

const createEvaluator = (overrides = {}) => createUnleashEvaluator({
  mode: "bootstrap",
  readyTimeoutMs: 2_000,
  metricsMs: 60_000,
  ...overrides,
});

const assign = (evaluator, ratio, flag = FLAG) => evaluator.assignAb({ flag, slots: SLOTS, ratio });

test("bootstrap assigns the current rounded 9-screen ratio distribution", async (t) => {
  const evaluator = createEvaluator();
  t.after(() => evaluator.close());

  const cases = [
    [{ a: 50, b: 50 }, 5, 4],
    [{ a: 70, b: 30 }, 6, 3],
    [{ a: 0, b: 100 }, 0, 9],
    [{ a: 100, b: 0 }, 9, 0],
  ];
  for (const [ratio, aCount, bCount] of cases) {
    const result = await assign(evaluator, ratio);
    assert.equal(result.source, "sdk");
    assert.equal(result.aCount, aCount);
    assert.equal(result.bCount, bCount);
    assert.equal(result.perScreen.filter((screen) => screen.variant === "A").length, aCount);
    assert.equal(result.perScreen.filter((screen) => screen.variant === "B").length, bCount);
  }
});

test("same input produces the same user IDs and variant assignment", async (t) => {
  const first = createEvaluator();
  const second = createEvaluator();
  t.after(() => first.close());
  t.after(() => second.close());

  const left = await assign(first, { a: 50, b: 50 });
  const right = await assign(second, { a: 50, b: 50 });
  assert.deepEqual(
    left.perScreen.map(({ instance, variant, view, userId }) => ({ instance, variant, view, userId })),
    right.perScreen.map(({ instance, variant, view, userId }) => ({ instance, variant, view, userId })),
  );
});

test("fallback reasons cover missing flags and unsupported stickiness", async (t) => {
  const evaluator = createEvaluator();
  t.after(() => evaluator.close());

  const missing = await assign(evaluator, { a: 50, b: 50 }, "AB.FEAT-00000.0");
  assert.equal(missing.source, "ratio");
  assert.equal(missing.reason, "flag-missing");

  const random = await assign(evaluator, { a: 50, b: 50 }, "AB.RANDOM.1");
  assert.equal(random.source, "ratio");
  assert.equal(random.reason, "stickiness-not-userid");

  const noVariant = await assign(evaluator, { a: 50, b: 50 }, "AB.NO-VARIANT.1");
  assert.equal(noVariant.source, "ratio");
  assert.equal(noVariant.reason, "variant-not-found");
});

test("off mode never initializes the SDK and uses the legacy ratio assignment", async (t) => {
  const evaluator = createEvaluator({ mode: "off" });
  t.after(() => evaluator.close());

  assert.equal(evaluator.status().ready, false);
  const result = await assign(evaluator, { a: 70, b: 30 });
  assert.equal(result.source, "ratio");
  assert.equal(result.reason, "sdk-off");
  assert.equal(result.aCount, 6);
  assert.equal(result.bCount, 3);
});

test("segment mismatch: the policy does not apply and every screen is the control", async (t) => {
  const evaluator = createEvaluator({
    context: { properties: { ageGroup: "30대", drivingYears: "0", customerGroup: "" } },
  });
  t.after(() => evaluator.close());

  const result = await assign(evaluator, { a: 50, b: 50 });
  // 대상 그룹이 아니면 Unleash는 정책을 적용하지 않는다: 모두 대조군(A, 2D), B는 없다.
  assert.equal(result.source, "sdk");
  assert.equal(result.reason, "segment-not-matched");
  assert.equal(result.off, true);
  assert.equal(result.aCount, 9);
  assert.equal(result.bCount, 0);
  assert.ok(result.perScreen.every((item) => item.variant === "A" && item.view === "2d"));
});

test("per-screen order keeps slot order and maps A to 2D and B to 3D", async (t) => {
  const evaluator = createEvaluator();
  t.after(() => evaluator.close());

  const result = await assign(evaluator, { a: 50, b: 50 });
  assert.deepEqual(result.perScreen.map((screen) => screen.instance), SLOTS);
  for (const screen of result.perScreen) {
    assert.equal(screen.view, screen.variant === "A" ? "2d" : "3d");
    assert.match(screen.userId, new RegExp(`^ivi-${screen.instance}-\\d+$`));
  }
});

test("status never exposes a client token", async (t) => {
  const token = "test-client-token-that-must-not-leak";
  const evaluator = createEvaluator({ mode: "server", clientToken: token, url: "http://127.0.0.1:1/unleash/api/" });
  t.after(() => evaluator.close());

  const status = evaluator.status();
  assert.equal(status.mode, "server");
  assert.equal(status.url, "http://127.0.0.1:1");
  assert.doesNotMatch(JSON.stringify(status), new RegExp(token));
});

// ---- 정책을 켠 직후에도 SDK 평가가 되도록 기다리는 동작 (server 모드, 가짜 Unleash 서버) ----

const abFlagDefinition = (enabled) => {
  const base = JSON.parse(readFileSync(path.resolve(ROOT, "config", "unleash-bootstrap.json"), "utf8"));
  const feature = base.features.find((entry) => entry.name === FLAG);
  return { ...feature, enabled, strategies: feature.strategies, variants: feature.variants };
};

async function startFakeUnleash({ enabledAfterMs }) {
  const base = JSON.parse(readFileSync(path.resolve(ROOT, "config", "unleash-bootstrap.json"), "utf8"));
  const startedAt = Date.now();
  const server = http.createServer((request, response) => {
    if (request.method === "GET" && request.url.startsWith("/client/features")) {
      const enabled = enabledAfterMs !== null && Date.now() - startedAt >= enabledAfterMs;
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ version: 2, features: [abFlagDefinition(enabled)], segments: base.segments ?? [] }));
      return;
    }
    response.writeHead(202, { "Content-Type": "application/json" });
    response.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
}

test("a just-enabled flag is evaluated by the SDK after waiting for it to sync", async (t) => {
  // Flag는 처음 700ms 동안 꺼져 있다가 켜진다. SDK 갱신 주기(200ms)보다 늦게 켜진 것을 기다려야 한다.
  const fake = await startFakeUnleash({ enabledAfterMs: 700 });
  t.after(() => fake.close());
  const evaluator = createUnleashEvaluator({
    mode: "server", url: fake.url, clientToken: "test-token", refreshMs: 200, metricsMs: 60_000,
    readyTimeoutMs: 2_000, flagWaitMs: 2_500,
  });
  t.after(() => evaluator.close());

  const startedAt = Date.now();
  const result = await assign(evaluator, { a: 50, b: 50 });
  assert.equal(result.source, "sdk", `reason=${result.reason}`);
  assert.equal(result.aCount + result.bCount, 9);
  assert.ok(Date.now() - startedAt >= 400, "it had to wait for the flag to be enabled");
});

test("a flag that stays disabled in Unleash is reported as disabled only after the wait", async (t) => {
  const fake = await startFakeUnleash({ enabledAfterMs: null });
  t.after(() => fake.close());
  const evaluator = createUnleashEvaluator({
    mode: "server", url: fake.url, clientToken: "test-token", refreshMs: 200, metricsMs: 60_000,
    readyTimeoutMs: 2_000, flagWaitMs: 500,
  });
  t.after(() => evaluator.close());

  const startedAt = Date.now();
  const result = await assign(evaluator, { a: 50, b: 50 });
  const elapsed = Date.now() - startedAt;
  // Unleash에 있는데 끝까지 꺼져 있으면(없는 Flag가 아니라) 실험을 시작하지 않는다.
  assert.equal(result.source, "sdk");
  assert.equal(result.reason, "flag-disabled");
  assert.equal(result.off, true);
  assert.equal(result.aCount, 9);
  assert.equal(result.bCount, 0);
  assert.ok(elapsed >= 450, `waited ${elapsed}ms`);
});

test("bootstrap mode does not wait for a missing flag", async (t) => {
  const evaluator = createEvaluator({ flagWaitMs: 2_000 });
  t.after(() => evaluator.close());
  const startedAt = Date.now();
  const result = await assign(evaluator, { a: 50, b: 50 }, "AB.DOES-NOT-EXIST.1");
  assert.equal(result.reason, "flag-missing");
  assert.ok(Date.now() - startedAt < 500, "bootstrap values never change, so there is nothing to wait for");
});

test("flagState, enabledAbFlags and ratioOf read what the SDK already holds", async (t) => {
  const evaluator = createEvaluator();
  t.after(() => evaluator.close());
  await assign(evaluator, { a: 50, b: 50 }); // SDK가 준비될 때까지 기다린다

  assert.deepEqual(evaluator.flagState(FLAG), { known: true, enabled: true });
  assert.deepEqual(evaluator.flagState("AB.NOT-THERE.1"), { known: false, enabled: false });
  assert.ok(evaluator.enabledAbFlags().includes(FLAG));
  assert.ok(evaluator.enabledAbFlags().every((name) => name.startsWith("AB.")));
  // 부트스트랩 Flag의 Variant 가중치는 A 500 · B 500이다.
  assert.deepEqual(evaluator.ratioOf(FLAG), { a: 50, b: 50 });
  assert.equal(evaluator.ratioOf("AB.NOT-THERE.1"), null);
});

test("without the SDK (off) flagState, enabledAbFlags and ratioOf report nothing", () => {
  const evaluator = createUnleashEvaluator({ mode: "off" });
  assert.equal(evaluator.flagState(FLAG), null);
  assert.equal(evaluator.enabledAbFlags(), null);
  assert.equal(evaluator.ratioOf(FLAG), null);
  evaluator.close();
});
