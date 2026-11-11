import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as httpServer } from "node:http";
import net from "node:net";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createDispatcher } from "../server/trigger-dispatcher.mjs";
import { loadTopology } from "../server/topology.mjs";

// 이 시험은 Unleash 서버 상태와 상관없이 돌아야 한다. 이 PC의 .env.local이 SDK 모드(server)여도 SDK를 쓰지 않는다(A/B의 Unleash 연동은 test:unleash가 본다).
process.env.IVI_UNLEASH_MODE = "off";
import { parseCommand } from "../scripts/direct-trigger.mjs";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
async function request(url, body) {
  const response = await fetch(url, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) });
  return { status: response.status, body: await response.json() };
}
async function wait(url, predicate, timeout = 10000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await request(url); if (last.status === 200 && predicate(last.body)) return last.body; } catch {}
    await delay(50);
  }
  throw new Error("Timeout " + url + ": " + JSON.stringify(last?.body));
}
async function freeRange() {
  for (let attempt = 0; attempt < 30; attempt++) {
    const base = 24000 + Math.floor(Math.random() * 25000), held = [];
    try {
      for (let offset = -2; offset < 9; offset++) {
        const server = net.createServer();
        held.push(server);
        await new Promise((resolve, reject) => { server.once("error", reject); server.listen(base + offset, "127.0.0.1", resolve); });
      }
      return base;
    } catch {} finally { await Promise.all(held.map(server => new Promise(resolve => server.listening ? server.close(resolve) : resolve()))); }
  }
  throw new Error("No free test ports");
}
async function rig(rcUrl = "") {
  const folder = mkdtempSync(path.join(os.tmpdir(), "ivi-run-modes-"));
  const basePort = await freeRange(), control = basePort - 2, primary = basePort - 1;
  const file = path.join(folder, "topology.json");
  writeFileSync(file, JSON.stringify({ dispatcher: { host: "127.0.0.1", controlPort: control }, screen: { host: "127.0.0.1", bindHost: "127.0.0.1" }, primary: { id: "p1", port: primary, variant: "b", view: "3d" }, basePort, slots: ["a","a","a","a","a","b","b","b","b"] }));
  const topology = loadTopology(file), children = [], logs = [];
  let dispatcher;
  async function close() {
    await dispatcher?.close();
    await Promise.all(children.map(child => new Promise(resolve => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once("exit", resolve); child.kill("SIGTERM");
    })));
    rmSync(folder, { recursive: true, force: true });
  }
  try {
    for (const instance of topology.all) {
      const child = spawn(process.execPath, ["server/mock-server.mjs"], { cwd: ROOT, env: { ...process.env, IVI_TOPOLOGY: file, IVI_INSTANCE: instance.id, IVI_MOCK_PORT: String(instance.port), IVI_MOCK_HOST: "127.0.0.1", IVI_INITIAL_VIEW: instance.id === "p1" ? "3d" : "2d", IVI_RC_EVENTS_URL: "" }, stdio: ["ignore","pipe","pipe"], windowsHide: true });
      for (const stream of [child.stdout,child.stderr]) stream.on("data", chunk => { logs.push(chunk.toString()); if (logs.length > 100) logs.shift(); });
      children.push(child);
    }
    await Promise.all(topology.all.map(instance => wait(instance.url + "/health", () => true)));
    dispatcher = createDispatcher({ topology, rcUrl }); await dispatcher.listen();
    const root = "http://127.0.0.1:" + control, p1 = "http://127.0.0.1:" + primary;
    return { root, p1, control, topology, children, logs, close,
      send: body => request(root + "/mock/trigger", body),
      touch: action => request(p1 + "/mock/action/" + action, {}),
      state: () => request(p1 + "/health") };
  } catch (error) { await close(); throw error; }
}
async function activate(r) {
  assert.equal((await r.send({ event: "offer" })).status, 200);
  assert.equal((await r.touch("trial-accept")).status, 200);
  await wait(r.p1 + "/health", body => body.state === "activation-confirmed");
  assert.equal((await r.touch("activation-confirm")).status, 200);
  return Date.now();
}
async function command(executable, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore","pipe","pipe"], windowsHide: true });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => output += chunk);
    child.once("error", reject); child.once("exit", code => resolve({ code, output }));
  });
}
test("standalone command grammar rejects removed commands and invalid ratios", () => {
  assert.deepEqual(parseCommand(["ab","60","40"]), { event: "ab", ratio: { a:60,b:40 } });
  for (const args of [["start"],["notification"],["start-ab"],["offer-manual"],["distance-alert"],["report"],["ab"],["ab","70","40"],["ab","NaN","50"],["ab","-1","101"],["kill","p1"]]) assert.throws(() => parseCommand(args));
});
test("Shared server: Web delivery, screen switching, automatic p1 start and complete K flow", async t => {
  const r = await rig(); t.after(() => r.close());
  await t.test("initial view and removed public events", async () => {
    const h = (await request(r.root + "/health")).body;
    assert.equal(h.mode,"auto"); assert.equal(h.displayMode,"single"); assert.equal(h.instances.length,10); assert.equal(h.rcLink,null);
    assert.equal((await request(r.root + "/mock/test-trigger",{event:"offer"})).status,404);
    assert.equal((await fetch(r.root+"/mock/trigger",{method:"POST",body:"{"})).status,400);
    for (const event of ["notification","start","driving","offer-manual","distance-alert","icjc","destination","report"]) assert.equal((await r.send({event})).status,400);
  });
  await t.test("registration prepares 9 initial screens; activation assigns and starts all nine", async () => {
    assert.equal((await r.send({event:"ab-prepare"})).status,200);
    const prepared=(await request(r.root+"/health")).body;
    assert.equal(prepared.displayMode,"ab"); assert.ok(prepared.instances.every(item=>item.state==="default"));
    assert.ok(prepared.instances.filter(item=>item.id!=="p1").every(item=>item.view==="2d"));
    assert.equal((await r.send({event:"ab",ratio:{a:70,b:30}})).status,200);
    const started=(await request(r.root+"/health")).body;
    const slots=started.instances.filter(item=>item.id!=="p1");
    assert.equal(slots.filter(item=>item.view==="2d").length,6); assert.equal(slots.filter(item=>item.view==="3d").length,3);
    assert.ok(slots.every(item=>item.state==="driving"));
    assert.equal((await r.send({event:"offer"})).status,200);
    const back=(await request(r.root+"/health")).body;
    assert.equal(back.displayMode,"single");assert.ok(back.instances.filter(item=>item.id!=="p1").every(item=>item.state==="default"));
    assert.equal((await r.send({event:"reset"})).status,200);
    const queued = await Promise.all([r.send({event:"ab-prepare"}),r.send({event:"ab",ratio:{a:50,b:50}})]);
    assert.ok(queued.every(result=>result.status===200));
    assert.ok((await request(r.root+"/health")).body.instances.filter(item=>item.id!=="p1").every(item=>item.state==="driving"));
    await r.send({event:"reset"});
  });
  await t.test("activation confirmation waits 5 seconds, then kill cannot bypass stop/apply/done", async () => {
    const at = await activate(r);
    await delay(4500); assert.equal((await r.state()).body.state,"active");
    await wait(r.p1+"/health",h=>h.state==="driving",2500);
    assert.ok(Date.now()-at>=4800);
    const killed=await r.send({event:"kill"}); assert.equal(killed.status,200); assert.equal(killed.body.internalEvent,"notification");
    assert.equal((await r.state()).body.state,"feature-problem-notification");
    assert.equal((await r.touch("notice-stopped")).status,200);
    assert.equal((await r.state()).body.state,"kill-applying");
    await wait(r.p1+"/health",h=>h.state==="kill-applied",6500);
    await wait(r.p1+"/health",h=>h.state==="safe-default-driving",5500);
    // Unleash 브랜치: 정상 주행(safe-default-driving)에서 다른 Feature의 Kill Switch를 한 번 더 받는다(두 번째 Kill 시연).
    assert.equal((await r.send({event:"kill"})).status,200);
    assert.equal((await r.state()).body.state,"feature-problem-notification");
    assert.equal((await r.send({event:"reset"})).status,200);
  });
  await t.test("reset and policy deactivation cancel pending departure", async () => {
    await activate(r);
    assert.equal((await r.send({event:"reset"})).status,200);
    await delay(5200); assert.equal((await r.state()).body.state,"default");
    await activate(r);
    assert.equal((await r.send({event:"deactivate",policyName:"test policy"})).status,200);
    await delay(5200); assert.equal((await r.state()).body.state,"deactivated");
    assert.equal((await r.send({event:"reset"})).status,200);
  });
  await t.test("a missing screen aborts A/B before starting any screen", async () => {
    const child=r.children.at(-1);
    const stopped=new Promise(resolve=>child.once("exit",resolve));child.kill("SIGTERM");await stopped;
    assert.equal((await r.send({event:"ab",ratio:{a:50,b:50}})).status,502);
    const h=(await request(r.root+"/health")).body;
    assert.ok(h.instances.filter(item=>item.reachable).every(item=>item.state==="default"));
  });
});
test("Same RUN supports manual commands without Web and after Web requests, including Windows entrypoints", async t => {
  const r=await rig();t.after(()=>r.close());
  assert.equal((await request(r.root+"/mock/trigger",{event:"offer"})).status,200);
  await r.send({event:"reset"});
  assert.equal((await request(r.root+"/health")).body.rcLink,null);
  assert.equal((await r.send({event:"ab-prepare"})).status,200);
  await r.send({event:"reset"});
  assert.equal((await r.send({event:"ab",ratio:{a:60,b:30}})).status,400);
  assert.equal((await r.send({event:"ab",ratio:{a:60,b:40}})).status,200);
  const h=(await request(r.root+"/health")).body,slots=h.instances.filter(i=>i.id!=="p1");
  assert.equal(slots.filter(i=>i.view==="2d").length,5);assert.equal(slots.filter(i=>i.view==="3d").length,4);
  assert.equal((await r.send({event:"reset"})).status,200);
  if(process.platform==="win32"){
    const env={IVI_CONTROL_PORT:String(r.control)};
    const cmd=await command(process.env.ComSpec,["/d","/c","chcp 949 >nul & call TRIGGER.cmd offer"],env);
    assert.equal(cmd.code,0,cmd.output);assert.equal((await r.state()).body.state,"offer");
    await r.send({event:"reset"});
    const ps=await command("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File","scripts/send-ivi-command.ps1","-Command","ab","-A","70","-B","30"],env);
    assert.equal(ps.code,0,ps.output);
    const shellTrigger=await command("powershell.exe",["-NoProfile","-Command","& './TRIGGER.cmd' reset"],env);
    assert.equal(shellTrigger.code,0,shellTrigger.output);
    const legacy=await command(process.execPath,["scripts/direct-trigger.mjs","notification"],env);assert.equal(legacy.code,1);
  }
});
test("RC compatibility: legacy notification enters the same p1 Kill request through the dispatcher", async t=>{
  const subscribers=new Set();
  const sse=httpServer((req,res)=>{res.writeHead(200,{"Content-Type":"text/event-stream"});res.write(": connected\n\n");subscribers.add(res);req.on("close",()=>subscribers.delete(res));});
  await new Promise(resolve=>sse.listen(0,"127.0.0.1",resolve));
  t.after(async()=>{sse.closeAllConnections();await new Promise(resolve=>sse.close(resolve));});
  const r=await rig("http://127.0.0.1:"+sse.address().port+"/ivi/events");t.after(async()=>{await r.close();for(const res of subscribers)res.end();});
  await wait(r.root+"/health",h=>h.rcLink?.connected===true);
  for(const res of subscribers)res.write('event: ivi\ndata: {"event":"offer"}\n\n');
  await wait(r.p1+"/health",h=>h.state==="offer");
  await r.touch("trial-accept");await wait(r.p1+"/health",h=>h.state==="activation-confirmed");await r.touch("activation-confirm");await wait(r.p1+"/health",h=>h.state==="driving");
  for(const res of subscribers)res.write('event: ivi\ndata: {"event":"notification"}\n\n');
  await wait(r.p1+"/health",h=>h.state==="feature-problem-notification");
});
