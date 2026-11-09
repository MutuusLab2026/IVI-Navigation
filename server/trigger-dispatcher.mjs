#!/usr/bin/env node

import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { instancesByVariant, loadTopology, VARIANTS } from "./topology.mjs";
import { createUnleashEvaluator } from "./unleash-evaluator.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

function loadFeatureConfig() {
  const file = path.resolve(ROOT, "config", "feature-flags.json");
  const payload = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  return Object.freeze(Object.fromEntries(
    Object.entries(payload).map(([featureId, value]) => [
      featureId,
      Object.freeze({
        featureId,
        flagKey: value.flag,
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

const COMMON_EVENTS = Object.freeze([
  "reset",
  "offer",
  "offer-manual",
  "deactivate",
  "driving",
  "distance-alert",
  "icjc",
  "notification",
  "destination",
  "kill",
  "report",
]);
const COMMON_EVENT_SET = new Set(COMMON_EVENTS);
const ALLOWED_EVENTS = new Set(["start", "ab", "feature", ...COMMON_EVENTS]);
const ALLOWED_FIELDS = new Set(["event", "variant", "instance", "ratio", "policyName", "flag", "featureId", "enabled", "featureName"]);
// `deactivate` only: name of the policy Operation Web turned off (banner text).
const POLICY_NAME_MAX = 120;
// `notification` only: the Feature the Kill Switch is about (card wording).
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
const PROBE_TIMEOUT_MS = positiveInteger(process.env.IVI_DISPATCH_PROBE_TIMEOUT_MS, 1_000);
const DEFAULT_FEATURE_RECONCILE_MS = positiveInteger(process.env.IVI_FEATURE_RECONCILE_MS, 1_000);
const DEFAULT_FEATURE_SETTLE_MS = positiveInteger(process.env.IVI_FEATURE_SETTLE_MS, 3_000);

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
  } else if (event === "notification") {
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
    throw new HttpError(400, "INVALID_REQUEST", '"featureId" and "enabled" are only valid with event "feature" ("featureId" and "featureName" also with "notification")');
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
    if (Math.abs(a + b - 100) > 0.5) {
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

  return { event, variant, instance, ratio, policyName, flag, featureId, featureName, enabled };
}

async function buildPlan({ body, topology, unleash }) {
  const { event, variant, instance, ratio, policyName, flag, featureId, featureName, enabled } = parseTriggerBody(body);
  if (!ALLOWED_EVENTS.has(event)) {
    throw new HttpError(400, "UNSUPPORTED_EVENT", `Unsupported event: ${event}`, {
      supportedEvents: [...ALLOWED_EVENTS],
    });
  }

  const all = topology.all;
  const variantTargets = (value) => {
    if (!VARIANTS.includes(value)) {
      throw new HttpError(400, "UNKNOWN_VARIANT", `Unknown variant: ${value}`, {
        variants: [...VARIANTS],
      });
    }
    const targets = instancesByVariant(topology, value);
    if (!targets.length) {
      throw new HttpError(409, "NO_INSTANCE_FOR_VARIANT", `No screen is assigned to variant ${value}`);
    }
    return targets;
  };
  const instanceTarget = (value) => {
    const target = all.find((item) => item.id === value);
    if (!target) {
      throw new HttpError(400, "UNKNOWN_INSTANCE", `Unknown instance: ${value}`, {
        instances: all.map((item) => item.id),
      });
    }
    return target;
  };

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
    if (!ratio) {
      throw new HttpError(400, "RATIO_REQUIRED", 'event "ab" requires {"ratio":{"a":..,"b":..}}');
    }
    if (variant || instance) {
      throw new HttpError(400, "INVALID_TARGET", "event \"ab\" assigns all A/B screens; do not send variant/instance");
    }
    const targets = topology.instances;
    const aCount = Math.max(0, Math.min(targets.length, Math.round(targets.length * ratio.a / 100)));
    let assignments = targets.map((target, index) => ({
      target,
      group: index < aCount ? "a" : "b",
      view: index < aCount ? "2d" : "3d",
    }));
    let assignment = {
      source: "ratio",
      ...(flag ? { reason: "sdk-off" } : {}),
      ...(flag ? { flag } : {}),
      aCount,
      bCount: targets.length - aCount,
      perScreen: assignments.map((item) => ({
        instance: item.target.id,
        variant: item.group.toUpperCase(),
        view: item.view,
      })),
    };
    if (flag && unleash?.mode !== "off") {
      assignment = await unleash.assignAb({
        flag,
        slots: targets.map((target) => target.id),
        ratio,
      });
      const assignmentByInstance = new Map(
        (assignment.perScreen ?? []).map((item) => [item.instance, item]),
      );
      assignments = targets.map((target, index) => {
        const evaluated = assignmentByInstance.get(target.id);
        const variant = evaluated?.variant === "B" ? "b" : evaluated?.variant === "A" ? "a" : index < aCount ? "a" : "b";
        return {
          target,
          group: variant,
          view: variant === "a" ? "2d" : "3d",
        };
      });
    }
    return {
      event,
      internalEvent: "start",
      targets: assignments.map((assignment) => assignment.target),
      assignments,
      assignment,
      resetFirst: true,
      targetLabel: {
        rule: "ratio",
        ratio,
        aCount,
        bCount: targets.length - aCount,
      },
    };
  }

  if (event === "start") {
    if (instance) {
      return {
        event,
        internalEvent: "start",
        targets: [instanceTarget(instance)],
        targetLabel: { instance },
      };
    }
    if (variant) {
      return {
        event,
        internalEvent: "start",
        targets: variantTargets(variant),
        targetLabel: { variant },
      };
    }
    throw new HttpError(400, "TARGET_REQUIRED", "start requires variant or instance");
  }

  // 공통 시나리오 이벤트
  if (instance) {
    return {
      event,
      internalEvent: event,
      targets: [instanceTarget(instance)],
      targetLabel: { instance },
      ...(event === "reset" ? { skipUnreachable: true } : {}),
    };
  }
  if (variant) {
    return {
      event,
      internalEvent: event,
      targets: variantTargets(variant),
      targetLabel: { variant },
      ...(event === "reset" ? { skipUnreachable: true } : {}),
    };
  }
  if (event === "reset") {
    return {
      event,
      internalEvent: event,
      targets: all,
      targetLabel: { rule: "all" },
      skipUnreachable: true,
    };
  }
  // deactivate: Operation Web turned the policy off. p1 accepts it only on the
  // activated screen (`active`); other states answer 409.
  if (event === "offer" || event === "offer-manual" || event === "deactivate" || event === "notification") {
    return {
      event,
      internalEvent: event,
      targets: [topology.primary],
      targetLabel: { rule: "primary", instance: topology.primary.id },
      ...(policyName ? { extra: { policyName } } : {}),
      ...(event === "notification" && (featureId || featureName)
        ? { extra: { ...(featureId ? { featureId } : {}), ...(featureName ? { featureName } : {}) } }
        : {}),
    };
  }

  // driving 이후 공통 이벤트는 지금 시나리오에 참여 중인 화면(기본 화면이 아닌 화면)에만 보낸다.
  // 시나리오 1에서는 primary 1대, A/B에서는 start로 주행 중인 9대가 대상이 된다.
  const probes = await Promise.all(
    all.map(async (target) => ({ target, probe: await probeInstance(target) })),
  );
  const targets = probes
    .filter(({ probe }) => probe.reachable && probe.state && probe.state !== "default")
    .map(({ target }) => target);
  if (!targets.length) {
    throw new HttpError(409, "NO_ACTIVE_INSTANCE", "No screen is in an active scenario state");
  }
  return {
    event,
    internalEvent: event,
    targets,
    targetLabel: { rule: "active" },
  };
}

async function handleTrigger({ entry, request, response, topology, unleash, runtime }) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error.code === "BODY_TOO_LARGE" ? 413 : 400, {
      ok: false,
      error: error.code ?? "INVALID_JSON",
      message: error.message,
    });
    return;
  }

  try {
    const plan = await buildPlan({ body, topology, unleash });
    if (plan.assignment) runtime.lastAbAssignment = plan.assignment;
    if (plan.feature) {
      const state = runtime.featureStates.get(plan.feature.featureId);
      const now = Date.now();
      if (state) {
        state.hint = { value: plan.feature.enabled, at: now };
        state.pending = { value: plan.feature.enabled, at: now };
        state.desired = plan.feature.enabled;
        state.source = "push";
        state.reason = null;
      }
      const result = await forwardToInstance(topology.primary, "feature", plan.extra);
      if (state) {
        state.applied = result.ok;
        if (result.ok) state.appliedAt = new Date().toISOString();
        state.lastLoggedValue = plan.feature.enabled;
      }
      console.log(
        `[DISPATCH] feature ${plan.feature.featureId} ${plan.feature.enabled ? "on" : "off"} source=push applied=${result.ok}`,
      );
      const payload = {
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
      };
      sendJson(response, result.ok ? 200 : 502, payload);
      return;
    }
    let skipped = [];
    let targets = plan.targets;

    if (plan.skipUnreachable) {
      const probes = await Promise.all(
        targets.map(async (target) => ({ target, probe: await probeInstance(target) })),
      );
      skipped = probes.filter(({ probe }) => !probe.reachable).map(({ target }) => target.id);
      targets = probes.filter(({ probe }) => probe.reachable).map(({ target }) => target);
    }

    if (plan.resetFirst) {
      // A/B 재배포는 이전 주행 상태에서도 가능해야 한다. 먼저 모든 대상을
      // 2D 초기 상태로 되돌린 뒤, 같은 요청에서 새 view로 start한다.
      await Promise.all(targets.map((target) => forwardToInstance(target, "reset")));
    }
    const assignmentByInstance = new Map(
      (plan.assignments ?? []).map((assignment) => [assignment.target.id, assignment]),
    );
    const results = await Promise.all(
      targets.map((target) => {
        const assignment = assignmentByInstance.get(target.id);
        return forwardToInstance(
          target,
          plan.internalEvent,
          assignment ? { view: assignment.view } : plan.extra,
        );
      }),
    );
    const failed = results.filter((result) => !result.ok);
    const ok = failed.length === 0;
    const payload = {
      ok,
      event: plan.event,
      internalEvent: plan.internalEvent,
      target: plan.targetLabel,
      requested: plan.targets.map((target) => target.id),
      delivered: results.filter((result) => result.ok).length,
      failed: failed.length,
      ...(skipped.length ? { skipped } : {}),
      results,
      ...(plan.assignment ? { assignment: plan.assignment } : {}),
      ...(ok ? {} : { error: "DELIVERY_FAILED", message: `${failed.length} screen(s) failed` }),
    };
    console.log(
      `[DISPATCH] entry=${entry} event=${plan.event} target=${JSON.stringify(plan.targetLabel)} delivered=${payload.delivered} failed=${payload.failed}${skipped.length ? ` skipped=${skipped.join(",")}` : ""}`,
    );
    // deactivate: a screen state rejection (409 from p1) is passed on as 409
    // so the caller can tell "not in the active screen" from a delivery error.
    const stateRejected =
      plan.event === "deactivate" && failed.length > 0 && failed.every((result) => result.status === 409);
    sendJson(response, ok ? 200 : stateRejected ? 409 : 502, stateRejected ? { ...payload, error: "INVALID_STATE" } : payload);
  } catch (error) {
    if (error instanceof HttpError) {
      console.error(`[DISPATCH][REJECT] entry=${entry} code=${error.code} message=${error.message}`);
      sendJson(response, error.status, {
        ok: false,
        error: error.code,
        message: error.message,
        ...error.extra,
      });
      return;
    }
    console.error(`[DISPATCH][ERROR] entry=${entry} ${error?.stack ?? error}`);
    sendJson(response, 500, {
      ok: false,
      error: "INTERNAL",
      message: error instanceof Error ? error.message : String(error),
    });
  }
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
    capabilities: ["ab-flag", "feature-flag", "kill-feature"],
    unleash: unleash.status(),
    lastAbAssignment: runtime.lastAbAssignment,
    features: [...runtime.featureStates.values()].map((state) => ({
      featureId: state.featureId,
      flagKey: state.flagKey,
      enabled: state.desired,
      source: state.source,
      ...(state.reason ? { reason: state.reason } : {}),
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
  }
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
<script>
  const wall = document.getElementById('wall');
  let signature = '';
  let generation = 0;
  async function refresh() {
    try {
      const response = await fetch('/health', { cache: 'no-store' });
      const data = await response.json();
      const items = (data.instances || []).filter((item) => item.reachable);
      const next = items.map((item) => item.id + ':' + item.port).join(',')
        + '|' + window.innerWidth + 'x' + window.innerHeight;
      if (!items.length) {
        if (signature !== '') {
          signature = '';
          generation += 1;
          wall.style.visibility = 'visible';
          wall.innerHTML = '<div class="status">화면을 기다리는 중...</div>';
        }
        return;
      }
      if (next === signature) return;
      signature = next;
      const current = ++generation;
      // 9대는 3×3, 8대는 4×2, 1대는 전체 화면. 16:9를 유지한 채 모니터 안에 맞춘다.
      const count = items.length;
      const columns = count === 1 ? 1 : count === 9 ? 3 : count <= 8 ? 4 : 5;
      const rows = Math.ceil(count / columns);
      const cellWidth = Math.floor(Math.min(
        window.innerWidth / columns,
        (window.innerHeight / rows) * 16 / 9
      ));
      const cellHeight = Math.floor(cellWidth * 9 / 16);
      wall.style.gridTemplateColumns = 'repeat(' + columns + ', ' + cellWidth + 'px)';
      wall.style.gridAutoRows = cellHeight + 'px';
      wall.style.visibility = 'hidden';
      wall.innerHTML = items.map((item) =>
        '<div class="cell"><iframe src="http://' + location.hostname + ':' + item.port + (items.length === 1 ? '' : '/?wall=1') + '" title="' + item.id + '" loading="eager"></iframe></div>'
      ).join('');
      // 앱이 한꺼번에 뜨도록 모든 iframe의 load를 기다린 뒤 wall을 보여 준다.
      const frames = Array.from(wall.querySelectorAll('iframe'));
      let loaded = 0;
      let revealed = false;
      const reveal = () => {
        if (revealed || current !== generation) return;
        revealed = true;
        wall.style.visibility = 'visible';
      };
      frames.forEach((frame) => frame.addEventListener('load', () => {
        loaded += 1;
        if (loaded >= frames.length) window.setTimeout(reveal, 120);
      }, { once: true }));
      window.setTimeout(reveal, 5000);
    } catch (error) {
      // dispatcher가 아직 준비되지 않았으면 다음 주기에 다시 시도한다.
    }
  }
  refresh();
  window.setInterval(refresh, 3000);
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
  unleash,
  featureReconcileMs,
  featureSettleMs,
} = {}) {
  const evaluator = unleash ?? createUnleashEvaluator();
  const ownsEvaluator = !unleash;
  const reconcileIntervalMs = positiveInteger(featureReconcileMs, DEFAULT_FEATURE_RECONCILE_MS);
  const settleWindowMs = positiveInteger(featureSettleMs, DEFAULT_FEATURE_SETTLE_MS);
  const runtime = {
    lastAbAssignment: null,
    featureStates: new Map(
      Object.values(FEATURE_CONFIG).map((feature) => [feature.featureId, {
        ...feature,
        hint: null,
        pending: null,
        lastSdk: null,
        sdkWasAvailable: false,
        desired: true,
        source: "default",
        reason: null,
        applied: false,
        appliedAt: null,
        lastLoggedValue: null,
      }]),
    ),
    featureReconcileTimer: null,
    featureReconcilePromise: null,
    featureRerun: false,
    featureClosed: false,
    unsubscribeChanged: null,
  };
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
          server.listen(port, topology.dispatcher.host);
        })),
      );
    } catch (error) {
      await close();
      throw error;
    }
    for (const { entry, port } of servers) {
      console.log(`[DISPATCH] entry=${entry} listening=http://${topology.dispatcher.host}:${port}`);
    }
    console.log(
      `[DISPATCH] topology primary=${topology.primary.id}@${topology.primary.port} slots=${topology.slots.join("")} abScreens=${topology.instances.length} allScreens=${topology.all.length}`,
    );
    startFeatureReconcile();
  }

  async function close() {
    runtime.featureClosed = true;
    clearInterval(runtime.featureReconcileTimer);
    runtime.featureReconcileTimer = null;
    runtime.unsubscribeChanged?.();
    runtime.unsubscribeChanged = null;
    if (ownsEvaluator) evaluator.close();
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

  const resolveFeatureState = (state, evaluated) => {
    const now = Date.now();
    if (evaluated.available) {
      state.sdkWasAvailable = true;
      state.lastSdk = evaluated.enabled;
      if (state.pending) {
        const hintStillSettling = now - state.pending.at < settleWindowMs;
        if (evaluated.enabled !== state.pending.value && hintStillSettling) {
          return { enabled: state.pending.value, source: "push", reason: null };
        }
        state.pending = null;
      }
      return { enabled: evaluated.enabled, source: "sdk", reason: null };
    }

    if (state.pending && now - state.pending.at < settleWindowMs) {
      return { enabled: state.pending.value, source: "push", reason: null };
    }
    state.pending = null;
    if (state.sdkWasAvailable && state.lastSdk !== null) {
      return { enabled: state.lastSdk, source: "sdk", reason: "sdk-stale" };
    }
    if (state.hint) {
      return { enabled: state.hint.value, source: "push", reason: null };
    }
    return { enabled: true, source: "default", reason: evaluated.reason ?? null };
  };

  const reconcilePass = async () => {
    const probe = await probeInstance(topology.primary);
    const p1Features = probe.health?.features && typeof probe.health.features === "object"
      ? probe.health.features
      : null;

    for (const state of runtime.featureStates.values()) {
      let evaluated = { available: false, enabled: true, reason: "evaluator-unsupported" };
      if (typeof evaluator.evaluateFeature === "function") {
        try {
          evaluated = await evaluator.evaluateFeature(state.flagKey, { targetingKey: "ivi-p1" });
        } catch {
          evaluated = { available: false, enabled: true, reason: "evaluation-error" };
        }
      }

      const resolved = resolveFeatureState(state, evaluated);
      const previousLogged = state.lastLoggedValue;
      state.desired = resolved.enabled;
      state.source = resolved.source;
      state.reason = resolved.reason ?? null;

      if (probe.reachable) {
        const current = p1Features && typeof p1Features[state.featureId] === "boolean"
          ? p1Features[state.featureId]
          : true;
        if (current !== resolved.enabled) {
          const result = await forwardToInstance(topology.primary, "feature", {
            featureId: state.featureId,
            enabled: resolved.enabled,
          });
          state.applied = result.ok;
          if (result.ok) state.appliedAt = new Date().toISOString();
        } else {
          state.applied = true;
          state.appliedAt ??= new Date().toISOString();
        }
      }

      if (previousLogged !== resolved.enabled) {
        console.log(
          `[DISPATCH] feature ${state.featureId} ${resolved.enabled ? "on" : "off"} source=${resolved.source}${resolved.reason ? ` reason=${resolved.reason}` : ""}`,
        );
        state.lastLoggedValue = resolved.enabled;
      }
    }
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
    if (typeof evaluator.onChange === "function") {
      runtime.unsubscribeChanged = evaluator.onChange(() => {
        void reconcileFeatures();
      });
    }
    void reconcileFeatures();
    runtime.featureReconcileTimer = setInterval(() => {
      void reconcileFeatures();
    }, reconcileIntervalMs);
    runtime.featureReconcileTimer.unref?.();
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
