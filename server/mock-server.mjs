import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { subscribeRcEvents } from "./rc-event-stream.mjs";
import { findInstance, loadTopology } from "./topology.mjs";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = join(rootDir, "dist");
const scenarioTiming = JSON.parse(
  readFileSync(join(rootDir, "config", "scenario-timing.json"), "utf8"),
);
const isDev = process.argv.includes("--dev");

// 새 구조: IVI_INSTANCE(s01..s09)가 config/topology.json에서 variant/port/view를 정한다.
// IVI_INSTANCE가 없으면 IVI_VARIANT/IVI_MOCK_PORT로 한 대를 직접 띄울 수 있다(디버그용).
let runtimeTopology = null;
const requestedInstance = (process.env.IVI_INSTANCE ?? "").trim().toLowerCase();
if (requestedInstance) {
  try {
    runtimeTopology = loadTopology();
  } catch (error) {
    console.error(`[IVI MOCK][ERROR] ${error.message}`);
    process.exit(1);
  }
}
const runtimeInstance = runtimeTopology ? findInstance(runtimeTopology, requestedInstance) : null;
if (requestedInstance && !runtimeInstance) {
  console.error(
    `[IVI MOCK][ERROR] Unknown IVI_INSTANCE "${requestedInstance}". Known: ${runtimeTopology.all.map((entry) => entry.id).join(", ")}`,
  );
  process.exit(1);
}
const requestedVariant = (
  runtimeInstance?.variant
  ?? process.env.IVI_VARIANT
  ?? "a"
).trim().toLowerCase();
if (requestedVariant !== "a" && requestedVariant !== "b") {
  console.error(`[IVI MOCK][ERROR] IVI_VARIANT must be "a" or "b" (received "${process.env.IVI_VARIANT}").`);
  process.exit(1);
}
const variant = requestedVariant;
const role = runtimeInstance?.role ?? "ab";
const activatedView =
  runtimeInstance?.activatedView
  ?? runtimeInstance?.view
  ?? (variant === "a" ? "2d" : "3d");
const requestedInitialView = (process.env.IVI_INITIAL_VIEW ?? "").trim().toLowerCase();
const initialView =
  requestedInitialView === "2d" || requestedInitialView === "3d"
    ? requestedInitialView
    : (role === "primary" ? activatedView : "2d");
