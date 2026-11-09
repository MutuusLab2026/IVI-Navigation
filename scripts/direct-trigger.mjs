import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTopology } from "../server/topology.mjs";
export function parseCommand(args) {
  const [event, a, b, ...rest] = args;
  if (!["offer", "kill", "ab", "reset"].includes(event)) throw new Error("Use offer, kill, ab <A%> <B%>, or reset.");
  if (event === "ab") {
    if (a === undefined || b === undefined || rest.length || !String(a).trim() || !String(b).trim()) throw new Error("Usage: TRIGGER.cmd ab <A%> <B%>");
    const ratio = { a: Number(a), b: Number(b) };
    if (![ratio.a, ratio.b].every(n => Number.isFinite(n) && n >= 0 && n <= 100) || Math.abs(ratio.a + ratio.b - 100) > 0.000001) throw new Error("A and B must be 0..100 and add up to 100.");
    return { event, ratio };
  }
  if (args.length !== 1) throw new Error(event + " takes no additional arguments.");
  return { event };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const body = parseCommand(process.argv.slice(2));
    const topology = loadTopology();
    const root = "http://" + (process.env.IVI_DISPATCH_HOST ?? "127.0.0.1") + ":" + (process.env.IVI_CONTROL_PORT ?? topology.dispatcher.controlPort);
    const health = await fetch(root + "/health", { signal: AbortSignal.timeout(5000) }).then(response => response.json());
    if (health.mode !== "test") throw new Error("Manual triggers require RUN-TEST.cmd. RUN.cmd is controlled by Web.");
    const response = await fetch(root + "/mock/test-trigger", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message ?? result.error ?? "HTTP " + response.status);
    console.log("[IVI TEST] " + JSON.stringify(result));
  } catch (error) { console.error("[IVI TEST] " + error.message); process.exitCode = 1; }
}
