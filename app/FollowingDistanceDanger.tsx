import { useEffect, useState, type CSSProperties, type Ref } from "react";
import drive3d from "../config/drive-3d.json";
import { CheckSolidIcon, ShieldCheckIcon, WarningIcon, WarningSolidIcon } from "./HunIcons";
import scenarioTiming from "../config/scenario-timing.json";

// Gap to the lead car while the card is shown, by seconds since it appeared.
// The card opens in the caution band and walks through all three stages:
// caution (closing in) -> danger -> caution (dropping back) -> normal, then the
// card closes. The 3D view moves the lead car along the same curve, so the
// card number, the highlighted step and the lane colour agree.
// Each piece is a cosine ease (zero speed at both ends), so the curve never
// asks the lead car for more than about 3.2 m/s or 1.8 m/s^2 (its limits in
// drive-3d.json leadCar are 4.5 m/s and 2.4 m/s^2) and the car can follow it
// without lag; see leadCarTargetRel in drive3dModel.ts.
//   0    .. 5.4 s  19.5 -> 9 m   closing in (caution, danger from about 3.1 s)
//   5.4  .. 6.9 s  9 -> 8.4 m    creeping closer (danger)
//   6.9  .. 13.4 s 8.4 -> 21.5 m dropping back (caution from 9.5 s, normal from 12 s)
//   13.4 s ..      21.5 m        normal until the card closes (14 s display)
export const ALERT_OPEN_GAP = 19.5; // caution, just under the normal band
const ALERT_CURVE: Array<[seconds: number, gapMeters: number]> = [
  [0, ALERT_OPEN_GAP],
  [5.4, 9],
  [6.9, 8.4],
  [13.4, 21.5],
];
export function alertGapMeters(sinceSeconds: number) {
  const s = Math.max(0, sinceSeconds);
  for (let i = 1; i < ALERT_CURVE.length; i++) {
    const [t0, g0] = ALERT_CURVE[i - 1];
    const [t1, g1] = ALERT_CURVE[i];
    if (s < t1) return g0 + (g1 - g0) * (1 - Math.cos(Math.PI * (s - t0) / (t1 - t0))) / 2;
  }
  return ALERT_CURVE[ALERT_CURVE.length - 1][1];
}

// Rate of change of the curve (m/s), for the lead car's feed-forward.
export function alertGapRate(sinceSeconds: number) {
  const h = 0.01;
  const s = Math.max(h, sinceSeconds);
  return (alertGapMeters(s + h) - alertGapMeters(s - h)) / (2 * h);
}

type FollowingDistanceDangerProps = {
  warning: {
    statusText: string;
    distanceText: string;
  };
  exiting?: boolean;
  // "b": the B (Beginner Care, 3D A/B slot) card. "a-std": the A screen card
  // (2D A/B slot), a plain route-banner style card. "a" (default) is the
  // original card, used by p1.
  variant?: "a" | "a-std" | "b";
  // Current stage, for the B screen effects (null when the card unmounts).
  onStageChange?: (stage: Stage | null) => void;
  // B: the card (icon ring phase) and the danger glow behind it, written by
  // the 3D frame loop.
  cardRef?: Ref<HTMLDivElement>;
  glowRef?: Ref<HTMLDivElement>;
};

export type Stage = "normal" | "caution" | "danger";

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

// B card copy: same bodies, the caution title is a short noun phrase like the
// other two stages.
const COPY_B: Record<Stage, { title: string; body: string }> = {
  ...COPY,
  caution: { title: "안전 거리 주의", body: COPY.caution.body },
};

// A screen card copy: stage word and a short action, one line.
const COPY_A_STD: Record<Stage, { word: string; action: string }> = {
  normal: { word: "정상", action: "안전 거리 유지 중" },
  caution: { word: "주의", action: "속도를 줄여 거리를 넓혀 주세요" },
  danger: { word: "위험", action: "안전 거리를 확보하세요" },
};

export default function FollowingDistanceDanger({
  warning,
  exiting = false,
  variant = "a",
  onStageChange,
  cardRef,
  glowRef,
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
  const copy = variant === "b" ? COPY_B[stage] : COPY[stage];

  // Exiting counts as no stage, so the B effects leave with the card.
  useEffect(() => {
    onStageChange?.(exiting ? null : stage);
  }, [stage, exiting, onStageChange]);
  useEffect(() => () => onStageChange?.(null), [onStageChange]);

  if (variant === "a-std") {
    // A card: same grammar as the top-left route banner (flat #1F2123 panel,
    // 18 radius, 42/28/24 type) and one stage colour on the icon. No glow,
    // pulse, chips or screen effects; enter/exit is an opacity fade.
    const a = COPY_A_STD[stage];
    return (
      <div
        className="following-distance-danger hun-layer"
        role="status"
        aria-live="assertive"
        aria-label={`${warning.statusText}. ${a.word}, ${a.action}`}
      >
        <div
          className={`fd-std-card${exiting ? " fd-std-card--exit" : ""}`}
          data-stage={stage}
        >
          <div className="fd-std-card__icon">
            {stage === "normal" ? <CheckSolidIcon /> : <WarningSolidIcon />}
          </div>
          <div className="fd-std-card__copy">
            <strong className="fd-std-card__value">{gap} m</strong>
            <span className="fd-std-card__title">
              {a.word} · {a.action}
            </span>
            <span className="fd-std-card__sub">앞차와 거리 · Beginner Care Pass</span>
          </div>
        </div>
      </div>
    );
  }

  if (variant === "b") {
    // B card: the original card with the Beginner Care Pass badge in place of
    // the tag, bigger type, no chip ranges and no value label. A dock wrapper
    // carries the position and enter/exit, so the danger glow behind the card
    // moves with it; the glow breathes from the 3D frame loop (opacity only).
    return (
      <div
        className="following-distance-danger hun-layer"
        role="status"
        aria-live="assertive"
        aria-label={`${warning.statusText}. ${copy.body}`}
      >
        <div ref={cardRef} className={`fd-card-dock${exiting ? " fd-card-dock--exit" : ""}`}>
          <div ref={glowRef} className="fd-card-glow" aria-hidden="true" />
          <div
            className="hun-card hun-card--fd-care"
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
                <span className="fd-care">
                  <ShieldCheckIcon />
                  Beginner Care Pass
                </span>
                <strong className="hun-card__title">{copy.title}</strong>
                <span className="hun-card__text">{copy.body}</span>
              </div>
              <div className="hun-card__value">
                <span className="hun-card__value-text">{gap}m</span>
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
                </li>
              ))}
            </ol>

            <div className="hun-card__timer" aria-hidden="true">
              <i />
            </div>
          </div>
        </div>
      </div>
    );
  }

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
