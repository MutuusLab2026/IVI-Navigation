import { loadTopology } from "../server/topology.mjs";

const topology = loadTopology();
const host = (process.env.IVI_DISPATCH_HOST ?? "127.0.0.1").trim();

const toPort = (value, label) => {
  const port = Number.parseInt(String(value), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`[IVI TRIGGER][ERROR] Invalid ${label}: ${value}`);
    process.exit(1);
  }
  return port;
};

const controlPort = toPort(
  process.env.IVI_CONTROL_PORT ?? topology.dispatcher.controlPort,
  "IVI_CONTROL_PORT",
);
const allowed = new Set([
  "reset",
  "offer",
  "offer-manual",
  "deactivate",
  "deactivated-confirm",
  "distance-alert",
  "icjc",
  "notification",
  "destination",
  "kill",
  "report",
  "start",
  "start-ab",
  "feature",
]);
const primaryId = topology.primary.id;

const usage = `usage: npm.cmd --silent run trigger -- <command>

  start       시나리오 1 기능제어 주행 시작
  start-ab    시나리오 2 A/B 9대 주행 시작
  offer       p1 체험권 제안
  deactivate [정책 이름]
              p1 정책 비활성화(활성화 화면에서만). 배너 제목은
              "Beginner Care Pass가 해제되었습니다" 고정, 이름은
              기록용(/health policyName). 배너는 확인까지 남는다.
  deactivated-confirm
              p1 정책 비활성화 배너의 "확인" 터치와 같다(배너 → 초기 화면).
              p1 화면 서버(${topology.primary.port})의 터치 액션으로 직접 보낸다.
  reset       전체 초기화
  feature <FEAT-ID> on|off
              p1 기능 하나를 켜거나 끈다(예: FEAT-00022 off).
  notification | kill | report | destination | distance-alert | icjc

  port   = control ${controlPort}
  host   = ${host} (IVI_DISPATCH_HOST)`;

const command = process.argv[2]?.trim().toLowerCase();
const extraArg = process.argv[3]?.trim().toLowerCase();
// deactivate only: the rest of the arguments is the policy name (as typed).
const policyName = command === "deactivate" ? process.argv.slice(3).join(" ").trim() : "";
const featureId = command === "feature" ? (process.argv[3] ?? "").trim().toUpperCase() : "";
const featureState = command === "feature" ? (process.argv[4] ?? "").trim().toLowerCase() : "";

if (!command || !allowed.has(command)) {
  console.error(usage);
  process.exit(1);
}
if (command === "feature") {
  if (!/^FEAT-\d{5}$/.test(featureId) || !["on", "off"].includes(featureState) || process.argv[5]) {
    console.error("[IVI TRIGGER][ERROR] feature <FEAT-ID> on|off 형식으로 입력하세요.");
    process.exit(1);
  }
} else if (extraArg && command !== "deactivate") {
  console.error(`[IVI TRIGGER][ERROR] ${command} does not take a target.`);
  process.exit(1);
}

// Touch actions go to the p1 screen server itself, as the screen's own touch
// does (the dispatcher forwards only /mock/trigger events).
const touchActionPaths = new Map([
  ["deactivated-confirm", "/mock/action/deactivated-confirm"],
]);
if (touchActionPaths.has(command)) {
  const endpoint = `http://${host}:${topology.primary.port}${touchActionPaths.get(command)}`;
  try {
    const response = await fetch(endpoint, { method: "POST" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`[IVI TRIGGER][ERROR] action=${command} ${endpoint} HTTP ${response.status}: ${payload.error ?? "failed"}${payload.state ? ` (state=${payload.state})` : ""}`);
      process.exit(1);
    }
    console.log(`[IVI TRIGGER][SENT] action=${command} instance=${primaryId} state=${payload.state ?? "?"}`);
    process.exit(0);
  } catch (error) {
    console.error(`[IVI TRIGGER][ERROR] action=${command} ${endpoint} ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

const sends = [];
if (command === "start") {
  // 시나리오 1: 기능제어 화면(p1)만 주행 시작
  sends.push({ port: controlPort, body: { event: "driving", instance: primaryId } });
} else if (command === "start-ab") {
  // 시나리오 2: Web과 같은 4176 단일 경로로 기본 A/B 비율을 전달한다.
  const aSlots = topology.slots.filter((variant) => variant === "a").length;
  const a = (aSlots / topology.slots.length) * 100;
  sends.push({ port: controlPort, body: { event: "ab", ratio: { a, b: 100 - a } } });
} else if (command === "deactivate" && policyName) {
  sends.push({ port: controlPort, body: { event: command, policyName } });
} else if (command === "feature") {
  sends.push({ port: controlPort, body: { event: "feature", featureId, enabled: featureState === "on" } });
} else {
  sends.push({ port: controlPort, body: { event: command } });
}

const describe = (body) => {
  if (body.instance) return `event=${body.event} instance=${body.instance}`;
  if (body.event === "ab") return `event=ab ratio=${body.ratio.a}:${body.ratio.b}`;
  if (body.event === "feature") return `event=feature featureId=${body.featureId} enabled=${body.enabled}`;
  if (body.policyName) return `event=${body.event} policyName=${JSON.stringify(body.policyName)} rule=default`;
  return `event=${body.event} rule=default`;
};

async function sendOne({ port, body }) {
  const endpoint = `http://${host}:${port}/mock/trigger`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(
      `${describe(body)} port=${port} ${error instanceof Error ? error.message : error}`,
    );
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) {
    const detail = payload.message ?? payload.error ?? `HTTP ${response.status}`;
    const failed = Array.isArray(payload.results)
      ? payload.results
        .filter((result) => !result.ok)
        .map((result) => `${result.instance}:${result.error ?? result.status ?? "failed"}`)
        .join(", ")
      : "";
    throw new Error(
      `${describe(body)} port=${port} HTTP ${response.status}: ${detail}${failed ? ` (${failed})` : ""}`,
    );
  }
  const target = payload.target ? JSON.stringify(payload.target) : "-";
  const skipped = Array.isArray(payload.skipped) && payload.skipped.length
    ? ` skipped=${payload.skipped.join(",")}`
    : "";
  return `${describe(body)} target=${target} delivered=${payload.delivered ?? "?"} failed=${payload.failed ?? 0}${skipped}`;
}

const results = await Promise.allSettled(sends.map((send) => sendOne(send)));
let failed = false;
for (const result of results) {
  if (result.status === "fulfilled") {
    console.log(`[IVI TRIGGER][SENT] ${result.value}`);
  } else {
    failed = true;
    console.error(`[IVI TRIGGER][ERROR] ${result.reason instanceof Error ? result.reason.message : result.reason}`);
  }
}
if (failed) process.exit(1);