// A/B 화면은 2d로 시작하고 start에서 activatedView(a=2d, b=3d)로 바뀐다.
let currentView = initialView;
const instanceId = runtimeInstance?.id ?? (process.env.IVI_INSTANCE?.trim() || variant);
// 화면 프로세스는 한 인스턴스만 담당한다. 포트는 topology에서 나오며 IVI_MOCK_PORT로 덮어쓸 수 있다.
const defaultPort = runtimeInstance?.port ?? 4200;
// Like the RC car server: reachable from other devices on the same network, so
// the Operation Web (browser on any PC) can send the variant trigger.
const host = process.env.IVI_MOCK_HOST ?? runtimeTopology?.screen.bindHost ?? "0.0.0.0";
const port = Number.parseInt(process.env.IVI_MOCK_PORT ?? String(defaultPort), 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`[IVI MOCK][ERROR] Invalid IVI_MOCK_PORT: ${process.env.IVI_MOCK_PORT}`);
  process.exit(1);
}
const drivingStates = new Set([
  "driving",
  "following-distance-alert",
  "icjc-approach",
  "feature-problem-notification",
]);
// Driving states before the feature-problem notice. Once the stop request is
// shown, only notification (same state), notice-stopped and reset apply, so
// the Kill Switch flow cannot be skipped (distance/IC-JC/destination/playback
// stop are rejected with 409).
const preNoticeDrivingStates = new Set(
  [...drivingStates].filter((state) => state !== "feature-problem-notification"),
);
const reportReadyStates = new Set(["destination-overview", "safe-default"]);
// The Kill Switch request (`notification`) is accepted while driving and also
// while driving on after a Kill Switch (safe-default-driving), so another
// Feature can be killed in the same drive.
const killRequestStates = new Set([...drivingStates, "safe-default-driving"]);
const triggerRules = new Map([
  ["offer", { from: "default", to: "offer" }],
  ["offer-manual", { from: "default", to: "offer" }],
  ["driving", { from: null, to: "driving" }],
  // dispatcher가 통합 A/B 요청을 화면별 start로 변환해 보낸다. 외부 A/B 포트는 따로 열지 않는다.
  ["start", { from: new Set(["default", "safe-default", "destination-overview"]), to: "driving" }],
  ["distance-alert", { from: preNoticeDrivingStates, to: "following-distance-alert" }],
  ["icjc", { from: preNoticeDrivingStates, to: "icjc-approach" }],
  ["notification", { from: killRequestStates, to: "feature-problem-notification" }],
  ["destination", { from: preNoticeDrivingStates, to: "destination-overview" }],
  // Manual Kill from the destination screen only. Scenario 1 (p1) applies the
  // Kill Switch itself once the car has stopped for the feature-problem notice
  // (/mock/action/notice-stopped → kill-applying → kill-applied →
  // safe-default-driving); those states take no other trigger but reset.
  ["kill", { from: new Set(["destination-overview"]), to: "safe-default" }],
  // Operation Web turned the deployed policy (or one of its Feature Flags)
  // off. Only from the activated pre-drive screen (p1 `active`): one notice
  // banner (`policyName` from the trigger body) that stays until its "확인"
  // (/mock/action/deactivated-confirm) or reset → default, where `offer` is
  // accepted again.
  ["deactivate", { from: "active", to: "deactivated" }],
  ["report", { from: reportReadyStates, to: "driving-report" }],
  ["reset", { from: null, to: "default" }],
]);
// 정책 끄기(`deactivate`)는 상태에 따라 다르게 받는다(2026-11-11). 위 규칙의 `active`는 그대로이고, 나머지는 /mock/trigger에서 따로 처리한다.
//  - offer·activation-applying·activation-confirmed: 아직 주행 전이라 카드를 닫고 기본 화면(default)으로 돌린다.
//  - 주행 중(policyEndDrivingStates): 주행과 기능은 그대로 두고 "이번 주행까지만 적용" 안내 배너를 띄운다(`policy-end` 이벤트, "확인"까지 유지).
//    그 사이에 정책이 다시 켜져 `offer`가 오면 안내를 거두고 계속 진행한다.
//  - 목적지·리포트(이미 정차): 할 일이 없어 요청만 받는다.
const policyOffBeforeDriveStates = new Set(["offer", "activation-applying", "activation-confirmed"]);
const policyEndDrivingStates = new Set([...preNoticeDrivingStates, "safe-default-driving"]);
// 주행이 이어지는 동안(Kill 흐름 포함) 정책 종료 예정 표시를 유지한다. 이 밖의 상태(기본·목적지·리포트 등)로 가면 지운다.
const policyEndKeepStates = new Set([...drivingStates, "kill-applying", "kill-applied", "safe-default-driving"]);
const policyOffStopStates = new Set(["destination-overview", "safe-default", "driving-report"]);
const clients = new Set();
let currentState = "default";
// 주행 중 정책이 꺼졌다: 이번 주행까지만 적용되고 다음 정차 이후부터는 적용되지 않는다. 안내는 몇 초 동안만 보인다.
let policyEndPending = false;
let policyEndAcknowledged = false;
// 안내는 확인 버튼 없이 몇 초 뒤 서버가 거둔다(기본 10초). 거둔 뒤에도 종료 예정 표시(pending)는 정차할 때까지 남는다.
const policyEndNoticeMs = Number.parseInt(process.env.IVI_POLICY_END_NOTICE_MS ?? "", 10);
const POLICY_END_NOTICE_MS = Number.isInteger(policyEndNoticeMs) && policyEndNoticeMs > 0 ? policyEndNoticeMs : 10000;
let policyEndTimer;
let transientExitTimer;
let transientDismissTimer;
let activationAppliedTimer;
let autoDrivingTimer;
let drivingSequenceTimers = [];
let playbackStopHandled = false;
let scenarioPhase = "idle";
let safeDefaultReceived = false;
// Name of the policy Operation Web turned off (`deactivate` body
// `policyName`), shown in the p1 notice banner; null → default wording.
let deactivatedPolicyName = null;
const POLICY_NAME_MAX = 120;
// Feature flags owned by p1. When the dispatcher is active, Operation Web's
// `feature` events (relayed by the dispatcher) set these values; they stay ON
// by default so the screen is usable without a web.
const featureFlags = {
  "FEAT-00022": true,
  "FEAT-00023": true,
  "FEAT-00024": true,
};
const knownFeatureIds = new Set(Object.keys(featureFlags));

