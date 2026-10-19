const port = process.env.IVI_MOCK_PORT ?? "4174";
const baseUrl = `http://127.0.0.1:${port}`;
const allowed = new Set([
  "reset",
  "offer",
  "offer-manual",
  "driving",
  "ab",
  "distance-alert",
  "icjc",
  "notification",
  "destination",
  "kill",
  "report",
]);

const command = process.argv[2]?.toLowerCase();
if (!command || !allowed.has(command)) {
  console.error(
    "usage: npm.cmd --silent run trigger -- <reset|offer|offer-manual|driving|ab|distance-alert|icjc|notification|destination|kill|report>",
  );
  process.exit(1);
}

try {
  const response = await fetch(`${baseUrl}/mock/trigger`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: command }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${payload.error ?? "trigger failed"}`);
  }
  console.log(`[IVI TRIGGER][SENT] command=${command} state=${payload.state}`);
} catch (error) {
  console.error(`[IVI TRIGGER][ERROR] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
