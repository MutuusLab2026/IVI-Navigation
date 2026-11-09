// Map renderer v2 (M-mode): one shared map world drawn as the 2D map or the
// 3D map, inside the scene and WebGL context Drive3DLayer already owns (one
// WebGL context per screen). Drive3DLayer keeps the drive (route playback,
// camera, callbacks, cars, route ribbon, cues); this module only provides the
// map underneath:
//
//   const map = await loadMapScene(view, wallMode, { headingRad, metersPerPx2d, startS });
//   map.install(scene, renderer);       // map meshes, sky / ground, fog, lights
//   map.update(egoDistance, egoLateral, camera);   // every frame, before render
//   map.uninstall();                    // on unmount (the built map is kept)
//
// The map geometry is built once per page and view (first mount) and reused
// by later mounts (a restarted drive does not rebuild it). The 3D map is
// built in two parts: the rows around the start of the drive first (the
// first frame waits only for these), then the rest, added to the same map
// when it arrives (mapWorker.ts). preloadMapScene starts a build before the
// layer mounts.
import {
  BackSide,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  NeutralToneMapping,
  NoToneMapping,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import mapV2 from "../../config/map-v2.json";
import { buildMap2d } from "./buildMap2d";
import { buildMap3d, type Map3dBuild } from "./buildMap3d";
import { basic, type Chunk } from "./mapGeometry";
import { loadCarSet, type CarSet } from "./carModels";
import { deserializeBuild, labelWorldOf, type BuildPayload, type LabelWorld } from "./mapTransfer";
import type { MapWorkerRequest } from "./mapWorker";
import { buildTrafficFlows, type TrafficPayload } from "./trafficFlows";
import { loadMapWorld } from "./worldData";

export type MapView = "3d" | "2d";

// 3D only: the traffic flows and the baked car models (vehicles3d.ts).
export type MapVehicles = { traffic: TrafficPayload; cars: CarSet };

export type MapSceneStats = {
  view: MapView;
  wall: boolean;
  worldMd5: string;
  loadMs: number;
  buildMs: number;
  cached: boolean;
  [key: string]: string | number | boolean;
};

export type MapScene = {
  stats: MapSceneStats;
  // 2D view only: what the labels and the route line need (map2dView.ts).
  labelWorld: LabelWorld | null;
  // 3D view only (null: 2D, or the car models failed to load).
  vehicles: MapVehicles | null;
  install(scene: Scene, renderer: WebGLRenderer): void;
  update(egoDistance: number, egoLateral: number, camera: Camera, hideBridges?: boolean): void;
  uninstall(): void;
};

type Built = {
  root: Group;
  chunks: Chunk[];
  stats: Record<string, number>;
  worldMd5: string;
  loadMs: number;
  buildMs: number;
  // Total wait for the map, as the page sees it (worker or main thread).
  readyMs: number;
  inWorker: boolean;
  // 3D two-part build: the other rows, added to root / chunks on arrival.
  rest: Promise<void> | null;
  restStats: { restMs: number; restBuildMs: number; restChunks: number; restAddMs: number } | null;
  labelWorld: LabelWorld | null;
  vehicles: MapVehicles | null;
  vehiclesMs: number;
};

const builds = new Map<string, Promise<Built>>();

type WorkerReply =
  | {
    ok: true; part: "first" | "all"; payload: BuildPayload; labelWorld: LabelWorld | null; worldMd5: string;
    loadMs: number; buildMs: number; vehicles: MapVehicles | null; vehiclesError: string | null; vehiclesMs: number;
  }
  | { ok: true; part: "rest"; payload: BuildPayload; buildMs: number }
  | { ok: false; error: string };

type WorkerBuild = Omit<Built, "readyMs" | "inWorker" | "rest" | "restStats"> & {
  // second part (3D with rows): the other chunk rows
  rest: Promise<{ root: Group; chunks: Chunk[]; buildMs: number }> | null;
};

// Rows of the first part: chunk centres from 450 m behind to 1350 m ahead of
// the start (the 3D view shows ~1000 m ahead, 120 m + half a chunk behind).
const firstRows = (startS: number) => ({ y0: startS - 450, y1: startS + 1350 });

// Build in a worker (parallel across the wall screens); null if workers are
// not available, so the caller builds on the main thread instead.
// A worker started with the page (warmMapWorker): its script loads before
// the page's images and it fetches the map world while the app starts up.
// The first build takes it.
let spareWorker: Worker | null = null;
const newWorker = () => new Worker(new URL("./mapWorker.ts", import.meta.url), { type: "module" });

export function warmMapWorker() {
  if (spareWorker || typeof Worker === "undefined") return;
  try {
    spareWorker = newWorker();
    spareWorker.postMessage({ prefetch: true } satisfies MapWorkerRequest);
  } catch {
    spareWorker = null;
  }
}

function buildInWorker(view: MapView, wall: boolean, metersPerPx2d: number, startS: number): Promise<WorkerBuild> | null {
  if (typeof Worker === "undefined") return null;
  let worker: Worker;
  try {
    worker = spareWorker ?? newWorker();
    spareWorker = null;
  } catch {
    return null;
  }
  const rows = view === "3d" ? firstRows(startS) : undefined;
  let restResolve: (value: { root: Group; chunks: Chunk[]; buildMs: number }) => void = () => {};
  let restReject: (error: Error) => void = () => {};
  const rest = rows
    ? new Promise<{ root: Group; chunks: Chunk[]; buildMs: number }>((res, rej) => { restResolve = res; restReject = rej; })
    : null;
  rest?.catch(() => {});
  return new Promise((resolve, reject) => {
    const fail = (error: Error) => {
      worker.terminate();
      reject(error);
      restReject(error);
    };
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const r = event.data;
      if (!r.ok) {
        fail(new Error(r.error));
        return;
      }
      if (r.part === "rest") {
        worker.terminate();
        const d = deserializeBuild(r.payload);
        restResolve({ root: d.root, chunks: d.chunks, buildMs: r.buildMs });
        return;
      }
      if (r.part === "all") worker.terminate();
      if (r.vehiclesError) console.warn("[IVI MOCK] 3D map cars failed to load; no cars on the v2 map.", r.vehiclesError);
      resolve({
        ...deserializeBuild(r.payload), labelWorld: r.labelWorld, worldMd5: r.worldMd5, loadMs: r.loadMs, buildMs: r.buildMs,
        vehicles: r.vehicles, vehiclesMs: r.vehiclesMs, rest: r.part === "first" ? rest : null,
      });
    };
    worker.onerror = (event) => fail(new Error(event.message || "map worker failed"));
    worker.postMessage({ view, wall, metersPerPx2d, rows } satisfies MapWorkerRequest);
  });
}

