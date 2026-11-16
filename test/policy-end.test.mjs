import { spawn } from "node:child_process";
import http from "node:http";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

// 정책 끄기(deactivate)를 상태별로 어떻게 받는지: 주행 전 카드는 닫고, 주행 중에는 주행과 기능을 그대로 두고
// "이번 주행까지만 적용" 안내(policy-end)만 띄우며, 정책이 다시 켜지면(offer) 안내를 거둔다.

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const serverFile = fileURLToPath(new URL("../server/mock-server.mjs", import.meta.url));
let port;
let child;
let logs = "";
const subscriptions = [];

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
const trigger = (event, extra = {}) => post("/mock/trigger", { event, ...extra });
const state = async () => (await getJson("/health")).body.state;
const policyEnd = async () => (await getJson("/health")).body.policyEnd;

// 화면처럼 /events에 연결해 이벤트 이름별 데이터를 모은다.
async function subscribe() {
  const received = [];
  await new Promise((resolve, reject) => {
    const request = http.get(url("/events"), (response) => {
      response.setEncoding("utf8");
      let buffer = "";
      response.on("data", (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const name = /^event: (.+)$/mu.exec(frame)?.[1];
          const data = frame.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
          if (name && data !== undefined) received.push({ name, data });
          if (name === "scenario") resolve();
        }
      });
    });
    request.on("error", reject);
    subscriptions.push(request);
  });
  return received;
}
const policyEndShows = (received) => received.filter((item) => item.name === "policy-end").map((item) => JSON.parse(item.data).show);

// activation-confirmed까지 진행한다(offer → 수락 → 적용 → 확인 카드).
async function toActivationConfirmed() {
  assert.equal((await trigger("offer")).status, 200);
  assert.equal((await post("/mock/action/trial-accept")).status, 200);
  for (let attempt = 0; attempt < 80 && (await state()) !== "activation-confirmed"; attempt += 1) await sleep(100);
  assert.equal(await state(), "activation-confirmed");
}
// 주행 상태(driving)까지 진행한다.
async function toDriving() {
  await toActivationConfirmed();
  assert.equal((await post("/mock/action/activation-confirm")).status, 200);
  assert.equal((await trigger("driving")).status, 200);
  assert.equal(await state(), "driving");
}

before(async () => {
  port = await freePort();
  child = spawn(process.execPath, [serverFile], {
    cwd: rootDir,
    // 안내가 몇 초 뒤 저절로 거두어지는 것은 policy-end-auto.test.mjs가 본다. 여기서는 그 타이머가 상태 확인을 방해하지 않게 길게 둔다.
    env: { ...process.env, IVI_INSTANCE: "p1", IVI_MOCK_HOST: "127.0.0.1", IVI_MOCK_PORT: String(port), IVI_POLICY_END_NOTICE_MS: "600000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { logs += chunk.toString(); });
  child.stderr.on("data", (chunk) => { logs += chunk.toString(); });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(url("/health"))).ok) return;
    } catch {
      // 서버가 아직 시작 중이다.
    }
    await sleep(100);
  }
  throw new Error(`server did not start\n${logs}`);
});

after(async () => {
  for (const subscription of subscriptions.splice(0)) subscription.destroy();
  if (!child) return;
  child.kill();
  await new Promise((resolve) => child.once("exit", resolve));
});

beforeEach(async () => {
  await trigger("reset");
});

test("active에서 정책 끄기는 기존처럼 해제 배너(deactivated)", async () => {
  await toActivationConfirmed();
  await post("/mock/action/activation-confirm");
  assert.equal(await state(), "active");
  const result = await trigger("deactivate", { policyName: "Beginner Care Pass" });
  assert.equal(result.status, 200);
  assert.equal(await state(), "deactivated");
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });
});

test("주행 전 offer·activation-confirmed에서 정책 끄기는 카드를 닫고 기본 화면으로", async () => {
  assert.equal((await trigger("offer")).status, 200);
  assert.equal(await state(), "offer");
  assert.equal((await trigger("deactivate")).status, 200);
  assert.equal(await state(), "default");

  await toActivationConfirmed();
  assert.equal((await trigger("deactivate")).status, 200);
  assert.equal(await state(), "default");
  // 닫힌 뒤 새 제안(offer)을 다시 받을 수 있다.
  assert.equal((await trigger("offer")).status, 200);
});

