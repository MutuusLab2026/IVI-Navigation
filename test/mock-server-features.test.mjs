import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const serverFile = fileURLToPath(new URL("../server/mock-server.mjs", import.meta.url));
const FOLLOWING_DISTANCE_START_MS = 8_000;
let port;
let child;
let logs = "";

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    probe.close(() => resolve(address.port));
  });
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const url = (path) => `http://127.0.0.1:${port}${path}`;

async function getJson(path) {
  const response = await fetch(url(path));
  return { status: response.status, body: await response.json() };
}

async function post(path, body) {
  const response = await fetch(url(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(url("/health"));
      if (response.ok) return;
    } catch {
      // Server process is still starting.
    }
    await sleep(100);
  }
  throw new Error(`server did not start\n${logs}`);
}

async function setAllFeatures(enabled) {
  for (const featureId of ["FEAT-00022", "FEAT-00023", "FEAT-00024"]) {
    const result = await post("/mock/trigger", { event: "feature", featureId, enabled });
    assert.equal(result.status, 200, JSON.stringify(result.body));
  }
}

before(async () => {
  port = await freePort();
  child = spawn(process.execPath, [serverFile], {
    cwd: rootDir,
    env: {
      ...process.env,
      IVI_INSTANCE: "p1",
      IVI_MOCK_HOST: "127.0.0.1",
      IVI_MOCK_PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { logs += chunk.toString(); });
  child.stderr.on("data", (chunk) => { logs += chunk.toString(); });
  await waitForHealth();
});

after(async () => {
  if (!child) return;
  child.kill();
  await new Promise((resolve) => child.once("exit", resolve));
});

beforeEach(async () => {
  await post("/mock/trigger", { event: "reset" });
  await setAllFeatures(true);
});

test("기본 상태는 세 Feature 모두 ON", async () => {
  const featureResponse = await getJson("/mock/features");
  assert.deepEqual(featureResponse.body, {
    "FEAT-00022": true,
    "FEAT-00023": true,
    "FEAT-00024": true,
  });
  const health = await getJson("/health");
  assert.deepEqual(health.body.features, featureResponse.body);
});

test("FEAT-00022 OFF이면 distance-alert가 409 FEATURE_DISABLED", async () => {
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00022", enabled: false });
  const result = await post("/mock/trigger", { event: "distance-alert" });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, "FEATURE_DISABLED");
  assert.equal(result.body.featureId, "FEAT-00022");
});

test("주행 중 FEAT-00022를 끄면 타이머 시점에 전방 안전거리 상태로 바뀌지 않음", async () => {
  assert.equal((await post("/mock/trigger", { event: "driving" })).status, 200);
  await sleep(100);
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00022", enabled: false });
  await sleep(FOLLOWING_DISTANCE_START_MS + 400);
  const health = await getJson("/health");
  assert.equal(health.body.state, "driving");
  assert.equal(health.body.features["FEAT-00022"], false);
});

test("FEAT-00022를 다시 켜면 다음 요청부터 전방 안전거리 안내가 동작", async () => {
  await post("/mock/trigger", { event: "driving" });
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00022", enabled: false });
  assert.equal((await post("/mock/trigger", { event: "distance-alert" })).status, 409);
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00022", enabled: true });
  const result = await post("/mock/trigger", { event: "distance-alert" });
  assert.equal(result.status, 200);
  assert.equal(result.body.state, "following-distance-alert");
});

test("FEAT-00024 OFF이면 icjc 트리거와 진행 터치가 409", async () => {
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00024", enabled: false });
  await post("/mock/trigger", { event: "driving" });
  const trigger = await post("/mock/trigger", { event: "icjc" });
  assert.equal(trigger.status, 409);
  assert.equal(trigger.body.featureId, "FEAT-00024");
  const action = await post("/mock/action/icjc-progress");
  assert.equal(action.status, 409);
  assert.equal(action.body.featureId, "FEAT-00024");
});

test("FEAT-00023 OFF은 다른 주행 규칙에 영향을 주지 않음", async () => {
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00023", enabled: false });
  await post("/mock/trigger", { event: "driving" });
  assert.equal((await post("/mock/trigger", { event: "distance-alert" })).status, 200);
  const health = await getJson("/health");
  assert.equal(health.body.features["FEAT-00023"], false);
});

test("deactivate는 Feature 상태와 무관하게 기존 정책 해제 규칙을 따름", async () => {
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00023", enabled: false });
  await post("/mock/trigger", { event: "offer" });
  await post("/mock/action/trial-accept");
  await sleep(2_200);
  await post("/mock/action/activation-confirm");
  const result = await post("/mock/trigger", { event: "deactivate", policyName: "Beginner Care Pass" });
  assert.equal(result.status, 200);
  assert.equal(result.body.state, "deactivated");
  assert.equal((await getJson("/health")).body.features["FEAT-00023"], false);
});

test("알 수 없는 featureId는 400으로 거절", async () => {
  const result = await post("/mock/trigger", { event: "feature", featureId: "FEAT-99999", enabled: false });
  assert.equal(result.status, 400);
});

// 사용자가 차량 화면(체험권 적용 완료 카드)에서 직접 끄는 기능. 안전 기능은 끌 수 없고, 운영자가 끈 기능은 켤 수 없다.
async function reachAppliedCard() {
  assert.equal((await post("/mock/trigger", { event: "offer" })).status, 200);
  assert.equal((await post("/mock/action/trial-accept")).status, 200);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if ((await getJson("/health")).body.state === "activation-confirmed") return;
    await sleep(100);
  }
  throw new Error("activation-confirmed에 도달하지 못했다");
}