// 사용자가 차량 화면(체험권 적용 완료 카드)에서 직접 끈 기능. 운영자 Flag(featureFlags)와 따로 둔다.
// 우선순위: Kill Switch·Safe Default > 운영자 정책 > 사용자 설정. 그래서
//  - 운영자가 꺼 둔 기능은 사용자가 켤 수 없고(요청 거절),
//  - 안전 기능(ASIL 등급이 있는 기능)은 사용자가 끌 수 없다.
// 실제로 동작하는 기능은 두 값을 합친 effectiveFeatureFlags()다. 새 체험권 제안(offer)이나 reset 때 비운다.
const SAFETY_FEATURE_IDS = new Set(["FEAT-00022", "FEAT-00023"]);
const userDisabledFeatures = new Set();
function effectiveFeatureFlags() {
  const effective = { ...featureFlags };
  for (const id of userDisabledFeatures) effective[id] = false;
  return effective;
}
// When the current state was entered (ms since epoch), for /health checks.
let stateSince = Date.now();
const transientRules = new Map([
  ["icjc-approach", { dismissAfterMs: scenarioTiming.icjcDisplayMs, exitBeforeMs: 0 }],
  ["following-distance-alert", {
    dismissAfterMs: scenarioTiming.followingDistanceDisplayMs,
    exitBeforeMs: scenarioTiming.hunExitMs,
  }],
  ["safe-default", {
    dismissAfterMs: scenarioTiming.safeDefaultDisplayMs,
    exitBeforeMs: scenarioTiming.hunExitMs,
    returnTo: "destination-overview",
  }],
  // Scenario 1 Kill Switch flow after the stop: apply (5 s), done notice (4 s,
  // last hunExitMs fading out), then drive on as safe-default-driving.
  ["kill-applying", {
    dismissAfterMs: scenarioTiming.killApplyingMs,
    exitBeforeMs: 0,
    returnTo: "kill-applied",
  }],
  ["kill-applied", {
    dismissAfterMs: scenarioTiming.killAppliedDisplayMs,
    exitBeforeMs: scenarioTiming.hunExitMs,
    returnTo: "safe-default-driving",
  }],
]);
const touchActions = new Map([
  ["/mock/action/trial-accept", { from: "offer", to: "activation-applying" }],
  ["/mock/action/trial-dismiss", { from: "offer", to: "default" }],
  ["/mock/action/activation-confirm", { from: "activation-confirmed", to: "active" }],
  ["/mock/action/open-navigation", { from: "active", to: "map-overview" }],
  ["/mock/action/icjc-progress", { from: "driving", to: "icjc-approach" }],
  ["/mock/action/report-dismiss", { from: "driving-report", to: "default" }],
  // p1 3D view: the car has come to a full stop for the feature-problem notice.
  ["/mock/action/notice-stopped", { from: "feature-problem-notification", to: "kill-applying" }],
  // p1 policy deactivation notice "확인": the notice stays until this (or
  // reset); back to the inactive home screen like reset.
  ["/mock/action/deactivated-confirm", { from: "deactivated", to: "default" }],
]);

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

// Browser callers on other origins (Operation Web) may call the trigger and
// health endpoints directly, as with the RC car server.
function allowCors(request, response) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (request.headers["access-control-request-private-network"] === "true") {
    response.setHeader("Access-Control-Allow-Private-Network", "true");
  }
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function clearTransientTimers() {
  clearTimeout(transientExitTimer);
  clearTimeout(transientDismissTimer);
  transientExitTimer = undefined;
  transientDismissTimer = undefined;
}

function clearAutoDrivingTimer() {
  clearTimeout(autoDrivingTimer);
  autoDrivingTimer = undefined;
}
function scheduleAutoDriving() {
  clearAutoDrivingTimer();
  if (runtimeInstance?.role !== "primary") return;
  autoDrivingTimer = setTimeout(() => {
    autoDrivingTimer = undefined;
    if (currentState !== "active") return;
    playbackStopHandled = false;
    safeDefaultReceived = false;
    scenarioPhase = "driving";
    setView(activatedView);
    broadcast("driving", "activation-auto-driving");
    scheduleDrivingSequence();
  }, scenarioTiming.activationAutoDriveMs);
}

function clearActivationAppliedTimer() {
  clearTimeout(activationAppliedTimer);
  activationAppliedTimer = undefined;
}

function scheduleActivationApplied() {
  clearActivationAppliedTimer();
  activationAppliedTimer = setTimeout(() => {
    if (currentState === "activation-applying") {
      scenarioPhase = "activation-confirmed";
      broadcast("activation-confirmed", "activation-apply-complete");
    }
  }, 2000);
}

function clearDrivingSequenceTimers() {
  for (const timer of drivingSequenceTimers) clearTimeout(timer);
  drivingSequenceTimers = [];
}

