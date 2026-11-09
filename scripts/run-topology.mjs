import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { loadTopology } from "../server/topology.mjs";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const mode = process.argv[2] ?? "web";
const options = process.argv.slice(3);
if (!["web", "test"].includes(mode) || options.some(value => !["--no-browser", "--kiosk"].includes(value))) {
  console.error("Usage: RUN.cmd [--kiosk] | RUN-TEST.cmd [--kiosk]"); process.exit(1);
}
const topology = loadTopology();
const children = [];
let stopping = false;
function shutdown(reason, code = 0) {
  if (stopping) return; stopping = true;
  console.log("[IVI] stopping: " + reason);
  for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 1000).unref();
}
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
function start(label, args, env) {
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  children.push(child);
  for (const [input, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    input.on("data", chunk => { for (const line of chunk.toString().split(/\r?\n/)) if (line) output.write("[" + label + "] " + line + "\n"); });
  }
  child.once("error", error => shutdown(label + ": " + error.message, 1));
  child.once("exit", code => { if (!stopping) shutdown(label + " exited (" + code + ")", 1); });
}
async function checkFree(port, host) {
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", () => reject(new Error("Port " + port + " is in use. Stop the previous IVI run first.")));
    probe.listen(port, host, () => probe.close(resolve));
  });
}
try {
  const bindHost = mode === "test" ? "127.0.0.1" : topology.screen.bindHost;
  await checkFree(topology.dispatcher.controlPort, mode === "test" ? "127.0.0.1" : topology.dispatcher.host);
  for (const instance of topology.all) await checkFree(instance.port, bindHost);
  if (process.env.IVI_SKIP_BUILD !== "1") {
    for (const args of [["node_modules/typescript/bin/tsc", "--noEmit"], ["node_modules/vite/bin/vite.js", "build"]]) {
      const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit", windowsHide: true });
      if (result.status !== 0) throw new Error("Build failed. Run npm.cmd ci if dependencies are missing.");
    }
  }
  if (!existsSync(path.join(ROOT, "dist/index.html"))) throw new Error("Missing dist/index.html. Run npm.cmd run build.");
  console.log("[IVI] mode=" + mode + " (p1 and all nine A/B servers)");
  start("dispatcher", ["server/trigger-dispatcher.mjs"], { IVI_TOPOLOGY: topology.file, IVI_RUN_MODE: mode });
  for (const instance of topology.all) start(instance.id, ["server/mock-server.mjs"], {
    IVI_TOPOLOGY: topology.file, IVI_RUN_MODE: mode, IVI_INSTANCE: instance.id,
    IVI_MOCK_HOST: bindHost, IVI_MOCK_PORT: String(instance.port),
    IVI_INITIAL_VIEW: instance.id === topology.primary.id ? topology.primary.view : "2d",
    IVI_RC_EVENTS_URL: "",
  });
  const viewUrl = "http://127.0.0.1:" + topology.dispatcher.controlPort;
  let ready = false;
  for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
    try {
      const responses = await Promise.all([viewUrl + "/health", ...topology.all.map(instance => "http://127.0.0.1:" + instance.port + "/health")].map(url => fetch(url, { signal: AbortSignal.timeout(1000) })));
      if (responses.every(response => response.ok)) { ready = true; break; }
    } catch {}
    await delay(250);
  }
  if (!ready) throw new Error("IVI servers did not become ready.");
  console.log("[IVI] ready: " + viewUrl + " mode=" + mode);
  if (!options.includes("--no-browser")) {
    const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean).map(folder => path.join(folder, "Microsoft/Edge/Application/msedge.exe")).find(existsSync);
    if (!edge) throw new Error("Microsoft Edge was not found. Open " + viewUrl + " manually, or use --no-browser.");
    const args = options.includes("--kiosk") ? ["--kiosk", viewUrl, "--edge-kiosk-type=fullscreen", "--no-first-run"] : ["--new-window", viewUrl];
    const browser = spawn(edge, args, { stdio: "ignore", detached: true, windowsHide: true });
    browser.once("error", error => console.error("[IVI] browser: " + error.message)); browser.unref();
  }
} catch (error) { console.error("[IVI][ERROR] " + error.message); shutdown("startup failed", 1); process.exitCode = 1; }
