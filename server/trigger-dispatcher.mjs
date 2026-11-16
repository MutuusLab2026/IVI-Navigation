#!/usr/bin/env node

import { readFileSync } from "node:fs";
import http from "node:http";
import { subscribeRcEvents } from "./rc-event-stream.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTopology } from "./topology.mjs";
import { controlAssignment, createUnleashEvaluator } from "./unleash-evaluator.mjs";
import { evaluatePolicy, normalizePolicy } from "./ab-policy-local.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

function loadFeatureConfig() {
  const file = path.resolve(ROOT, "config", "feature-flags.json");
  const payload = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  return Object.freeze(Object.fromEntries(
    Object.entries(payload).map(([featureId, value]) => [
      featureId,
      Object.freeze({
        featureId,
        label: value.label,
        layer: value.layer,
      }),
    ]),
  ));
}

const FEATURE_CONFIG = loadFeatureConfig();
const FEATURE_IDS = new Set(Object.keys(FEATURE_CONFIG));

// Operation Web과 수동 Trigger는 4176 단일 진입점을 사용한다.
//  - 기능제어: primary(4200)로 시나리오 이벤트를 전달한다.
//  - A/B: {"event":"ab","ratio":{"a":..,"b":..}}를 받아 4201~4209에
//    2D(A)/3D(B) 화면을 배정한 뒤 내부 start 이벤트를 전달한다.
//    선택 필드 "flag"가 있으면 dispatcher의 Unleash 평가 결과를 사용하고,
//    SDK가 꺼져 있거나 평가할 수 없으면 같은 ratio 규칙으로 폴백한다.
//  - 기능제어 Feature 값: Operation Web이 정한 값을 {"event":"feature",...}로 받아 p1에 전달한다.
//    Unleash를 쓰지 않으며, 값의 정본은 웹이 보낸 마지막 명령이다(기본 ON).

// Public commands (the same set Web and TRIGGER.cmd use). `feature` is Operation Web's
// per-Feature on/off command for p1 (value carried in the event, no Unleash).
// A/B 종료·시작: Unleash가 있으면 dispatcher가 Flag를 계속 보다가 스스로 하고(`ab-follow`), 웹은 Unleash 없이 동작할 때만
// `ab-stop`(종료)과 `ab`의 `policy`(대상 그룹·적용 기간, 아래 ab-policy-local.mjs)로 직접 알린다.
// ab-preload: 웹이 정책을 등록할 때 보낸다(운영자 확정 2026-11-16). 9화면을 보이지 않게 미리 띄워 둔다(뷰어가 숨겨진 채 로드). 보여 주는 것은 활성화(`ab`) 때다.
// ab-prepare: 수동 시험용. 전체를 초기화하고 9화면을 모두 2D 초기 상태로 보이게 대기시킨다(주행 없음).
const ALLOWED_EVENTS = new Set(["offer", "kill", "deactivate", "reset", "ab-prepare", "ab-preload", "ab", "ab-stop", "feature"]);
const ALLOWED_FIELDS = new Set(["event", "variant", "instance", "ratio", "policyName", "flag", "featureId", "enabled", "featureName", "policy"]);
// `deactivate` only: name of the policy Operation Web turned off (banner text).
const POLICY_NAME_MAX = 120;
// `kill` only: the Feature the Kill Switch is about (card wording).
const FEATURE_NAME_MAX = 60;
const FLAG_MAX = 120;
const FLAG_PATTERN = /^AB\.[A-Za-z0-9_.-]+$/;
const FEATURE_ID_PATTERN = /^FEAT-\d{5}$/;
const MAX_BODY_BYTES = 16_384;
const CORS_ORIGIN = process.env.IVI_DISPATCH_CORS_ORIGIN ?? "*";

const positiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};
const FORWARD_TIMEOUT_MS = positiveInteger(process.env.IVI_DISPATCH_TIMEOUT_MS, 3_000);
// Unleash의 A/B Flag를 보는 간격(SDK가 이미 받아 둔 값을 읽을 뿐이라 가볍다).
const AB_WATCH_MS = positiveInteger(process.env.IVI_AB_WATCH_MS, 1_000);
const PROBE_TIMEOUT_MS = positiveInteger(process.env.IVI_DISPATCH_PROBE_TIMEOUT_MS, 1_000);
const DEFAULT_FEATURE_RECONCILE_MS = positiveInteger(process.env.IVI_FEATURE_RECONCILE_MS, 1_000);

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function sendJson(response, statusCode, payload) {
  if (response.writableEnded) return;
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    "Access-Control-Allow-Origin": CORS_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  response.end(body);
}

function sendCorsPreflight(response) {
  response.writeHead(204, {
    "Access-Control-Allow-Origin": CORS_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Max-Age": "600",
  });
  response.end();
}

async function readJsonBody(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const error = new Error(`Request body exceeds ${MAX_BODY_BYTES} bytes`);
      error.code = "BODY_TOO_LARGE";
      throw error;
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) {
    const error = new Error("Request body is required");
    error.code = "INVALID_JSON";
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Request body must be valid JSON");
    error.code = "INVALID_JSON";
    throw error;
  }
}

