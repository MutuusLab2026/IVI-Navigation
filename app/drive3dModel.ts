import drive3d from "../config/drive-3d.json";
import scenarioTiming from "../config/scenario-timing.json";
import { ALERT_OPEN_GAP, alertGapMeters, alertGapRate } from "./FollowingDistanceDanger";
import {
  formatArrivalTime,
  formatDistance,
  formatDuration,
  type NavigationGuidanceData,
} from "./navigationGuidanceModel";

// Geometry and traffic simulation for the 3D driving view. Everything works in
// a local metric frame (x = east, y = north, metres) around an anchor point,
// which is what the Maps WebGL overlay transformer expects.

export type LatLng = { lat: number; lng: number };
export type GroundPose = { x: number; y: number; headingDeg: number; headingRad: number };

const EARTH_RADIUS_M = 6378137;

export function toLocal(point: LatLng, anchor: LatLng) {
  return {
    x: ((point.lng - anchor.lng) * Math.PI / 180) * EARTH_RADIUS_M * Math.cos(anchor.lat * Math.PI / 180),
    y: ((point.lat - anchor.lat) * Math.PI / 180) * EARTH_RADIUS_M,
  };
}

export function fromLocal(local: { x: number; y: number }, anchor: LatLng): LatLng {
  return {
    lat: anchor.lat + (local.y / EARTH_RADIUS_M) * 180 / Math.PI,
    lng: anchor.lng + (local.x / (EARTH_RADIUS_M * Math.cos(anchor.lat * Math.PI / 180))) * 180 / Math.PI,
  };
}

// The course is a single straight segment, so the camera never turns.
const { start, end } = drive3d.course;
const courseVector = toLocal(end, start);
export const courseLengthMeters = Math.hypot(courseVector.x, courseVector.y);
export const courseHeadingDeg = (Math.atan2(courseVector.x, courseVector.y) * 180 / Math.PI + 360) % 360;
const courseHeadingRad = courseHeadingDeg * Math.PI / 180;

export function pointAlongCourse(distanceMeters: number): LatLng {
  // Extends straight past both ends: behind the start (road behind the car) and
  // beyond the end (the virtual road keeps going until the drive is stopped).
  const f = distanceMeters / courseLengthMeters;
  return { lat: start.lat + (end.lat - start.lat) * f, lng: start.lng + (end.lng - start.lng) * f };
}

// Lateral offset (m, + = right of travel) from the straight course line to the
// centre of the reference lane, measured from Google's rendering of this
// section. Linear interpolation between measured stations.
const laneTable = drive3d.lanes.centreOffsetTable as Array<[number, number]>;
export function laneCentreOffsetMeters(distanceMeters: number) {
  if (distanceMeters <= laneTable[0][0]) return laneTable[0][1];
  for (let i = 1; i < laneTable.length; i++) {
    const [d1, o1] = laneTable[i];
    const [d0, o0] = laneTable[i - 1];
    if (distanceMeters <= d1) return o0 + (o1 - o0) * (distanceMeters - d0) / (d1 - d0);
  }
  return laneTable[laneTable.length - 1][1];
}

// Lateral offset (m, + = right) of the exit-ramp centre, measured from Google's
// rendering, for distances past the split.
const exitTable = drive3d.exit.centreOffsetTable as Array<[number, number]>;
function exitCentreOffsetMeters(distanceMeters: number) {
  if (distanceMeters <= exitTable[0][0]) return exitTable[0][1];
  for (let i = 1; i < exitTable.length; i++) {
    const [d1, o1] = exitTable[i];
    const [d0, o0] = exitTable[i - 1];
    if (distanceMeters <= d1) return o0 + (o1 - o0) * (distanceMeters - d0) / (d1 - d0);
  }
  return exitTable[exitTable.length - 1][1];
}