test("주행 중 정책 끄기는 주행·기능을 그대로 두고 안내만 띄운다(policy-end)", async () => {
  const received = await subscribe();
  await toDriving();
  const result = await trigger("deactivate", { policyName: "Beginner Care Pass" });
  assert.equal(result.status, 200);
  assert.equal(result.body.policyEnd, "notice");
  await sleep(50);
  assert.equal(await state(), "driving", "the drive is not interrupted");
  assert.deepEqual((await getJson("/health")).body.features, { "FEAT-00189": true, "FEAT-00187": true, "FEAT-00188": true });
  assert.deepEqual(await policyEnd(), { pending: true, acknowledged: false });
  assert.equal(policyEndShows(received).at(-1), true);
});

test("안내의 확인은 안내만 닫고 주행·기능은 그대로, 확인할 안내가 없으면 409", async () => {
  const received = await subscribe();
  await toDriving();
  assert.equal((await post("/mock/action/policy-end-confirm")).status, 409, "nothing to confirm yet");
  await trigger("deactivate");
  const confirmed = await post("/mock/action/policy-end-confirm");
  assert.equal(confirmed.status, 200);
  await sleep(50);
  assert.equal(policyEndShows(received).at(-1), false);
  assert.equal(await state(), "driving");
  assert.deepEqual(await policyEnd(), { pending: true, acknowledged: true });
  assert.equal((await post("/mock/action/policy-end-confirm")).status, 409, "already confirmed");
});

test("안내가 떠 있는 동안 정책이 다시 켜지면(offer) 안내를 거두고 계속 진행한다", async () => {
  const received = await subscribe();
  await toDriving();
  // 안내가 없을 때의 offer는 지금까지처럼 409
  assert.equal((await trigger("offer")).status, 409);
  await trigger("deactivate");
  const again = await trigger("offer");
  assert.equal(again.status, 200);
  assert.equal(again.body.policyEnd, "withdrawn");
  await sleep(50);
  assert.equal(policyEndShows(received).at(-1), false);
  assert.equal(await state(), "driving");
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });
  // 다시 끄면 안내가 다시 뜬다.
  assert.equal((await trigger("deactivate")).body.policyEnd, "notice");
});

test("확인한 뒤에 정책이 다시 켜져도 종료 예정 표시를 거둔다", async () => {
  await toDriving();
  await trigger("deactivate");
  await post("/mock/action/policy-end-confirm");
  assert.equal((await trigger("offer")).body.policyEnd, "withdrawn");
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });
});

test("정차해 기본 화면 등으로 가면 종료 예정 표시가 사라진다", async () => {
  await toDriving();
  await trigger("deactivate");
  assert.equal((await policyEnd()).pending, true);
  await trigger("destination");
  assert.equal(await state(), "destination-overview");
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });

});

test("reset은 종료 예정 표시도 지운다", async () => {
  await toDriving();
  await trigger("deactivate");
  await trigger("reset");
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });
  assert.equal(await state(), "default");
});

test("이미 정차한 목적지 화면에서의 정책 끄기는 받기만 하고 바꾸지 않는다", async () => {
  await toDriving();
  await trigger("destination");
  const result = await trigger("deactivate");
  assert.equal(result.status, 200);
  assert.equal(result.body.ignored, true);
  assert.equal(await state(), "destination-overview");
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });
});

test("Kill 흐름에 들어가도 종료 예정 표시는 유지되고 늦게 연결한 화면도 현재 값을 받는다", async () => {
  await toDriving();
  await trigger("deactivate");
  assert.equal((await trigger("notification", { featureId: "FEAT-00189" })).status, 200);
  assert.equal(await state(), "feature-problem-notification");
  assert.equal((await policyEnd()).pending, true);
  const late = await subscribe();
  await sleep(50);
  assert.equal(policyEndShows(late).at(-1), true, "a screen that connects later gets the notice state");
});

test("잘못된 policyName은 주행 중에도 400", async () => {
  await toDriving();
  const result = await trigger("deactivate", { policyName: 123 });
  assert.equal(result.status, 400);
  assert.deepEqual(await policyEnd(), { pending: false, acknowledged: false });
});

test("확인한 뒤 같은 정책 끄기가 또 와도(Feature Flag를 하나씩 끌 때 등) 안내를 다시 띄우지 않는다", async () => {
  const received = await subscribe();
  await toDriving();
  await trigger("deactivate");
  await post("/mock/action/policy-end-confirm");
  await sleep(50);
  const shows = policyEndShows(received).length;
  assert.equal((await trigger("deactivate")).status, 200);
  await sleep(50);
  assert.equal(policyEndShows(received).length, shows, "no new policy-end event");
  assert.deepEqual(await policyEnd(), { pending: true, acknowledged: true });
});
