import { ShieldCheckIcon } from "./HunIcons";
import type { IcJcStage } from "./IcJcGuidance";

// Top-left turn-by-turn banner, drawn in code at the same place and size as
// the supplied artwork (1920x1080 scene units). One banner is used for the
// whole drive; only its contents change (distance, road label, arrows, lane
// panel), so the font size and position never jump between artwork files.

export type BannerManeuver = "RIGHT" | "STRAIGHT" | "LEFT";

export type RouteBannerProps = {
  // "normal": dark banner with the next-maneuver box. "approach" / "entry":
  // blue IC/JC banner with the lane panel underneath.
  tone: "normal" | "icjc";
  distanceText: string;
  label: string;
  instruction?: string;
  maneuver: BannerManeuver;
  next?: { text: string; maneuver: BannerManeuver };
};

function BigArrow({ maneuver }: { maneuver: BannerManeuver }) {
  if (maneuver === "STRAIGHT") {
    return <path d="M189.499 213.073H173.926V258H164.573V213.073H149L169.249 178L189.499 213.073Z" fill="#007BE4" />;
  }
  const arrow = (
    <>
      <path d="M153.746 252.565V184.565" strokeWidth="8.5" strokeLinecap="round" stroke="white" strokeOpacity="0.8" />
      <path
        d="M174.64 178.271C176.669 181.401 178.121 185.73 178.664 190.655H170.499C158.625 190.655 148.999 200.281 148.999 212.155V253.229C148.999 255.715 151.014 257.729 153.499 257.729C155.984 257.729 157.999 255.715 157.999 253.229V212.155C157.999 205.252 163.595 199.655 170.499 199.655H178.625C178.02 204.723 176.45 209.138 174.282 212.232V212.236L205.457 195.156L174.64 178.271Z"
        fill="#007BE4"
      />
    </>
  );
  // LEFT is the mirror image of RIGHT around the icon's centre.
  return maneuver === "LEFT" ? <g transform="translate(354 0) scale(-1 1)">{arrow}</g> : arrow;
}

function SmallArrow({ maneuver }: { maneuver: BannerManeuver }) {
  if (maneuver === "STRAIGHT") {
    return <path d="M181.5 325L195 345H186V372H177V345H168Z" fill="white" fillOpacity="0.8" />;
  }
  // The artwork's small arrow turns left; RIGHT is its mirror image.
  const arrow = (
    <>
      <path d="M180.773 368.552V325.974" strokeWidth="5.5" strokeLinecap="round" stroke="white" strokeOpacity="0.6" />
      <path
        d="M168.033 322.031C166.797 323.964 165.908 326.627 165.562 329.658C175.918 330.414 184.085 339.055 184.085 349.604V368.969C184.085 370.625 182.742 371.969 181.085 371.969C179.429 371.968 178.085 370.625 178.085 368.969V349.604C178.085 342.385 172.62 336.441 165.602 335.686C165.997 338.746 166.951 341.408 168.251 343.292V343.301L149 332.605L168.033 322.031Z"
        fill="white"
        fillOpacity="0.8"
      />
    </>
  );
  return maneuver === "RIGHT" ? <g transform="translate(333 0) scale(-1 1)">{arrow}</g> : arrow;
}

// IC/JC lane panel: four lanes, the rightmost (the exit) highlighted.
const LANE_PANEL_PATH = "M117 300H759V412C759 421.941 750.941 430 741 430H135C125.059 430 117 421.941 117 412V300Z";
const EXIT_LANE_PATH = "M542.695 302H635.906L703.695 427.5H569.612L542.695 302Z";
const IC_TOP_PATH = "M117 154C117 144.059 125.059 136 135 136H741C750.941 136 759 144.059 759 154V300H117V154Z";

function LanePanel() {
  return (
    <g>
      <path d={LANE_PANEL_PATH} fill="#171F28" />
      <path d={EXIT_LANE_PATH} fill="#0762C7" />
      <LanePanelMarks />
    </g>
  );
}