export function laneLateralMeters(distanceMeters: number, lane: number) {
  return laneCentreOffsetMeters(distanceMeters) + lane * drive3d.lanes.widthMeters;
}

// Lateral position of the ego path: its lane, then (once `takeExit`) an eased
// move from that lane into the exit ramp, following the ramp afterwards.
export const smoothStep = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

// After the exit the ramp becomes a wider road: extra lanes open up on its left
// (the ego stays in the right lane) and a paved shoulder opens on its right.
// 0 before the widening, 1 once it is complete.
export function afterExitWidening(distanceMeters: number) {
  const { widenFromMeters, widenOverMeters } = drive3d.afterExit;
  return smoothStep((distanceMeters - widenFromMeters) / widenOverMeters);
}

// Lateral offset from the ego lane centre to the middle of the shoulder.
export const pullOverOffsetMeters = drive3d.lanes.widthMeters / 2 + drive3d.afterExit.shoulderMeters / 2;

// Home screen stop (drive-3d.json homeStop): the car waits on the shoulder
// right of the lane-change target lane (lane 4), the lead car on the shoulder
// ahead. Lateral offset from the ego lane centre to that shoulder.
export const homeStopOffsetMeters =
  (drive3d.laneChange.toLane - drive3d.lanes.egoLane) * drive3d.lanes.widthMeters +
  drive3d.lanes.widthMeters / 2 + drive3d.homeStop.shoulderMeters / 2;

// How far the drawn car is ahead of the scenario distance `seconds` after the
// drive starts: parked cruise x accel / 2 ahead, then an even acceleration
// from standstill joins the scenario profile (cruise from 0 s) exactly at
// accelSeconds (same position and speed). 0 afterwards.
export function homeAheadMeters(seconds: number) {
  const ta = drive3d.homeStop.accelSeconds;
  const v = drive3d.speed.cruiseKmh / 3.6;
  const u = Math.min(ta, Math.max(0, seconds));
  return v * (ta - u) * (ta - u) / (2 * ta);
}

// Lateral pull-out from the home shoulder (m right of the lane centre) for a
// [start, duration] pair (homeStop.egoMerge / leadMerge).
export function homePullMeters(seconds: number, merge: number[]) {
  return homeStopOffsetMeters * (1 - smoothStep((seconds - merge[0]) / merge[1]));
}

// Traffic (on the highway) fades out once the ego has taken the exit.
export function trafficVisibilityAfterExit(distanceMeters: number, takeExit: boolean) {
  if (!takeExit) return 1;
  const { hideTrafficFromMeters, hideTrafficOverMeters } = drive3d.afterExit;
  return 1 - smoothStep((distanceMeters - hideTrafficFromMeters) / hideTrafficOverMeters);
}

export function egoLateralMeters(distanceMeters: number, lane: number, takeExit: boolean) {
  const inLane = laneLateralMeters(distanceMeters, lane);
  const exit = drive3d.exit;
  if (!exit.enabled || !takeExit || distanceMeters <= exit.startMeters) return inLane;
  const u = Math.min(1, (distanceMeters - exit.startMeters) / exit.blendMeters);
  const w = u * u * (3 - 2 * u);
  return inLane + (exitCentreOffsetMeters(distanceMeters) - inLane) * w;
}

// Ground pose at `distanceMeters` along the course with a given lateral offset.
export function poseAtLateral(distanceMeters: number, lateral: number, anchor: LatLng): GroundPose {
  const p = toLocal(pointAlongCourse(distanceMeters), anchor);
  // right-hand unit vector of the travel direction
  const rx = Math.cos(courseHeadingRad);
  const ry = -Math.sin(courseHeadingRad);
  return {
    x: p.x + rx * lateral,
    y: p.y + ry * lateral,
    headingDeg: courseHeadingDeg,
    headingRad: courseHeadingRad,
  };
}

