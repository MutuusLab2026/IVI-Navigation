import { useEffect, useState, type CSSProperties } from "react";
import drive3d from "../config/drive-3d.json";
import { WarningIcon } from "./HunIcons";
import scenarioTiming from "../config/scenario-timing.json";

// Gap (m) in the danger part of the card, cycling every DISTANCE_STEP_MS.
export const distanceSequence = [10, 9, 8, 9, 10, 11, 12, 11];
export const DISTANCE_STEP_MS = 1300;

// Gap to the lead car while the card is shown, by seconds since it appeared.
// The card opens in the caution band and walks through all three stages:
// caution (closing in) -> danger -> caution (dropping back) -> normal, then the
// card closes. The 3D view moves the lead car along the same curve, so the
// card number, the highlighted step and the lane colour agree.
export const ALERT_OPEN_GAP = 19.5; // caution, just under the normal band
const CLOSE_IN_SECONDS = 3; // caution until the danger band (11 s in the drive)
const DANGER_UNTIL_SECONDS = 9; // danger band 3 s .. 9 s
const DROP_BACK_SECONDS = 1.5; // caution again while the gap opens up
const NORMAL_GAP = 21;
export function alertGapMeters(sinceSeconds: number) {
  const s = Math.max(0, sinceSeconds);
  const ease = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * ease(t);
  if (s < CLOSE_IN_SECONDS) return lerp(ALERT_OPEN_GAP, 13.2, s / CLOSE_IN_SECONDS);
  if (s < CLOSE_IN_SECONDS + 0.5) return lerp(13.2, distanceSequence[0], (s - CLOSE_IN_SECONDS) / 0.5);
  if (s < DANGER_UNTIL_SECONDS) {
    const step = Math.floor((s - CLOSE_IN_SECONDS - 0.5) * 1000 / DISTANCE_STEP_MS);
    return distanceSequence[step % distanceSequence.length];
  }
  const last = distanceSequence[
    Math.floor((DANGER_UNTIL_SECONDS - CLOSE_IN_SECONDS - 0.5) * 1000 / DISTANCE_STEP_MS) % distanceSequence.length
  ];
  if (s < DANGER_UNTIL_SECONDS + DROP_BACK_SECONDS) return lerp(last, 19.6, (s - DANGER_UNTIL_SECONDS) / DROP_BACK_SECONDS);
  return lerp(19.6, NORMAL_GAP, (s - DANGER_UNTIL_SECONDS - DROP_BACK_SECONDS) / 0.6);
}

type FollowingDistanceDangerProps = {
  warning: {
    statusText: string;
    distanceText: string;
  };
  exiting?: boolean;
};

type Stage = "normal" | "caution" | "danger";

const { dangerBelowMeters, cautionBelowMeters } = drive3d.distanceStages;

// Same thresholds as the 3D view, so the card and the lead-car label agree.
function stageFor(gapMeters: number): Stage {
  if (gapMeters < dangerBelowMeters) return "danger";
  if (gapMeters < cautionBelowMeters) return "caution";
  return "normal";
}

const STEPS: Array<{ id: Stage; label: string; range: string }> = [
  { id: "normal", label: "정상", range: `${cautionBelowMeters}m 이상` },
  { id: "caution", label: "주의", range: `${dangerBelowMeters}~${cautionBelowMeters}m` },
  { id: "danger", label: "위험", range: `${dangerBelowMeters}m 미만` },
];

const COPY: Record<Stage, { title: string; body: string }> = {
  normal: { title: "안전 거리 유지 중", body: "앞차와 적정 거리를 지키고 있어요." },
  caution: { title: "앞차와 가까워지고 있어요", body: "속도를 줄여 거리를 넓혀 주세요." },
  danger: { title: "안전 거리 확보 필요", body: "안전 거리를 확보하세요." },
};

export default function FollowingDistanceDanger({
  warning,
  exiting = false,
}: FollowingDistanceDangerProps) {
  // Seconds since the card appeared (the card mounts when the alert starts).
  const [openedAt] = useState(() => performance.now());
  const [sinceSeconds, setSinceSeconds] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSinceSeconds((performance.now() - openedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [openedAt]);

  const exactGap = alertGapMeters(sinceSeconds);
  const stage = stageFor(exactGap);
  // Rounded down so the number never contradicts the stage (12.7 m is danger).
  const gap = Math.floor(exactGap);
  const copy = COPY[stage];

  return (
    <div
      className="following-distance-danger hun-layer"
      role="status"
      aria-live="assertive"
      aria-label={`${warning.statusText}. ${copy.body}`}
    >
      <div
        className={`hun-card hun-card--dock-right${exiting ? " hun-card--exit" : ""}`}
        data-tone={stage === "normal" ? "info" : stage}
        data-pulse={stage === "danger"}
        style={
          {
            "--display-ms": `${scenarioTiming.followingDistanceDisplayMs}ms`,
          } as CSSProperties
        }
      >
        <div className="hun-card__head">
          <div className="hun-card__badge">
            <WarningIcon />
          </div>
          <div className="hun-card__copy">
            <span className="hun-card__tag">전방 안전거리 3단계</span>
            <strong className="hun-card__title">{copy.title}</strong>
            <span className="hun-card__text">{copy.body}</span>
          </div>
          <div className="hun-card__value">
            <span className="hun-card__value-text">{gap}m</span>
            <span className="hun-card__value-label">앞차와 거리</span>
          </div>
        </div>

        <ol className="hun-steps">
          {STEPS.map((step) => (
            <li
              key={step.id}
              data-step={step.id}
              className={`hun-step${step.id === stage ? " hun-step--active" : ""}`}
            >
              <span>{step.label}</span>
              <small>{step.range}</small>
            </li>
          ))}
        </ol>

        <div className="hun-card__timer" aria-hidden="true">
          <i />
        </div>
      </div>
    </div>
  );
}