// Lane separators and lane arrows of the IC/JC lane panel.
function LanePanelMarks() {
  return (
    <g>
      <path d="M171.296 427.62L239.296 301.62" strokeWidth="1.6" stroke="#61646A" />
      <path d="M307.309 427.79L309.559 417.29M334.309 301.79L332.059 312.29M314.059 396.29L318.559 375.29" strokeWidth="2" stroke="#61646A" />
      <path d="M437 428L437 417.5M437 302L437 312.5M437 396.5L437 375.5M437 354.5L437 333.5" strokeWidth="2" stroke="#61646A" />
      <path d="M568.691 427.79L566.441 417.29M541.691 301.79L543.941 312.29M561.941 396.29L557.441 375.29" strokeWidth="2" stroke="#A2CEFF" />
      <path d="M704.704 427.62L636.704 301.62" strokeWidth="1.6" stroke="#A2CEFF" />
      <path d="M278.775 361.25H267.12V394.875H260.12V361.25H248.465L263.62 335L278.775 361.25Z" fill="white" />
      <path d="M394.775 361.25H383.12V394.875H376.12V361.25H364.465L379.62 335L394.775 361.25Z" fill="white" />
      <path d="M510.775 361.25H499.12V394.875H492.12V361.25H480.465L495.62 335L510.775 361.25Z" fill="white" />
      <path d="M617 351H609.5C609.5 351 595 351 595 369.333C595 387.667 595 395 595 395" strokeWidth="7" stroke="white" fill="none" />
      <path d="M630 351L607.5 363.99L607.5 338.01L630 351Z" fill="white" />
    </g>
  );
}