// Ground pose of a car `distanceMeters` along the course in lane `lane`
// (0 = reference lane, -1 left, +1 right), relative to `anchor`.
export function poseAt(distanceMeters: number, lane: number, anchor: LatLng): GroundPose {
  return poseAtLateral(distanceMeters, laneLateralMeters(distanceMeters, lane), anchor);
}

// Navigation banner values derived from the ego position on the 3D course, so
// distances shrink with what is on screen and reach 0 at the visible split.
export function buildGuidance3d(
  distanceMeters: number,
  scenarioSeconds: number,
  endSeconds: number,
  arrivalTime: Date,
): NavigationGuidanceData {
  const segments = drive3d.guidance.segments;
  const segment = segments.find((s) => distanceMeters < s.untilMeters) ?? segments[segments.length - 1];
  // The last instruction repeats (same distance again) on a long drive instead
  // of staying at 0 m.
  const previousEnd = segments.length > 1 ? segments[segments.length - 2].untilMeters : 0;
  const lastSpan = segments[segments.length - 1].targetMeters - previousEnd;
  let remaining = segment.targetMeters - distanceMeters;
  if (segment === segments[segments.length - 1] && remaining <= 0 && lastSpan > 0) {
    remaining = ((remaining % lastSpan) + lastSpan) % lastSpan;
  }
  const endDistance = distanceAtSeconds(endSeconds);
  const remainingSeconds = Math.max(0, endSeconds - scenarioSeconds);
  return {
    currentDistanceText: formatDistance(Math.max(0, remaining)),
    instruction: segment.label,
    currentManeuver: segment.maneuver,
    nextDistanceText: segment.nextText,
    nextManeuver: segment.nextManeuver,
    durationText: formatDuration(remainingSeconds),
    routeDetailsText: `${formatDistance(Math.max(0, endDistance - distanceMeters))} · ${formatArrivalTime(arrivalTime)}`,
    labelText: segment.label,
    icjcRemainingMeters: Math.max(0, drive3d.course.exitGoreMeters - distanceMeters),
  };
}

// Banner values once the IC/JC guidance has finished ("passed"). The IC/JC
// stages run on display time and end a little before the car reaches the
// split, so the first guidance segment (the IC itself, "170 m 판교IC") would
// otherwise stay on the banner after the pass-complete card. Skip to the next
// segment, with its distance measured from the car (continuous with what
// buildGuidance3d shows after the split). No-op for other guidance data.
export function guidanceAfterIcjcPassed(guidance: NavigationGuidanceData): NavigationGuidanceData {
  const [ic, next] = drive3d.guidance.segments;
  if (!next || guidance.icjcRemainingMeters === undefined || guidance.labelText !== ic.label) return guidance;
  const distanceMeters = drive3d.course.exitGoreMeters - guidance.icjcRemainingMeters;
  return {
    ...guidance,
    currentDistanceText: formatDistance(Math.max(0, next.targetMeters - distanceMeters)),
    instruction: next.label,
    currentManeuver: next.maneuver,
    nextDistanceText: next.nextText,
    nextManeuver: next.nextManeuver,
    labelText: next.label,
  };
}

// Ego distance along the course at `scenarioSeconds` into the drive: cruise
// speed until just after the exit split, then an eased slow-down so the whole
// 80 s drive stays inside the overpass-free straight (no loop / jump back).
// The car stops just before the end of the course if the drive runs longer.
export function distanceAtSeconds(scenarioSeconds: number) {
  const { cruiseKmh, afterKmh, slowFromSeconds, slowOverSeconds } = drive3d.speed;
  const v1 = cruiseKmh / 3.6;
  const v2 = afterKmh / 3.6;
  const t = Math.max(0, scenarioSeconds);
  let d: number;
  if (t <= slowFromSeconds) {
    d = v1 * t;
  } else if (t <= slowFromSeconds + slowOverSeconds) {
    const u = t - slowFromSeconds;
    d = v1 * slowFromSeconds + v1 * u + (v2 - v1) * u * u / (2 * slowOverSeconds);
  } else {
    d = v1 * slowFromSeconds + (v1 + v2) / 2 * slowOverSeconds + v2 * (t - slowFromSeconds - slowOverSeconds);
  }
  const roadEnd = drive3d.virtualRoad.enabled ? drive3d.virtualRoad.lengthMeters : courseLengthMeters;
  return Math.min(d, roadEnd - drive3d.course.stopBeforeEndMeters);
}