async function buildOnMainThread(view: MapView, wall: boolean, metersPerPx2d: number) {
  const t0 = performance.now();
  const world = await loadMapWorld();
  const t1 = performance.now();
  const b = view === "3d" ? buildMap3d(world, wall) : buildMap2d(world, wall, metersPerPx2d);
  const t2 = performance.now();
  let vehicles: MapVehicles | null = null;
  if (view === "3d") {
    try {
      vehicles = { traffic: buildTrafficFlows(world, (b as Map3dBuild).roadInfo), cars: await loadCarSet() };
    } catch (error) {
      console.warn("[IVI MOCK] 3D map cars failed to load; no cars on the v2 map.", error);
    }
  }
  return {
    ...b,
    vehicles,
    vehiclesMs: Math.round(performance.now() - t2),
    labelWorld: view === "2d" ? labelWorldOf(world) : null,
    worldMd5: world.source.md5,
    loadMs: Math.round(t1 - t0),
    buildMs: Math.round(t2 - t1),
    rest: null,
  };
}

const buildKey = (view: MapView, wall: boolean, metersPerPx2d: number, headingRad: number) =>
  `${view}:${wall ? "wall" : "screen"}:${metersPerPx2d}:${headingRad}`;

// startS: route distance where the drive starts (the 3D first part is built
// around it; only the first build of a view uses it).
function build(view: MapView, wall: boolean, metersPerPx2d: number, headingRad: number, startS: number) {
  const key = buildKey(view, wall, metersPerPx2d, headingRad);
  let p = builds.get(key);
  if (!p) {
    p = (async () => {
      const t0 = performance.now();
      let inWorker = true;
      let b = await buildInWorker(view, wall, metersPerPx2d, startS)?.catch((error: unknown) => {
        console.warn("[IVI MOCK] map worker failed; building on the page.", error);
        return null;
      }) ?? null;
      if (!b) {
        inWorker = false;
        b = await buildOnMainThread(view, wall, metersPerPx2d);
      }
      // World frame -> Drive3DLayer frame (course heading, about 0.33 deg):
      // one fixed rotation on the root, never updated per frame.
      b.root.rotation.z = -headingRad;
      b.root.matrixAutoUpdate = false;
      b.root.updateMatrix();
      const built: Built = { ...b, inWorker, readyMs: Math.round(performance.now() - t0), rest: null, restStats: null };
      // The other rows join the same root and chunk list (culled like the
      // rest, so far rows are uploaded to the GPU only when they come near).
      built.rest = b.rest?.then((r) => {
        const a0 = performance.now();
        r.root.matrixAutoUpdate = false;
        built.root.add(r.root);
        built.chunks.push(...r.chunks);
        built.restStats = {
          restMs: Math.round(performance.now() - t0), restBuildMs: r.buildMs, restChunks: r.chunks.length,
          restAddMs: Math.round(performance.now() - a0),
        };
      }, (error: unknown) => {
        console.warn("[IVI MOCK] map renderer v2: the far part of the 3D map failed to build.", error);
      }) ?? null;
      return built;
    })();
    p.catch(() => builds.delete(key));
    builds.set(key, p);
  }
  return p;
}

