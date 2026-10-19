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
function LanePanel() {
  return (
    <g>
      <path d="M117 300H759V412C759 421.941 750.941 430 741 430H135C125.059 430 117 421.941 117 412V300Z" fill="#171F28" />
      <path d="M542.695 302H635.906L703.695 427.5H569.612L542.695 302Z" fill="#0762C7" />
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