async function probeInstance(instance) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(`${instance.url}/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return { reachable: true, state: null, health: null };
    const payload = await response.json().catch(() => ({}));
    return {
      reachable: true,
      state: typeof payload.state === "string" ? payload.state : null,
      health: payload,
    };
  } catch {
    return { reachable: false, state: null, health: null };
  } finally {
    clearTimeout(timer);
  }
}

async function forwardToInstance(instance, event, extra = undefined) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FORWARD_TIMEOUT_MS);
  try {
    const response = await fetch(`${instance.url}/mock/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(extra ? { event, ...extra } : { event }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) {
      return { instance: instance.id, ok: true, status: response.status, state: payload.state };
    }
    return {
      instance: instance.id,
      ok: false,
      status: response.status,
      error: payload.error ?? payload.message ?? `HTTP ${response.status}`,
      ...(payload.state ? { state: payload.state } : {}),
    };
  } catch (error) {
    return {
      instance: instance.id,
      ok: false,
      error: error?.name === "AbortError"
        ? `timeout ${FORWARD_TIMEOUT_MS}ms`
        : error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

// RC카가 SSE로 보낸 이벤트를 dispatcher의 공개 명령으로 바꾼다.
// notification은 kill로 바꾸고, 이벤트별로 허용된 추가 필드만 넘긴다(나머지는 버린다). 값의 형식 검증은 parseTriggerBody가 한다.
const RC_EXTRA_FIELDS = Object.freeze({
  notification: ["featureId", "featureName"],
  deactivate: ["policyName"],
  feature: ["featureId", "enabled"],
});
export function rcEventBody(payload) {
  const event = payload?.event === "notification" ? "kill" : payload?.event;
  const body = { event };
  for (const field of RC_EXTRA_FIELDS[payload?.event] ?? []) {
    if (payload[field] !== undefined && payload[field] !== null) body[field] = payload[field];
  }
  return body;
}

function parseTriggerBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "INVALID_REQUEST", "Body must be a JSON object");
  }
  if (typeof body.event !== "string" || !body.event.trim()) {
    throw new HttpError(400, "INVALID_REQUEST", 'Body must contain a non-empty "event"');
  }
  const unknownField = Object.keys(body).find((key) => !ALLOWED_FIELDS.has(key));
  if (unknownField) {
    throw new HttpError(400, "INVALID_REQUEST", `Unknown field: ${unknownField}`);
  }
  if (body.variant !== undefined && typeof body.variant !== "string") {
    throw new HttpError(400, "INVALID_REQUEST", '"variant" must be a string');
  }
  if (body.instance !== undefined && typeof body.instance !== "string") {
    throw new HttpError(400, "INVALID_REQUEST", '"instance" must be a string');
  }
  const variant = body.variant?.trim().toLowerCase() ?? "";
  const instance = body.instance?.trim().toLowerCase() ?? "";
  const event = body.event.trim().toLowerCase();
  if (variant && instance) {
    throw new HttpError(400, "INVALID_TARGET", "Use either variant or instance, not both");
  }

  let featureId;
  let featureName;
  let enabled;
  if (event === "feature") {
    if (variant || instance || body.ratio !== undefined || body.flag !== undefined || body.policyName !== undefined) {
      throw new HttpError(400, "INVALID_TARGET", 'event "feature" accepts only featureId and enabled');
    }
    if (typeof body.featureId !== "string" || !FEATURE_ID_PATTERN.test(body.featureId.trim())) {
      throw new HttpError(400, "INVALID_FEATURE", `"featureId" must match ${FEATURE_ID_PATTERN}`);
    }
    featureId = body.featureId.trim();
    if (!FEATURE_IDS.has(featureId)) {
      throw new HttpError(400, "UNKNOWN_FEATURE", `Unknown featureId: ${featureId}`);
    }
    if (typeof body.enabled !== "boolean") {
      throw new HttpError(400, "INVALID_FEATURE", '"enabled" must be a boolean');
    }
    enabled = body.enabled;
  } else if (event === "kill") {
    // Kill Switch request: optionally names the Feature so the cards can say which one.
    if (body.enabled !== undefined) {
      throw new HttpError(400, "INVALID_REQUEST", '"enabled" is only valid with event "feature"');
    }
    if (body.featureId !== undefined) {
      if (typeof body.featureId !== "string" || !FEATURE_ID_PATTERN.test(body.featureId.trim())) {
        throw new HttpError(400, "INVALID_FEATURE", `"featureId" must match ${FEATURE_ID_PATTERN}`);
      }
      featureId = body.featureId.trim();
    }
    if (body.featureName !== undefined) {
      if (typeof body.featureName !== "string") {
        throw new HttpError(400, "INVALID_REQUEST", '"featureName" must be a string');
      }
      const name = body.featureName.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
      if (name.length > FEATURE_NAME_MAX) {
        throw new HttpError(400, "INVALID_REQUEST", `"featureName" must be at most ${FEATURE_NAME_MAX} characters`);
      }
      featureName = name || undefined;
    }
  } else if (body.featureId !== undefined || body.enabled !== undefined || body.featureName !== undefined) {
    throw new HttpError(400, "INVALID_REQUEST", '"featureId" and "enabled" are only valid with event "feature" ("featureId" and "featureName" also with "kill")');
  }

  let ratio;
  if (body.ratio !== undefined) {
    if (!body.ratio || typeof body.ratio !== "object" || Array.isArray(body.ratio)) {
      throw new HttpError(400, "INVALID_RATIO", '"ratio" must be an object with a and b');
    }
    const unknownRatioField = Object.keys(body.ratio).find((key) => key !== "a" && key !== "b");
    if (unknownRatioField) {
      throw new HttpError(400, "INVALID_RATIO", `Unknown ratio field: ${unknownRatioField}`);
    }
    const a = Number(body.ratio.a);
    const b = Number(body.ratio.b);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || a > 100 || b > 100) {
      throw new HttpError(400, "INVALID_RATIO", '"ratio.a" and "ratio.b" must be 0..100');
    }
    if (Math.abs(a + b - 100) > 0.000001) {
      throw new HttpError(400, "INVALID_RATIO", '"ratio.a" + "ratio.b" must be 100');
    }
    ratio = { a, b };
  }
  if (ratio && event !== "ab") {
    throw new HttpError(400, "INVALID_RATIO", '"ratio" is only valid with event "ab"');
  }

  let flag;
  if (body.flag !== undefined) {
    if (event !== "ab") {
      throw new HttpError(400, "INVALID_REQUEST", '"flag" is only valid with event "ab"');
    }
    if (typeof body.flag !== "string") {
      throw new HttpError(400, "INVALID_REQUEST", '"flag" must be a string');
    }
    const value = body.flag.trim();
    if (!value || value.length > FLAG_MAX || !FLAG_PATTERN.test(value)) {
      throw new HttpError(400, "INVALID_REQUEST", `"flag" must match ${FLAG_PATTERN} and be at most ${FLAG_MAX} characters`);
    }
    flag = value;
  }

  // Unleash 없이 동작하는 웹이 보내는 정책 요약(대상 그룹 조건·적용 기간). ab에서만 받는다.
  let policy;
  if (body.policy !== undefined) {
    if (event !== "ab") {
      throw new HttpError(400, "INVALID_REQUEST", '"policy" is only valid with event "ab"');
    }
    try {
      policy = normalizePolicy(body.policy);
    } catch (error) {
      throw new HttpError(400, "INVALID_POLICY", error.message);
    }
  }

  let policyName;
  if (body.policyName !== undefined && body.policyName !== null) {
    if (event !== "deactivate") {
      throw new HttpError(400, "INVALID_REQUEST", '"policyName" is only valid with event "deactivate"');
    }
    if (typeof body.policyName !== "string") {
      throw new HttpError(400, "INVALID_REQUEST", '"policyName" must be a string');
    }
    if (body.policyName.trim().length > POLICY_NAME_MAX) {
      throw new HttpError(400, "INVALID_REQUEST", `"policyName" must be at most ${POLICY_NAME_MAX} characters`);
    }
    policyName = body.policyName.trim() || undefined;
  }

  return { event, variant, instance, ratio, policyName, flag, featureId, featureName, enabled, policy };
}