// Stopping after the feature-problem notice: from `brakeFrom` (scenario s) the
// car slows evenly to a stop over `stopOnNotice.brakeSeconds`. Returns the
// distance and how much slower than cruise the car is now (m/s), so traffic
// can keep driving past the stopped car.
export function brakingAt(scenarioSeconds: number, brakeFrom: number) {
  const base = distanceAtSeconds(brakeFrom);
  const cruise = (distanceAtSeconds(brakeFrom + 0.1) - base) / 0.1;
  const brake = drive3d.stopOnNotice.brakeSeconds;
  const t = Math.min(brake, Math.max(0, scenarioSeconds - brakeFrom));
  return {
    distanceMeters: base + cruise * t - cruise * t * t / (2 * brake),
    speedLossMs: cruise * t / brake,
    // Move onto the shoulder while slowing down.
    pullOverMeters: pullOverOffsetMeters * smoothStep(t / brake),
  };
}

export type TrafficCar = {
  rel: number;          // metres ahead (+) / behind (-) of the ego car
  lane: number;
  speedDelta: number;   // preferred m/s relative to the ego car
  velocityDelta: number;// current relative speed, acceleration limited
  wobble: number;       // metres of slow back-and-forth
  lead: boolean;        // the car directly ahead in the ego lane
};

export function createTraffic(): TrafficCar[] {
  return drive3d.traffic.cars.map((car) => ({
    rel: car.relMeters,
    lane: car.lane,
    speedDelta: car.speedDeltaMs,
    velocityDelta: car.speedDeltaMs,
    wobble: "wobbleMeters" in car ? Number(car.wobbleMeters) : 0,
    lead: "lead" in car && Boolean(car.lead),
  }));
}

// Where the lead car should be (centre-to-centre metres ahead of the ego car).
// It cruises at a comfortable gap, closes in just before the scripted
// following-distance alert, follows the gaps on the alert card while the alert
// is actually shown, and drops back as soon as the alert disappears.
// `alertStartedAt` is the scenario time the alert appeared (null if it has not);
// `alertEndedAt`/`gapAtAlertEnd` let it ease back out after the alert instead of
// jumping.
// Returns `gap`, the planned gap (rear bumper, the card's curve), and `rel`,
// the target handed to stepTraffic. While closing in and during the alert the
// target leads the plan by rate / positionGainPerSecond (feed-forward): the
// lead car's position controller then moves at the plan's own speed instead of
// trailing it by about 1 / positionGainPerSecond (0.9 s), so the drawn car and
// the card cross 13 m and 20 m together. The curve stays inside the car's
// speed and acceleration limits (see alertGapMeters).
export function leadCarTargetRel(
  scenarioSeconds: number,
  alertActive: boolean,
  alertStartedAt: number | null,
  clockSeconds: number,
  alertEndedAt: number | null = null,
  gapAtAlertEnd: number = ALERT_OPEN_GAP,
): { rel: number; gap: number } {
  const lead = drive3d.leadCar;
  const alertStart = scenarioTiming.followingDistanceStartMs / 1000;
  const alertEnd = alertStart + scenarioTiming.followingDistanceDisplayMs / 1000;
  const cruise = lead.cruiseGapMeters + Math.sin(clockSeconds * 0.35) * lead.cruiseWobbleMeters;
  const smooth = (t: number) => t * t * (3 - 2 * t);

  let gap: number;
  let rate = 0;
  if (alertActive) {
    const since = scenarioSeconds - (alertStartedAt ?? scenarioSeconds);
    gap = alertGapMeters(since);
    rate = alertGapRate(since);
  } else if (
    alertStartedAt === null &&
    scenarioSeconds >= alertStart - lead.approachSeconds &&
    scenarioSeconds < alertEnd
  ) {
    // closing in ahead of the alert, then holding until it actually shows
    const u = (scenarioSeconds - (alertStart - lead.approachSeconds)) / lead.approachSeconds;
    const t = smooth(Math.min(1, u));
    gap = cruise + (ALERT_OPEN_GAP - cruise) * t;
    // rate of the smoothstep (the slow cruise wobble is left out)
    rate = u < 1 ? (ALERT_OPEN_GAP - cruise) * 6 * u * (1 - u) / lead.approachSeconds : 0;
  } else if (alertEndedAt !== null && scenarioSeconds - alertEndedAt < lead.recoverSeconds) {
    // the alert has just gone: drop back gradually to the cruise gap
    const t = smooth((scenarioSeconds - alertEndedAt) / lead.recoverSeconds);
    gap = gapAtAlertEnd + (cruise - gapAtAlertEnd) * t;
  } else {
    gap = cruise;
  }
  return { rel: gap + rate / lead.positionGainPerSecond + lead.carLengthMeters, gap };
}

