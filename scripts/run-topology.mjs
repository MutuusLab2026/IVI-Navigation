import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadTopology } from "../server/topology.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const profile = (process.argv[2] ?? "").trim().toLowerCase();

if (profile !== "single" && profile !== "ab") {
  console.error("usage: node scripts/run-topology.mjs <single|ab>");
  console.error("  single : dispatcher + primary screen (scenario 1)");
  console.error("  ab     : dispatcher + all configured screens (A/B)");
  process.exit(1);
}

let topology;
try {
  topology = loadTopology();
} catch (error) {
  console.error(`[IVI][ERROR] ${error.message}`);
  process.exit(1);
}

if (!existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error("[IVI][ERROR] dist/index.html not found. Run: npm.cmd run build");
  process.exit(1);
}

const selected = profile === "single" ? [topology.primary] : topology.instances;
const children = [];
let shuttingDown = false;

function start(label, args, env, critical = false) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.push({ label, child, critical });

  const write = (stream) => (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) stream.write(`[${label}] ${line}\n`);
    }
  };
  child.stdout.on("data", write(process.stdout));
  child.stderr.on("data", write(process.stderr));
  child.on("error", (error) => {
    console.error(`[${label}][ERROR] ${error.message}`);
  });
  child.on("exit", (code, signal) => {
    console.log(`[${label}] exited code=${code ?? "null"} signal=${signal ?? "none"}`);
    if (critical && !shuttingDown) shutdown(`critical process ${label} exited`);
  });
  return child;
}

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[IVI] shutdown: ${reason}`);
  for (const { child } of children) {
    if (child.exitCode === null && !child.killed) child.kill("SIGTERM");
  }
  const timer = setTimeout(() => process.exit(0), 1_500);
  timer.unref();
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

console.log(`[IVI] profile=${profile} topology=${topology.file}`);
start("dispatcher", ["server/trigger-dispatcher.mjs"], { IVI_TOPOLOGY: topology.file }, true);

for (const instance of selected) {
  const env = {
    IVI_INSTANCE: instance.id,
    IVI_TOPOLOGY: topology.file,
    IVI_MOCK_HOST: process.env.IVI_MOCK_HOST ?? topology.screen.bindHost,
    IVI_MOCK_PORT: String(instance.port),
    // 시나리오 1 primary는 3D로 시작하고, A/B 화면은 모두 2D로 시작한다.
    IVI_INITIAL_VIEW: profile === "single" ? topology.primary.view : "2d",
  };
  // A/B 시나리오는 RC 이벤트를 쓰지 않는다. 시나리오 1(single)의 primary만
  // 기본 RC SSE(IVI_RC_EVENTS_URL 또는 기본 주소)를 구독한다.
  if (profile === "ab") env.IVI_RC_EVENTS_URL = "";
  start(instance.id, ["server/mock-server.mjs"], env);
}

console.log(
  `[IVI] dispatcher entries: a=${topology.dispatcher.aEntryPort} b=${topology.dispatcher.bEntryPort} control=${topology.dispatcher.controlPort}`,
);
console.log(`[IVI] view: http://127.0.0.1:${topology.dispatcher.controlPort}`);
for (const instance of topology.all) {
  const state = selected.some((selectedInstance) => selectedInstance.id === instance.id)
    ? "started"
    : "not started";
  const primary = instance.id === topology.primary.id ? " PRIMARY" : "";
  const view = instance.role === "primary" ? instance.view : `${instance.initialView}->${instance.activatedView}`;
  console.log(
    `[IVI] ${instance.id} ${instance.variant}/${view} http://127.0.0.1:${instance.port} ${state}${primary}`,
  );
}
