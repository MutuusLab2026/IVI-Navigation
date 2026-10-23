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

const ports = {
  a: toPort(process.env.IVI_A_PORT ?? topology.dispatcher.aEntryPort, "IVI_A_PORT"),
  b: toPort(process.env.IVI_B_PORT ?? topology.dispatcher.bEntryPort, "IVI_B_PORT"),
  control: toPort(process.env.IVI_CONTROL_PORT ?? topology.dispatcher.controlPort, "IVI_CONTROL_PORT"),
};
const allowed = new Set([
  "reset",
  "offer",
  "offer-manual",
  "distance-alert",
  "icjc",
  "notification",
  "destination",
  "kill",
  "report",
  "start",
  "start-ab",
]);
const primaryId = topology.primary.id;

const usage = `usage: npm.cmd --silent run trigger -- <command>

  start       시나리오 1 기능제어 주행 시작
  start-ab    시나리오 2 A/B 8대 주행 시작
  offer       p1 체험권 제안
  reset       전체 초기화
  notification | kill | report | destination | distance-alert | icjc

  ports  = A entry ${ports.a}, B entry ${ports.b}, control ${ports.control}
  host   = ${host} (IVI_DISPATCH_HOST)`;

const command = process.argv[2]?.trim().toLowerCase();
const extraArg = process.argv[3]?.trim().toLowerCase();

if (!command || !allowed.has(command)) {
  console.error(usage);
  process.exit(1);
}
if (extraArg) {
  console.error(`[IVI TRIGGER][ERROR] ${command} does not take a target.`);
  process.exit(1);
}

const sends = [];
if (command === "start") {
  // 시나리오 1: 기능제어 화면(p1)만 주행 시작
  sends.push({ port: ports.control, body: { event: "driving", instance: primaryId } });
} else if (command === "start-ab") {
  // 시나리오 2: Web과 같은 a/b entry로 A/B 8대를 동시에 시작
  sends.push({ port: ports.a, body: { event: "a" } });
  sends.push({ port: ports.b, body: { event: "b" } });
} else {
  sends.push({ port: ports.control, body: { event: command } });
}

const describe = (body) => {
  if (body.instance) return `event=${body.event} instance=${body.instance}`;
  if (body.event === "a" || body.event === "b") return `event=${body.event} variant=${body.event}`;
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