async function buildPlan({ body, topology, unleash }) {
  const { event, variant, instance, ratio, policyName, flag, featureId, featureName, enabled, policy } = parseTriggerBody(body);
  if (!ALLOWED_EVENTS.has(event)) throw new HttpError(400, "UNSUPPORTED_EVENT", "Unsupported event: " + event, { supportedEvents: [...ALLOWED_EVENTS] });
  if (variant || instance) throw new HttpError(400, "INVALID_TARGET", "Public commands select their own screens; variant/instance are not supported.");
  // 정책 등록 대기 화면: 전체를 초기화해 9개 A/B 화면이 모두 2D 초기 상태가 되게 하고, applyTrigger가 9화면 모드로 전환한다.
  if (event === "ab-prepare") return { event, internalEvent: "reset", targets: topology.all, targetLabel: { rule: "ab-initial-2d" } };
  // A/B 화면 미리 준비: 9화면만 처음 상태로 돌려 두고 뷰어가 숨겨진 채 로드하게 한다. 뷰어가 보여 주는 화면(displayMode)은 바꾸지 않는다.
  if (event === "ab-preload") return { event, internalEvent: "reset", targets: topology.instances, targetLabel: { rule: "ab-preload" } };
  // A/B 종료: 9화면만 처음 상태로 돌린다(p1은 건드리지 않는다). 뷰어는 단일 화면 모드로 돌아간다.
  if (event === "ab-stop") return { event, internalEvent: "reset", targets: topology.instances, targetLabel: { rule: "ab-screens" } };
  if (event === "feature") {
    return {
      event,
      internalEvent: "feature",
      targets: [topology.primary],
      targetLabel: { rule: "primary", instance: topology.primary.id },
      extra: { featureId, enabled },
      feature: { featureId, enabled },
    };
  }
  if (event === "ab") {
    if (!ratio) throw new HttpError(400, "RATIO_REQUIRED", "ab requires ratio.a and ratio.b");
    const targets = topology.instances;
    const aCount = Math.max(0, Math.min(targets.length, Math.round(targets.length * ratio.a / 100)));
    const slots = targets.map((target) => target.id);
    // 판단 순서(2026-11-11): ① Unleash(SDK)를 쓸 수 있고 정책 Flag가 Unleash에 있으면 켜짐·대상 그룹·적용 기간·Variant를 Unleash가 정한다.
    // ② 쓸 수 없거나 Unleash에 없는 정책이면 dispatcher가 스스로 정한다: 정책 요약(policy)이 있으면 대상 그룹·적용 기간을 판단하고,
    //    비율(ratio)대로 배정한다(정책 요약이 없으면 비율만 쓴다, 예전과 같다).
    const properties = unleash?.properties ?? {};
    const local = (reason) => {
      if (policy) {
        const verdict = evaluatePolicy(policy, properties);
        if (!verdict.active) return controlAssignment({ flag, slots, reason: verdict.reason, source: "local" });
      }
      return {
        source: policy ? "local" : "ratio",
        ...(reason ? { reason } : {}),
        ...(flag ? { flag } : {}),
        aCount,
        bCount: targets.length - aCount,
        perScreen: targets.map((target, index) => ({
          instance: target.id,
          variant: index < aCount ? "A" : "B",
          view: index < aCount ? "2d" : "3d",
        })),
      };
    };
    let assignment = local(flag ? "sdk-off" : undefined);
    if (flag && unleash?.mode !== "off") {
      const evaluated = await unleash.assignAb({ flag, slots, ratio });
      // SDK가 이 Flag를 평가하지 못해 비율로 폴백했으면(Unleash에 없음·준비 전·오류) 정책 요약으로 다시 판단한다.
      assignment = evaluated.source === "ratio" && policy ? local(evaluated.reason) : evaluated;
    }
    const assignmentByInstance = new Map((assignment.perScreen ?? []).map((item) => [item.instance, item]));
    const assignments = targets.map((target, index) => {
      const evaluated = assignmentByInstance.get(target.id);
      const group = evaluated?.variant === "B" ? "b" : evaluated?.variant === "A" ? "a" : index < aCount ? "a" : "b";
      return { target, group, view: group === "a" ? "2d" : "3d" };
    });
    // Unleash에서 Flag가 꺼져 있으면 실험을 시작하지 않는다(이미 돌고 있던 9화면도 처음 상태로 되돌린다).
    if (assignment.off && assignment.reason === "flag-disabled") {
      return {
        event,
        internalEvent: "reset",
        targets,
        assignment,
        noStart: true,
        targetLabel: { rule: "flag-disabled", flag },
      };
    }
    return {
      event,
      internalEvent: "start",
      targets: assignments.map((item) => item.target),
      assignments,
      assignment,
      resetFirst: true,
      session: { flag: assignment.flag ?? flag ?? null, source: assignment.source, ratio },
      targetLabel: { rule: "ratio", ratio, aCount, bCount: targets.length - aCount },
    };
  }
  if (event === "reset") return { event, internalEvent: "reset", targets: topology.all, targetLabel: { rule: "all" } };
  // kill may name the Feature so the vehicle cards say which one; deactivate may carry policyName.
  const extra = {
    ...(policyName ? { policyName } : {}),
    ...(event === "kill" && featureId ? { featureId } : {}),
    ...(event === "kill" && featureName ? { featureName } : {}),
  };
  return { event, internalEvent: event === "kill" ? "notification" : event, targets: [topology.primary],
    targetLabel: { rule: "primary", instance: topology.primary.id }, ...(Object.keys(extra).length ? { extra } : {}) };
}

