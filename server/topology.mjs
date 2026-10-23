import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// 화면 배치의 단일 기준.
// - primary: 시나리오 1의 기능제어 화면(3D). slots와 별도로 둘 수 있다.
// - slots: A/B 테스트 화면. 순서가 s01..s08과 포트(basePort + index)를 정한다.
// - A/B 화면은 모두 2D로 시작하고, start 이벤트를 받을 때 슬롯의 variant에 따라
//   2D(A) 또는 3D(B)로 전환한다.
export const DEFAULT_TOPOLOGY_PATH = fileURLToPath(
  new URL("../config/topology.json", import.meta.url),
);
export const VIEW_BY_VARIANT = Object.freeze({ a: "2d", b: "3d" });
export const VARIANTS = Object.freeze(Object.keys(VIEW_BY_VARIANT));

const fail = (message) => {
  throw new Error(`[TOPOLOGY] ${message}`);
};

const toPort = (value, label) => {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail(`${label} must be an integer between 1 and 65535`);
  }
  return port;
};

const toText = (value, label) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) fail(`${label} is required`);
  return text;
};

export function loadTopology(file = process.env.IVI_TOPOLOGY || DEFAULT_TOPOLOGY_PATH) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    fail(`Cannot read ${file}: ${error.message}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    fail("Topology must be a JSON object");
  }

  if (!Array.isArray(raw.slots) || raw.slots.length === 0) {
    fail("slots must be a non-empty array of \"a\" and \"b\"");
  }
  raw.slots.forEach((slot, index) => {
    if (!VARIANTS.includes(slot)) {
      fail(`slots[${index}] must be one of ${VARIANTS.join(", ")} (received "${slot}")`);
    }
  });

  const basePort = toPort(raw.basePort ?? 4201, "basePort");
  const screenHost = toText(raw.screen?.host ?? "127.0.0.1", "screen.host");
  const screenBindHost = toText(raw.screen?.bindHost ?? "0.0.0.0", "screen.bindHost");
  const dispatcherHost = toText(raw.dispatcher?.host ?? "0.0.0.0", "dispatcher.host");
  const aEntryPort = toPort(raw.dispatcher?.aEntryPort ?? 4174, "dispatcher.aEntryPort");
  const bEntryPort = toPort(raw.dispatcher?.bEntryPort ?? 4175, "dispatcher.bEntryPort");
  const controlPort = toPort(raw.dispatcher?.controlPort ?? 4176, "dispatcher.controlPort");

  const dispatcherPorts = [aEntryPort, bEntryPort, controlPort];
  if (new Set(dispatcherPorts).size !== dispatcherPorts.length) {
    fail("dispatcher.aEntryPort, bEntryPort and controlPort must be distinct");
  }

  // A/B 테스트 화면. 초기 view는 항상 2d이고, start에서 activatedView로 바뀐다.
  const instances = raw.slots.map((variant, index) => ({
    id: `s${String(index + 1).padStart(2, "0")}`,
    role: "ab",
    index,
    variant,
    view: VIEW_BY_VARIANT[variant],
    activatedView: VIEW_BY_VARIANT[variant],
    initialView: "2d",
    port: basePort + index,
    host: screenHost,
    url: `http://${screenHost}:${basePort + index}`,
  }));

  let primary;
  let primaryIsSeparate = false;

  if (raw.primary && typeof raw.primary === "object" && !Array.isArray(raw.primary)) {
    // 기능제어 화면을 A/B 슬롯과 분리한다.
    primaryIsSeparate = true;
    const id = toText(raw.primary.id ?? "p1", "primary.id").toLowerCase();
    const port = toPort(raw.primary.port ?? 4200, "primary.port");
    const variant = raw.primary.variant ?? "b";
    const view = raw.primary.view ?? VIEW_BY_VARIANT[variant];
    if (variant !== "b" || view !== "3d") {
      fail("primary must be variant \"b\" with view \"3d\"");
    }
    if (instances.some((instance) => instance.id === id)) {
      fail(`primary id "${id}" collides with a slot id`);
    }
    primary = {
      id,
      role: "primary",
      index: -1,
      variant,
      view,
      activatedView: view,
      initialView: view,
      port,
      host: screenHost,
      url: `http://${screenHost}:${port}`,
    };
  } else {
    // 기존 방식: primary가 slots 안에 있는 경우.
    const requestedPrimary = typeof raw.primary === "string" ? raw.primary.trim() : "";
    primary = requestedPrimary
      ? instances.find((instance) => instance.id === requestedPrimary)
      : instances.find((instance) => instance.variant === "b");
    if (!primary) {
      fail(requestedPrimary
        ? `primary "${requestedPrimary}" is not one of ${instances.map((instance) => instance.id).join(", ")}`
        : "slots must include at least one \"b\" screen, or define a separate primary");
    }
    if (primary.variant !== "b") {
      fail(`primary "${primary.id}" must be a "b" screen (3D)`);
    }
  }

  const all = primaryIsSeparate ? [primary, ...instances] : instances;
  const ports = [...all.map((instance) => instance.port), ...dispatcherPorts];
  if (ports.some((port) => port > 65535)) {
    fail("screen ports exceed 65535; lower basePort or the number of slots");
  }
  if (new Set(ports).size !== ports.length) {
    fail("primary, screen and dispatcher ports must be distinct");
  }

  return Object.freeze({
    file,
    slots: Object.freeze([...raw.slots]),
    basePort,
    screen: Object.freeze({ host: screenHost, bindHost: screenBindHost }),
    dispatcher: Object.freeze({ host: dispatcherHost, aEntryPort, bEntryPort, controlPort }),
    instances: Object.freeze(instances),
    primary,
    all: Object.freeze(all),
    primaryIsSeparate,
    variants: Object.freeze([...new Set(raw.slots)]),
  });
}

export function findInstance(topology, id) {
  return topology.all.find((instance) => instance.id === id) ?? null;
}

export function instancesByVariant(topology, variant) {
  return topology.instances.filter((instance) => instance.variant === variant);
}