function makeSky() {
  const C = mapV2.colors3d;
  const sky = new Mesh(new SphereGeometry(800, 32, 16), new ShaderMaterial({
    uniforms: { top: { value: new Color(C.skyTop) }, hor: { value: new Color(C.horizon) } },
    vertexShader: "varying vec3 vd; void main(){ vd = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 hor; varying vec3 vd; void main(){ float h = smoothstep(0.0, 0.30, vd.z); gl_FragColor = vec4(mix(hor, top, h), 1.0);\n#include <colorspace_fragment>\n}",
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
  }));
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  return sky;
}

export type MapSceneOptions = { headingRad: number; metersPerPx2d: number; startS: number };

export async function loadMapScene(view: MapView, wall: boolean, options: MapSceneOptions): Promise<MapScene> {
  const cached = builds.has(buildKey(view, wall, options.metersPerPx2d, options.headingRad));
  const b = await build(view, wall, options.metersPerPx2d, options.headingRad, options.startS);
  const { headingRad } = options;
  const ch = Math.cos(headingRad);
  const sh = Math.sin(headingRad);
  const chunkCfg = view === "2d" ? mapV2.chunkMeters2d : mapV2.chunkMeters;
  const chunkSize = wall ? chunkCfg.wall : chunkCfg.screen;
  // Distance culling of whole chunks (centres), on top of the camera
  // frustum per mesh. 2D: the screen extent around the puck plus a chunk
  // margin (the heading-up rotation is small).
  const v3 = mapV2.visibleMeters["3d"];
  const v2 = mapV2.visibleMeters["2d"];
  const margin = view === "2d" ? chunkSize * 0.75 : 0;
  const side = (view === "3d" ? (wall ? v3.wallSide : v3.side) : (wall ? v2.wallSide : v2.side)) + margin;
  const ahead = (view === "3d" ? (wall ? v3.wallAhead : v3.ahead) : (wall ? v2.wallAhead : v2.ahead)) + margin;
  const behind = view === "3d" ? 120 + chunkSize / 2 : (wall ? v2.wallBehind : v2.behind) + margin;
  // 3D: ground plane and sky dome follow the car / camera. 2D: land colour plane.
  const ground = new Mesh(
    new PlaneGeometry(2400, 2400),
    basic({ color: view === "3d" ? mapV2.colors3d.ground : mapV2.colors2d.land, depthTest: false, depthWrite: false }),
  );
  ground.renderOrder = view === "3d" ? -100 : -300;
  ground.frustumCulled = false;
  const sky = view === "3d" ? makeSky() : null;
  const added: Object3D[] = [];
  let installedScene: Scene | null = null;
  let renderer: WebGLRenderer | null = null;

  const stats: MapSceneStats = {
    view, wall, cached, worldMd5: b.worldMd5, loadMs: b.loadMs, buildMs: b.buildMs,
    readyMs: b.readyMs, inWorker: b.inWorker, vehiclesMs: b.vehiclesMs, vehicles: !!b.vehicles, ...b.stats,
  };
  const addRestStats = () => { if (b.restStats) Object.assign(stats, b.restStats); };
  addRestStats();
  void b.rest?.then(addRestStats);
  return {
    stats,
    labelWorld: b.labelWorld,
    vehicles: b.vehicles,
    install(scene, gl) {
      installedScene = scene;
      renderer = gl;
      for (const o of [b.root, ground, ...(sky ? [sky] : [])]) {
        scene.add(o);
        added.push(o);
      }
      if (view === "3d") {
        const C = mapV2.colors3d;
        scene.background = new Color(C.horizon);
        scene.fog = new FogExp2(C.fog, mapV2.fog3d.density);
        // Render method v2 light rig: only lit materials (MeshStandard: the
        // cars, vehicles3d.ts) use it; map surfaces are unlit and not tone
        // mapped, so their palette stays exact.
        const lt = mapV2.lighting;
        const hemi = new HemisphereLight(lt.hemisphere.sky, lt.hemisphere.ground, lt.hemisphere.intensity);
        hemi.position.set(0, 0, 1);
        const sun = new DirectionalLight(lt.sun.color, lt.sun.intensity);
        sun.position.set(lt.sun.direction[0], lt.sun.direction[1], lt.sun.direction[2]);
        const lights: Object3D[] = [hemi, sun, sun.target];
        for (const sx of [-1, 1]) {
          const f = new DirectionalLight(lt.fill.color, lt.fill.intensity);
          f.position.set(sx * lt.fill.direction[0], lt.fill.direction[1], lt.fill.direction[2]);
          lights.push(f);
        }
        for (const l of lights) {
          scene.add(l);
          added.push(l);
        }
        gl.toneMapping = lt.toneMapping === "neutral" ? NeutralToneMapping : NoToneMapping;
        gl.toneMappingExposure = lt.exposure;
      } else {
        scene.background = new Color(mapV2.colors2d.land);
        scene.fog = null;
      }
    },
    update(egoDistance, egoLateral, camera, hideBridges = false) {
      // distance culling in the world frame (+ the camera frustum per mesh)
      for (const c of b.chunks) {
        c.object.visible = !(hideBridges && c.object.userData.hideAfterIcjc) && Math.abs(c.x - egoLateral) < side &&
          c.y > egoDistance - behind &&
          c.y < egoDistance + ahead;
      }
      // ego in the Drive3DLayer frame
      const ax = egoLateral * ch + egoDistance * sh;
      const ay = -egoLateral * sh + egoDistance * ch;
      ground.position.set(Math.round(ax / 50) * 50, Math.round(ay / 50) * 50, view === "3d" ? 0 : -0.1);
      if (sky) sky.position.copy(camera.position);
    },
    uninstall() {
      for (const o of added) installedScene?.remove(o);
      added.length = 0;
      if (renderer) renderer.toneMapping = NoToneMapping;
      ground.geometry.dispose();
      (ground.material as Material).dispose();
      if (sky) {
        sky.geometry.dispose();
        (sky.material as Material).dispose();
      }
      installedScene = null;
      renderer = null;
    },
  };
}

// Warm the map build (data fetch + geometry) before the layer mounts.
export function preloadMapScene(view: MapView, wall: boolean, options: MapSceneOptions) {
  void build(view, wall, options.metersPerPx2d, options.headingRad, options.startS).catch(() => {});
}
