import { useEffect, useState } from "react";
import App from "./App";

type RuntimeConfig = {
  variant: "a" | "b";
  view: "2d" | "3d";
  port: number;
  event: "a" | "b";
};

type RuntimeState =
  | { status: "loading" }
  | { status: "ready"; config: RuntimeConfig }
  | { status: "error"; message: string };

function isRuntimeConfig(value: unknown): value is RuntimeConfig {
  if (!value || typeof value !== "object") return false;
  const config = value as Partial<RuntimeConfig>;
  return (
    (config.variant === "a" || config.variant === "b") &&
    config.event === config.variant &&
    config.view === (config.variant === "a" ? "2d" : "3d") &&
    typeof config.port === "number"
  );
}

// Each server owns one full-screen variant: port 4174 renders Variant A (2D)
// and port 4175 renders Variant B (3D). The server exposes that choice so the
// same production build can serve both.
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

  return <App view={runtime.config.view} />;
}