function scheduleDrivingSequence() {
  clearDrivingSequenceTimers();
  const scheduledStates = [
    [scenarioTiming.followingDistanceStartMs, "following-distance-alert"],
  ];

  drivingSequenceTimers = scheduledStates.map(([delayMs, state]) =>
    setTimeout(() => {
      if (currentState === "driving") {
        if (state === "following-distance-alert" && !effectiveFeatureFlags()["FEAT-00022"]) return;
        scenarioPhase = state;
        broadcast(state, `driving-sequence-${state}`);
      }
    }, delayMs),
  );
}

function broadcastEvent(eventName, state) {
  const message = `event: ${eventName}\ndata: ${state}\n\n`;
  for (const client of clients) {
    client.write(message);
  }
}

function featureFlagsMessage() {
  return `event: features\ndata: ${JSON.stringify(featureFlags)}\n\n`;
}

function userFeaturesMessage() {
  return `event: user-features\ndata: ${JSON.stringify([...userDisabledFeatures])}\n\n`;
}

function setUserDisabledFeatures(ids) {
  userDisabledFeatures.clear();
  for (const id of ids) userDisabledFeatures.add(id);
  for (const client of clients) client.write(userFeaturesMessage());
}

function setFeatureFlag(featureId, enabled) {
  if (featureFlags[featureId] === enabled) return;
  featureFlags[featureId] = enabled;
  for (const client of clients) client.write(featureFlagsMessage());
}

// A/B 화면의 2D↔3D 전환을 브라우저에 알린다. 화면은 start/reset에서만 바뀐다.
function setView(next) {
  if (next !== "2d" && next !== "3d") return;
  if (currentView === next) return;
  currentView = next;
  broadcastEvent("view", next);
}

function scheduleTransientDismiss(state) {
  const rule = transientRules.get(state);
  if (!rule) return;

  if (rule.exitBeforeMs > 0) {
    transientExitTimer = setTimeout(() => {
      if (currentState === state) {
        broadcastEvent("transient-exit", state);
      }
    }, rule.dismissAfterMs - rule.exitBeforeMs);
  }

  transientDismissTimer = setTimeout(() => {
    if (currentState === state) {
      if (state === "safe-default") {
        scenarioPhase = "destination-ready";
      }
      if (state === "kill-applying") {
        safeDefaultReceived = true;
        scenarioPhase = "kill-applied";
      }
      if (state === "kill-applied") {
        scenarioPhase = "safe-default-driving";
      }
      broadcast(rule.returnTo ?? "driving", "transient-timeout");
    }
  }, rule.dismissAfterMs);
}

// Optional `policyName` of `deactivate`: control characters out, spaces
// collapsed, at most POLICY_NAME_MAX. undefined/null/"" → null (default
// wording); anything else that is not a string → error.
function normalizePolicyName(value) {
  if (value === undefined || value === null) return { name: null };
  if (typeof value !== "string") return { error: '"policyName" must be a string' };
  const name = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (name.length > POLICY_NAME_MAX) {
    return { error: `"policyName" must be at most ${POLICY_NAME_MAX} characters` };
  }
  return { name: name || null };
}

// The banner reads the name from its own SSE event, sent just before the
// `deactivated` scenario event (and again to a page that connects meanwhile).
function policyNameMessage() {
  return `event: policy-name\ndata: ${JSON.stringify(deactivatedPolicyName ?? "")}\n\n`;
}

// Feature the current Kill Switch flow is about (`notification` may carry
// `featureId` / `featureName`; the cards name it). null → generic wording.
let killFeature = null;
function normalizeKillFeature(payload) {
  const id = typeof payload.featureId === "string" && /^FEAT-\d{5}$/.test(payload.featureId.trim()) ? payload.featureId.trim() : null;
  const name = typeof payload.featureName === "string"
    ? payload.featureName.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)
    : "";
  if (!id && !name) return null;
  return { id, name: name || null };
}
function killFeatureMessage() {
  return `event: kill-feature\ndata: ${JSON.stringify(killFeature)}\n\n`;
}

// Features that were ON when the policy was turned off. The deactivation
// notice lists only these (a Feature switched off earlier is not promised or
// taken away again). Sent with the policy name, before the `deactivated` event.
let deactivatedFeatureIds = Object.keys(featureFlags);
function policyFeaturesMessage() {
  return `event: policy-features\ndata: ${JSON.stringify(deactivatedFeatureIds)}\n\n`;
}

