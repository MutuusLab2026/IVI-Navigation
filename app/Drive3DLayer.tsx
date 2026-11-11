import { importLibrary } from "@googlemaps/js-api-loader";
import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector4,
  WebGLRenderer,
  type Camera,
} from "three";
import drive3d from "../config/drive-3d.json";
import mapV2 from "../config/map-v2.json";
import vehicleIconUrl from "../assets/source/car-transparent.png?url";
import navigationPuckUrl from "../assets/implementation/icons/Navigation-puck.svg?url";
// Same car seen slightly from its right side (for cars to the ego's left) and
// the mirrored image (cars to the ego's right).
import vehicleAngledUrl from "../assets/source/car-navigation-angled.png?url";
import vehicleAngledMirroredUrl from "../assets/source/car-navigation-angled-mirrored.png?url";
import type { NavigationGuidanceData } from "./navigationGuidanceModel";
import {
  courseHeadingDeg,
  buildGuidance3d,
  laneLateralMeters,
  createTraffic,
  afterExitWidening,
  egoLateralMeters,
  egoLaneAt,
  homeAheadMeters,
  homePullMeters,
  poseAtLateral,
  pullOverOffsetMeters,
  leadCarTargetRel,
  brakingAt,
  distanceAtSeconds,
  secondsAtDistance,
  smoothStep,
  trafficVisibilityAfterExit,
  distanceStageFor,
  fromLocal,
  pointAlongCourse,
  poseAt,
  stepTraffic,
  trafficOpacity,
  type DistanceStage,
  type GroundPose,
  type LatLng,
} from "./drive3dModel";
import { cardGlowFor, dangerBreath } from "./beginnerCare3d";
import { createLeadCarCue, type LeadCueSceneFrame } from "./leadCarCue";
import { createIcJcCue } from "./icjcCue";
import type { IcJcStage } from "./IcJcGuidance";
import { createAttributionControl } from "./GoogleMapLayer";
import { buildCity2d } from "./map2dCity";
import { loadMapScene, preloadMapScene, warmMapWorker, type MapScene, type MapSceneOptions } from "./map/mapScene";
import { createMap2dView, type Map2dView } from "./map/map2dView";
import { createRouteOverlay3d, type RouteOverlay3d } from "./map/routeOverlay3d";
import { createVehicles3d, leadTintFor, type VehicleFrame, type Vehicles3d } from "./map/vehicles3d";
import {
  configureGoogleMaps,
  googleMapId,
  googleMapId3d,
  googleMapsApiKey,
} from "./googleMapsLoader";

type Drive3DLayerProps = {
  // Changing this restarts the drive.
  playbackKey: string;
  // Scenario time (ms) at which this playback starts, for the lead-car script.
  playbackStartMs: number;
  // The following-distance alert is currently shown.
  followingAlertActive: boolean;
  // Feature FEAT-00022: when off the route keeps its normal colour and no
  // following-distance cue is drawn, even if a stage was seen before.
  followingDistanceEnabled?: boolean;
  // The IC/JC guidance is shown (starts the lane change if it has not yet).
  icjcActive: boolean;
  // Scenario time (ms) at which the drive stops moving (end of the drive).
  playbackEndMs: number;
  // Scenario callbacks; the 3D drive is the source of the banner values,
  // report progress, the IC/JC approach and the arrival.
  onGuidanceChange?: (guidance: NavigationGuidanceData) => void;
  onProgressChange?: (progress: { durationSeconds: number; distanceMeters: number }) => void;
  onIcjcApproach?: () => void;
  // Gap (m) to the lead car in the ego lane, while the following-distance feature is on (null: no lead car in the lane or the feature is off).
  // Called when it changes by 0.1 m or more. The card shows this value, so card, lane colour and the lead-car label all follow the distance alone.
  onFollowingGapChange?: (gapMeters: number | null) => void;
  onPlaybackStop?: (result: { durationSeconds: number; distanceMeters: number }) => void;
  // Called once, `stopOnNotice.killAfterStopSeconds` after the car has stopped
  // for the feature-problem notice (0: on the frame the car comes to a stop).
  onStoppedForNotice?: () => void;
  onStatusChange?: (status: Drive3DStatus) => void;
  // While true the car stands still: before the drive starts (home, trial
  // offer/activation screens) on the shoulder near the start (homeStop; the
  // 3D traffic keeps passing it), and after it ends (destination, Kill notice,
  // report) where it stopped (traffic stopped too). When this turns false the
  // same view starts (or resumes) driving without reloading.
  paused?: boolean;
  // Feature-problem notice shown: the car stops a few seconds later and stays
  // stopped in the 3D view (latched for this drive).
  stopRequested?: boolean;
  // Kill Switch flow done (p1 safe-default-driving): a car stopped for the
  // notice pulls back into its lane and drives on along the same route (same
  // view, no restart). Read through a ref; no effect before a stop.
  resumeRequested?: boolean;
  // "home": the rounded map panel of the home screen; "driving": the full-width
  // driving map area.
  layout?: "home" | "driving";
  // "3d": the 3D driving view; "2d": the same drive as a top-down 2D navigation
  // map (A/B view A): city blocks, the route line and the navigation puck at
  // the centre, heading-up, no cars.
  view?: "3d" | "2d";
  // B (Beginner Care) screen: any 3D view (B slot and p1, p1 = B). Turns on
  // the B effects below; read through a ref, so it never restarts the drive.
  beginnerCare?: boolean;
  // B screen elements written from the frame loop (one breathing phase).
  beginnerCareRefs?: BeginnerCareRefs;
};

// Card stage (the source of the B effects) and the DOM the frame loop writes
// while it is danger: the screen frame layer, the card glow and the card (for
// the icon ring phase).
export type BeginnerCareRefs = {
  stage: MutableRefObject<DistanceStage | null>;
  fx: RefObject<HTMLDivElement | null>;
  cardGlow: RefObject<HTMLDivElement | null>;
  card: RefObject<HTMLDivElement | null>;
  // IC/JC guidance stage while it is shown (null otherwise): drives the B
  // road cue (target lane, icjcCue.ts on ?map=v1; routeOverlay3d.ts on v2).
  icjcStage: MutableRefObject<IcJcStage | null>;
};

// "loading": the 3D area shows a plain map-coloured background (the 2D map is
// hidden); "ready": the 3D view is shown; "failed": no WebGL vector map, the
// caller falls back to the 2D map.
export type Drive3DStatus = "loading" | "ready" | "failed";

const { stage, vehicle, laneHighlight, virtualRoad, map2d } = drive3d;
// 2D map scale in stage pixels (the stage is scaled to the 1920-wide scene).
const map2dMetersPerStagePx = map2d.metersPerDesignPx * 1920 / stage.width;

// Map drawn under the drive (virtual road only): "v2" = the M-mode map
// renderer (app/map: shared map world, 2D and 3D from the same data), "v1" =
// the earlier straight virtual road with procedural blocks below. The URL
// parameter ?map=v1|v2 overrides config/drive-3d.json `mapRenderer`.
function mapRendererVersion(): "v1" | "v2" {
  const fromUrl = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("map");
  if (fromUrl === "v1" || fromUrl === "v2") return fromUrl;
  return (drive3d as { mapRenderer?: string }).mapRenderer === "v2" ? "v2" : "v1";
}

const isWallMode = () => typeof window !== "undefined"
  && new URLSearchParams(window.location.search).get("wall") === "1";

// v2 map build options of this screen. The layer and the preload use the
// same ones, so they share one build. 2D casing widths are one displayed
// pixel (the wall cell is smaller than the 1920 design, same field of view);
// the 3D map is built first around the start of the drive.
function mapSceneOptions(playbackStartMs: number): MapSceneOptions {
  const screenPxScale = isWallMode() ? 1920 / Math.max(320, window.innerWidth) : 1;
  return {
    headingRad: courseHeadingDeg * Math.PI / 180,
    metersPerPx2d: mapV2.camera2d.metersPerDesignPx * screenPxScale,
    startS: distanceAtSeconds(playbackStartMs / 1000),
  };
}

// Preloads queued until the first view of the page is on screen.
const afterFirstFrame: Array<() => void> = [];
let firstFrameShown = false;
const runAfterFirstFrame = (fn: () => void) => {
  if (firstFrameShown) fn();
  else afterFirstFrame.push(fn);
};
const markFirstFrameShown = () => {
  if (firstFrameShown) return;
  firstFrameShown = true;
  // the next task, so the frame that set "ready" is not held up
  window.setTimeout(() => {
    for (const fn of afterFirstFrame.splice(0)) fn();
  }, 0);
};

// Called first thing on page load (main.tsx): the map worker loads and
// fetches the map world while the app starts up.
export function warmDriveMap() {
  if (virtualRoad.enabled && mapRendererVersion() === "v2") warmMapWorker();
}

// Starts the map build (worker) and the car images before the layer mounts:
// called with /runtime-config, so the first frame does not wait for the
// app to mount first. `later`: a view the screen switches to on `start`
// (A/B B slots: 2D -> 3D), built after the first view is on screen so it
// never competes with it.
export function preloadDriveMap(view: "3d" | "2d", options: { playbackStartMs?: number; later?: boolean } = {}) {
  if (!virtualRoad.enabled || mapRendererVersion() !== "v2") return;
  const run = () => {
    preloadMapScene(view, isWallMode(), mapSceneOptions(options.playbackStartMs ?? 0));
    for (const url of [vehicleIconUrl, vehicleAngledUrl, vehicleAngledMirroredUrl]) void loadImage(url).catch(() => {});
  };
  if (options.later) runAfterFirstFrame(run);
  else run();
}

