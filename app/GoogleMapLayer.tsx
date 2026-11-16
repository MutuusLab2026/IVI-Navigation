import { importLibrary } from "@googlemaps/js-api-loader";
import { useEffect, useRef, useState } from "react";
import {
  configureGoogleMaps,
  googleMapId,
  googleMapId3d,
  googleMapsApiKey,
} from "./googleMapsLoader";
import demoRoute from "../config/demo-route.json";
import icjcPreview from "../config/icjc-preview.json";
import mapView from "../config/map-view.json";
import routing from "../config/routing.json";
import scenarioTiming from "../config/scenario-timing.json";
import navigationPuckUrl from "../assets/implementation/icons/Navigation-puck.svg?url";
import {
  buildNavigationGuidance,
  type NavigationGuidanceData,
} from "./navigationGuidanceModel";
import { fetchDrivingRoute, type DrivingRoute } from "./osrmRoute";

type MapScene = "home" | "overview" | "destination" | "driving";

type GoogleMapLayerProps = {
  scene: MapScene;
  playbackKey?: string;
  playbackStartMs?: number;
  playbackEndMs?: number;
  onGuidanceChange?: (guidance: NavigationGuidanceData) => void;
  onProgressChange?: (progress: {
    durationSeconds: number;
    distanceMeters: number;
  }) => void;
  onPlaybackStop?: (result: {
    durationSeconds: number;
    distanceMeters: number;
  }) => void;
  onIcjcApproach?: () => void;
  // Feature FEAT-00188: when off the 2D playback does not announce the IC/JC
  // approach, so the screen stays on the normal navigation guidance.
  icjcEnabled?: boolean;
  // When the 3D driving layer is shown on top, the 2D map keeps running the
  // route playback (guidance, progress, IC/JC and stop callbacks) but stops
  // moving its camera and drawing the route/puck.
  suspendDrivingVisuals?: boolean;
  // The 3D driving view runs the drive; the 2D map does not play the route.
  playbackDisabled?: boolean;
};

const PUCK_SIZE_PX = 64;
const PUCK_OPACITY = 0.75;

type NavigationPuck = {
  update: (position: google.maps.LatLngLiteral, heading: number) => void;
  remove: () => void;
};

// Places Navigation-puck.svg (drawn pointing due north at rest) on the map
// at a LatLng and rotates it by the compass heading. OverlayView keeps this
// demo-owned visual independent from Google marker styling; the configured
// Map ID is used by the vector map and heading-up camera.
// The class is declared inside the function because google.maps only
// exists after the Maps script has loaded.
function createNavigationPuck(map: google.maps.Map): NavigationPuck {
  class PuckOverlay extends google.maps.OverlayView {
    private element: HTMLImageElement;
    private position: google.maps.LatLngLiteral | null = null;
    private heading = 0;

    constructor() {
      super();
      this.element = document.createElement("img");
      this.element.src = navigationPuckUrl;
      this.element.alt = "";
      this.element.draggable = false;
      Object.assign(this.element.style, {
        position: "absolute",
        width: `${PUCK_SIZE_PX}px`,
        height: `${PUCK_SIZE_PX}px`,
        pointerEvents: "none",
        transformOrigin: "50% 50%",
        transformStyle: "preserve-3d",
        willChange: "transform",
        opacity: String(PUCK_OPACITY),
      });
    }

    onAdd() {
      this.getPanes()?.markerLayer.appendChild(this.element);
    }

    draw() {
      const projection = this.getProjection();
      if (!projection || !this.position) {
        return;
      }
      const point = projection.fromLatLngToDivPixel(this.position);
      if (!point) {
        return;
      }
      this.element.style.left = `${point.x - PUCK_SIZE_PX / 2}px`;
      this.element.style.top = `${point.y - PUCK_SIZE_PX / 2}px`;
      const mapTilt = map.getTilt() ?? 0;
      this.element.style.transform =
        `perspective(180px) rotateX(${mapTilt}deg) rotateZ(${this.heading}deg)`;
    }

    onRemove() {
      this.element.remove();
    }

    setPose(position: google.maps.LatLngLiteral, heading: number) {
      this.position = position;
      this.heading = heading;
      this.draw();
    }
  }

  const overlay = new PuckOverlay();
  overlay.setMap(map);

  return {
    update: (position, heading) => overlay.setPose(position, heading),
    remove: () => overlay.setMap(null),
  };
}