// `policy-end` 이벤트: 주행 중 정책 끄기 안내 배너를 보일지(show). 화면은 이 값과 현재 상태로 배너를 그린다.
function policyEndMessage() {
  return `event: policy-end\ndata: ${JSON.stringify({ show: policyEndPending && !policyEndAcknowledged })}\n\n`;
}
function setPolicyEnd(pending, acknowledged = false) {
  policyEndPending = pending;
  policyEndAcknowledged = acknowledged;
  clearTimeout(policyEndTimer);
  policyEndTimer = undefined;
  if (pending && !acknowledged) {
    policyEndTimer = setTimeout(() => {
      policyEndTimer = undefined;
      if (policyEndPending && !policyEndAcknowledged) setPolicyEnd(true, true);
    }, POLICY_END_NOTICE_MS);
    policyEndTimer.unref?.();
  }
  for (const client of clients) client.write(policyEndMessage());
}

function broadcast(state, cause = "scenario") {
  if (state !== "active") clearAutoDrivingTimer();
  clearTransientTimers();
  if (currentState !== state) stateSince = Date.now();
  currentState = state;
  // 주행이 끝나는 상태(기본·목적지·리포트 등)로 가면 정책 종료 예정 표시를 지운다.
  if (policyEndPending && !policyEndKeepStates.has(state)) setPolicyEnd(false);
  broadcastEvent("scenario", state);
  scheduleTransientDismiss(state);
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 4_096) {
      throw new Error("payload-too-large");
    }
  }
  return body ? JSON.parse(body) : {};
}

function serveStatic(pathname, response) {
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const candidate = normalize(join(distDir, requested));
  const safePath = candidate.startsWith(distDir) ? candidate : "";
  const filePath = safePath && existsSync(safePath) && statSync(safePath).isFile()
    ? safePath
    : join(distDir, "index.html");

  if (!existsSync(filePath)) {
    sendJson(response, 503, { error: "Build output not found. Run npm.cmd run build." });
    return;
  }

  response.writeHead(200, {
    "Content-Type": mimeTypes[extname(filePath)] ?? "application/octet-stream",
    "Cache-Control": "no-store",
  });
  createReadStream(filePath).pipe(response);
}

