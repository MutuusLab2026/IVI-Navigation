const ports = {
  a: process.env.IVI_A_PORT ?? "4174",
  b: process.env.IVI_B_PORT ?? "4175",
};
const allowed = new Set([
  "reset",
  "offer",
  "offer-manual",
  "driving",
  "a",
  "b",
  "ab",
  "distance-alert",
  "icjc",
  "notification",
  "destination",
  "kill",
  "report",
]);

const usage = `usage: npm.cmd --silent run trigger -- <event> [a|b|both]

  a       Variant A 이벤트를 A 서버(기본 4174)로만 전송
  b       Variant B 이벤트를 B 서버(기본 4175)로만 전송
  ab      a를 A 서버로, b를 B 서버로 동시에 전송

  공통 이벤트: reset|offer|offer-manual|driving|distance-alert|icjc|notification|destination|kill|report
  공통 이벤트의 target: both(기본, 두 서버 동시) | a | b
  포트 변경: IVI_A_PORT=4174 IVI_B_PORT=4175`;

const command = process.argv[2]?.toLowerCase();
const targetArg = process.argv[3]?.toLowerCase();
if (!command || !allowed.has(command)) {
  console.error(usage);
  process.exit(1);
}
if (targetArg && !["a", "b", "both"].includes(targetArg)) {
  console.error(usage);
  process.exit(1);
}
if (targetArg && ["a", "b", "ab"].includes(command)) {
  console.error(`[IVI TRIGGER][ERROR] ${command} already selects its target. Omit the target argument.`);
  process.exit(1);
}

for (const variant of ["a", "b"]) {
  const port = Number.parseInt(ports[variant], 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`[IVI TRIGGER][ERROR] Invalid ${variant === "a" ? "IVI_A_PORT" : "IVI_B_PORT"}: ${ports[variant]}`);
    process.exit(1);
  }
}

const sends =
  command === "a"
    ? [{ variant: "a", event: "a" }]
    : command === "b"
      ? [{ variant: "b", event: "b" }]
      : command === "ab"
        ? [
            { variant: "a", event: "a" },
            { variant: "b", event: "b" },
          ]
        : (targetArg ?? "both") === "both"
          ? [
              { variant: "a", event: command },
              { variant: "b", event: command },
            ]
          : [{ variant: targetArg, event: command }];

async function sendOne({ variant, event }) {
  const port = ports[variant];
  const endpoint = `http://127.0.0.1:${port}/mock/trigger`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event }),
    });
  } catch (error) {
    throw new Error(
      `variant=${variant.toUpperCase()} port=${port} event=${event} ${error instanceof Error ? error.message : error}`,
    );
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `variant=${variant.toUpperCase()} port=${port} event=${event} HTTP ${response.status}: ${payload.error ?? "trigger failed"}`,
    );
  }
  return `variant=${variant.toUpperCase()} port=${port} event=${event} state=${payload.state}`;
}

const results = await Promise.allSettled(sends.map((send) => sendOne(send)));
let failed = false;
for (const result of results) {
  if (result.status === "fulfilled") {
    console.log(`[IVI TRIGGER][SENT] ${result.value}`);
  } else {
    failed = true;
    console.error(
      `[IVI TRIGGER][ERROR] ${result.reason instanceof Error ? result.reason.message : result.reason}`,
    );
  }
}
if (failed) process.exit(1);
