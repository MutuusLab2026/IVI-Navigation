import { spawn } from "node:child_process";
import http from "node:http";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

// 주행 중 정책 끄기 안내는 확인 버튼 없이 몇 초 뒤 서버가 스스로 거둔다(IVI_POLICY_END_NOTICE_MS, 기본 4초).
// 거둔 뒤에도 종료 예정 표시는 정차할 때까지 남고, 같은 정책 끄기가 또 와도 안내를 다시 띄우지 않는다.

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const serverFile = fileURLToPath(new URL("../server/mock-server.mjs", import.meta.url));
const NOTICE_MS = 700;
let port;
let child;
let logs = "";
let subscription;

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
const post = async (path, body) => {
  const response = await fetch(url(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
};
const trigger = (event, extra = {}) => post("/mock/trigger", { event, ...extra });
const health = async () => (await (await fetch(url("/health"))).json());

before(async () => {
  port = await freePort();
  child = spawn(process.execPath, [serverFile], {
    cwd: rootDir,
    env: { ...process.env, IVI_INSTANCE: "p1", IVI_MOCK_HOST: "127.0.0.1", IVI_MOCK_PORT: String(port), IVI_POLICY_END_NOTICE_MS: String(NOTICE_MS) },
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
  subscription?.destroy();
  if (!child) return;
  child.kill();
  await new Promise((resolve) => child.once("exit", resolve));
});

test("안내는 몇 초 뒤 저절로 거두어지고, 주행·기능·종료 예정 표시는 그대로이며, 같은 정책 끄기로 다시 뜨지 않는다", async () => {
  const shows = [];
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
          if (name === "policy-end") shows.push(JSON.parse(data).show);
          if (name === "scenario") resolve();
        }
      });
    });
    request.on("error", reject);
    subscription = request;
  });

  await trigger("reset");
  assert.equal((await trigger("offer")).status, 200);
  assert.equal((await post("/mock/action/trial-accept")).status, 200);
  for (let attempt = 0; attempt < 80 && (await health()).state !== "activation-confirmed"; attempt += 1) await sleep(100);
  assert.equal((await post("/mock/action/activation-confirm")).status, 200);
  assert.equal((await trigger("driving")).status, 200);

  const startedAt = Date.now();
  assert.equal((await trigger("deactivate")).body.policyEnd, "notice");
  await sleep(150);
  assert.equal(shows.at(-1), true, "the notice is shown right away");
  assert.deepEqual((await health()).policyEnd, { pending: true, acknowledged: false });

  for (let attempt = 0; attempt < 60 && shows.at(-1) !== false; attempt += 1) await sleep(50);
  const shownFor = Date.now() - startedAt;
  assert.equal(shows.at(-1), false, "the notice withdrew by itself");
  assert.ok(shownFor >= NOTICE_MS - 100 && shownFor < NOTICE_MS + 1500, `shown for ${shownFor}ms`);

  const after = await health();
  assert.equal(after.state, "driving", "the drive is not interrupted");
  assert.deepEqual(after.policyEnd, { pending: true, acknowledged: true }, "the end-of-trip mark stays until the car stops");
  const count = shows.length;
  assert.equal((await trigger("deactivate")).status, 200);
  await sleep(200);
  assert.equal(shows.length, count, "the same policy-off does not show the notice again");

  // 정차하면 표시가 사라진다.
  await trigger("destination");
  assert.deepEqual((await health()).policyEnd, { pending: false, acknowledged: false });
});
