import { useEffect, useState } from "react";
import App from "./App";
import { FeatureFlagProvider } from "./featureFlags";
import { preloadDriveMap } from "./Drive3DLayer";

type RuntimeConfig = {
  instance: string;
  variant: "a" | "b";
  view: "2d" | "3d";
  port: number;
  acceptedEvent: "start";
};

type RuntimeState =
  | { status: "loading" }
  | { status: "ready"; config: RuntimeConfig }
  | { status: "error"; message: string };

function isRuntimeConfig(value: unknown): value is RuntimeConfig {
  if (!value || typeof value !== "object") return false;
  const config = value as Partial<RuntimeConfig>;
  return (
    typeof config.instance === "string" &&
    config.instance.length > 0 &&
    (config.variant === "a" || config.variant === "b") &&
    (config.view === "2d" || config.view === "3d") &&
    config.acceptedEvent === "start" &&
    typeof config.port === "number"
  );
}

// Each screen server owns one instance (p1 or s01..s10) from config/topology.json.
// The dispatcher receives Operation Web's a/b on 4174/4175 and fans it out;
// this server only receives `start` and the scenario events for its own variant.
// A/B screens start in 2d and switch to 3d on `start` (variant b) via the view SSE.
export default function Root() {
  const [runtime, setRuntime] = useState<RuntimeState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/runtime-config", { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const value: unknown = await response.json();
        if (!isRuntimeConfig(value)) throw new Error("Invalid /runtime-config payload");
        // Start the driving map now (the app mounts after this). A B slot
        // starts on the 2D view and switches to 3D on `start`: its 3D map is
        // built once the 2D view is on screen. (`?from=` start: the layer
        // builds its own.)
        if (!new URLSearchParams(window.location.search).get("from")) {
          preloadDriveMap(value.view);
          if (value.variant === "b" && value.view === "2d") preloadDriveMap("3d", { later: true });
        }
        if (!cancelled) setRuntime({ status: "ready", config: value });
      } catch (error) {
        if (!cancelled) {
          setRuntime({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (runtime.status === "loading") {
    return <div className="runtime-screen" aria-busy="true" />;
  }

  if (runtime.status === "error") {
    return (
      <div className="runtime-screen runtime-screen--error" role="alert">
        <strong>IVI 화면 설정을 불러오지 못했습니다.</strong>
        <span>서버가 실행 중인지 확인한 뒤 이 화면을 새로고침하세요.</span>
        <code>{runtime.message}</code>
      </div>
    );
  }

  return (
    <FeatureFlagProvider>
      <App view={runtime.config.view} instance={runtime.config.instance} />
    </FeatureFlagProvider>
  );
}
