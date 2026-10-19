import { useEffect, useState } from "react";
import App from "./App";

type ScreenLayout = "single" | "ab";

// Small heading above each half (tone of the RC-car policy dashboard: mono
// variant chip + plain title on the dark background).
function AbTitle({ variant, title }: { variant: string; title: string }) {
  return (
    <div className="ab-title">
      <span className="ab-title__chip">VARIANT {variant}</span>
      <strong className="ab-title__text">{title}</strong>
    </div>
  );
}

// Whole-screen layout chosen by the server: the standard single IVI screen, or
// the A/B comparison where the entire IVI screen is shown twice side by side
// (A: 2D navigation map, B: 3D driving view), both running the same scenario.
export default function Root() {
  const [layout, setLayout] = useState<ScreenLayout>("single");

  useEffect(() => {
    const events = new EventSource("/events");
    const updateLayout = (event: MessageEvent<string>) => {
      if (event.data === "single" || event.data === "ab") setLayout(event.data);
    };
    events.addEventListener("layout", updateLayout as EventListener);
    return () => {
      events.removeEventListener("layout", updateLayout as EventListener);
      events.close();
    };
  }, []);

  if (layout === "ab") {
    return (
      <div className="ab-split">
        <div className="ab-pane">
          <AbTitle variant="A" title="2D 내비게이션" />
          <App view="2d" primary={false} />
        </div>
        <div className="ab-pane">
          <AbTitle variant="B" title="3D 내비게이션" />
          <App view="3d" />
        </div>
      </div>
    );
  }
  return <App />;
}