// Virtual road surface (drawn instead of a map): ground, highway lanes, the
// exit ramp that splits off to the right, and the lane markings, all built
// from the same lane/exit geometry the cars follow, in the fixed metric frame
// around the course start.
function buildVirtualRoad(origin: LatLng, view: "3d" | "2d") {
  const group = new Group();
  const { colors } = virtualRoad;
  const laneWidth = drive3d.lanes.widthMeters;
  // Starts well behind the start position, so the stopped car on the home
  // screen also has road behind it.
  const from = -400;
  const to = virtualRoad.lengthMeters;
  const material = (color: string) => new MeshBasicMaterial({ color, side: DoubleSide });
  const strip = (
    a: number,
    b: number,
    left: (d: number) => number,
    right: (d: number) => number,
    z: number,
    color: string,
    step = 2,
  ) => {
    const positions: number[] = [];
    const index: number[] = [];
    const count = Math.max(1, Math.ceil((b - a) / step));
    for (let i = 0; i <= count; i++) {
      const d = Math.min(b, a + i * step);
      const l = poseAtLateral(d, left(d), origin);
      const r = poseAtLateral(d, right(d), origin);
      positions.push(l.x, l.y, z, r.x, r.y, z);
      if (i < count) {
        const k = i * 2;
        index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setIndex(index);
    return new Mesh(geometry, material(color));
  };
  // Markings a bit wider on the 2D map so they read at map scale.
  const half = (view === "2d" ? map2d.lineWidthMeters : virtualRoad.lineWidthMeters) / 2;
  const line = (a: number, b: number, at: (d: number) => number, z = 0.02) =>
    strip(a, b, (d) => at(d) - half, (d) => at(d) + half, z, colors.line);
  const dashed = (at: (d: number) => number, start = from) => {
    const positions: number[] = [];
    const index: number[] = [];
    for (let s = start; s < to; s += virtualRoad.dashMeters + virtualRoad.gapMeters) {
      const e = s + virtualRoad.dashMeters;
      const k = positions.length / 3;
      for (const d of [s, e]) {
        const l = poseAtLateral(d, at(d) - half, origin);
        const r = poseAtLateral(d, at(d) + half, origin);
        positions.push(l.x, l.y, 0.02, r.x, r.y, 0.02);
      }
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setIndex(index);
    return new Mesh(geometry, material(colors.line));
  };

  const highwayLeft = (d: number) => laneLateralMeters(d, drive3d.lanes.leftmostLane) - laneWidth / 2;
  const highwayRight = (d: number) => laneLateralMeters(d, drive3d.lanes.rightmostLane) + laneWidth / 2;
  const rampCentre = (d: number) => egoLateralMeters(d, drive3d.laneChange.toLane, true);
  const exitStart = drive3d.exit.startMeters;
  // Where the ramp lane has fully left the highway (its left edge clears the
  // highway's right edge): the gore starts here.
  let goreStart = exitStart;
  while (goreStart < to && rampCentre(goreStart) - laneWidth / 2 < highwayRight(goreStart)) goreStart += 1;

  const shoulder = virtualRoad.shoulderMeters;
  // After the exit: extra lanes open on the left of the ramp (the ego stays in
  // the right lane) and a wide paved shoulder on its right, for pulling over.
  const { afterExit } = drive3d;
  const rampLeft = (d: number) =>
    rampCentre(d) - laneWidth / 2 - afterExit.extraLanesLeft * laneWidth * afterExitWidening(d);
  const rampRight = (d: number) => rampCentre(d) + laneWidth / 2;
  const rampShoulder = (d: number) => shoulder + (afterExit.shoulderMeters - shoulder) * afterExitWidening(d);
  const widened = afterExit.widenFromMeters + afterExit.widenOverMeters;
  group.add(strip(from - 300, to + 300, () => -400, () => 400, -0.05, view === "2d" ? map2d.colors.land : colors.ground, 50));
  group.add(strip(from, to, (d) => highwayLeft(d) - shoulder, (d) => highwayRight(d) + shoulder, 0, colors.road));
  group.add(strip(exitStart, to, (d) => rampLeft(d) - shoulder, (d) => rampRight(d) + rampShoulder(d), 0.005, colors.road));
  group.add(line(from, to, highwayLeft));
  group.add(line(from, to, highwayRight));
  group.add(line(exitStart, to, rampRight));
  if (goreStart < to) group.add(line(goreStart, to, rampLeft));
  for (let lane = drive3d.lanes.leftmostLane; lane < drive3d.lanes.rightmostLane; lane++) {
    group.add(dashed((d) => laneLateralMeters(d, lane) + laneWidth / 2));
  }
  for (let k = 1; k <= afterExit.extraLanesLeft; k++) {
    group.add(dashed((d) => rampCentre(d) + laneWidth / 2 - k * laneWidth, widened));
  }
  const leftEdge = (d: number) => highwayLeft(d) - shoulder;
  const rightEdge = (d: number) =>
    d >= exitStart ? Math.max(highwayRight(d) + shoulder, rampRight(d) + rampShoulder(d)) : highwayRight(d) + shoulder;
  group.add(view === "2d"
    ? buildCity2d(origin, leftEdge, rightEdge, from, to)
    : buildRoadsideBuildings(origin, leftEdge, rightEdge));
  return group;
}

// Same seed every time, so the buildings are always in the same places.
function mulberry32(seed: number) {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Low-poly blocks on both sides of the road (as in the earlier 3D test view):
// random footprint, height and setback, light grey-blue shades, kept clear of
// the highway and of the exit ramp on the right.
function buildRoadsideBuildings(origin: LatLng, leftEdge: (d: number) => number, rightEdge: (d: number) => number) {
  const { buildings } = virtualRoad;
  const random = mulberry32(buildings.seed);
  const blocks: { d: number; lateral: number; w: number; depth: number; h: number; shade: number }[] = [];
  for (let d = -380; d < virtualRoad.lengthMeters; d += buildings.spacingMeters + random() * buildings.spacingJitterMeters) {
    for (const side of [-1, 1]) {
      const w = 10 + random() * 16;
      const depth = 10 + random() * 16;
      const h = buildings.minHeightMeters + random() * random() * buildings.extraHeightMeters;
      const setback = buildings.minSetbackMeters + random() * buildings.setbackJitterMeters;
      // Keep the whole footprint clear of the road edge along its length.
      const edge = side < 0
        ? Math.min(leftEdge(d - depth / 2), leftEdge(d + depth / 2))
        : Math.max(rightEdge(d - depth / 2), rightEdge(d + depth / 2));
      const lateral = side < 0 ? edge - setback - w / 2 : edge + setback + w / 2;
      blocks.push({ d, lateral, w, depth, h, shade: 0.6 + random() * 0.16 });
    }
  }
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: 0xffffff }), blocks.length);
  const dummy = new Object3D();
  const color = new Color();
  blocks.forEach((block, index) => {
    const pose = poseAtLateral(block.d, block.lateral, origin);
    dummy.position.set(pose.x, pose.y, block.h / 2);
    dummy.rotation.set(0, 0, -pose.headingRad);
    dummy.scale.set(block.w, block.depth, block.h);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    color.setRGB(block.shade, block.shade + 0.01, block.shade + 0.03);
    mesh.setColorAt(index, color);
  });
  return mesh;
}

// Car images and their baked sprites are kept for the page: a remount (the
// next drive, or a wall B screen switching from the 2D to the 3D view) does
// not decode and bake them again.
const images = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string) {
  let p = images.get(url);
  if (!p) {
    const image = new Image();
    image.src = url;
    p = image.decode().then(() => image);
    p.catch(() => images.delete(url));
    images.set(url, p);
  }
  return p;
}

// The source icon is large; bake one downscaled colour copy and one grey copy
// once, instead of scaling/filtering the full-size image every frame.
const bakedSprites = new Map<string, string>();
function bakeSprite(image: HTMLImageElement, gray?: number) {
  const key = `${image.src}|${gray ?? ""}`;
  const cached = bakedSprites.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = vehicle.spriteWidthPx;
  canvas.height = Math.round(vehicle.spriteWidthPx * image.naturalHeight / image.naturalWidth);
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (gray !== undefined) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = Math.min(255, (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * gray);
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    context.putImageData(pixels, 0, 0);
  }
  const src = canvas.toDataURL("image/png");
  bakedSprites.set(key, src);
  return src;
}

function createSprite(parent: HTMLElement, src: string) {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  img.className = "drive-3d-car";
  parent.append(img);
  return img;
}

// Ego-lane highlight: a ribbon on the road surface that fades out ahead. On the
// 2D map it is the solid route line instead (fixed colour, no fade).
function createLaneRibbon(view: "3d" | "2d") {
  const solid = view === "2d";
  const aheadMeters = solid ? map2d.route.aheadMeters : laneHighlight.aheadMeters;
  const halfWidthMeters = solid ? map2d.route.widthMeters / 2 : laneHighlight.halfWidthMeters;
  const step = 2.5;
  const count = Math.ceil(aheadMeters / step) + 1;
  const positions = new Float32Array(count * 6);
  const alpha = new Float32Array(count * 2);
  const index: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    alpha[i * 2] = alpha[i * 2 + 1] = solid ? 1 : laneHighlight.maxOpacity * (1 - t) * Math.min(1, i / 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("alpha", new BufferAttribute(alpha, 1));
  geometry.setIndex(index);
  // The 2D route line is a plain solid colour (same colour handling as the
  // road meshes, so it matches the map style exactly).
  const mesh = new Mesh(geometry, solid ? new MeshBasicMaterial({
    color: map2d.route.color,
    side: DoubleSide,
  }) : new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      color: { value: new Color(laneHighlight.color) },
      opacityScale: { value: 1 },
    },
    vertexShader:
      "attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader:
      "uniform vec3 color; uniform float opacityScale; varying float vA; void main(){ gl_FragColor = vec4(color, vA * opacityScale); }",
  }));
  // `lateralAt` gives the planned lateral position of the route at a distance
  // along the course, so the highlight can bend into the exit lane ahead.
  const update = (
    fromDistance: number,
    lateralAt: (distanceMeters: number) => number,
    anchor: { lat: number; lng: number },
  ) => {
    for (let i = 0; i < count; i++) {
      const d = fromDistance + i * step;
      const p = poseAtLateral(d, lateralAt(d), anchor);
      const rx = Math.cos(p.headingRad) * halfWidthMeters;
      const ry = -Math.sin(p.headingRad) * halfWidthMeters;
      positions.set([p.x - rx, p.y - ry, 0.12, p.x + rx, p.y + ry, 0.12], i * 6);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeBoundingSphere();
  };
  return { mesh, update, material: mesh.material as ShaderMaterial };
}