function sendTriggerError(response, error) {
  sendJson(response, error instanceof HttpError ? error.status : error.code === "BODY_TOO_LARGE" ? 413 : error.code === "INVALID_JSON" ? 400 : 500, {
    ok: false, error: error.code ?? "INTERNAL", message: error.message, ...error.extra,
  });
}
async function handleTrigger({ entry, request, response, topology, unleash, runtime }) {
  try {
    const body = await readJsonBody(request);
    const result = await executeTrigger({ entry, body, topology, unleash, runtime });
    sendJson(response, result.status, result.payload);
  } catch (error) { sendTriggerError(response, error); }
}
function executeTrigger(args) {
  const pending = args.runtime.queue.then(() => applyTrigger(args));
  args.runtime.queue = pending.catch(() => {});
  return pending;
}
async function applyTrigger({ entry, body, topology, unleash, runtime }) {
  runtime.busy = true;
  try {
    const plan = await buildPlan({ body, topology, unleash });
    // 9화면이 이미 보이는 중(A/B 모드)이면 등록 때의 미리 준비는 할 일이 없다(돌고 있는 화면을 건드리지 않는다).
    if (plan.event === "ab-preload" && runtime.displayMode === "ab") {
      runtime.abPrepared = true;
      return { status: 200, payload: { ok: true, event: "ab-preload", ignored: true, requested: [], delivered: 0, failed: 0, results: [] } };
    }
    // Unleash가 방금 시작한 같은 Flag·비율의 A/B가 또 오면(Flag를 감시하는 쪽이 웹의 `ab`보다 먼저 시작한 경우) 다시 시작하지 않는다.
    const running = runtime.abSession;
    if (
      plan.event === "ab" && plan.session?.flag && running?.source === "sdk" && running.flag === plan.session.flag
      && plan.session.source === "sdk" && Date.now() - running.startedAt < 3_000
      && running.ratio?.a === plan.session.ratio?.a && running.ratio?.b === plan.session.ratio?.b
    ) {
      return {
        status: 200,
        payload: { ok: true, event: "ab", ignored: true, requested: [], delivered: 0, failed: 0, results: [], assignment: runtime.lastAbAssignment ?? plan.assignment },
      };
    }
    if (plan.assignment) runtime.lastAbAssignment = plan.assignment;
    // 시작한 A/B를 기억해 둔다(Unleash를 쓰면 이 Flag가 꺼질 때 dispatcher가 스스로 끝낸다). 보내기 전에 정해 두어야
    // Flag를 감시하는 쪽이 같은 Flag를 또 시작하지 않는다.
    if (plan.event === "ab") runtime.abSession = plan.session ? { ...plan.session, startedAt: Date.now() } : null;
    if (plan.feature) {
      // Per-Feature command: the value in the event is the value. Remember it (the dispatcher re-applies it to p1
      // if p1 restarts, see reconcileFeatures) and forward it to p1.
      const state = runtime.featureStates.get(plan.feature.featureId);
      if (state) {
        state.desired = plan.feature.enabled;
        state.source = "push";
      }
      const result = await forwardToInstance(topology.primary, "feature", plan.extra);
      if (state) {
        state.applied = result.ok;
        if (result.ok) state.appliedAt = new Date().toISOString();
      }
      console.log(
        `[DISPATCH] feature ${plan.feature.featureId} ${plan.feature.enabled ? "on" : "off"} source=push applied=${result.ok}`,
      );
      return {
        status: result.ok ? 200 : 502,
        payload: {
          ok: result.ok,
          event: "feature",
          featureId: plan.feature.featureId,
          enabled: plan.feature.enabled,
          applied: result.ok,
          source: "push",
          target: plan.targetLabel,
          requested: [topology.primary.id],
          delivered: result.ok ? 1 : 0,
          failed: result.ok ? 0 : 1,
          results: [result],
          ...(result.ok ? {} : {
            reason: result.error ?? "delivery-failed",
            error: "DELIVERY_FAILED",
            message: "primary screen delivery failed",
          }),
        },
      };
    }
    if (plan.resetFirst || (plan.event === "offer" && runtime.displayMode === "ab")) {
      const resets = await Promise.all(topology.all.map(target => forwardToInstance(target, "reset")));
      if (resets.some(result => !result.ok)) throw new HttpError(502, "RESET_FAILED", "Could not prepare every screen; no start command was sent.");
    }
    const assignments = new Map((plan.assignments ?? []).map(item => [item.target.id, item.view]));
    const results = await Promise.all(plan.targets.map(target =>
      forwardToInstance(target, plan.internalEvent, assignments.has(target.id) ? { view: assignments.get(target.id) } : plan.extra)));
    const failed = results.filter(result => !result.ok);
    const ok = failed.length === 0;
    if (ok) {
      if ((plan.event === "ab" && !plan.noStart) || plan.event === "ab-prepare") runtime.displayMode = "ab";
      if (["offer", "reset", "ab-stop"].includes(plan.event) || plan.noStart) runtime.displayMode = "single";
      // 9화면을 준비했는지(뷰어가 읽는다): 등록(ab-prepare/ab-preload)과 시작(ab)이 켜고, 초기화·체험권 제안(offer)이 끈다.
      if (plan.event === "ab-preload" || plan.event === "ab-prepare" || (plan.event === "ab" && !plan.noStart)) runtime.abPrepared = true;
      if (["offer", "reset"].includes(plan.event)) runtime.abPrepared = false;
      // 9화면을 처음 상태로 돌리는 명령이 성공하면 진행 중이던 A/B는 끝난 것이다.
      if (["offer", "reset", "ab-stop", "ab-prepare"].includes(plan.event) || plan.noStart) runtime.abSession = null;
      if (plan.event === "ab-stop") runtime.lastAbAssignment = null;
      if (plan.event === "reset") runtime.resetFeatures?.();
    } else if (plan.event === "ab") {
      runtime.abSession = null;
    }
    const stateRejected = failed.length > 0 && failed.every(result => result.status === 409);
    const payload = { ok, event: plan.event, internalEvent: plan.internalEvent, target: plan.targetLabel,
      requested: plan.targets.map(target => target.id), delivered: results.length - failed.length, failed: failed.length, results,
      ...(plan.assignment ? { assignment: plan.assignment } : {}),
      ...(ok ? {} : { error: stateRejected ? "INVALID_STATE" : "DELIVERY_FAILED", message: failed.length + " screen(s) failed" }) };
    console.log("[DISPATCH] entry=" + entry + " event=" + plan.event + " delivered=" + payload.delivered + " failed=" + payload.failed);
    return { status: ok ? 200 : stateRejected ? 409 : 502, payload };
  } finally { runtime.busy = false; }
}

