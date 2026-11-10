import http from "node:http";
import https from "node:https";

// Server-to-server subscription: no inbound PC port or PC IP registration.
const RC_IVI_EVENTS = new Set(["offer", "notification", "deactivate", "feature"]);
export function subscribeRcEvents({ url, onEvent, retryMs = 2000 }) {
  const status = { url, connected: false, lastEvent: null, error: null };
  let stopped = false;
  let request;
  let retry;
  function connect() {
    if (stopped || !url) return;
    let endpoint;
    try {
      endpoint = new URL(url);
      if (!["http:", "https:"].includes(endpoint.protocol)) throw new Error("Invalid RC URL protocol");
    } catch (error) {
      status.error = error.message;
      console.error(`[RC LINK] ${error.message}`);
      return;
    }
    let finished = false;
    const reconnect = (message) => {
      if (finished) return;
      finished = true;
      status.connected = false;
      status.error = message;
      request?.destroy();
      if (!stopped) {
        console.log(`[RC LINK] disconnected: ${message}; retry in ${retryMs}ms`);
        retry = setTimeout(connect, retryMs);
      }
    };
    request = (endpoint.protocol === "https:" ? https : http).get(endpoint, (response) => {
      if (response.statusCode !== 200 || !response.headers["content-type"]?.includes("text/event-stream")) {
        response.resume();
        reconnect(`Unexpected response ${response.statusCode}`);
        return;
      }
      status.connected = true;
      status.error = null;
      console.log(`[RC LINK] connected ${url}`);
      response.setEncoding("utf8");
      let buffer = "";
      response.on("data", (chunk) => {
        buffer += chunk.replace(/\r/g, "");
        if (buffer.length > 65536) { reconnect("Event frame too large"); return; }
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (!/^event: ivi$/m.test(frame)) continue;
          try {
            const payload = JSON.parse(frame.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n"));
            // offer·notification: LED 연출이 끝난 뒤의 알림. deactivate·feature: LED 없이 즉시 중계되는 기능제어 이벤트.
            // 추가 필드(featureId, featureName, policyName, enabled)는 그대로 넘기고 형식 검증은 dispatcher가 한다.
            if (!RC_IVI_EVENTS.has(payload.event)) continue;
            status.lastEvent = payload;
            onEvent(payload);
          } catch (error) {
            console.error(`[RC LINK] event error: ${error.message}`);
          }
        }
      });
      response.on("end", () => reconnect("Stream ended"));
      response.on("error", (error) => reconnect(error.message));
    });
    request.setTimeout(30000, () => reconnect("Stream timeout"));
    request.on("error", (error) => reconnect(error.message));
  }
  connect();
  return { status, stop() { stopped = true; clearTimeout(retry); request?.destroy(); status.connected = false; } };
}
