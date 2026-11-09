import type { ReactNode } from "react";
import { ShieldCheckSolidIcon, ShieldPowerSolidIcon, WarningSolidIcon } from "./HunIcons";

// Scenario 1 (p1) Kill Switch flow card (K3): one bottom-right card for the
// stop request, the 5 s Kill Switch apply (spinner) and the Safe Default done
// notice.
// The card frame stays mounted across the three stages; only its contents
// fade in again. Server states: feature-problem-notification → kill-applying
// → kill-applied (→ safe-default-driving: no card).
export type KillFlowStage = "request" | "applying" | "applied";

// All wording of the card in one place (spec §4-1, exact text). When the
// request names the Feature (`featureName`), the body names it as well.
export const KILL_FLOW_COPY: Record<
  KillFlowStage,
  // status "" → the status row shows the label only.
  { title: string; body: [string, string]; label: string; status: string }
> = {
  request: {
    title: "잠시 근처에 정차해 주세요",
    body: ["현재 Feature에 이상이 감지되어", "기본 안전 동작으로 임시 수행 중입니다."],
    label: "Kill Switch",
    status: "정차 후 적용됩니다",
  },
  applying: {
    title: "Kill Switch 적용 중",
    body: ["정차 상태를 잠시 유지해 주세요.", "Safe Default로 전환하는 중입니다."],
    label: "Kill Switch",
    status: "적용 중",
  },
  applied: {
    title: "Safe Default 전환 완료",
    body: ["Kill Switch가 적용되어", "Safe Default로 전환되었습니다."],
    label: "Safe Default",
    status: "",
  },
};

export function killFlowCopy(stage: KillFlowStage, featureName?: string | null) {
  const base = KILL_FLOW_COPY[stage];
  if (!featureName) return base;
  const body: [string, string] =
    stage === "request"
      ? [`${featureName}에 이상이 감지되어`, base.body[1]]
      : stage === "applying"
        ? [base.body[0], `${featureName}을 Safe Default로 전환 중입니다.`]
        : [`${featureName}에 Kill Switch가 적용되어`, base.body[1]];
  return { ...base, body };
}

const ROW_SURFACE = "#16181A";

const bigIcon: Record<KillFlowStage, ReactNode> = {
  request: <WarningSolidIcon />,
  applying: <ShieldPowerSolidIcon />,
  applied: <ShieldCheckSolidIcon />,
};

const rowIcon: Record<KillFlowStage, ReactNode> = {
  request: <ShieldPowerSolidIcon cut={ROW_SURFACE} small />,
  applying: <ShieldPowerSolidIcon cut={ROW_SURFACE} small />,
  applied: <ShieldCheckSolidIcon cut={ROW_SURFACE} small />,
};

type KillFlowCardProps = {
  stage: KillFlowStage;
  // Feature the Kill Switch is about (server `kill-feature` event). Missing → generic wording.
  featureName?: string | null;
  // Server `transient-exit` for kill-applied: fade the whole card out.
  exiting?: boolean;
};

export default function KillFlowCard({ stage, featureName = null, exiting = false }: KillFlowCardProps) {
  const copy = killFlowCopy(stage, featureName);
  return (
    <div className="hun-layer kill-flow-layer">
      <section
        className={`kill-flow-card${exiting ? " kill-flow-card--exit" : ""}`}
        data-stage={stage}
        role="status"
        aria-live="polite"
      >
        <div className="kill-flow-card__main" key={stage}>
          <span className="kill-flow-card__icon">{bigIcon[stage]}</span>
          <div className="kill-flow-card__copy">
            <div className="kill-flow-card__title">{copy.title}</div>
            <div className="kill-flow-card__body">
              <div className="kill-flow-card__line">{copy.body[0]}</div>
              <div className="kill-flow-card__line">{copy.body[1]}</div>
            </div>
          </div>
          {stage === "applying" && (
            // Indeterminate: keeps turning until the server moves on.
            <svg className="kill-flow-card__spinner" viewBox="0 0 56 56" aria-hidden="true">
              <circle cx="28" cy="28" r="25" fill="none" stroke="#444746" strokeWidth="6" />
              <circle
                cx="28"
                cy="28"
                r="25"
                fill="none"
                stroke="#007BE4"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray="39.3 157.1"
              />
            </svg>
          )}
        </div>
        <div className="kill-flow-card__row">
          <div className="kill-flow-card__row-content" key={stage}>
            <span className="kill-flow-card__row-icon">{rowIcon[stage]}</span>
            <span className="kill-flow-card__row-text">
              {copy.status ? `${copy.label} · ${copy.status}` : copy.label}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
