import type { DrivingRoute, RouteStep } from "./osrmRoute";
import demoRoute from "../config/demo-route.json";

export type NavigationGuidanceData = {
  currentDistanceText: string;
  instruction: string;
  currentManeuver: string;
  nextDistanceText: string;
  nextManeuver: string;
  durationText: string;
  routeDetailsText: string;
  // 3D driving view only: road/target label drawn over the banner artwork,
  // and the live distance to the IC/JC split for the IC/JC banner.
  labelText?: string;
  icjcRemainingMeters?: number;
};

type GuidanceProgress = {
  route: DrivingRoute;
  currentStepIndex: number;
  routeDistanceMeters: number;
  remainingDurationSeconds: number;
  stepStartDistances: number[];
  arrivalTime: Date;
};

export function formatDistance(distanceMeters: number) {
  if (distanceMeters >= 1000) {
    return `${(distanceMeters / 1000).toFixed(1)} km`;
  }

  const roundedMeters = Math.max(0, Math.round(distanceMeters / 10) * 10);
  return `${roundedMeters} m`;
}

export function formatDuration(durationSeconds: number) {
  if (durationSeconds <= 0) {
    return "도착";
  }
  return `${Math.max(1, Math.ceil(durationSeconds / 60))}분`;
}

export function formatArrivalTime(arrivalTime: Date) {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(arrivalTime);
}

function maneuverFor(step: RouteStep) {
  if (demoRoute.forceStraightGuidance) {
    return "STRAIGHT";
  }

  const maneuverType = step.maneuverType.toLowerCase();
  if (maneuverType === "fork" || maneuverType === "merge") {
    return "STRAIGHT";
  }

  const modifier = step.maneuverModifier?.toLowerCase() ?? "";
  if (modifier.includes("left")) {
    return "LEFT";
  }
  if (modifier.includes("right")) {
    return "RIGHT";
  }
  return "STRAIGHT";
}

function instructionFor(step: RouteStep) {
  if (step.maneuverType === "arrive") {
    const side = maneuverFor(step);
    if (side === "LEFT") {
      return "목적지가 왼쪽에 있습니다";
    }
    if (side === "RIGHT") {
      return "목적지가 오른쪽에 있습니다";
    }
    return "목적지에 도착했습니다";
  }

  return step.roadName.trim() || "경로를 따라가세요";
}

export function buildNavigationGuidance({
  route,
  currentStepIndex,
  routeDistanceMeters,
  remainingDurationSeconds,
  stepStartDistances,
  arrivalTime,
}: GuidanceProgress): NavigationGuidanceData {
  const lastStepIndex = route.steps.length - 1;
  const activeStepIndex = Math.min(Math.max(currentStepIndex, 0), lastStepIndex);
  const activeStep = route.steps[activeStepIndex];
  const upcomingStepIndex = Math.min(activeStepIndex + 1, lastStepIndex);
  const upcomingStep = route.steps[upcomingStepIndex];
  const followingStep = route.steps[upcomingStepIndex + 1];
  const activeStepEndDistance =
    stepStartDistances[activeStepIndex] + activeStep.distanceMeters;
  const distanceToUpcoming = Math.max(
    0,
    activeStepEndDistance - routeDistanceMeters,
  );
  const remainingRouteDistance = Math.max(
    0,
    route.distanceMeters - routeDistanceMeters,
  );

  return {
    currentDistanceText: formatDistance(distanceToUpcoming),
    instruction: instructionFor(upcomingStep),
    currentManeuver: maneuverFor(upcomingStep),
    nextDistanceText: followingStep
      ? formatDistance(upcomingStep.distanceMeters)
      : "",
    nextManeuver: followingStep ? maneuverFor(followingStep) : "",
    durationText: formatDuration(remainingDurationSeconds),
    routeDetailsText: `${formatDistance(remainingRouteDistance)} · ${formatArrivalTime(arrivalTime)}`,
  };
}