async function sendHealth(response, topology, unleash, runtime) {
  const instances = await Promise.all(
    topology.all.map(async (instance) => {
      const probe = await probeInstance(instance);
      return {
        id: instance.id,
        variant: instance.variant,
        view: probe.health?.view ?? instance.initialView ?? instance.view,
        port: instance.port,
        reachable: probe.reachable,
        state: probe.state,
        rcLink: probe.health?.rcLink ?? null,
      };
    }),
  );
  sendJson(response, 200, {
    ok: true,
    dispatcher: "ok",
    mode: runtime.mode,
    displayMode: runtime.displayMode,
    rcLink: runtime.rcLink?.status ?? null,
    // ab-policy: ab의 policy(대상 그룹·적용 기간) 필드, ab-stop: A/B 종료 명령, ab-follow: Unleash Flag를 보고 A/B를 스스로 시작·종료
    capabilities: ["ab-flag", "ab-policy", "ab-stop", "ab-follow", "ab-preload", "feature-flag", "kill-feature"],
    abPrepared: runtime.abPrepared,
    unleash: unleash.status(),
    lastAbAssignment: runtime.lastAbAssignment,
    abSession: runtime.abSession ? { flag: runtime.abSession.flag, source: runtime.abSession.source, ratio: runtime.abSession.ratio } : null,
    features: [...runtime.featureStates.values()].map((state) => ({
      featureId: state.featureId,
      enabled: state.desired,
      source: state.source,
      appliedAt: state.appliedAt,
    })),
    primary: topology.primary.id,
    entries: topology.dispatcher,
    instances,
  });
}

function sendTopology(response, topology) {
  sendJson(response, 200, {
    basePort: topology.basePort,
    slots: [...topology.slots],
    primary: topology.primary,
    dispatcher: topology.dispatcher,
    screen: topology.screen,
    instances: topology.instances,
    all: topology.all,
  });
}