export default function RouteBanner({ tone, distanceText, label, instruction, maneuver, next }: RouteBannerProps) {
  const icjc = tone === "icjc";
  return (
    <div className="route-banner" role="img" aria-label={`${distanceText} ${label}${instruction ? `. ${instruction}` : ""}`}>
      <svg className="route-banner__svg" viewBox="0 0 1920 1080" aria-hidden="true">
        <g className="route-banner__card">
          {icjc ? <LanePanel /> : next && (
            <>
              <path d="M117 300H358V376C358 385.941 349.941 394 340 394H135C125.059 394 117 385.941 117 376V300Z" fill="#01080F" />
              <path d="M117.5 300V376C117.5 385.665 125.335 393.5 135 393.5H340C349.665 393.5 357.5 385.665 357.5 376V300" fill="none" stroke="#444746" />
              <SmallArrow maneuver={next.maneuver} />
              <text className="route-banner__next" x="206" y="361">{next.text}</text>
            </>
          )}
          <path
            d={icjc
              ? "M117 154C117 144.059 125.059 136 135 136H741C750.941 136 759 144.059 759 154V300H117V154Z"
              : "M117 154C117 144.059 125.059 136 135 136H741C750.941 136 759 144.059 759 154V282C759 291.941 750.941 300 741 300H117V154Z"}
            fill={icjc ? "#0A375B" : "#1F2123"}
            stroke={icjc ? "none" : "#444746"}
            className="route-banner__top"
          />
          <BigArrow maneuver={maneuver} />
          <text className="route-banner__distance" x="226" y={instruction ? 200 : 210}>{distanceText}</text>
          <text className="route-banner__label" x="226" y={instruction ? 244 : 256}>{label}</text>
          {instruction && <text className="route-banner__instruction" x="226" y="282">{instruction}</text>}
        </g>
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A/B screens only (s01~s09). p1 keeps RouteBanner tone="icjc" above.

// A screen (2D) IC/JC banner, spec J1: the normal route banner (#1F2123,
// 42/28/24 type) with an AAOS-style lane arrow row underneath (#01080F, the
// next-maneuver box colour) in place of the next box. Grey straight arrows,
// the exit lane's right-turn arrow in #007BE4. The big arrow stays RIGHT in
// both stages. No blue panel, shadow or glow.
function LaneUpA({ x }: { x: number }) {
  return <path d={`M${x} 320L${x + 16} 344H${x + 6}V374H${x - 6}V344H${x - 16}Z`} fill="#8E9194" />;
}

function LaneRightA({ x }: { x: number }) {
  return (
    <>
      <path d={`M${x - 8} 374V352C${x - 8} 343 ${x - 2} 338 ${x + 6} 338H${x + 8}`} stroke="#007BE4" strokeWidth="12" fill="none" />
      <path d={`M${x + 24} 338L${x + 6} 324V352Z`} fill="#007BE4" />
    </>
  );
}

export function RouteBannerIcJcA({ stage, distanceText }: { stage: IcJcStage; distanceText: string }) {
  const hint = stage === "approach" ? "오른쪽 차로로 미리 이동" : "오른쪽 출구로 진입";
  return (
    <div className="route-banner" role="img" aria-label={`${distanceText} 판교 IC. ${hint}`}>
      <svg className="route-banner__svg" viewBox="0 0 1920 1080" aria-hidden="true">
        <g className="route-banner__card">
          <path d="M117 300H759V376C759 385.941 750.941 394 741 394H135C125.059 394 117 385.941 117 376V300Z" fill="#01080F" />
          <path d="M117.5 300V376C117.5 385.665 125.335 393.5 135 393.5H741C750.665 393.5 758.5 385.665 758.5 376V300" fill="none" stroke="#444746" />
          {/* Four lanes centred in the strip (centre x 438), same margin both sides. */}
          {[288, 388, 488].map((x) => (
            <g key={x}>
              <LaneUpA x={x} />
              <path d={`M${x + 50} 318V376`} stroke="#444746" strokeWidth="2" strokeDasharray="8 8" />
            </g>
          ))}
          <LaneRightA x={588} />
          {/* Square bottom corners: the full-width lane strip joins flush below. */}
          <path
            d="M117 154C117 144.059 125.059 136 135 136H741C750.941 136 759 144.059 759 154V300H117V154Z"
            fill="#1F2123"
            stroke="#444746"
          />
          <BigArrow maneuver="RIGHT" />
          <text className="route-banner__distance" x="226" y="200">{distanceText}</text>
          <text className="route-banner__label" x="226" y="244">판교 IC</text>
          <text className="route-banner__hint" x="226" y="282">{hint}</text>
        </g>
      </svg>
    </div>
  );
}

// B screen (3D, Beginner Care) IC/JC banner, spec K1v2: the IC banner as is
// (BigArrow, #0A375B, perspective lane panel with the exit lane) plus a blue
// wash, the Beginner Care Pass badge, 28 px instruction with the key words in
// bold, the current lane lit from below (lane 3 approaching, the exit lane
// entering), a light blue rim and halo. While approaching, the exit lane (the
// lane to move to) pulses gently (0.8 Hz, 0.75 <-> 1) and the halo breathes.
export function RouteBannerIcJcB({ stage, distanceText }: { stage: IcJcStage; distanceText: string }) {
  const approach = stage === "approach";
  const label = approach ? "판교 IC 접근 중" : "판교 IC 진입";
  const key = approach ? "오른쪽 끝 차로" : "오른쪽 출구";
  const rest = approach ? "로 미리 이동하세요" : "로 나가세요";
  return (
    <div
      className="route-banner route-banner--care hun-layer"
      data-stage={stage}
      role="img"
      aria-label={`${distanceText} ${label}. ${key}${rest}`}
    >
      <div className="route-banner__halo" />
      <svg className="route-banner__svg" viewBox="0 0 1920 1080" aria-hidden="true">
        <defs>
          <linearGradient id="rbc-cur3" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#A2CEFF" stopOpacity="0.26" />
            <stop offset="0.85" stopColor="#A2CEFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="rbc-cur4" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="0.85" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="rbc-wash" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(117 136) scale(720 230)">
            <stop offset="0" stopColor="#3D7BF0" stopOpacity="0.3" />
            <stop offset="1" stopColor="#3D7BF0" stopOpacity="0" />
          </radialGradient>
          <clipPath id="rbc-panel">
            <path d={LANE_PANEL_PATH} />
          </clipPath>
        </defs>
        <path d={LANE_PANEL_PATH} fill="#171F28" />
        <g clipPath="url(#rbc-panel)">
          <polygon className="route-banner__cur route-banner__cur--3" points="437,302 541.7,302 568.7,428 437,428" fill="url(#rbc-cur3)" />
        </g>
        <path className="route-banner__exit-lane" d={EXIT_LANE_PATH} fill="#0762C7" />
        <g clipPath="url(#rbc-panel)">
          <polygon className="route-banner__cur route-banner__cur--4" points="542.7,302 635.9,302 703.7,428 569.6,428" fill="url(#rbc-cur4)" />
        </g>
        <LanePanelMarks />
        <rect className="route-banner__cur route-banner__cur--3" x="445" y="416" width="108" height="5" rx="2.5" fill="#A2CEFF" />
        <rect className="route-banner__cur route-banner__cur--4" x="579" y="416" width="107" height="5" rx="2.5" fill="#FFFFFF" />
        <path className="route-banner__top" d={IC_TOP_PATH} fill="#0A375B" />
        <path d={IC_TOP_PATH} fill="url(#rbc-wash)" />
        <BigArrow maneuver="RIGHT" />
        <text className="route-banner__distance" x="226" y="196">{distanceText}</text>
        <text className="route-banner__label" x="226" y="240">{label}</text>
        <text className="route-banner__care-text" x="226" y="282">
          <tspan className="route-banner__care-key">{key}</tspan>
          {rest}
        </text>
      </svg>
      <div className="route-banner__rim" />
      <span className="fd-care route-banner__badge">
        <ShieldCheckIcon />
        Beginner Care Pass
      </span>
    </div>
  );
}