export default function Drive3DLayer({
  playbackKey,
  playbackStartMs,
  followingAlertActive,
  followingDistanceEnabled = true,
  icjcActive,
  playbackEndMs,
  onGuidanceChange,
  onProgressChange,
  onIcjcApproach,
  onFollowingGapChange,
  onPlaybackStop,
  onStoppedForNotice,
  onStatusChange,
  paused = false,
  layout = "driving",
  stopRequested = false,
  resumeRequested = false,
  view = "3d",
  beginnerCare = false,
  beginnerCareRefs,
}: Drive3DLayerProps) {
  // Wall mode: each iframe is only 640×360 (or a 4K wall cell), so render at
  // the displayed cell resolution instead of the full 1920×1080 design stage.
  const wallMode = isWallMode();
  // Read inside the frame loop so pausing/resuming never restarts the drive.
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const callbacksRef = useRef({ onGuidanceChange, onProgressChange, onIcjcApproach, onFollowingGapChange, onPlaybackStop, onStoppedForNotice });
  callbacksRef.current = { onGuidanceChange, onProgressChange, onIcjcApproach, onFollowingGapChange, onPlaybackStop, onStoppedForNotice };
  // Read inside the frame loop so toggling it never restarts the drive.
  const alertActiveRef = useRef(followingAlertActive);
  alertActiveRef.current = followingAlertActive;
  const followingDistanceEnabledRef = useRef(followingDistanceEnabled);
  followingDistanceEnabledRef.current = followingDistanceEnabled;
  const icjcActiveRef = useRef(icjcActive);
  icjcActiveRef.current = icjcActive;
  const stopRequestedRef = useRef(stopRequested);
  stopRequestedRef.current = stopRequested;
  const resumeRequestedRef = useRef(resumeRequested);
  resumeRequestedRef.current = resumeRequested;
  const beginnerCareRef = useRef(beginnerCare);
  beginnerCareRef.current = beginnerCare;
  const careRefsRef = useRef(beginnerCareRefs);
  careRefsRef.current = beginnerCareRefs;
  const outerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const carsRef = useRef<HTMLDivElement>(null);
  const [status, setStatusState] = useState<Drive3DStatus>("loading");
  const onStatusRef = useRef(onStatusChange);
  onStatusRef.current = onStatusChange;

  // Fixed design stage scaled to the map area, so the framing (lanes across
  // the screen, car size, car position) is identical at any window size.
  useEffect(() => {
    const outer = outerRef.current;
    const stageEl = stageRef.current;
    if (!outer || !stageEl) return;
    // Cover the area (the home panel is taller than the driving band) and keep
    // the stage centred, so the car stays in the middle of the screen.
    const fit = () => {
      const k = Math.max(outer.clientWidth / stage.width, outer.clientHeight / stage.height);
      const x = (outer.clientWidth - stage.width * k) / 2;
      const y = (outer.clientHeight - stage.height * k) / 2;
      stageEl.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // Virtual road: the road surface is drawn here with three.js, so no map
    // tiles, API key or network are needed. Otherwise the Google vector map
    // provides the road and the camera.
    const virtual = virtualRoad.enabled;
    const apiKey = virtual ? "" : googleMapsApiKey() ?? "";
    const mapEl = mapRef.current;
    const carsEl = carsRef.current;
    const stageEl = stageRef.current;
    if (!mapEl || !carsEl || !stageEl) return;
    if (!virtual && !apiKey) {
      onStatusRef.current?.("failed");
      setStatusState("failed");
      return;
    }

    let cancelled = false;
    const mountedAt = performance.now();
    let frame: number | null = null;
    let overlay: google.maps.WebGLOverlayView | null = null;
    let ownRenderer: WebGLRenderer | null = null;
    let mapScene: MapScene | null = null;
    let view2d: Map2dView | null = null;
    // v2 3D map: the cars as 3D models and the route overlays painted on the
    // road (app/map/vehicles3d.ts, routeOverlay3d.ts), in the map world frame.
    let vehicles3d: Vehicles3d | null = null;
    let route3d: RouteOverlay3d | null = null;
    let overlayRoot: Group | null = null;
    const sprites: HTMLImageElement[] = [];
    let disposeCare: (() => void) | null = null;
    const setStatus = (value: Drive3DStatus) => {
      setStatusState(value);
      onStatusRef.current?.(value);
    };
    setStatus("loading");

    // The 2D map view is only drawn on the virtual road.
    const is2d = view === "2d" && virtual;
    if (!virtual) configureGoogleMaps(apiKey, [googleMapId(), googleMapId3d()]);

    // Map renderer v2: the map world and its meshes load in parallel with the
    // car images (built once per page and view, reused by later mounts;
    // usually already started by preloadDriveMap).
    const screenPxScale = wallMode ? 1920 / Math.max(320, window.innerWidth) : 1;
    const mapPromise = virtual && mapRendererVersion() === "v2"
      ? loadMapScene(is2d ? "2d" : "3d", wallMode, mapSceneOptions(playbackStartMs))
      : null;
    // Do not leave a failed map load as an unhandled rejection (the IIFE
    // below awaits it and reports the failure).
    mapPromise?.catch(() => {});

    void (async () => {
      const [icon, iconAngled, iconAngledMirrored] = await Promise.all([
        loadImage(vehicleIconUrl),
        loadImage(vehicleAngledUrl),
        loadImage(vehicleAngledMirroredUrl),
      ]);
      if (cancelled) return;
      // Baked while the map builds in its worker (the page is idle then).
      const egoSrc = bakeSprite(icon);
      const trafficSrc = bakeSprite(icon, vehicle.trafficGray);
      const trafficAngledSrc = bakeSprite(iconAngled, vehicle.trafficGray);
      const trafficAngledMirroredSrc = bakeSprite(iconAngledMirrored, vehicle.trafficGray);
      // A map that fails to load falls back to the v1 road (never no road).
      const loadedMap = mapPromise
        ? await mapPromise.catch((error: unknown) => {
          console.warn("[IVI MOCK] map renderer v2 failed; drawing the v1 road.", error);
          return null;
        })
        : null;
      if (cancelled) return;

      let map: google.maps.Map | null = null;
      let WebGLOverlay: typeof google.maps.WebGLOverlayView | null = null;
      if (!virtual) {
        const { Map, WebGLOverlayView } = await importLibrary("maps");
        if (cancelled) return;
        WebGLOverlay = WebGLOverlayView;
        map = new Map(mapEl, {
          center: pointAlongCourse(distanceAtSeconds(playbackStartMs / 1000)),
          zoom: 21,
          tilt: stage.tiltDeg,
          heading: courseHeadingDeg,
          mapId: googleMapId3d(),
          disableDefaultUI: true,
          gestureHandling: "none",
          keyboardShortcuts: false,
          clickableIcons: false,
          backgroundColor: "#e5e3df",
        });
        map.controls[google.maps.ControlPosition.BOTTOM_RIGHT].push(createAttributionControl());

        // Driving the camera before the map settles on its renderer can make it
        // fall back to a flat raster map, which cannot host the 3D overlay.
        while (!cancelled && map.getRenderingType() === google.maps.RenderingType.UNINITIALIZED) {
          await new Promise((resolve) => window.setTimeout(resolve, 100));
        }
        if (cancelled) return;
        if (map.getRenderingType() !== google.maps.RenderingType.VECTOR) {
          console.warn("[IVI MOCK] 3D driving view needs a vector map (WebGL); keeping the 2D map.");
          setStatus("failed");
          return;
        }
      }

      // Fixed by side only (never by distance): cars left of the ego (screen
      // centre) use the angled image, cars right of it the mirrored one, and the
      // car in the ego's own lane keeps the rear view. Within half a lane the
      // previous choice is kept, so a car never flips while lanes are crossed.
      const sameLaneMeters = drive3d.lanes.widthMeters / 2;
      const spriteFor = (lateralFromEgo: number, previous: string | undefined) => {
        if (lateralFromEgo <= -sameLaneMeters) return trafficAngledSrc;
        if (lateralFromEgo >= sameLaneMeters) return trafficAngledMirroredSrc;
        return previous ?? trafficSrc;
      };
      const ego = createSprite(carsEl, egoSrc);
      ego.style.zIndex = "10000";
      sprites.push(ego);
      const traffic = createTraffic().map((car) => {
        const el = createSprite(carsEl, trafficSrc);
        sprites.push(el);
        return { car, el };
      });
      // No car sprites on the 2D map (the puck marks the car); the traffic
      // still runs underneath for the lead car of the following-distance script.
      if (is2d) for (const el of sprites) el.style.display = "none";
      const iconAspect = icon.naturalHeight / icon.naturalWidth;

      const scene = new Scene();
      const camera = new PerspectiveCamera();
      const ribbon = createLaneRibbon(is2d ? "2d" : "3d");
      ribbon.mesh.visible = is2d || laneHighlight.enabled;
      scene.add(ribbon.mesh);
      // B (Beginner Care) scene parts: always built on the 3D view, shown only
      // while `beginnerCareRef` is on.
      const care = drive3d.distanceStages.beginnerCare;
      // B (p1 and B slots): road chevrons only for the following-distance
      // warning; the IC/JC cue has no chevrons (only its target lane).
      // v2 3D map: the route band, lane highlight and following-distance
      // chevrons come from routeOverlay3d, so neither the v1 lead-car cue nor
      // the IC/JC cue is built (the map draws the IC/JC target lane).
      const v2three = !!loadedMap && !is2d;
      const leadCue = is2d || v2three ? null : createLeadCarCue(scene, carsEl, [
        { src: trafficSrc, image: icon },
        { src: trafficAngledSrc, image: iconAngled },
        { src: trafficAngledMirroredSrc, image: iconAngledMirrored },
      ]);
      const icjcCue = is2d || v2three ? null : createIcJcCue(scene);
      disposeCare = () => {
        leadCue?.dispose();
        icjcCue?.dispose();
      };
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

      let renderer: WebGLRenderer | null = null;
      // Virtual road: own renderer, the road meshes and a camera that follows
      // the car, all in one fixed metric frame around the course start. The
      // v2 map uses its own 3D camera (config/map-v2.json camera3d: low and
      // far, sky at the top); the v1 road keeps the earlier one.
      const origin = pointAlongCourse(0);
      const cam3d = loadedMap && !is2d ? mapV2.camera3d : null;
      const viewCamera = cam3d
        ? new PerspectiveCamera(cam3d.fovDeg, stage.width / stage.height, cam3d.nearMeters, cam3d.farMeters)
        : new PerspectiveCamera(virtualRoad.fovDeg, stage.width / stage.height, 0.5, 1500);
      viewCamera.up.set(0, 0, 1);
      // 2D map: straight down from a fixed height, the field of view set so the
      // ground is at the fixed map scale.
      const mapCamera = new PerspectiveCamera(
        2 * Math.atan(stage.height / 2 * map2dMetersPerStagePx / map2d.cameraHeightMeters) * 180 / Math.PI,
        stage.width / stage.height,
        1,
        map2d.cameraHeightMeters * 4,
      );
      if (virtual) {
        try {
          ownRenderer = new WebGLRenderer({ antialias: true });
        } catch (error) {
          console.warn("[IVI MOCK] WebGL is not available; keeping the 2D map.", error);
          setStatus("failed");
          return;
        }
        renderer = ownRenderer;
        const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
        const wallScale = wallMode
          ? Math.min(1, Math.max(320, window.innerWidth) / stage.width)
          : 1;
        const renderWidth = Math.max(1, Math.round(stage.width * wallScale));
        const renderHeight = Math.max(1, Math.round(stage.height * wallScale));
        renderer.setPixelRatio(wallMode ? Math.min(1.5, dpr) : dpr * virtualRoad.renderScale);
        renderer.setSize(renderWidth, renderHeight, false);
        renderer.domElement.className = "drive-3d-canvas";
        mapEl.append(renderer.domElement);
        if (loadedMap) {
          // v2 map: map meshes, sky / ground, fog and the render-method light
          // rig. In 3D the v2 cars, route band and chevrons (below) replace
          // the car sprites, the v1 ribbon and the v1 lead-car cue.
          mapScene = loadedMap;
          mapScene.install(scene, renderer);
          stageEl.dataset.mapRenderer = "v2";
          if (!is2d) {
            // Same fixed course-heading rotation as the map root.
            overlayRoot = new Group();
            overlayRoot.rotation.z = -courseHeadingDeg * Math.PI / 180;
            route3d = createRouteOverlay3d({ wall: wallMode });
            overlayRoot.add(route3d.root);
            // ?cars=off: no cars at all (diagnostic, e.g. wall cost of the cars)
            const carsOff = new URLSearchParams(window.location.search).get("cars") === "off";
            if (mapScene.vehicles && !carsOff) {
              vehicles3d = createVehicles3d(mapScene.vehicles.cars, mapScene.vehicles.traffic, wallMode);
              overlayRoot.add(vehicles3d.root);
            }
            if (vehicles3d || carsOff) for (const el of sprites) el.style.display = "none";
            scene.add(overlayRoot);
            ribbon.mesh.visible = false;
            // Start compiling the lit car shaders now (parallel compile where
            // the browser has it), not on the first frame.
            if (vehicles3d) renderer.compileAsync(scene, viewCamera).catch(() => {});
            (window as { __vehicles3dStats?: () => unknown }).__vehicles3dStats = () => ({
              ...vehicles3d?.stats(), ...route3d?.stats(),
            });
            // verification: traffic speeds / cars around the ego
            (window as { __traffic?: unknown }).__traffic = {
              speedTable: (y0: number, y1: number) => vehicles3d?.speedTable(y0, y1),
              carsNear: (y0: number, y1: number) => vehicles3d?.carsNear(y0, y1),
            };
          }
          (window as { __mapStats?: unknown }).__mapStats = mapScene.stats;
          // 2D: heading-up camera, route line, labels, puck and pill.
          if (is2d && mapScene.labelWorld) {
            view2d = await createMap2dView(mapScene.labelWorld, scene, {
              wall: wallMode,
              stageWidth: stage.width,
              stageHeight: stage.height,
              pixelScale: renderer.getPixelRatio() * renderWidth / stage.width,
              metersPerScreenPx: mapV2.camera2d.metersPerDesignPx * screenPxScale,
              courseHeadingRad: courseHeadingDeg * Math.PI / 180,
            });
            if (cancelled) {
              view2d.dispose();
              view2d = null;
              return;
            }
            ribbon.mesh.visible = false;
            (window as { __map2dStats?: () => unknown }).__map2dStats = () => view2d?.stats();
          }
        } else {
          if (is2d) {
            scene.background = new Color(map2d.colors.land);
          } else {
            scene.background = new Color(virtualRoad.colors.fog);
            scene.fog = new Fog(virtualRoad.colors.fog, virtualRoad.fogNearMeters, virtualRoad.fogFarMeters);
          }
          scene.add(buildVirtualRoad(origin, is2d ? "2d" : "3d"));
          // Lights only shade the buildings (the road uses unlit colours). Up is +z.
          const sky = new HemisphereLight(0xffffff, 0x8a94a3, 0.9);
          sky.position.set(0, 0, 1);
          scene.add(sky);
          scene.add(new AmbientLight(0xffffff, 0.25));
          const sun = new DirectionalLight(0xffffff, 1.1);
          sun.position.set(-40, 30, 80);
          scene.add(sun);
          stageEl.dataset.mapRenderer = "v1";
        }
      }

      // Scenario time runs from when the drive started (layer mount, or the moment
      // it is un-paused), so the car is where it should be even if the map took a
      // moment to load. While paused the car stays at the start position.
      let runStartedAt: number | null = pausedRef.current ? null : mountedAt;
      let pausedSince: number | null = null;
      let pausedTotal = 0;
      let frozenSeconds = playbackStartMs / 1000;
      let egoDistance = distanceAtSeconds(playbackStartMs / 1000);
      let clock = 0;
      let alertStartedAt: number | null = null;
      let alertEndedAt: number | null = null;
      let gapAtAlertEnd = 0;
      let wasAlertActive = false;
      // Last gap reported to the card (undefined: nothing reported yet).
      let reportedGap: number | null | undefined;
      // B: card stage this frame, danger breathing, lead-car minimum opacity
      // after the alert.
      let careStage: DistanceStage | null = null;
      let dangerStartClock: number | null = null;
      let ringAligned = false;
      let breath = { rise: 0, level: 1, pulse: 1 };
      let leadAlertEndClock: number | null = null;
      let frameDt = 0;
      const cueFrame: LeadCueSceneFrame = {
        stage: null, dt: 0, egoDistance: 0, egoLateral: 0, anchor: origin, leadGap: null, pulse: 1,
      };
      // v2 3D: route colour stage (set in the tick), the ego heading from its
      // movement, the lead car colour (B).
      let routeStage: DistanceStage = "normal";
      let prevEgo: { x: number; y: number } | null = null;
      let egoYaw = 0;
      const leadTint = new Color(1, 1, 1);
      const leadTintTarget = new Color(1, 1, 1);
      const stageTints = {
        caution: leadTintFor(mapV2.vehicles3d.leadTint.caution),
        danger: leadTintFor(mapV2.vehicles3d.leadTint.danger),
      };
      // Following-distance stage colouring of the lane highlight.
      const stageColors = {
        normal: new Color(drive3d.distanceStages.colors.normal),
        caution: new Color(drive3d.distanceStages.colors.caution),
        danger: new Color(drive3d.distanceStages.colors.danger),
      };
      const leadCar = traffic.find(({ car }) => car.lead)?.car ?? null;
      let egoLane: number = drive3d.lanes.egoLane;
      let laneChangeStart: number | null = null;
      // Scenario time the ego car is fully in `laneChange.toLane` (egoLaneAt
      // reaches it); latched, so the target-lane highlight (v2 routeOverlay3d,
      // v1 icjcCue) fades out once and never comes back (K stop / restart).
      let laneChangeDoneAt: number | null = null;
      let icjcShownAt: number | null = null;
      // Scenario time the car starts braking after the feature-problem notice.
      let brakeFrom: number | null = null;
      let leadPulledAhead = 0;
      // Lateral move (m) from the ego lane onto the shoulder while stopping.
      let pullOver = 0;
      let stoppedNotified = false;
      // Drive resumed after the stop: scenario time the car set off again, and
      // the time shift that puts it back on the normal drive profile after
      // the re-acceleration (same route, later in time).
      let resumeFrom: number | null = null;
      let resumeShift = 0;
      // A second Kill Switch in the same drive: once the first stop-and-resume
      // is over the braking is armed again. `baseShift` is the time shift of the
      // drive profile in force (0 before the first stop, `resumeShift` after it),
      // so the braking / resume maths keep working in profile time.
      let baseShift = 0;
      // pull-in delay after the stop (lateral only), chosen with the traffic
      let resumePullDelay = 0;
      // Latest scenario time, read by the renderer (onDraw).
      let scenarioNow = playbackStartMs / 1000;
      // Home stop (drive-3d.json homeStop, drives from the start only): the
      // car waits on the shoulder and pulls out on start; seconds since the
      // start (0 while waiting) and the lead car's pull-out offset.
      const homeStop = drive3d.homeStop.enabled && playbackStartMs === 0;
      let homeSeconds = 0;
      // pull-out delays chosen at the start (ego, lead), see below
      let homeDelays: [number, number] = [0, 0];
      let leadPull = 0;
      // v2 3D traffic time: runs while driving and on the home screen before
      // the drive (cars pass the waiting car); stops when the drive is paused
      // after it started (destination, report).
      let trafficClock = 0;
      let homeMergeSent = false;
      // Cars to take out before the car pulls out (home start, K resume).
      let pendingMerge: VehicleFrame["merge"] = null;
      let prevLead: { x: number; y: number } | null = null;
      let leadYaw = 0;
      // The ego takes the exit once the IC/JC lane change has begun.
      let takeExit = false;
      const endSeconds = playbackEndMs / 1000;
      const arrivalFromNow = () => new Date(Date.now() + Math.max(0, endSeconds - playbackStartMs / 1000) * 1000);
      let arrivalTime = arrivalFromNow();
      let lastGuidanceKey = "";
      let lastProgressSecond = -1;
      let icjcNotified = playbackStartMs / 1000 > drive3d.guidance.icjcApproachSeconds;
      let stopNotified = false;
      let last = performance.now();
      const started = last;
      const framing = {
        zoom: 21,
        ahead: 10,
        carPx: 0,
        egoYError: 0,
        frozen: false,
      };
      const cars = traffic.map(({ car }) => car);

      const scratch = new Vector4();
      const project = (m: Matrix4, x: number, y: number) => {
        scratch.set(x, y, 0, 1).applyMatrix4(m);
        if (scratch.w <= 0) return null;
        return {
          x: (scratch.x / scratch.w + 1) / 2 * stage.width,
          y: (1 - scratch.y / scratch.w) / 2 * stage.height,
          depth: scratch.w,
        };
      };
      const carWidthPx = (m: Matrix4, pose: GroundPose) => {
        const rx = Math.cos(pose.headingRad) * vehicle.widthMeters / 2;
        const ry = -Math.sin(pose.headingRad) * vehicle.widthMeters / 2;
        const l = project(m, pose.x - rx, pose.y - ry);
        const r = project(m, pose.x + rx, pose.y + ry);
        return l && r ? { px: Math.hypot(r.x - l.x, r.y - l.y), tilt: Math.atan2(r.y - l.y, r.x - l.x) } : null;
      };
      // Sprites are drawn at true scale: car width always matches the lane width.
      // Returns the screen centre and the image size.
      const place = (el: HTMLImageElement, m: Matrix4, pose: GroundPose, opacity: number) => {
        const centre = project(m, pose.x, pose.y);
        const width = carWidthPx(m, pose);
        if (!centre || !width || opacity <= 0.01) {
          el.style.opacity = "0";
          return null;
        }
        const imgW = width.px / vehicle.iconBodyWidthFraction;
        const imgH = imgW * iconAspect;
        el.style.width = `${imgW}px`;
        el.style.height = `${imgH}px`;
        el.style.transform =
          `translate(${centre.x}px, ${centre.y}px) rotate(${width.tilt}rad) translate(${-imgW / 2}px, ${-imgH * vehicle.iconAnchorY}px)`;
        el.style.opacity = String(opacity);
        el.style.zIndex = String(Math.round(10000 - centre.depth * 10));
        return { centre, imgW, imgH };
      };

      // v2 3D map, before rendering: route band (p1 and B, gap stage colour),
      // B lane-change highlight and following-distance chevrons, and the cars.
      const drawV2Overlays = (careOn: boolean, plannedLateral: (d: number) => number) => {
        const stopping = brakeFrom !== null;
        const egoLaneLateral = (d: number) => egoLateralMeters(d, egoLane, takeExit);
        const leadRel = leadCar ? leadCar.rel : null;
        route3d!.updateChevrons({
          dt: frameDt,
          egoDistance,
          laneLateral: egoLaneLateral,
          stage: careOn && !stopping ? careStage : null,
          leadRel,
          reducedMotion,
        });
        route3d!.updateRoute({
          dt: frameDt,
          egoDistance,
          routeLateral: plannedLateral,
          visible: Math.max(0, 1 - pullOver / pullOverOffsetMeters),
          stage: routeStage,
        });
        // IC/JC lane change (B screens: B slot and p1): the whole target lane
        // from the IC/JC guidance until the lane change is complete (the ego
        // car is in the target lane, laneChangeDoneAt), then a short fade
        // (laneHighlightFadeSeconds) and gone for the rest of the drive.
        let laneAmount = 0;
        if (careOn && !stopping) {
          const start = icjcShownAt !== null
            ? Math.min(icjcShownAt, drive3d.guidance.icjcApproachSeconds)
            : scenarioNow >= drive3d.guidance.icjcApproachSeconds ? drive3d.guidance.icjcApproachSeconds : null;
          const end = laneChangeDoneAt ?? Infinity;
          const fade = mapV2.route3d.laneHighlightFadeSeconds;
          if (start !== null && scenarioNow >= start) {
            laneAmount = smoothStep((scenarioNow - start) / fade) * (1 - smoothStep((scenarioNow - end) / fade));
          }
        }
        route3d!.updateLaneHighlight({
          egoDistance,
          laneLateral: (d) => egoLateralMeters(d, drive3d.laneChange.toLane, true),
          amount: laneAmount,
        });
        if (!vehicles3d) return;
        // ego: real position (pull-over included), heading from its movement
        const ex = egoLateralMeters(egoDistance, egoLane, takeExit) + pullOver;
        const ey = egoDistance;
        // pulling out from the home shoulder: a larger heading limit
        const homeMerge = drive3d.homeStop;
        const yawLimit = homeStop && homeSeconds < homeMerge.egoMerge[0] + homeMerge.egoMerge[1] + homeMerge.maxDelaySeconds + 0.5
          ? homeMerge.maxYawRad : 0.12;
        let egoV = 0;
        if (prevEgo) {
          const dy = ey - prevEgo.y;
          const target = dy > 0.004 ? Math.max(-yawLimit, Math.min(yawLimit, Math.atan2(-(ex - prevEgo.x), dy))) : 0;
          egoYaw += (target - egoYaw) * Math.min(1, frameDt * 6);
          if (frameDt > 0) egoV = Math.max(0, dy / frameDt);
        }
        prevEgo = { x: ex, y: ey };
        // lead car (the following-distance script): white clay, coloured on B
        // in caution / danger; until the ego is well past the exit
        let lead = null;
        if (leadCar && egoDistance < 700 && !stopping) {
          const ld = egoDistance + leadCar.rel;
          // On the map's lane 3 (A-N lane index 2; the straight scenario lane
          // up to the exit, then it follows the expressway's bend instead of
          // running straight across it) + its pull-out from the home shoulder.
          const laneX = (y: number) => vehicles3d!.laneX("AN2", y) ?? laneLateralMeters(y, leadCar.lane);
          const lx = laneX(ld) + leadPull;
          let lyaw = Math.atan2(-(laneX(ld + 3) - laneX(ld - 3)), 6);
          let leadV = egoV;
          if (prevLead) {
            const dy = ld - prevLead.y;
            if (frameDt > 0) leadV = Math.max(0, dy / frameDt);
            if (leadPull > 0.001 || Math.abs(leadYaw) > 0.002) {
              const target = dy > 0.004 ? Math.max(-yawLimit, Math.min(yawLimit, Math.atan2(-(lx - prevLead.x), dy))) : 0;
              leadYaw += (target - leadYaw) * Math.min(1, frameDt * 6);
              lyaw += leadYaw;
            }
          }
          prevLead = { x: lx, y: ld };
          const hot = careOn && (careStage === "caution" || careStage === "danger") ? careStage : null;
          if (hot) leadTintTarget.copy(stageTints[hot]);
          else leadTintTarget.setRGB(1, 1, 1);
          if (reducedMotion) leadTint.copy(leadTintTarget);
          else leadTint.lerp(leadTintTarget, Math.min(1, frameDt / 0.3));
          lead = { x: lx, y: ld, yaw: lyaw, tint: leadTint, v: leadV };
        } else {
          prevLead = null;
        }
        // the lane-change target lane is cleared ahead of time (from the
        // IC/JC guidance or traffic3d.ego.softLeadSeconds before the scripted lane change)
        const lc = drive3d.laneChange;
        const egoSoftX = lc.enabled && laneChangeDoneAt === null && !stopping &&
          (icjcShownAt !== null || scenarioNow >= lc.startScenarioSeconds - mapV2.traffic3d.ego.softLeadSeconds)
          ? laneLateralMeters(egoDistance, lc.toLane) : null;
        vehicles3d.update({ t: trafficClock, ego: { x: ex, y: ey, yaw: egoYaw, v: egoV }, lead, egoSoftX, merge: pendingMerge });
        pendingMerge = null;
      };

      // One rendered frame: route highlight, road (virtual) or overlay (map),
      // then the car sprites. `m` maps the frame of `anchor` to clip space.
      const drawFrame = (m: Matrix4, anchor: LatLng, ownCamera: Camera | null) => {
        if (!renderer) return;
        // Route ahead of the car. Once the IC/JC guidance is shown, it follows
        // the planned lane change and exit instead of the current lane, so it
        // already points to the right lane and the ramp.
        const guidanceShown =
          scenarioNow >= drive3d.guidance.icjcApproachSeconds || icjcShownAt !== null;
        const plannedStart = laneChangeStart ?? (!guidanceShown || !drive3d.laneChange.enabled
          ? null
          : icjcShownAt !== null
            ? Math.min(drive3d.laneChange.startScenarioSeconds, icjcShownAt + drive3d.laneChange.afterGuidanceSeconds)
            : drive3d.laneChange.startScenarioSeconds);
        const plannedLateral = (d: number) => {
          if (plannedStart === null) return egoLateralMeters(d, egoLane, takeExit);
          const lane = egoLaneAt(secondsAtDistance(d), plannedStart);
          return egoLateralMeters(d, lane, true);
        };
        if ((is2d && !view2d) || (!is2d && laneHighlight.enabled && !route3d)) {
          ribbon.update(egoDistance + (is2d ? 0 : 3), plannedLateral, anchor);
        }
        // B scene parts (road meshes) before rendering.
        const careOn = beginnerCareRef.current && !is2d;
        // v1 cue: same rule as v2, off once the lane change is complete.
        icjcCue?.updateScene(careOn && laneChangeDoneAt === null ? careRefsRef.current?.icjcStage.current ?? null : null, {
          dt: frameDt,
          egoDistance,
          anchor,
        });
        if (leadCue) {
          cueFrame.stage = careOn ? careStage : null;
          cueFrame.dt = frameDt;
          cueFrame.egoDistance = egoDistance;
          cueFrame.egoLateral = egoLateralMeters(egoDistance, egoLane, takeExit);
          cueFrame.anchor = anchor;
          // Drawn (eased) lead car position, so a chevron never reaches it.
          cueFrame.leadGap = leadCar ? leadCar.rel - drive3d.leadCar.carLengthMeters : null;
          cueFrame.pulse = breath.pulse;
          leadCue.updateScene(careOn, cueFrame);
        }
        if (route3d) drawV2Overlays(careOn, plannedLateral);
        if (ownCamera) {
          renderer.render(scene, ownCamera);
        } else {
          camera.projectionMatrix = m;
          renderer.render(scene, camera);
          renderer.resetState();
        }

        if (is2d) {
          view2d?.renderOverlay(renderer);
          return;
        }
        // v2 3D cars are in the scene (no sprites).
        if (vehicles3d || (route3d && sprites[0]?.style.display === "none")) return;
        const egoPose = poseAtLateral(egoDistance, egoLateralMeters(egoDistance, egoLane, takeExit) + pullOver, anchor);
        const egoScreen = place(ego, m, egoPose, 1);
        ego.style.zIndex = "10000";
        framing.carPx = carWidthPx(m, egoPose)?.px ?? 0;
        if (egoScreen) framing.egoYError = (stage.egoScreenY * stage.height - egoScreen.centre.y) / stage.height;

        const egoLateral = egoLateralMeters(egoDistance, egoLane, takeExit);
        // B: the lead car stays visible (at least `leadMinOpacity`) while the
        // alert is shown, easing back after it. Visual only: the lane colour
        // and the stage still use trafficOpacity (leadInLane in the tick).
        const leadFloor = !careOn
          ? 0
          : alertActiveRef.current
            ? care.leadMinOpacity
            : leadAlertEndClock === null
              ? 0
              : care.leadMinOpacity * Math.max(0, 1 - (clock - leadAlertEndClock) / care.leadRestoreSeconds);
        for (const { car, el } of traffic) {
          const distance = egoDistance + car.rel;
          const visible = drive3d.traffic.enabled && distance >= 0;
          // Traffic, including the lead car, only appears when close.
          let opacity = trafficOpacity(car.rel) * trafficVisibilityAfterExit(egoDistance, takeExit);
          if (car.lead) opacity = Math.max(opacity, leadFloor);
          const pose = poseAt(distance, car.lane, anchor);
          // `dataset.src` keeps the grey sprite (it decides the side view);
          // the B lead car may show a darker neutral copy of it.
          const src = spriteFor(laneLateralMeters(distance, car.lane) - egoLateral, el.dataset.src);
          if (el.dataset.src !== src) el.dataset.src = src;
          const shown = car.lead && leadCue ? leadCue.spriteFor(src, cueFrame.stage) : src;
          if (el.dataset.shown !== shown) {
            el.src = shown;
            el.dataset.shown = shown;
          }
          place(el, m, pose, visible ? opacity : 0);
        }
      };

      if (!virtual && map && WebGLOverlay) {
        overlay = new WebGLOverlay();
        overlay.onAdd = () => {};
        overlay.onRemove = () => {};
        overlay.onContextRestored = ({ gl }) => {
          renderer = new WebGLRenderer({ canvas: gl.canvas, context: gl, ...gl.getContextAttributes() });
          renderer.autoClear = false;
        };
        overlay.onDraw = ({ transformer }) => {
          const anchor = pointAlongCourse(egoDistance);
          const m = new Matrix4().fromArray(
            transformer.fromLatLngAltitude({ lat: anchor.lat, lng: anchor.lng, altitude: 0 }),
          );
          drawFrame(m, anchor, null);
          overlay?.requestRedraw();
        };
        overlay.setMap(map);
      }

      // Virtual camera: fixed pitch, placed so the car is `viewWidthAtEgoMeters`
      // wide on screen and sits at `egoScreenY` (same framing as the map view).
      const pitch = (cam3d ? cam3d.pitchDeg : 90 - stage.tiltDeg) * Math.PI / 180;
      const halfFov = Math.tan((cam3d ? cam3d.fovDeg : virtualRoad.fovDeg) * Math.PI / 360);
      const belowAxis = Math.atan((2 * (cam3d ? cam3d.egoScreenY : stage.egoScreenY) - 1) * halfFov);
      const depthToEgo = cam3d
        ? cam3d.depthToEgoMeters
        : stage.viewWidthAtEgoMeters / 2 / (halfFov * (stage.width / stage.height));
      const rayToEgo = depthToEgo / Math.cos(belowAxis);
      const cameraHeight = rayToEgo * Math.sin(pitch + belowAxis);
      const cameraBack = rayToEgo * Math.cos(pitch + belowAxis);
      const viewMatrix = new Matrix4();
      let firstVirtualFrame = true;

      // Simulation and camera run on their own frame loop.
      // The wall does not need 60/120fps for nine live previews; cap it at 30fps.
      // Paced on a fixed 1/30 s grid (not "33 ms since the last frame"),
      // so a frame that comes a little early is not pushed to the next
      // display refresh: a steady 30 fps at 60/120 Hz and up.
      const wallFrameMs = 1000 / 30;
      let nextWallFrameAt = 0;
      const tick = (now: number) => {
        if (wallMode) {
          if (now < nextWallFrameAt - 2) {
            frame = window.requestAnimationFrame(tick);
            return;
          }
          // fell behind (paused tab, long frame): restart the grid from now
          nextWallFrameAt = now - nextWallFrameAt > wallFrameMs ? now + wallFrameMs : nextWallFrameAt + wallFrameMs;
        }
        if (runStartedAt === null && !pausedRef.current) {
          runStartedAt = now;
          arrivalTime = arrivalFromNow();
        }
        // Paused time is not counted, so a resumed drive continues where it stopped.
        if (pausedRef.current && pausedSince === null) pausedSince = now;
        if (!pausedRef.current && pausedSince !== null) {
          if (runStartedAt !== null && runStartedAt < pausedSince) pausedTotal += now - pausedSince;
          pausedSince = null;
        }
        const running = runStartedAt !== null && !pausedRef.current;
        // Nothing moves while paused (lead-car wobble included); the v2 3D
        // traffic keeps passing on the home screen before the drive.
        const rawDt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        const dt = running ? rawDt : 0;
        last = now;
        const homeTraffic = runStartedAt === null && pausedRef.current;
        clock += dt;
        frameDt = dt;
        const scenarioSeconds = running
          ? Math.min(endSeconds, playbackStartMs / 1000 + (now - runStartedAt! - pausedTotal) / 1000)
          : frozenSeconds;
        // Traffic time follows the scenario time while driving (also across a
        // long frame, so the car never jumps relative to the traffic), and the
        // frame time on the home screen.
        trafficClock += running ? Math.max(0, scenarioSeconds - frozenSeconds) : homeTraffic ? rawDt : 0;
        frozenSeconds = scenarioSeconds;
        scenarioNow = scenarioSeconds;
        // New stop request after a finished stop-and-resume (second Kill Switch):
        // wait until the re-acceleration and the pull-in are over, then arm again.
        if (
          resumeFrom !== null && stopRequestedRef.current && !resumeRequestedRef.current &&
          scenarioSeconds - resumeFrom >= drive3d.stopOnNotice.resumeSeconds && pullOver < 0.02
        ) {
          baseShift = resumeShift;
          brakeFrom = null;
          resumeFrom = null;
          stoppedNotified = false;
        }
        // Drive profile time (the scenario time minus the shift of earlier stops).
        const profileNow = scenarioSeconds - baseShift;
        if (brakeFrom === null && running && stopRequestedRef.current) {
          // Not before the widened road with the shoulder (never mid-exit).
          brakeFrom = Math.max(
            profileNow + drive3d.stopOnNotice.afterSeconds,
            secondsAtDistance(drive3d.stopOnNotice.notBeforeMeters),
          );
        }
        const brakeSeconds = drive3d.stopOnNotice.brakeSeconds;
        const resumeSeconds = drive3d.stopOnNotice.resumeSeconds;
        if (
          resumeFrom === null && brakeFrom !== null && running && resumeRequestedRef.current &&
          profileNow >= brakeFrom + brakeSeconds
        ) {
          // Even re-acceleration from the stop to cruise over resumeSeconds,
          // then the normal profile shifted in time so the two join smoothly.
          const stopDistance = brakingAt(brakeFrom + brakeSeconds, brakeFrom).distanceMeters;
          const cruise = (distanceAtSeconds(brakeFrom + 0.1) - distanceAtSeconds(brakeFrom)) / 0.1;
          resumeFrom = scenarioSeconds;
          resumeShift = resumeFrom + resumeSeconds - secondsAtDistance(stopDistance + cruise * resumeSeconds / 2);
          // v2 cars: the ones that would meet the car as it pulls back into
          // its lane (re-acceleration + pull-in below) are taken out once.
          const lane = egoLane, exit = takeExit, rs = resumeSeconds;
          // The pull-in may start up to homeStop.maxDelaySeconds later
          // (lateral only) so a car passing it is ahead by the front gap.
          const kDelays: number[] = [];
          for (let d = 0; d <= drive3d.homeStop.maxDelaySeconds + 1e-6; d += 0.4) kDelays.push(+d.toFixed(2));
          pendingMerge = {
            plan: (d0: number) => ({
              tracks: [(t: number) => {
                const y = t < rs ? stopDistance + cruise * t * t / (2 * rs) : stopDistance + cruise * (t - rs / 2);
                return {
                  x: egoLateralMeters(y, lane, exit) + pullOverOffsetMeters * (1 - smoothStep((t - d0) / rs)),
                  y,
                  len: mapV2.vehicles3d.lengths.ego,
                };
              }],
              between: null,
            }),
            delays: kDelays,
            chosen: (d) => { resumePullDelay = d[0]; },
          };
        }
        let speedLoss = 0;
        if (resumeFrom !== null && brakeFrom !== null) {
          const t = scenarioSeconds - resumeFrom;
          if (t < resumeSeconds) {
            const stopDistance = brakingAt(brakeFrom + brakeSeconds, brakeFrom).distanceMeters;
            const cruise = (distanceAtSeconds(brakeFrom + 0.1) - distanceAtSeconds(brakeFrom)) / 0.1;
            const u = Math.max(0, t);
            egoDistance = stopDistance + cruise * u * u / (2 * resumeSeconds);
            speedLoss = cruise * (1 - u / resumeSeconds);
            // Back from the shoulder into the lane while speeding up.
            pullOver = pullOverOffsetMeters * (1 - smoothStep((u - resumePullDelay) / resumeSeconds));
          } else {
            egoDistance = distanceAtSeconds(scenarioSeconds - resumeShift);
            pullOver = pullOverOffsetMeters * (1 - smoothStep((t - resumePullDelay) / resumeSeconds));
          }
        } else {
          const braking = brakeFrom !== null && profileNow > brakeFrom
            ? brakingAt(profileNow, brakeFrom)
            : null;
          egoDistance = braking ? braking.distanceMeters : distanceAtSeconds(profileNow);
          speedLoss = braking?.speedLossMs ?? 0;
          pullOver = braking?.pullOverMeters ?? 0;
        }
        // Scenario distance: banner, report and arrival distances.
        const scriptDistance = egoDistance;
        if (homeStop) {
          // Drawn car: on the shoulder ahead of the start while waiting,
          // joining the scenario profile accelSeconds after the start.
          homeSeconds = scenarioSeconds - playbackStartMs / 1000;
          egoDistance = scriptDistance + homeAheadMeters(homeSeconds);
          const hs = drive3d.homeStop;
          const egoMerge = [hs.egoMerge[0] + homeDelays[0], hs.egoMerge[1]];
          const leadMerge = [hs.leadMerge[0] + homeDelays[1], hs.leadMerge[1]];
          pullOver += homePullMeters(homeSeconds, egoMerge);
          leadPull = homePullMeters(homeSeconds, leadMerge);
          if (running && !homeMergeSent && vehicles3d) {
            // The pull-outs start a little later (up to homeStop.maxDelaySeconds,
            // timing unchanged: lateral only) if a passing car would otherwise
            // meet them on screen; the cars that would still meet the ego /
            // lead, or end up between them in their lane, are taken out once
            // (at the start, while the home panel opens to the driving view).
            homeMergeSent = true;
            const u0 = homeSeconds;
            const rel0 = leadCar ? leadCar.rel : null;
            const lane0 = drive3d.lanes.egoLane;
            const yAt = (t: number) => distanceAtSeconds(u0 + t) + homeAheadMeters(u0 + t);
            const L = mapV2.vehicles3d.lengths;
            const laneX = (y: number) => vehicles3d!.laneX("AN2", y) ?? laneLateralMeters(y, lane0);
            // delays only before the first pull-out has begun (B views mount late)
            const canDelay = u0 < Math.min(hs.egoMerge[0], hs.leadMerge[0]) - 0.05;
            const delays: number[] = [];
            for (let d = 0; d <= (canDelay ? hs.maxDelaySeconds : 0) + 1e-6; d += 0.4) delays.push(+d.toFixed(2));
            pendingMerge = {
              plan: (d0: number, d1: number) => ({
                tracks: [
                  (t: number) => {
                    const y = yAt(t);
                    return { x: egoLateralMeters(y, lane0, false) + homePullMeters(u0 + t, [hs.egoMerge[0] + d0, hs.egoMerge[1]]), y, len: L.ego };
                  },
                  (t: number) => {
                    if (rel0 === null) return null;
                    const y = yAt(t) + rel0;
                    return { x: laneX(y) + homePullMeters(u0 + t, [hs.leadMerge[0] + d1, hs.leadMerge[1]]), y, len: L.sedan };
                  },
                ],
                between: rel0 === null ? null : (t: number) => {
                  if (u0 + t < hs.egoMerge[0] + d0 + hs.egoMerge[1] * 0.6) return null;
                  const y = yAt(t);
                  return { x: laneLateralMeters(y, lane0), y0: y, y1: y + rel0 };
                },
              }),
              delays,
              chosen: (d) => { homeDelays = d; },
            };
          }
        }
        leadPulledAhead += speedLoss * dt;
        takeExit = laneChangeStart !== null;

        // Scenario callbacks driven by the 3D drive (only once it is driving).
        const cb = running ? callbacksRef.current : {} as typeof callbacksRef.current;
        const guidance = buildGuidance3d(scriptDistance, scenarioSeconds, endSeconds, arrivalTime);
        const guidanceKey = JSON.stringify(guidance);
        if (guidanceKey !== lastGuidanceKey) {
          lastGuidanceKey = guidanceKey;
          cb.onGuidanceChange?.(guidance);
        }
        const progressSecond = Math.floor(scenarioSeconds);
        if (progressSecond !== lastProgressSecond) {
          lastProgressSecond = progressSecond;
          cb.onProgressChange?.({ durationSeconds: scenarioSeconds, distanceMeters: scriptDistance });
        }
        if (!icjcNotified && scenarioSeconds >= drive3d.guidance.icjcApproachSeconds) {
          icjcNotified = true;
          cb.onIcjcApproach?.();
        }
        if (
          !stoppedNotified && brakeFrom !== null &&
          profileNow >= brakeFrom + brakeSeconds + drive3d.stopOnNotice.killAfterStopSeconds
        ) {
          stoppedNotified = true;
          cb.onStoppedForNotice?.();
        }
        if (!stopNotified && scenarioSeconds >= endSeconds) {
          stopNotified = true;
          cb.onPlaybackStop?.({ durationSeconds: scenarioSeconds, distanceMeters: scriptDistance });
        }
        if (alertActiveRef.current && alertStartedAt === null) alertStartedAt = scenarioSeconds;
        if (alertActiveRef.current) leadAlertEndClock = null;
        if (wasAlertActive && !alertActiveRef.current) {
          leadAlertEndClock = clock;
          alertEndedAt = scenarioSeconds;
          gapAtAlertEnd = leadCar ? leadCar.rel - drive3d.leadCar.carLengthMeters : 0;
        }
        wasAlertActive = alertActiveRef.current;
        // Lane change: a short while after the IC/JC guidance appears (scripted
        // time, or that long after the guidance is triggered manually), so the
        // driver sees the guidance before the car moves.
        if (icjcActiveRef.current && icjcShownAt === null) icjcShownAt = scenarioSeconds;
        if (laneChangeStart === null && drive3d.laneChange.enabled) {
          const scripted = drive3d.laneChange.startScenarioSeconds;
          const afterManual = icjcShownAt === null ? null : icjcShownAt + drive3d.laneChange.afterGuidanceSeconds;
          if (scenarioSeconds >= scripted) laneChangeStart = Math.min(scenarioSeconds, scripted);
          else if (afterManual !== null && scenarioSeconds >= afterManual) laneChangeStart = afterManual;
        }
        egoLane = egoLaneAt(scenarioSeconds, laneChangeStart);
        if (laneChangeDoneAt === null && laneChangeStart !== null && egoLane === drive3d.laneChange.toLane) {
          laneChangeDoneAt = laneChangeStart + drive3d.laneChange.durationSeconds;
        }
        const changing = drive3d.laneChange.enabled &&
          scenarioSeconds >= drive3d.laneChange.startScenarioSeconds - 4;
        const leadPlan =
          leadCarTargetRel(scenarioSeconds, alertActiveRef.current, alertStartedAt, clock, alertEndedAt, gapAtAlertEnd);
        const leadTargetRel = leadPulledAhead + leadPlan.rel;
        stepTraffic(
          cars,
          dt,
          clock,
          leadTargetRel,
          changing ? [egoLane, drive3d.laneChange.toLane] : [egoLane],
          speedLoss,
        );

        // Lane highlight colour follows the gap to the lead car while it is
        // visible in the ego lane: blue (normal) / amber (caution) / red (danger).
        const leadInLane = leadCar !== null && !takeExit &&
          Math.abs(egoLane - leadCar.lane) < 0.5 && trafficOpacity(leadCar.rel) > 0.01;
        // The stage depends on the distance to the lead car alone, never on how
        // long the alert has been running: the drawn gap (the same one as the
        // lead-car label) gives the lane colour, and the card shows that same
        // value. So turning the feature off and on again mid-drive cannot leave
        // the card and the lane colour at different stages.
        const shownGap = leadInLane && leadCar ? leadCar.rel - drive3d.leadCar.carLengthMeters : null;
        const stageNow = followingDistanceEnabledRef.current ? distanceStageFor(shownGap) : "normal";
        const gapForCard = followingDistanceEnabledRef.current ? shownGap : null;
        if (
          reportedGap === undefined ||
          (gapForCard === null) !== (reportedGap === null) ||
          (gapForCard !== null && reportedGap !== null && Math.abs(gapForCard - reportedGap) >= 0.1)
        ) {
          reportedGap = gapForCard;
          cb.onFollowingGapChange?.(gapForCard);
        }
        // B (Beginner Care): the card stage drives the effects. While it is
        // danger, one breathing phase is computed here and written to the
        // screen frame and card glow (and the v1 ribbon / chevrons on
        // ?map=v1). The v2 route band and chevrons stay solid (2026-11-04).
        const careOn = beginnerCareRef.current && !is2d;
        const careRefs = careRefsRef.current;
        careStage = careOn ? careRefs?.stage.current ?? null : null;
        if (careStage === "danger") {
          if (dangerStartClock === null) {
            dangerStartClock = clock;
            ringAligned = false;
          }
          const u = clock - dangerStartClock;
          breath = dangerBreath(u, reducedMotion);
          const fx = careRefs?.fx.current;
          const glow = careRefs?.cardGlow.current;
          if (fx) fx.style.opacity = String(breath.level * breath.pulse);
          if (glow) glow.style.opacity = String(cardGlowFor(breath.pulse) * breath.rise);
          // Icon ring restarts at the first breath peak, so both share a phase.
          if (!ringAligned && u >= care.riseSeconds) {
            ringAligned = true;
            for (const animation of careRefs?.card.current?.getAnimations({ subtree: true }) ?? []) {
              if (animation instanceof CSSAnimation && animation.animationName === "hun-card-ring") {
                animation.currentTime = 0;
              }
            }
          }
        } else {
          if (dangerStartClock !== null) {
            // Back to the static CSS values (300 ms transition).
            careRefs?.fx.current?.style.removeProperty("opacity");
            careRefs?.cardGlow.current?.style.removeProperty("opacity");
          }
          dangerStartClock = null;
          breath = { rise: 0, level: 1, pulse: 1 };
        }

        // The 2D route line keeps its colour (no following-distance colouring).
        if (!is2d) {
          ribbon.material.uniforms.color.value.lerp(
            stageColors[stageNow],
            Math.min(1, dt * drive3d.distanceStages.colorRatePerSecond),
          );
          // The route highlight fades out while the car pulls over and stops.
          // v1 ribbon (?map=v1): breathes with B (beginnerCare.pulseHz, on the
          // shared phase). The v2 route band and chevrons stay steady.
          const dangerScale = 1.15 + (breath.pulse - (1 - care.pulseAmplitude));
          ribbon.material.uniforms.opacityScale.value = (stageNow === "danger" ? dangerScale : 1) *
            Math.max(0, 1 - pullOver / pullOverOffsetMeters);
          routeStage = stageNow;
          stageEl.dataset.distanceStage = stageNow;
        }

        if (is2d && view2d) {
          // v2: heading-up map, puck low on the screen (camera2d), the road
          // direction from the lane geometry around the car.
          const lateralAt = (d: number) => egoLateralMeters(d, egoLane, takeExit);
          const sample = mapV2.camera2d.headingSampleMeters;
          const heading = Math.atan2(lateralAt(egoDistance + sample) - lateralAt(egoDistance - sample), 2 * sample);
          const lateral = lateralAt(egoDistance) + pullOver;
          view2d.place(egoDistance, lateral, heading);
          mapScene?.update(egoDistance, lateral, view2d.camera);
          viewMatrix.multiplyMatrices(view2d.camera.projectionMatrix, view2d.camera.matrixWorldInverse);
          drawFrame(viewMatrix, origin, view2d.camera);
          if (firstVirtualFrame) {
            firstVirtualFrame = false;
            setStatus("ready");
            markFirstFrameShown();
          }
        } else if (is2d) {
          // Heading-up map centred on the car (puck at the centre), following
          // its lane change, exit and pull-over.
          const egoPoint = poseAtLateral(egoDistance, egoLateralMeters(egoDistance, egoLane, takeExit) + pullOver, origin);
          mapCamera.position.set(egoPoint.x, egoPoint.y, map2d.cameraHeightMeters);
          mapCamera.up.set(Math.sin(egoPoint.headingRad), Math.cos(egoPoint.headingRad), 0);
          mapCamera.lookAt(egoPoint.x, egoPoint.y, 0);
          mapCamera.updateMatrixWorld();
          mapScene?.update(egoDistance, egoLateralMeters(egoDistance, egoLane, takeExit) + pullOver, mapCamera);
          viewMatrix.multiplyMatrices(mapCamera.projectionMatrix, mapCamera.matrixWorldInverse);
          drawFrame(viewMatrix, origin, mapCamera);
          if (firstVirtualFrame) {
            firstVirtualFrame = false;
            setStatus("ready");
            markFirstFrameShown();
          }
        } else if (virtual) {
          // Camera behind and above the car, following its lane change and exit.
          // The camera follows only part of the pull-over, so the move onto
          // the shoulder is visible.
          const egoLateral = egoLateralMeters(egoDistance, egoLane, takeExit) +
            pullOver * drive3d.stopOnNotice.cameraFollowsPullOver;
          const egoPoint = poseAtLateral(egoDistance, egoLateral, origin);
          const fx = Math.sin(egoPoint.headingRad);
          const fy = Math.cos(egoPoint.headingRad);
          viewCamera.position.set(egoPoint.x - fx * cameraBack, egoPoint.y - fy * cameraBack, cameraHeight);
          viewCamera.lookAt(
            viewCamera.position.x + fx * Math.cos(pitch),
            viewCamera.position.y + fy * Math.cos(pitch),
            cameraHeight - Math.sin(pitch),
          );
          viewCamera.updateMatrixWorld();
          mapScene?.update(egoDistance, egoLateral, viewCamera,
            icjcShownAt !== null || scenarioSeconds >= drive3d.guidance.icjcApproachSeconds);
          viewMatrix.multiplyMatrices(viewCamera.projectionMatrix, viewCamera.matrixWorldInverse);
          drawFrame(viewMatrix, origin, viewCamera);
          if (firstVirtualFrame) {
            firstVirtualFrame = false;
            setStatus("ready");
            markFirstFrameShown();
          }
        } else if (map) {
          // Solve zoom (true-scale car width target) and camera offset (ego at a
          // fixed screen height) once, then freeze them; the stage never resizes.
          if (!framing.frozen && framing.carPx > 0) {
            const targetCarPx = stage.width * vehicle.widthMeters / stage.viewWidthAtEgoMeters;
            framing.zoom = Math.min(stage.maxZoom, Math.max(17, framing.zoom + Math.log2(targetCarPx / framing.carPx) * 0.5));
            framing.ahead = Math.min(40, Math.max(2, framing.ahead + framing.egoYError * stage.viewWidthAtEgoMeters * 0.3));
            // Reveal as soon as the framing has converged (usually a few
            // frames); framingSettleMs is only an upper bound.
            const converged =
              Math.abs(Math.log2(targetCarPx / framing.carPx)) < 0.01 &&
              Math.abs(framing.egoYError) < 0.004;
            if (converged || now - started > stage.framingSettleMs) {
              framing.frozen = true;
              setStatus("ready");
            }
          }

          const anchor = pointAlongCourse(egoDistance);
          // Camera follows the ego path (lane change and exit) at a fixed heading.
          const centrePose = poseAtLateral(
            egoDistance + framing.ahead,
            egoLateralMeters(egoDistance, egoLane, takeExit),
            anchor,
          );
          map.moveCamera({
            center: fromLocal(centrePose, anchor),
            heading: courseHeadingDeg,
            tilt: stage.tiltDeg,
            zoom: framing.zoom,
          });
        }
        frame = window.requestAnimationFrame(tick);
      };
      frame = window.requestAnimationFrame(tick);
    })().catch((error: unknown) => {
      console.error("[IVI MOCK] 3D driving view failed to start.", error);
      if (!cancelled) setStatus("failed");
    });

    return () => {
      cancelled = true;
      if (frame !== null) window.cancelAnimationFrame(frame);
      overlay?.setMap(null);
      // The built map is kept for the next mount; only its scene parts go.
      view2d?.dispose();
      view2d = null;
      mapScene?.uninstall();
      mapScene = null;
      vehicles3d?.dispose();
      vehicles3d = null;
      route3d?.dispose();
      route3d = null;
      overlayRoot?.removeFromParent();
      overlayRoot = null;
      if (ownRenderer) {
        ownRenderer.domElement.remove();
        ownRenderer.dispose();
      }
      disposeCare?.();
      // The screen frame layer (owned by App) and the card glow outlive this
      // loop: drop a breathing opacity it may have left behind.
      const careRefs = careRefsRef.current;
      careRefs?.fx.current?.style.removeProperty("opacity");
      careRefs?.cardGlow.current?.style.removeProperty("opacity");
      for (const el of sprites) el.remove();
    };
  }, [playbackKey, playbackStartMs, playbackEndMs, view]);

  return (
    <div
      ref={outerRef}
      className={`drive-3d-layer drive-3d-layer--${status} drive-3d-layer--${layout} drive-3d-layer--view-${view}`}
      aria-hidden="true"
    >
      <div
        ref={stageRef}
        className="drive-3d-stage"
        style={{ width: stage.width, height: stage.height }}
      >
        <div ref={mapRef} className="drive-3d-map" />
        {view === "3d" && (
          <div className={`drive-3d-haze${mapRendererVersion() === "v2" ? " drive-3d-haze--v2" : ""}`} />
        )}
        <div ref={carsRef} className="drive-3d-cars" />
        {view === "2d" && (
          <img
            className="drive-2d-puck"
            src={navigationPuckUrl}
            alt=""
            draggable={false}
            style={{
              width: map2d.puckSizeDesignPx * stage.width / 1920,
              height: map2d.puckSizeDesignPx * stage.width / 1920,
            }}
          />
        )}
      </div>
    </div>
  );
}