// Ego lane over time: stays in `lanes.egoLane`, then moves to `laneChange.toLane`
// over `durationSeconds` starting at `startSeconds` (scenario time). Fractional
// values place the car between lanes.
// Scenario time (s) at which the ego car reaches `distanceMeters` (inverse of
// distanceAtSeconds; it only ever increases, so a bisection is enough).
export function secondsAtDistance(distanceMeters: number) {
  let low = 0;
  let high = 3600;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (distanceAtSeconds(mid) < distanceMeters) low = mid;
    else high = mid;
  }
  return high;
}

export function egoLaneAt(scenarioSeconds: number, startSeconds: number | null) {
  const from = drive3d.lanes.egoLane;
  const change = drive3d.laneChange;
  if (!change.enabled || startSeconds === null || scenarioSeconds <= startSeconds) return from;
  const t = Math.min(1, (scenarioSeconds - startSeconds) / change.durationSeconds);
  const eased = t * t * (3 - 2 * t);
  return from + (change.toLane - from) * eased;
}

export function stepTraffic(
  cars: TrafficCar[],
  dtSeconds: number,
  clockSeconds: number,
  leadTargetRel: number,
  // Lanes the ego car occupies or is about to move into; other cars keep clear.
  egoLanes: number[],
  // How much slower than cruise the ego car is (m/s, while it stops): the
  // other cars keep their speed, so they pull ahead and pass it.
  egoSpeedLossMs = 0,
) {
  const { wrapAheadMeters, wrapBehindMeters, minGapMeters } = drive3d.traffic;
  const motion = drive3d.traffic.motion;
  const approach = (current: number, target: number, upRate: number, downRate: number) => {
    const limit = (target >= current ? upRate : downRate) * dtSeconds;
    return current + Math.max(-limit, Math.min(limit, target - current));
  };
  const clampSpeed = (speed: number) => Math.max(
    -motion.maxRelativeSpeedMs,
    Math.min(motion.maxRelativeSpeedMs, speed),
  );

  // The warning lead car still follows the scripted safety-distance curve, but
  // it now reaches each target through an acceleration-limited velocity. This
  // removes the visible stop/jump when the displayed distance changes a step.
  for (const car of cars) {
    if (!car.lead) continue;
    const error = leadTargetRel - car.rel;
    const targetVelocity = Math.max(
      -drive3d.leadCar.maxRelativeSpeedMs,
      Math.min(drive3d.leadCar.maxRelativeSpeedMs, error * drive3d.leadCar.positionGainPerSecond),
    );
    car.velocityDelta = approach(
      car.velocityDelta,
      targetVelocity,
      drive3d.leadCar.maxAccelerationMs2,
      drive3d.leadCar.maxAccelerationMs2,
    );
    car.rel += car.velocityDelta * dtSeconds;
  }

  // Ordinary traffic reacts by changing speed, never by being placed at a new
  // visible position. Car-following and ego-lane clearance therefore remain
  // continuous even during the lane change and the final pull-over.
  for (const lane of new Set(cars.map((car) => car.lane))) {
    const inLane = cars.filter((car) => car.lane === lane).sort((a, b) => b.rel - a.rel);
    const egoLaneOccupied = egoLanes.some((egoLane) => Math.abs(egoLane - lane) < 0.9);
    const changeTarget = drive3d.laneChange.enabled && lane === drive3d.laneChange.toLane;
    const aheadClearance = changeTarget ? drive3d.laneChange.clearAheadMeters : minGapMeters;
    const behindClearance = changeTarget ? drive3d.laneChange.clearBehindMeters : minGapMeters;

    for (let i = 0; i < inLane.length; i++) {
      const car = inLane[i];
      if (car.lead) continue;

      // A small velocity wobble is continuous; it no longer overwrites the
      // integrated position of the vehicle on every frame.
      let desiredVelocity = car.speedDelta +
        Math.cos(clockSeconds * 0.35) * car.wobble * 0.35;
      const vehicleAhead = i > 0 ? inLane[i - 1] : null;
      if (vehicleAhead) {
        const gapError = vehicleAhead.rel - car.rel - minGapMeters;
        const followVelocity = vehicleAhead.velocityDelta +
          gapError * motion.gapResponsePerSecond;
        desiredVelocity = Math.min(desiredVelocity, followVelocity);
      }

      if (egoLaneOccupied) {
        if (car.rel >= 0 && car.rel < aheadClearance * 1.6) {
          desiredVelocity = Math.max(
            desiredVelocity,
            (aheadClearance - car.rel) * motion.egoClearanceResponsePerSecond,
          );
        } else if (car.rel < 0 && -car.rel < behindClearance * 1.6) {
          desiredVelocity = Math.min(
            desiredVelocity,
            -(behindClearance + car.rel) * motion.egoClearanceResponsePerSecond,
          );
        }
      }

      car.velocityDelta = approach(
        car.velocityDelta,
        clampSpeed(desiredVelocity),
        motion.maxAccelerationMs2,
        motion.maxDecelerationMs2,
      );
      car.rel += (car.velocityDelta + egoSpeedLossMs) * dtSeconds;
    }
  }

  // Recycling happens only beyond the fully transparent range, so the jump is
  // never visible. Preserve each car's velocity for a natural re-entry.
  for (const car of cars) {
    if (car.lead) continue;
    if (car.rel > wrapAheadMeters) car.rel = wrapBehindMeters + 1;
    else if (car.rel < wrapBehindMeters) car.rel = wrapAheadMeters - 1;
  }
}

export type DistanceStage = "normal" | "caution" | "danger";

// Following-distance stage from the bumper-to-bumper gap to the lead car.
export function distanceStageFor(gapMeters: number | null): DistanceStage {
  const stages = drive3d.distanceStages;
  if (gapMeters === null) return "normal";
  if (gapMeters < stages.dangerBelowMeters) return "danger";
  if (gapMeters < stages.cautionBelowMeters) return "caution";
  return "normal";
}

export function trafficOpacity(relMeters: number) {
  const { fadeFullMeters, fadeZeroMeters } = drive3d.traffic;
  const r = Math.abs(relMeters);
  if (r <= fadeFullMeters) return 1;
  if (r >= fadeZeroMeters) return 0;
  return 1 - (r - fadeFullMeters) / (fadeZeroMeters - fadeFullMeters);
}