let vite;
let rcLink;
const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

  if (
    url.pathname === "/mock/trigger" ||
    url.pathname === "/health" ||
    url.pathname === "/runtime-config" ||
    url.pathname === "/mock/features"
  ) {
    allowCors(request, response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
  }

  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(response, 200, {
      app: "ivi-app-mock",
      status: "ok",
      instance: instanceId,
      state: currentState,
      mode: "direct-trigger",
      scenarioPhase,
      playbackStopped: playbackStopHandled,
      safeDefaultReceived,
      policyName: deactivatedPolicyName,
      policyEnd: { pending: policyEndPending, acknowledged: policyEndAcknowledged },
      stateSince,
      rcLink: rcLink?.status,
      variant,
      view: currentView,
      port,
      acceptedEvent: "start",
      features: { ...featureFlags },
      userDisabledFeatures: [...userDisabledFeatures],
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/mock/features") {
    sendJson(response, 200, { ...featureFlags });
    return;
  }

  if (request.method === "GET" && url.pathname === "/runtime-config") {
    sendJson(response, 200, {
      instance: instanceId,
      variant,
      view: currentView,
      port,
      acceptedEvent: "start",
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/events") {
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    clients.add(response);
    if (currentState === "deactivated") {
      response.write(policyFeaturesMessage());
      response.write(policyNameMessage());
    }
    response.write(policyEndMessage());
    response.write(`event: scenario\ndata: ${currentState}\n\n`);
    response.write(`event: view\ndata: ${currentView}\n\n`);
    response.write(featureFlagsMessage());
    response.write(userFeaturesMessage());
    if (killFeature) response.write(killFeatureMessage());
    request.on("close", () => clients.delete(response));
    return;
  }

  if (request.method === "POST" && url.pathname === "/mock/trigger") {
    try {
      const payload = await readJson(request);
      const eventName = typeof payload.event === "string" ? payload.event.trim().toLowerCase() : "";
      if (eventName === "feature") {
        const featureId = typeof payload.featureId === "string" ? payload.featureId.trim().toUpperCase() : "";
        if (!knownFeatureIds.has(featureId) || typeof payload.enabled !== "boolean") {
          sendJson(response, 400, {
            error: "feature requires a known featureId and boolean enabled",
            instance: instanceId,
            knownFeatureIds: [...knownFeatureIds],
          });
          return;
        }
        setFeatureFlag(featureId, payload.enabled);
        sendJson(response, 200, {
          status: "ok",
          state: currentState,
          featureId,
          enabled: payload.enabled,
          features: { ...featureFlags },
        });
        return;
      }
      const requestedView = payload.view === "2d" || payload.view === "3d" ? payload.view : "";
      if (payload.view !== undefined && !requestedView) {
        sendJson(response, 400, {
          error: 'view must be "2d" or "3d"',
          instance: instanceId,
        });
        return;
      }
      const policyName = eventName === "deactivate" ? normalizePolicyName(payload.policyName) : { name: null };
      if (policyName.error) {
        sendJson(response, 400, { error: policyName.error, instance: instanceId });
        return;
      }
      if (eventName === "distance-alert" && !effectiveFeatureFlags()["FEAT-00022"]) {
        sendJson(response, 409, { ok: false, error: "FEATURE_DISABLED", featureId: "FEAT-00022", instance: instanceId });
        return;
      }
      if (eventName === "icjc" && !effectiveFeatureFlags()["FEAT-00024"]) {
        sendJson(response, 409, { ok: false, error: "FEATURE_DISABLED", featureId: "FEAT-00024", instance: instanceId });
        return;
      }
      // 정책 끄기: active 밖의 상태는 아래처럼 따로 받는다(active는 기존 규칙으로 해제 배너).
      if (eventName === "deactivate" && currentState !== "active") {
        const caller = request.socket.remoteAddress ?? "unknown";
        if (policyOffBeforeDriveStates.has(currentState)) {
          // 주행 전: 카드를 닫고 기본 화면으로(reset과 같이 진행 중이던 적용·자동 출발 예약은 취소).
          deactivatedPolicyName = policyName.name;
          clearActivationAppliedTimer();
          clearAutoDrivingTimer();
          if (userDisabledFeatures.size) setUserDisabledFeatures([]);
          scenarioPhase = "idle";
          playbackStopHandled = false;
          broadcast("default", "operator-deactivate");
          console.log(`[IVI MOCK] applied trigger instance=${instanceId} event=deactivate from=${caller} state=${currentState} (before drive) policyName=${JSON.stringify(deactivatedPolicyName)}`);
          sendJson(response, 200, { status: "ok", state: currentState });
          return;
        }
        if (policyEndDrivingStates.has(currentState)) {
          // 주행 중: 상태와 기능은 그대로 두고 "이번 주행까지만 적용" 안내만 띄운다.
          deactivatedPolicyName = policyName.name;
          // 이미 안내했으면(확인 뒤 포함) 같은 정책 끄기가 또 와도 다시 띄우지 않는다. 정책이 다시 켜졌다 꺼질 때만 새로 띄운다.
          if (!policyEndPending) setPolicyEnd(true, false);
          console.log(`[IVI MOCK] applied trigger instance=${instanceId} event=deactivate from=${caller} state=${currentState} (policy-end notice) policyName=${JSON.stringify(deactivatedPolicyName)}`);
          sendJson(response, 200, { status: "ok", state: currentState, policyEnd: "notice" });
          return;
        }
        if (policyOffStopStates.has(currentState)) {
          // 이미 정차한 화면(목적지·리포트): 이번 주행은 끝났으므로 할 일이 없다.
          sendJson(response, 200, { status: "ok", state: currentState, ignored: true });
          return;
        }
      }
      // 주행 중 정책 끄기 안내가 떠 있는 동안 정책이 다시 켜지면(offer) 안내를 거두고 그대로 진행한다.
      if (eventName === "offer" && policyEndPending && policyEndDrivingStates.has(currentState)) {
        setPolicyEnd(false);
        console.log(`[IVI MOCK] applied trigger instance=${instanceId} event=offer state=${currentState} (policy-end notice withdrawn)`);
        sendJson(response, 200, { status: "ok", state: currentState, policyEnd: "withdrawn" });
        return;
      }
      const rule = triggerRules.get(eventName);
      if (!rule) {
        sendJson(response, 400, {
          error: "Unsupported demo trigger",
          instance: instanceId,
          acceptedEvent: "start",
          allowed: [...triggerRules.keys()],
        });
        return;
      }
      const caller = request.socket.remoteAddress ?? "unknown";
      const validFrom =
        rule.from === null ||
        (rule.from instanceof Set
          ? rule.from.has(currentState)
          : currentState === rule.from);
      if (!validFrom) {
        console.error(`[IVI MOCK] rejected trigger instance=${instanceId} event=${eventName} from=${caller} state=${currentState}`);
        sendJson(response, 409, {
          error: "Demo trigger is not valid in the current screen",
          state: currentState,
          requiredState:
            rule.from instanceof Set ? [...rule.from] : rule.from,
        });
        return;
      }
      if (["reset", "driving", "start"].includes(eventName)) {
        playbackStopHandled = false;
        safeDefaultReceived = false;
      }
      if (["reset", "offer", "offer-manual"].includes(eventName) && userDisabledFeatures.size) setUserDisabledFeatures([]);
      if (eventName === "reset") {
        clearActivationAppliedTimer();
        clearAutoDrivingTimer();
        killFeature = null;
      }
      if (eventName === "kill") safeDefaultReceived = true;
      if (eventName === "notification") {
        killFeature = normalizeKillFeature(payload);
        for (const client of clients) client.write(killFeatureMessage());
      }
      if (eventName === "destination") playbackStopHandled = true;
      if (["reset", "destination", "kill", "report"].includes(eventName)) {
        clearDrivingSequenceTimers();
      }
      scenarioPhase =
        eventName === "reset"
          ? "idle"
          : eventName === "offer" || eventName === "offer-manual"
            ? "offer"
          : eventName === "destination"
            ? "destination-ready"
            : eventName === "start"
              ? "driving"
              : eventName;
      // A/B 화면: start/driving에서 슬롯 variant의 view로 전환하고, reset에서 초기 2d로 돌린다.
      // dispatcher의 동적 A/B 배정은 start와 함께 view를 보내 슬롯 variant 대신 그 view를 쓴다.
      if (eventName === "start" || eventName === "driving") setView(requestedView || activatedView);
      if (eventName === "reset") setView(initialView);
      if (eventName === "deactivate") {
        deactivatedPolicyName = policyName.name;
        deactivatedFeatureIds = Object.entries(effectiveFeatureFlags()).filter(([, enabled]) => enabled).map(([id]) => id);
        for (const client of clients) {
          client.write(policyFeaturesMessage());
          client.write(policyNameMessage());
        }
      }
      broadcast(rule.to, `operator-${eventName}`);
      if (eventName === "driving" || eventName === "start") {
        scheduleDrivingSequence();
      }
      console.log(`[IVI MOCK] applied trigger instance=${instanceId} event=${eventName} from=${caller} state=${currentState}${eventName === "deactivate" ? ` policyName=${JSON.stringify(deactivatedPolicyName)}` : ""}`);
      sendJson(response, 200, { status: "ok", state: currentState });
    } catch {
      sendJson(response, 400, { error: "Invalid JSON payload" });
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/mock/action/playback-stopped") {
    if (!preNoticeDrivingStates.has(currentState)) {
      sendJson(response, 409, {
        error: "Playback stop is not valid in the current screen",
        state: currentState,
      });
      return;
    }
    if (!playbackStopHandled) {
      playbackStopHandled = true;
      scenarioPhase = "destination-ready";
      broadcast("destination-overview", "navigation-playback-complete");
    }
    sendJson(response, 200, { status: "ok", state: currentState });
    return;
  }

  // 체험권 적용 완료 카드에서 사용자가 비안전 기능을 켜고 끈다.
  if (request.method === "POST" && url.pathname === "/mock/action/user-feature") {
    try {
      const payload = await readJson(request);
      const featureId = typeof payload.featureId === "string" ? payload.featureId.trim().toUpperCase() : "";
      if (!knownFeatureIds.has(featureId) || typeof payload.enabled !== "boolean") {
        sendJson(response, 400, { error: "user-feature requires a known featureId and boolean enabled", knownFeatureIds: [...knownFeatureIds] });
        return;
      }
      const reject = (reason) => sendJson(response, 409, { ok: false, error: "USER_FEATURE_NOT_ALLOWED", reason, featureId, state: currentState });
      if (currentState !== "activation-confirmed") return reject("state");
      if (SAFETY_FEATURE_IDS.has(featureId)) return reject("safety");
      if (!featureFlags[featureId]) return reject("operator-off");
      const next = new Set(userDisabledFeatures);
      if (payload.enabled) next.delete(featureId);
      else next.add(featureId);
      setUserDisabledFeatures(next);
      sendJson(response, 200, { status: "ok", state: currentState, userDisabledFeatures: [...userDisabledFeatures] });
    } catch {
      sendJson(response, 400, { error: "Invalid JSON payload" });
    }
    return;
  }

  // 주행 중 정책 끄기 안내 배너의 "확인": 안내만 닫고 주행·기능은 그대로 둔다(정차하면 종료 예정 표시도 사라진다).
  if (request.method === "POST" && url.pathname === "/mock/action/policy-end-confirm") {
    if (!policyEndPending || policyEndAcknowledged) {
      sendJson(response, 409, { error: "No policy-end notice to confirm", state: currentState });
      return;
    }
    setPolicyEnd(true, true);
    sendJson(response, 200, { status: "ok", state: currentState });
    return;
  }

  if (request.method === "POST" && touchActions.has(url.pathname)) {
    const action = touchActions.get(url.pathname);
    if (url.pathname === "/mock/action/icjc-progress" && !effectiveFeatureFlags()["FEAT-00024"]) {
      sendJson(response, 409, { ok: false, error: "FEATURE_DISABLED", featureId: "FEAT-00024", state: currentState });
      return;
    }
    if (currentState !== action.from) {
      sendJson(response, 409, {
        error: "Touch action is not valid in the current screen",
        state: currentState,
      });
      return;
    }

    playbackStopHandled = false;
    scenarioPhase = action.to;
    if (url.pathname === "/mock/action/open-navigation") scenarioPhase = "map-ready";
    if (url.pathname === "/mock/action/report-dismiss") scenarioPhase = "complete";
    if (url.pathname === "/mock/action/deactivated-confirm") scenarioPhase = "idle";
    if (url.pathname === "/mock/action/notice-stopped") clearDrivingSequenceTimers();
    broadcast(action.to, `touch-${url.pathname.split("/").at(-1)}`);
    if (url.pathname === "/mock/action/trial-accept") scheduleActivationApplied();
    if (url.pathname === "/mock/action/activation-confirm") scheduleAutoDriving();
    sendJson(response, 200, { status: "ok", state: currentState });
    return;
  }

  if (vite) {
    vite.middlewares(request, response, () => {
      sendJson(response, 404, { error: "Not found" });
    });
    return;
  }

  serveStatic(url.pathname, response);
});

if (isDev) {
  const { createServer: createViteServer } = await import("vite");
  vite = await createViteServer({
    root: rootDir,
    server: {
      middlewareMode: { server },
      ws: { server },
    },
    appType: "spa",
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  rcLink?.stop();
  console.log(`\n[IVI MOCK] stopping (${signal})`);
  clearTransientTimers();
  clearActivationAppliedTimer();
  clearAutoDrivingTimer();
  clearDrivingSequenceTimers();

  for (const client of clients) client.end();
  clients.clear();

  await vite?.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections?.();
  });
}

process.once("SIGINT", () => {
  shutdown("SIGINT").then(() => process.exit(0));
});
process.once("SIGTERM", () => {
  shutdown("SIGTERM").then(() => process.exit(0));
});

server.on("error", async (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`[IVI MOCK][ERROR] Instance ${instanceId} http://${host}:${port} is already in use.`);
    console.error("[IVI MOCK][ERROR] Stop the existing listener or set IVI_MOCK_PORT to another port.");
    await vite?.close();
    process.exit(1);
    return;
  }
  throw error;
});

server.listen(port, host, () => {
  console.log(`[IVI MOCK] ${isDev ? "development" : "production"} server`);
  console.log(`[IVI MOCK] instance=${instanceId} variant=${variant.toUpperCase()} view=${currentView} event=start`);
  console.log(`[IVI MOCK] http://${host}:${port}`);
  if (host === "0.0.0.0") {
    // Addresses the dispatcher (and manual tests) can use for POST /mock/trigger.
    const lan = Object.values(networkInterfaces()).flat()
      .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
      .map((entry) => `http://${entry.address}:${port}/mock/trigger`);
    console.log(`[IVI MOCK] screen: http://127.0.0.1:${port}`);
    for (const address of lan) {
      console.log(`[IVI MOCK] trigger from network: POST ${address} {"event":"start"}`);
    }
  }
  console.log("[IVI MOCK] mode=direct-trigger");
  rcLink = subscribeRcEvents({
    url: process.env.IVI_RC_EVENTS_URL ?? "http://192.168.219.100:8080/ivi/events",
    onEvent: ({ event, requestId }) => {
      const rule = triggerRules.get(event);
      if (!rule) {
        console.error(`[RC LINK] instance=${instanceId} unsupported event=${event} request=${requestId}`);
        return;
      }
      const valid = rule.from instanceof Set ? rule.from.has(currentState) : currentState === rule.from;
      if (!valid) {
        console.error(`[RC LINK] instance=${instanceId} rejected event=${event} request=${requestId} state=${currentState}`);
        return;
      }
      scenarioPhase = event;
      broadcast(rule.to, `rc-complete-${event}`);
      console.log(`[RC LINK] instance=${instanceId} applied event=${event} request=${requestId} state=${currentState}`);
    },
  });
});