const origin: google.maps.LatLngLiteral = {
  lat: demoRoute.origin.latitude,
  lng: demoRoute.origin.longitude,
};

const destination: google.maps.LatLngLiteral = {
  lat: demoRoute.destination.latitude,
  lng: demoRoute.destination.longitude,
};

function viewForScene(scene: MapScene) {
  if (scene === "destination") {
    return {
      ...mapView.driving,
      center: destination,
      heading: 0,
      tilt: 0,
    };
  }
  if (scene === "overview") {
    return {
      ...mapView.driving,
      heading: 0,
      tilt: 0,
    };
  }
  return mapView[scene];
}

type RouteGeometry = {
  route: DrivingRoute;
  // Cumulative distance (m) along `route.path` at each vertex.
  pathDistances: number[];
  // Cumulative distance/duration at the start of each step.
  stepStartDistances: number[];
  stepStartSeconds: number[];
};

function buildRouteGeometry(route: DrivingRoute): RouteGeometry {
  const pathDistances = [0];
  for (let i = 1; i < route.path.length; i += 1) {
    pathDistances.push(
      pathDistances[i - 1] +
        google.maps.geometry.spherical.computeDistanceBetween(route.path[i - 1], route.path[i]),
    );
  }

  const stepStartDistances: number[] = [];
  const stepStartSeconds: number[] = [];
  let distance = 0;
  let seconds = 0;
  for (const step of route.steps) {
    stepStartDistances.push(distance);
    stepStartSeconds.push(seconds);
    distance += step.distanceMeters;
    seconds += step.durationSeconds;
  }

  return { route, pathDistances, stepStartDistances, stepStartSeconds };
}

// Turns elapsed drive time into distance along the route using each step's
// own OSRM distance/duration, so the pace follows the route data rather
// than one made-up constant speed.
function distanceAtTime(geometry: RouteGeometry, elapsedSeconds: number): number {
  const { route, stepStartDistances, stepStartSeconds } = geometry;
  if (elapsedSeconds >= route.durationSeconds) {
    return route.distanceMeters;
  }

  let index = 0;
  while (index < route.steps.length - 1 && stepStartSeconds[index + 1] <= elapsedSeconds) {
    index += 1;
  }

  const step = route.steps[index];
  const fraction =
    step.durationSeconds > 0
      ? Math.min(1, (elapsedSeconds - stepStartSeconds[index]) / step.durationSeconds)
      : 1;
  return stepStartDistances[index] + fraction * step.distanceMeters;
}

function stepIndexAtTime(geometry: RouteGeometry, elapsedSeconds: number) {
  let index = 0;
  while (
    index < geometry.route.steps.length - 1 &&
    geometry.stepStartSeconds[index + 1] <= elapsedSeconds
  ) {
    index += 1;
  }
  return index;
}

type PathLocation = {
  position: google.maps.LatLng;
  heading: number;
  segmentIndex: number;
};

function locateOnPath(geometry: RouteGeometry, routeDistance: number): PathLocation {
  const { route, pathDistances } = geometry;
  const pathLength = pathDistances[pathDistances.length - 1];
  // OSRM step distances and the drawn geometry can differ by a few meters;
  // scale so arriving by step data also means arriving on the drawn line.
  const target =
    route.distanceMeters > 0 ? (routeDistance / route.distanceMeters) * pathLength : 0;

  let index = 0;
  while (index < pathDistances.length - 2 && pathDistances[index + 1] < target) {
    index += 1;
  }

  const start = route.path[index];
  const end = route.path[index + 1];
  const segmentLength = pathDistances[index + 1] - pathDistances[index];
  const fraction =
    segmentLength > 0
      ? Math.min(1, Math.max(0, (target - pathDistances[index]) / segmentLength))
      : 0;

  return {
    position: google.maps.geometry.spherical.interpolate(start, end, fraction),
    heading: google.maps.geometry.spherical.computeHeading(start, end),
    segmentIndex: index,
  };
}

