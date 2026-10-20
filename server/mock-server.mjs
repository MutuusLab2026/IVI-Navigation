import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { subscribeRcEvents } from "./rc-event-stream.mjs";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = join(rootDir, "dist");
const scenarioTiming = JSON.parse(
  readFileSync(join(rootDir, "config", "scenario-timing.json"), "utf8"),
);
const isDev = process.argv.includes("--dev");
const requestedVariant = (process.env.IVI_VARIANT ?? "a").trim().toLowerCase();
if (requestedVariant !== "a" && requestedVariant !== "b") {
  console.error(`[IVI MOCK][ERROR] IVI_VARIANT must be "a" or "b" (received "${process.env.IVI_VARIANT}").`);
  process.exit(1);
}
const variant = requestedVariant;
const view = variant === "a" ? "2d" : "3d";
// Variant A and B normally run as two processes on the same PC. Each process
// owns one variant event (`a` or `b`) and one port.
const defaultPort = variant === "a" ? 4174 : 4175;
// Like the RC car server: reachable from other devices on the same network, so
// the Operation Web (browser on any PC) can send the variant trigger.
const host = process.env.IVI_MOCK_HOST ?? "0.0.0.0";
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
const reportReadyStates = new Set(["destination-overview", "safe-default"]);
const triggerRules = new Map([
  ["offer", { from: "default", to: "offer" }],
  ["offer-manual", { from: "default", to: "offer" }],
  ["driving", { from: null, to: "driving" }],
  // Variant A/B start events sent by the Operation Web when an A/B policy is
  // activated: the A server accepts `a` (2D) and the B server accepts `b` (3D).
  ["a", { from: new Set(["default", "safe-default", "destination-overview"]), to: "driving" }],
  ["b", { from: new Set(["default", "safe-default", "destination-overview"]), to: "driving" }],
  ["distance-alert", { from: drivingStates, to: "following-distance-alert" }],
  ["icjc", { from: drivingStates, to: "icjc-approach" }],
  ["notification", { from: drivingStates, to: "feature-problem-notification" }],
  ["destination", { from: drivingStates, to: "destination-overview" }],
  // Also from the feature-problem notice: the car has stopped there (3D view).
  ["kill", { from: new Set(["destination-overview", "feature-problem-notification"]), to: "safe-default" }],
  ["report", { from: reportReadyStates, to: "driving-report" }],
  ["reset", { from: null, to: "default" }],
]);
const clients = new Set();
let currentState = "default";
let transientExitTimer;
let transientDismissTimer;
let activationAppliedTimer;
let drivingSequenceTimers = [];
let playbackStopHandled = false;
let scenarioPhase = "idle";
let safeDefaultReceived = false;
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
]);
const touchActions = new Map([
  ["/mock/action/trial-accept", { from: "offer", to: "activation-applying" }],
  ["/mock/action/trial-dismiss", { from: "offer", to: "default" }],
  ["/mock/action/activation-confirm", { from: "activation-confirmed", to: "active" }],
  ["/mock/action/open-navigation", { from: "active", to: "map-overview" }],
  ["/mock/action/icjc-progress", { from: "driving", to: "icjc-approach" }],
  ["/mock/action/report-dismiss", { from: "driving-report", to: "default" }],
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
      broadcast(rule.returnTo ?? "driving", "transient-timeout");
    }
  }, rule.dismissAfterMs);
}