// 4176을 열면 현재 실행 중인 화면을 자동으로 격자 배치한다.
// 1대면 전체, 9대면 3×3, 8대면 4×2. 16:9를 유지한 채 모니터 안에 맞춘다.
// /health의 reachable=true인 화면만 쓰므로 RUN/AB 어느 쪽이든 같은 주소를 열면 된다.
// 별도 wall 명령/서버는 두지 않는다.
const WALL_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>IVI View</title>
<style>
  html, body { margin: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
  .wall {
    display: grid; width: 100vw; height: 100vh; gap: 0; background: #000;
    overflow: hidden; align-content: center; justify-content: center;
    position: absolute; left: 0; top: 0;
  }
  #abwall { visibility: hidden; }
  .cell { position: relative; overflow: hidden; background: #000; }
  .cell iframe { display: block; width: 100%; height: 100%; border: 0; }
  .status {
    display: grid; place-items: center; width: 100vw; height: 100vh;
    color: #aaa; font: 16px/1.4 system-ui, sans-serif;
  }
</style>
</head>
<body>
<main id="wall" class="wall"><div class="status">화면을 기다리는 중...</div></main>
<main id="abwall" class="wall"></main>
<script>
  // 두 벽을 따로 둔다: wall은 기능제어 화면(p1) 하나, abwall은 A/B 9화면. 보이는 쪽만 바꾸고 iframe은 다시 만들지 않는다.
  // 정책을 등록할 때(ab-preload) 9화면을 보이지 않게 미리 띄워 두면 활성화(displayMode ab) 때 다시 로드하지 않고 바로 보여 준다.
  // (수동 시험용 ab-prepare는 9화면을 바로 보이게 대기시킨다.)
  const wall = document.getElementById('wall');
  const abwall = document.getElementById('abwall');
  let signature = '';
  let generation = 0;
  let p1Ready = false;
  let abSignature = '';
  let abGeneration = 0;
  let abReady = false;
  // 9대는 3×3, 8대는 4×2, 1대는 전체 화면. 16:9를 유지한 채 모니터 안에 맞춘다.
  function layout(target, count) {
    const columns = count === 1 ? 1 : count === 9 ? 3 : count <= 8 ? 4 : 5;
    const rows = Math.ceil(count / columns);
    const cellWidth = Math.floor(Math.min(
      window.innerWidth / columns,
      (window.innerHeight / rows) * 16 / 9
    ));
    const cellHeight = Math.floor(cellWidth * 9 / 16);
    target.style.gridTemplateColumns = 'repeat(' + columns + ', ' + cellWidth + 'px)';
    target.style.gridAutoRows = cellHeight + 'px';
  }
  // 모든 iframe의 load를 기다린 뒤(최대 5초) 한꺼번에 보여 줄 수 있다고 알린다.
  function whenLoaded(target, isCurrent, done) {
    const frames = Array.from(target.querySelectorAll('iframe'));
    let loaded = 0;
    let finished = false;
    const finish = () => {
      if (finished || !isCurrent()) return;
      finished = true;
      done();
    };
    frames.forEach((frame) => frame.addEventListener('load', () => {
      loaded += 1;
      if (loaded >= frames.length) window.setTimeout(finish, 120);
    }, { once: true }));
    window.setTimeout(finish, 5000);
  }
  function build(target, items, suffix) {
    layout(target, items.length);
    target.innerHTML = items.map((item) =>
      '<div class="cell"><iframe src="http://' + location.hostname + ':' + item.port + suffix + '" title="' + item.id + '" loading="eager"></iframe></div>'
    ).join('');
  }
  async function refresh() {
    try {
      const response = await fetch('/health', { cache: 'no-store' });
      const data = await response.json();
      const abMode = data.displayMode === 'ab';
      const reachable = (data.instances || []).filter((item) => item.reachable);
      const size = '|' + window.innerWidth + 'x' + window.innerHeight;

      // 기능제어 화면(p1): 모드와 상관없이 하나를 계속 띄워 둔다.
      const p1 = reachable.filter((item) => item.id === data.primary);
      const next = p1.map((item) => item.id + ':' + item.port).join(',') + size;
      if (!p1.length) {
        if (signature !== '') {
          signature = '';
          generation += 1;
          p1Ready = true;
          wall.innerHTML = '<div class="status">화면을 기다리는 중...</div>';
        }
      } else if (next !== signature) {
        signature = next;
        const current = ++generation;
        p1Ready = false;
        build(wall, p1, '');
        wall.style.visibility = 'hidden';
        whenLoaded(wall, () => current === generation, () => { p1Ready = true; show(); });
      }

      // A/B 9화면: A/B 모드이거나 정책을 등록해 미리 준비하는 동안만 띄워 둔다(안 보이게).
      const ab = (abMode || data.abPrepared === true) ? reachable.filter((item) => item.id !== data.primary) : [];
      const abNext = ab.map((item) => item.id + ':' + item.port).join(',') + size;
      if (!ab.length) {
        if (abSignature !== '') {
          abSignature = '';
          abGeneration += 1;
          abReady = false;
          abwall.innerHTML = '';
        }
      } else if (abNext !== abSignature) {
        abSignature = abNext;
        const currentAb = ++abGeneration;
        abReady = false;
        build(abwall, ab, '/?wall=1');
        whenLoaded(abwall, () => currentAb === abGeneration, () => { abReady = true; show(); });
      }
      show(abMode);
    } catch (error) {
      // dispatcher가 아직 준비되지 않았으면 다음 주기에 다시 시도한다.
    }
  }
  // 보이는 쪽만 바꾼다. A/B 모드이고 9화면이 로드됐으면 abwall, 아니면 p1(로드되기 전에는 p1을 계속 보여 준다).
  let lastAbMode = false;
  function show(abMode) {
    if (abMode !== undefined) lastAbMode = abMode;
    const showAb = lastAbMode && abReady;
    abwall.style.visibility = showAb ? 'visible' : 'hidden';
    wall.style.visibility = !showAb && p1Ready ? 'visible' : 'hidden';
  }
  refresh();
  window.setInterval(refresh, 500);
</script>
</body>
</html>`;

function sendWall(response) {
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(WALL_HTML),
  });
  response.end(WALL_HTML);
}

async function handleRequest({ entry, request, response, topology, unleash, runtime }) {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  const knownPath = url.pathname === "/mock/trigger"
    || url.pathname === "/health"
    || url.pathname === "/topology"
    || url.pathname === "/"
    || url.pathname === "/wall";

  if (knownPath && request.method === "OPTIONS") {
    sendCorsPreflight(response);
    return;
  }
  if (request.method === "POST" && url.pathname === "/mock/trigger") {
    await handleTrigger({ entry, request, response, topology, unleash, runtime });
    return;
  }

  if (request.method === "GET" && url.pathname === "/health") {
    await sendHealth(response, topology, unleash, runtime);
    return;
  }
  if (request.method === "GET" && url.pathname === "/topology") {
    sendTopology(response, topology);
    return;
  }
  if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/wall")) {
    sendWall(response);
    return;
  }
  sendJson(response, 404, {
    ok: false,
    error: "NOT_FOUND",
    message: "Use POST /mock/trigger, GET /health, GET /topology or GET / (view)",
  });
}

export function createDispatcher({
  topology = loadTopology(),
  rcUrl = process.env.IVI_RC_EVENTS_URL ?? "http://192.168.219.100:8080/ivi/events",
  unleash,
  featureReconcileMs,
} = {}) {
  // A/B Test만 Unleash를 쓴다. 기능제어 Feature는 이 평가기를 보지 않는다.
  const evaluator = unleash ?? createUnleashEvaluator();
  const ownsEvaluator = !unleash;
  const reconcileIntervalMs = positiveInteger(featureReconcileMs, DEFAULT_FEATURE_RECONCILE_MS);
  const runtime = {
    mode: "auto",
    displayMode: "single",
    busy: false,
    queue: Promise.resolve(),
    rcLink: null,
    lastAbAssignment: null,
    // 지금 돌고 있는 A/B({flag, source, ratio, startedAt}). source가 "sdk"이면 Unleash가 정한 것이라 그 Flag를 계속 본다.
    abSession: null,
    // 9화면을 보이지 않게 미리 띄워 둘지(정책 등록 뒤). 뷰어가 /health로 읽고, 활성화 때 바로 보여 준다.
    abPrepared: false,
    // 감시가 이미 본 켜진 A/B Flag들. null이면 아직 기준을 잡지 못했다(시작할 때 이미 켜져 있던 Flag는 자동으로 시작하지 않는다).
    seenAbFlags: null,
    abWatchTimer: null,
    abWatchBusy: false,
    featureStates: new Map(
      Object.values(FEATURE_CONFIG).map((feature) => [feature.featureId, {
        ...feature,
        desired: true,
        source: "default",
        applied: false,
        appliedAt: null,
      }]),
    ),
    featureReconcileTimer: null,
    featureReconcilePromise: null,
    featureRerun: false,
    featureClosed: false,
    resetFeatures: null,
  };
  const bindHost = topology.dispatcher.host;
  const entries = [{ entry: "control", port: topology.dispatcher.controlPort }];
  const servers = entries.map(({ entry, port }) => {
    const server = http.createServer((request, response) => {
      void handleRequest({ entry, request, response, topology, unleash: evaluator, runtime }).catch((error) => {
        console.error(`[DISPATCH][ERROR] entry=${entry} ${error?.stack ?? error}`);
        sendJson(response, 500, {
          ok: false,
          error: "INTERNAL",
          message: error instanceof Error ? error.message : String(error),
        });
      });
    });
    server.on("clientError", (_error, socket) => {
      socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    });
    return { entry, port, server };
  });

  async function listen() {
    try {
      await Promise.all(
        servers.map(({ server, port }) => new Promise((resolve, reject) => {
          const onError = (error) => {
            server.off("listening", onListening);
            reject(error);
          };
          const onListening = () => {
            server.off("error", onError);
            resolve();
          };
          server.once("error", onError);
          server.once("listening", onListening);
          server.listen(port, bindHost);
        })),
      );
    } catch (error) {
      await close();
      throw error;
    }
    if (rcUrl && rcUrl !== "off") runtime.rcLink = subscribeRcEvents({ url: rcUrl, onEvent: (payload) => {
      void executeTrigger({ entry: "rc", body: rcEventBody(payload), topology, unleash: evaluator, runtime })
        .then(result => { if (!result.payload.ok) console.error("[RC LINK] delivery failed: " + result.payload.error); })
        .catch(error => console.error("[RC LINK] " + error.message));
    } });
    for (const { entry, port } of servers) {
      console.log(`[DISPATCH] entry=${entry} listening=http://${topology.dispatcher.host}:${port}`);
    }
    console.log(
      `[DISPATCH] topology primary=${topology.primary.id}@${topology.primary.port} slots=${topology.slots.join("")} abScreens=${topology.instances.length} allScreens=${topology.all.length}`,
    );
    startFeatureReconcile();
    startAbWatch();
  }

  async function close() {
    runtime.featureClosed = true;
    clearInterval(runtime.featureReconcileTimer);
    runtime.featureReconcileTimer = null;
    clearInterval(runtime.abWatchTimer);
    runtime.abWatchTimer = null;
    if (ownsEvaluator) evaluator.close();
    runtime.rcLink?.stop();
    await Promise.all(
      servers.map(({ server }) => new Promise((resolve) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
        server.closeAllConnections?.();
      })),
    );
  }

  // Keep p1 equal to the value Operation Web last sent for each Feature. Needed when p1 restarts or loses its state
  // (p1 starts with every Feature ON). Nothing else decides a Feature value: there is no SDK here.
  const reconcilePass = async () => {
    const probe = await probeInstance(topology.primary);
    if (!probe.reachable) return;
    const p1Features = probe.health?.features && typeof probe.health.features === "object"
      ? probe.health.features
      : null;

    for (const state of runtime.featureStates.values()) {
      const current = p1Features && typeof p1Features[state.featureId] === "boolean"
        ? p1Features[state.featureId]
        : true;
      if (current !== state.desired) {
        const result = await forwardToInstance(topology.primary, "feature", {
          featureId: state.featureId,
          enabled: state.desired,
        });
        state.applied = result.ok;
        if (result.ok) state.appliedAt = new Date().toISOString();
        console.log(`[DISPATCH] feature ${state.featureId} ${state.desired ? "on" : "off"} re-applied to p1 applied=${result.ok}`);
      } else {
        state.applied = true;
        state.appliedAt ??= new Date().toISOString();
      }
    }
  };

  // Demo reset: every Feature returns to the default (ON); reconcile pushes it to p1 right away.
  runtime.resetFeatures = () => {
    for (const state of runtime.featureStates.values()) {
      state.desired = true;
      state.source = "default";
    }
    void reconcileFeatures();
  };

  const reconcileFeatures = async () => {
    if (runtime.featureClosed) return;
    if (runtime.featureReconcilePromise) {
      runtime.featureRerun = true;
      return runtime.featureReconcilePromise;
    }
    runtime.featureReconcilePromise = (async () => {
      try {
        await reconcilePass();
      } catch (error) {
        console.error(`[DISPATCH][FEATURE] reconcile failed: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        runtime.featureReconcilePromise = null;
        if (runtime.featureRerun && !runtime.featureClosed) {
          runtime.featureRerun = false;
          void reconcileFeatures();
        }
      }
    })();
    return runtime.featureReconcilePromise;
  };

  function startFeatureReconcile() {
    if (runtime.featureClosed || runtime.featureReconcileTimer) return;
    void reconcileFeatures();
    runtime.featureReconcileTimer = setInterval(() => {
      void reconcileFeatures();
    }, reconcileIntervalMs);
    runtime.featureReconcileTimer.unref?.();
  }

  // 순서를 지키는 작업 줄에 끼워 넣는다(`ab` 같은 공개 명령과 같은 줄이라 서로 겹치지 않는다).
  const enqueue = (task) => {
    const pending = runtime.queue.then(task);
    runtime.queue = pending.catch(() => {});
    return pending;
  };

  // Unleash(SDK)를 쓸 수 있으면 A/B의 시작·종료는 웹이 보내는 이벤트가 아니라 Unleash의 Flag 상태를 따른다(2026-11-11).
  //  ① 시작해 둔 A/B의 Flag가 꺼지거나 지워지면 9화면을 처음 상태로 돌려 끝낸다(웹에서 끄든 Unleash 관리 화면에서 끄든 같다).
  //  ② 시작할 때 없었다가 새로 켜진 A/B Flag는 Flag의 Variant 가중치로 비율을 정해 스스로 시작한다.
  // SDK를 쓸 수 없으면(꺼짐·준비 전·끊김) 아무것도 하지 않는다: 그때는 웹이 `ab`와 `ab-stop`으로 직접 알린다.
  const watchAbPass = async () => {
    const enabledNow = evaluator.enabledAbFlags?.();
    if (!enabledNow) return;
    const enabledSet = new Set(enabledNow);

    const session = runtime.abSession;
    if (session?.source === "sdk" && session.flag) {
      const state = evaluator.flagState(session.flag);
      if (state && (!state.known || !state.enabled)) {
        await enqueue(async () => {
          const current = runtime.abSession;
          if (!current || current.flag !== session.flag || current.startedAt !== session.startedAt) return;
          const again = evaluator.flagState(session.flag);
          if (!again || (again.known && again.enabled)) return;
          console.log(`[DISPATCH] A/B flag ${session.flag} is ${again.known ? "disabled" : "gone"} in Unleash; stopping the A/B screens`);
          await applyTrigger({ entry: "unleash", body: { event: "ab-stop" }, topology, unleash: evaluator, runtime });
        });
      }
    }

    // 처음 본 순간의 켜진 Flag는 기준으로만 삼는다(dispatcher를 켤 때 이미 켜져 있던 정책이 저절로 시작하지 않게).
    if (runtime.seenAbFlags === null) {
      runtime.seenAbFlags = enabledSet;
      return;
    }
    const fresh = [...enabledSet].filter((flag) => !runtime.seenAbFlags.has(flag));
    runtime.seenAbFlags = enabledSet;
    for (const flag of fresh) {
      await enqueue(async () => {
        if (runtime.abSession?.flag === flag) return; // 웹의 `ab`가 먼저 시작했다
        const ratio = evaluator.ratioOf?.(flag) ?? { a: 50, b: 50 };
        console.log(`[DISPATCH] A/B flag ${flag} was turned on in Unleash; starting the A/B screens ratio=${ratio.a}/${ratio.b}`);
        await applyTrigger({ entry: "unleash", body: { event: "ab", ratio, flag }, topology, unleash: evaluator, runtime });
      });
    }
  };

  function startAbWatch() {
    if (runtime.featureClosed || runtime.abWatchTimer) return;
    runtime.abWatchTimer = setInterval(() => {
      if (runtime.abWatchBusy || runtime.featureClosed) return;
      runtime.abWatchBusy = true;
      watchAbPass()
        .catch((error) => console.error(`[DISPATCH][AB] watch failed: ${error instanceof Error ? error.message : String(error)}`))
        .finally(() => { runtime.abWatchBusy = false; });
    }, AB_WATCH_MS);
    runtime.abWatchTimer.unref?.();
  }

  return { topology, servers, listen, close };
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  let dispatcher;
  try {
    dispatcher = createDispatcher();
    await dispatcher.listen();
  } catch (error) {
    console.error(`[DISPATCH][FATAL] ${error.message}`);
    process.exit(1);
  }

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`[DISPATCH] shutdown signal=${signal}`);
    await dispatcher.close();
    process.exit(0);
  };
  process.once("SIGINT", () => { void shutdown("SIGINT"); });
  process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
}
