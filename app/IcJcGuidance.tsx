import { useEffect, useState } from "react";
import scenarioTiming from "../config/scenario-timing.json";

// IC/JC guidance: the stage (approach -> entry -> complete) and the distance
// shown on the top-left banner (RouteBanner), plus the pass-complete toast.
// The banner itself is drawn by RouteBanner so it never changes size or font
// when the IC/JC guidance starts or ends.

export type IcJcPreview = {
  name: string;
  distanceText: string;
  startDistanceMeters: number;
  maneuver: string;
};

export type IcJcStage = "approach" | "entry" | "complete";

// Stage and distance while the IC/JC guidance is shown. `remainingMeters` is
// the live distance to the split (3D drive); without it the distance counts
// down from `guidance.startDistanceMeters` over the display time.
export function useIcJcStage(active: boolean, guidance: IcJcPreview, remainingMeters?: number) {
  const [remainingDistanceMeters, setRemainingDistanceMeters] = useState(guidance.startDistanceMeters);
  const [stage, setStage] = useState<IcJcStage>("approach");

  useEffect(() => {
    if (!active) return;
    const startedAt = performance.now();
    let animationFrame = 0;

    const update = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / scenarioTiming.icjcDisplayMs);
      const rawDistance = guidance.startDistanceMeters * (1 - progress / 0.85);
      setRemainingDistanceMeters(progress >= 0.85 ? 0 : Math.max(10, Math.ceil(rawDistance / 10) * 10));
      setStage(progress >= 0.85 ? "complete" : progress >= 0.55 ? "entry" : "approach");
      if (progress < 1) animationFrame = window.requestAnimationFrame(update);
    };

    setRemainingDistanceMeters(guidance.startDistanceMeters);
    setStage("approach");
    animationFrame = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [active, guidance.startDistanceMeters]);

  const shownMeters =
    remainingMeters === undefined ? remainingDistanceMeters : Math.max(10, Math.ceil(remainingMeters / 10) * 10);
  return { stage, distanceText: `${shownMeters} m` };
}

// Pass-complete toast (solid card, green check, one line of text).
export function IcJcDoneToast() {
  return (
    <div className="icjc-guidance" role="status" aria-live="polite" aria-label="판교 IC를 성공적으로 통과했습니다.">
      <svg className="icjc-guidance__values" viewBox="0 0 1920 1080" aria-hidden="true">
        <g className="icjc-guidance__done">
          <rect className="icjc-guidance__done-card" x="125" y="639" width="641" height="93" rx="18" />
          <circle className="icjc-guidance__done-badge" cx="175" cy="685.5" r="22" />
          <path className="icjc-guidance__done-check" d="M164.5 686 172 693.5 186 678.5" />
          <text className="icjc-guidance__toast" x="215" y="695">판교 IC를 성공적으로 통과했습니다.</text>
        </g>
      </svg>
    </div>
  );
}