test("사용자는 비안전 기능(FEAT-00024)만 끌 수 있고 안전 기능은 거절된다", async () => {
  await reachAppliedCard();
  const safety = await post("/mock/action/user-feature", { featureId: "FEAT-00022", enabled: false });
  assert.equal(safety.status, 409);
  assert.equal(safety.body.reason, "safety");
  assert.equal((await post("/mock/action/user-feature", { featureId: "FEAT-00023", enabled: false })).body.reason, "safety");

  const off = await post("/mock/action/user-feature", { featureId: "FEAT-00024", enabled: false });
  assert.equal(off.status, 200);
  assert.deepEqual(off.body.userDisabledFeatures, ["FEAT-00024"]);
  // 운영자 Flag는 그대로이고, 실제 동작만 막힌다.
  assert.equal((await getJson("/mock/features")).body["FEAT-00024"], true);
  assert.equal((await post("/mock/trigger", { event: "icjc" })).status, 409);

  const back = await post("/mock/action/user-feature", { featureId: "FEAT-00024", enabled: true });
  assert.deepEqual(back.body.userDisabledFeatures, []);
});

test("운영자가 끈 기능은 사용자가 켤 수 없고, 적용 완료 카드가 아닐 때와 새 제안·reset에서는 설정이 비워진다", async () => {
  // 카드가 아닌 상태에서는 거절
  assert.equal((await post("/mock/action/user-feature", { featureId: "FEAT-00024", enabled: false })).body.reason, "state");

  await reachAppliedCard();
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00024", enabled: false });
  assert.equal((await post("/mock/action/user-feature", { featureId: "FEAT-00024", enabled: true })).body.reason, "operator-off");
  await post("/mock/trigger", { event: "feature", featureId: "FEAT-00024", enabled: true });

  await post("/mock/action/user-feature", { featureId: "FEAT-00024", enabled: false });
  assert.deepEqual((await getJson("/health")).body.userDisabledFeatures, ["FEAT-00024"]);
  await post("/mock/trigger", { event: "reset" });
  assert.deepEqual((await getJson("/health")).body.userDisabledFeatures, []);
});