// OSM (ODbL) attribution for the OSRM route, placed in the bottom-right
// row next to Google's data/terms line. The Maps API keeps the Google logo
// at bottom-left and never lets custom controls sit to the right of its
// copyright text, so this lands immediately to the left of it.
// How fast the map turns toward the travel direction (fraction per second).
const HEADING_EASE_PER_SECOND = 4;
const ROUTE_ARROW_FIRST_METERS = 18;
const ROUTE_ARROW_SPACING_METERS = 42;

function buildFixedRouteArrowIcons(pathLengthMeters: number) {
  if (pathLengthMeters <= 0) {
    return [];
  }

  const icon = {
    path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
    fillColor: "#FFFFFF",
    fillOpacity: 0.96,
    strokeColor: "#FFFFFF",
    strokeOpacity: 0.96,
    strokeWeight: 1,
    scale: 2.25,
  };

  const arrows: Array<{
    distanceMeters: number;
    sequence: google.maps.IconSequence;
  }> = [];
  for (
    let distanceMeters = ROUTE_ARROW_FIRST_METERS;
    distanceMeters < pathLengthMeters;
    distanceMeters += ROUTE_ARROW_SPACING_METERS
  ) {
    arrows.push({
      distanceMeters,
      sequence: {
        icon,
        offset: `${(distanceMeters / pathLengthMeters) * 100}%`,
      },
    });
  }
  return arrows;
}

// Signed difference from `from` to `to` in degrees, in [-180, 180), so the
// map turns the short way around (e.g. 350deg -> 10deg is +20, not -340).
function shortestAngleDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

export function createAttributionControl(): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "osm-attribution";
  element.append("경로 데이터 © ");
  const link = document.createElement("a");
  link.href = "https://www.openstreetmap.org/copyright";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "OpenStreetMap";
  element.append(link, " contributors");
  return element;
}

