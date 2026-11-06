import assert from "node:assert/strict";
import test from "node:test";
import { createUnleashEvaluator } from "../server/unleash-evaluator.mjs";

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

test("segment mismatch falls back before evaluating variants", async (t) => {
  const evaluator = createEvaluator({
    context: { properties: { ageGroup: "30대", drivingYears: "0", customerGroup: "" } },
  });
  t.after(() => evaluator.close());

  const result = await assign(evaluator, { a: 50, b: 50 });
  assert.equal(result.source, "ratio");
  assert.equal(result.reason, "context-not-matched");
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

test("feature evaluation uses bootstrap values, missing flags, and off mode", async (t) => {
  const features = [
    {
      name: "care_00022_signal",
      description: "enabled feature",
      type: "release",
      project: "default",
      enabled: true,
      stale: false,
      strategies: [{ name: "default", parameters: {}, constraints: [] }],
      variants: [],
    },
    {
      name: "care_00023_flag",
      description: "disabled feature",
      type: "release",
      project: "default",
      enabled: false,
      stale: false,
      strategies: [{ name: "default", parameters: {}, constraints: [] }],
      variants: [],
    },
  ];
  const evaluator = createEvaluator({ bootstrapData: features });
  t.after(() => evaluator.close());

  assert.deepEqual(await evaluator.evaluateFeature("care_00022_signal"), {
    available: true,
    enabled: true,
    reason: null,
  });
  assert.deepEqual(await evaluator.evaluateFeature("care_00023_flag"), {
    available: true,
    enabled: false,
    reason: null,
  });
  assert.deepEqual(await evaluator.evaluateFeature("missing_flag"), {
    available: false,
    enabled: true,
    reason: "flag-missing",
  });

  const off = createEvaluator({ mode: "off" });
  t.after(() => off.close());
  assert.deepEqual(await off.evaluateFeature("care_00022_signal"), {
    available: false,
    enabled: true,
    reason: "sdk-off",
  });
});
