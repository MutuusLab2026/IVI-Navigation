import drivingSummaryUrl from "../assets/implementation/layers/source-refresh/Driving-summary.svg?url";
import type { NavigationGuidanceData } from "./navigationGuidanceModel";

// Bottom ETA card (time left, distance and arrival). The top-left turn banner
// is drawn separately by RouteBanner.
type NavigationGuidanceProps = {
  guidance: NavigationGuidanceData;
};

export default function NavigationGuidance({ guidance }: NavigationGuidanceProps) {

  return (
    <div
      className="navigation-guidance"
      role="img"
      aria-label={`${guidance.currentDistanceText}, ${guidance.instruction}`}
    >
      <img
        className="navigation-guidance__source-layer"
        src={drivingSummaryUrl}
        alt=""
        draggable={false}
      />
      <svg className="navigation-guidance__values" viewBox="0 0 1920 1080" aria-hidden="true">
        <g className="navigation-guidance__dynamic-values">
          {guidance.durationText && (
            <>
              <rect x="145" y="780" width="220" height="61" fill="#202124" />
              <text className="navigation-guidance__source-duration" x="156" y="827">
                {guidance.durationText}
              </text>
            </>
          )}

          <rect x="145" y="835" width="470" height="49" fill="#202124" />
          <text className="navigation-guidance__source-details" x="156" y="868">
            {guidance.routeDetailsText}
          </text>
        </g>
      </svg>
    </div>
  );
}