export default function GoogleMapLayer({
  scene,
  playbackKey,
  playbackStartMs = 0,
  playbackEndMs,
  onGuidanceChange,
  onProgressChange,
  onPlaybackStop,
  onIcjcApproach,
  icjcEnabled = true,
  suspendDrivingVisuals = false,
  playbackDisabled = false,
}: GoogleMapLayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Read inside the animation loop so toggling it never restarts playback.
  const suspendVisualsRef = useRef(suspendDrivingVisuals);
  suspendVisualsRef.current = suspendDrivingVisuals;
  const icjcEnabledRef = useRef(icjcEnabled);
  icjcEnabledRef.current = icjcEnabled;
  const mapRef = useRef<google.maps.Map | null>(null);
  const puckRef = useRef<NavigationPuck | null>(null);
  const routeLineRef = useRef<google.maps.Polyline | null>(null);
  const routeArrowLineRef = useRef<google.maps.Polyline | null>(null);
  const routeGeometryRef = useRef<RouteGeometry | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const apiKey = googleMapsApiKey();
  const mapId = googleMapId();

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !apiKey) {
      if (!apiKey) {
        console.info(
          "[IVI MOCK] Google Map is waiting for VITE_GOOGLE_MAPS_API_KEY in .env.local.",
        );
      }
      return;
    }

    let cancelled = false;

    configureGoogleMaps(apiKey, [mapId, googleMapId3d()]);

    void importLibrary("maps")
      .then(({ Map }) => {
        if (cancelled) {
          return;
        }

        const initialView = viewForScene(scene);
        mapRef.current = new Map(container, {
          center: initialView.center,
          zoom: initialView.zoom,
          heading: initialView.heading,
          tilt: initialView.tilt,
          mapId: mapId || undefined,
          mapTypeId: "roadmap",
          disableDefaultUI: true,
          clickableIcons: false,
          gestureHandling: "none",
          keyboardShortcuts: false,
          backgroundColor: "#000000",
        });
        mapRef.current.controls[google.maps.ControlPosition.BOTTOM_RIGHT].push(
          createAttributionControl(),
        );
        container.dataset.mapStatus = "ready";
        setMapReady(true);
      })
      .catch((error: unknown) => {
        container.dataset.mapStatus = "error";
        console.error("[IVI MOCK] Google Map failed to load.", error);
      });

    return () => {
      cancelled = true;
      stopDriving();
      routeLineRef.current?.setMap(null);
      routeLineRef.current = null;
      routeArrowLineRef.current?.setMap(null);
      routeArrowLineRef.current = null;
      mapRef.current = null;
      setMapReady(false);
    };
  }, [apiKey, mapId]);

  function stopDriving() {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    puckRef.current?.remove();
    puckRef.current = null;
    routeLineRef.current?.setMap(null);
    routeArrowLineRef.current?.setMap(null);
  }

  function startDriving(map: google.maps.Map, geometry: RouteGeometry) {
    stopDriving();

    routeLineRef.current ??= new google.maps.Polyline({
      strokeColor: routing.routeColor,
      strokeOpacity: 1,
      strokeWeight: 8,
      clickable: false,
    });
    const routeLine = routeLineRef.current;
    routeLine.setPath(geometry.route.path);
    routeLine.setMap(map);

    const pathLengthMeters =
      geometry.pathDistances[geometry.pathDistances.length - 1] ?? 0;
    const fixedRouteArrows = buildFixedRouteArrowIcons(pathLengthMeters);

    routeArrowLineRef.current ??= new google.maps.Polyline({
      strokeOpacity: 0,
      clickable: false,
    });
    const routeArrowLine = routeArrowLineRef.current;
    routeArrowLine.setPath(geometry.route.path);
    routeArrowLine.setOptions({
      icons: fixedRouteArrows.map(({ sequence }) => sequence),
    });
    routeArrowLine.setMap(map);

    const puck = createNavigationPuck(map);
    puckRef.current = puck;

    const startTime = performance.now();
    const playbackStartSeconds = Math.max(0, playbackStartMs / 1000);
    const playbackStopSeconds = Math.min(
      geometry.route.durationSeconds,
      (playbackEndMs ?? scenarioTiming.drivingEndMs) / 1000,
    );
    const playbackDurationSeconds = Math.max(
      0,
      playbackStopSeconds - playbackStartSeconds,
    );
    const arrivalTime = new Date(Date.now() + playbackDurationSeconds * 1000);
    let lastFrameTime = startTime;
    let cameraHeading: number | null = null;
    let lastGuidanceKey = "";
    let lastProgressSecond = -1;
    let playbackStopNotified = false;
    let icjcApproachNotified = false;
    const icjcTargetStepIndex = Math.min(
      Math.max(icjcPreview.targetStepIndex, 0),
      geometry.stepStartDistances.length - 1,
    );
    const icjcTargetDistance = geometry.stepStartDistances[icjcTargetStepIndex];
    const icjcApproachDistance = Math.max(
      0,
      icjcTargetDistance - icjcPreview.startDistanceMeters,
    );

    const tick = (now: number) => {
      const elapsedSeconds = (now - startTime) / 1000;
      const playbackSeconds = Math.min(
        playbackStartSeconds + elapsedSeconds,
        playbackStopSeconds,
      );
      const frameSeconds = (now - lastFrameTime) / 1000;
      lastFrameTime = now;
      const routeDistance = distanceAtTime(geometry, playbackSeconds);
      if (
        icjcEnabledRef.current &&
        !icjcApproachNotified &&
        routeDistance >= icjcApproachDistance &&
        routeDistance < icjcTargetDistance
      ) {
        icjcApproachNotified = true;
        onIcjcApproach?.();
      }
      const progressSecond = Math.floor(playbackSeconds);
      if (progressSecond !== lastProgressSecond) {
        lastProgressSecond = progressSecond;
        onProgressChange?.({
          durationSeconds: playbackSeconds,
          distanceMeters: routeDistance,
        });
      }
      const located = locateOnPath(geometry, routeDistance);
      const guidance = buildNavigationGuidance({
        route: geometry.route,
        currentStepIndex: stepIndexAtTime(geometry, playbackSeconds),
        routeDistanceMeters: routeDistance,
        remainingDurationSeconds: Math.max(
          0,
          playbackStopSeconds - playbackSeconds,
        ),
        stepStartDistances: geometry.stepStartDistances,
        arrivalTime,
      });
      const guidanceKey = JSON.stringify(guidance);
      if (guidanceKey !== lastGuidanceKey) {
        lastGuidanceKey = guidanceKey;
        onGuidanceChange?.(guidance);
      }

      // Heading-up: turn the map toward the direction of travel, easing so
      // corners rotate smoothly instead of snapping.
      cameraHeading =
        cameraHeading === null
          ? located.heading
          : cameraHeading +
            shortestAngleDelta(cameraHeading, located.heading) *
              Math.min(1, frameSeconds * HEADING_EASE_PER_SECOND);

      if (!suspendVisualsRef.current) {
        // Only the part still ahead of the puck stays drawn.
        const remainingPath = [
          located.position,
          ...geometry.route.path.slice(located.segmentIndex + 1),
        ];
        routeLine.setPath(remainingPath);
        const pathProgressMeters =
          geometry.route.distanceMeters > 0
            ? (routeDistance / geometry.route.distanceMeters) * pathLengthMeters
            : 0;
        routeArrowLine.setOptions({
          icons: fixedRouteArrows
            .filter(({ distanceMeters }) => distanceMeters > pathProgressMeters)
            .map(({ sequence }) => sequence),
        });
        map.moveCamera({ center: located.position, heading: cameraHeading });

        // The puck points along the road relative to the map's actual heading:
        // upright once the map has turned, and still correct on a raster map
        // (no Map ID), where heading stays 0 and the puck itself rotates.
        puck.update(located.position.toJSON(), located.heading - (map.getHeading() ?? 0));
      }

      if (elapsedSeconds < playbackDurationSeconds) {
        animationFrameRef.current = window.requestAnimationFrame(tick);
      } else {
        animationFrameRef.current = null;
        if (!playbackStopNotified) {
          playbackStopNotified = true;
          onPlaybackStop?.({
            durationSeconds: playbackStopSeconds,
            distanceMeters: routeDistance,
          });
        }
      }
    };

    animationFrameRef.current = window.requestAnimationFrame(tick);
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    const view = viewForScene(scene);
    map.moveCamera({
      center: view.center,
      zoom: view.zoom,
      heading: view.heading,
      tilt: view.tilt,
    });

    if (scene === "destination") {
      stopDriving();
      const destinationPuck = createNavigationPuck(map);
      destinationPuck.update(destination, 0);
      puckRef.current = destinationPuck;
      if (containerRef.current) {
        containerRef.current.dataset.routeStatus = "destination";
      }
      return () => stopDriving();
    }

    if (scene === "home") {
      // Initial / activation screens: show the navigation puck at the home
      // map centre (the 3D car icon is only used in the 3D driving view).
      stopDriving();
      const homePuck = createNavigationPuck(map);
      homePuck.update(viewForScene("home").center, 0);
      puckRef.current = homePuck;
      return () => stopDriving();
    }

    if (scene !== "driving" || playbackDisabled) {
      stopDriving();
      return;
    }

    if (routeGeometryRef.current) {
      startDriving(map, routeGeometryRef.current);
      return () => stopDriving();
    }

    const abort = new AbortController();
    const container = containerRef.current;
    if (container) {
      container.dataset.routeStatus = "loading";
    }

    void Promise.all([importLibrary("geometry"), fetchDrivingRoute(origin, destination, abort.signal)])
      .then(([, route]) => {
        if (abort.signal.aborted) {
          return;
        }
        routeGeometryRef.current = buildRouteGeometry(route);
        startDriving(map, routeGeometryRef.current);
        if (container) {
          container.dataset.routeStatus = "ready";
          container.dataset.routeStepCount = String(route.steps.length);
        }
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) {
          return;
        }
        if (container) {
          container.dataset.routeStatus = "error";
        }
        console.error("[IVI MOCK] OSRM route failed to load.", error);
      });

    return () => {
      abort.abort();
      stopDriving();
    };
  }, [
    mapReady,
    onGuidanceChange,
    onIcjcApproach,
    onPlaybackStop,
    onProgressChange,
    playbackEndMs,
    playbackKey,
    playbackStartMs,
    playbackDisabled,
    scene,
  ]);

  return (
    <div
      ref={containerRef}
      className={`google-map-layer google-map-layer--${scene}${
        suspendDrivingVisuals && scene === "driving" ? " google-map-layer--suspended" : ""
      }`}
      data-map-status={apiKey ? "loading" : "missing-key"}
      aria-hidden="true"
    />
  );
}