function broadcast(state, cause = "scenario") {
  clearTransientTimers();
  currentState = state;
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
    url.pathname === "/runtime-config"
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
      state: currentState,
      mode: "direct-trigger",
      scenarioPhase,
      playbackStopped: playbackStopHandled,
      safeDefaultReceived,
      rcLink: rcLink?.status,
      variant,
      view,
      port,
      acceptedEvent: variant,
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/runtime-config") {
    sendJson(response, 200, {
      variant,
      view,
      port,
      event: variant,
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
    response.write(`event: scenario\ndata: ${currentState}\n\n`);
    request.on("close", () => clients.delete(response));
    return;
  }

  if (request.method === "POST" && url.pathname === "/mock/trigger") {
    try {
      const payload = await readJson(request);
      if (payload.event === "ab") {
        sendJson(response, 400, {
          error:
            'The "ab" event was replaced by separate server events. Send "a" to the A server (2D) and "b" to the B server (3D).',
          allowed: [...triggerRules.keys()],
        });
        return;
      }
      if ((payload.event === "a" || payload.event === "b") && payload.event !== variant) {
        console.error(
          `[IVI MOCK] rejected variant event=${payload.event} variant=${variant} from=${request.socket.remoteAddress ?? "unknown"}`,
        );
        sendJson(response, 409, {
          error: `This is the Variant ${variant.toUpperCase()} server; it accepts only the "${variant}" variant event.`,
          variant,
          acceptedEvent: variant,
          receivedEvent: payload.event,
        });
        return;
      }
      const rule = triggerRules.get(payload.event);
      if (!rule) {
        sendJson(response, 400, {
          error: "Unsupported demo trigger",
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
        console.error(`[IVI MOCK] rejected trigger event=${payload.event} from=${caller} state=${currentState}`);
        sendJson(response, 409, {
          error: "Demo trigger is not valid in the current screen",
          state: currentState,
          requiredState:
            rule.from instanceof Set ? [...rule.from] : rule.from,
        });
        return;
      }
      if (["reset", "driving", "a", "b"].includes(payload.event)) {
        playbackStopHandled = false;
        safeDefaultReceived = false;
      }
      if (payload.event === "reset") clearActivationAppliedTimer();
      if (payload.event === "kill") safeDefaultReceived = true;
      if (payload.event === "destination") playbackStopHandled = true;
      if (["reset", "destination", "kill", "report"].includes(payload.event)) {
        clearDrivingSequenceTimers();
      }
      scenarioPhase =
        payload.event === "reset"
          ? "idle"
          : payload.event === "offer" || payload.event === "offer-manual"
            ? "offer"
          : payload.event === "destination"
            ? "destination-ready"
            : (payload.event === "a" || payload.event === "b")
              ? "driving"
              : payload.event;
      broadcast(rule.to, `operator-${payload.event}`);
      if (payload.event === "driving" || payload.event === "a" || payload.event === "b") {
        scheduleDrivingSequence();
      }
      console.log(`[IVI MOCK] applied trigger event=${payload.event} from=${caller} state=${currentState}`);
      sendJson(response, 200, { status: "ok", state: currentState });
    } catch {
      sendJson(response, 400, { error: "Invalid JSON payload" });
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/mock/action/playback-stopped") {
    if (!drivingStates.has(currentState)) {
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

  if (request.method === "POST" && touchActions.has(url.pathname)) {
    const action = touchActions.get(url.pathname);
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
    broadcast(action.to, `touch-${url.pathname.split("/").at(-1)}`);
    if (url.pathname === "/mock/action/trial-accept") scheduleActivationApplied();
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
    console.error(`[IVI MOCK][ERROR] Variant ${variant.toUpperCase()} http://${host}:${port} is already in use.`);
    console.error("[IVI MOCK][ERROR] Stop the existing listener or set IVI_MOCK_PORT to another port.");
    await vite?.close();
    process.exit(1);
    return;
  }
  throw error;
});

server.listen(port, host, () => {
  console.log(`[IVI MOCK] ${isDev ? "development" : "production"} server`);
  console.log(`[IVI MOCK] variant=${variant.toUpperCase()} view=${view} event=${variant}`);
  console.log(`[IVI MOCK] http://${host}:${port}`);
  if (host === "0.0.0.0") {
    // Addresses other devices (Operation Web) can use for POST /mock/trigger.
    const lan = Object.values(networkInterfaces()).flat()
      .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
      .map((entry) => `http://${entry.address}:${port}/mock/trigger`);
    console.log(`[IVI MOCK] screen: http://127.0.0.1:${port}`);
    for (const address of lan) {
      console.log(`[IVI MOCK] trigger from network: POST ${address} {"event":"${variant}"}`);
    }
  }
  console.log("[IVI MOCK] mode=direct-trigger");
  rcLink = subscribeRcEvents({
    url: process.env.IVI_RC_EVENTS_URL ?? "http://192.168.219.100:8080/ivi/events",
    onEvent: ({ event, requestId }) => {
      if ((event === "a" || event === "b") && event !== variant) {
        console.error(`[RC LINK] ignored variant event=${event} variant=${variant} request=${requestId}`);
        return;
      }
      const rule = triggerRules.get(event);
      if (!rule) {
        console.error(`[RC LINK] unsupported event=${event} request=${requestId}`);
        return;
      }
      const valid = rule.from instanceof Set ? rule.from.has(currentState) : currentState === rule.from;
      if (!valid) {
        console.error(`[RC LINK] rejected event=${event} request=${requestId} state=${currentState}`);
        return;
      }
      scenarioPhase = event;
      broadcast(rule.to, `rc-complete-${event}`);
      console.log(`[RC LINK] applied event=${event} request=${requestId} state=${currentState}`);
    },
  });
});
