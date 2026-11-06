// Cars of the 3D map (v2): the ego (graphite), the lead car of the
// following-distance script and the ambient traffic (white clay, simulated by
// trafficSim.ts on the routes of trafficFlows.ts), as
// lit models (MeshStandardMaterial, render method v2 light rig) with soft
// contact shadows. One InstancedMesh per vehicle type + one for all shadows,
// so the draw calls stay fixed however many cars are on screen. Port of the
// approved lab lookdev (_workspace/ivi-map/lab/render3d/map3d.js, vehicles).
//
// Everything is in the map world frame (x right of travel, y = course
// distance, z up): `root` gets the same fixed course-heading rotation as the
// map (Drive3DLayer adds it to the scene).
//
//   const v = createVehicles3d(cars, traffic, wall);
//   v.update({ t, ego, lead, egoSoftX, merge });   // every frame before render
//   v.dispose();
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import mapV2 from "../../config/map-v2.json";
import type { CarGeo, CarSet } from "./carModels";
import { VEHICLE_TYPES, type RouteData, type TrafficPayload, type VehicleType } from "./trafficFlows";
import { createTrafficSim, type MergePlan } from "./trafficSim";

const V = mapV2.vehicles3d;
const TR = mapV2.traffic3d;

export type VehiclePose = { x: number; y: number; z?: number; yaw: number };

export type VehicleFrame = {
  // traffic time (s): runs from the 3D view mount (home screen included on
  // p1), never backwards; the traffic is stepped up to it
  t: number;
  // ego (drawn pose) and its speed along the road (m/s)
  ego: VehiclePose & { v: number };
  // lead car (sedan), its colour (null = white clay) and speed
  lead: (VehiclePose & { tint: Color | null; v: number }) | null;
  // lateral of the lane the ego is about to enter (cars there make room), or null
  egoSoftX: number | null;
  // the car (and the lead car) pull out from a shoulder now: `plan(d0, d1)`
  // gives their tracks with their pull-outs delayed by d0 / d1 s; the delays
  // with the fewest on-screen conflicts (from `delays`) are passed to
  // `chosen`, and the cars that would still meet a track (or end up between
  // the two in their lane) are taken out once
  merge?: { plan: (d0: number, d1: number) => MergePlan; delays: number[]; chosen?: (d: [number, number]) => void } | null;
};

const geometryOf = (g: CarGeo) => {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(g.position, 3));
  geo.setAttribute("normal", new BufferAttribute(g.normal, 3));
  geo.setAttribute("color", new BufferAttribute(g.color, 3));
  geo.computeBoundingSphere();
  return geo;
};

function shadowTexture() {
  // rounded-rectangle blur: a soft core + a tighter darker inner layer
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 128;
  const g = cv.getContext("2d")!;
  g.filter = "blur(7px)";
  g.fillStyle = "rgba(0,0,0,0.85)";
  g.beginPath();
  g.roundRect(14, 18, 36, 92, 12);
  g.fill();
  g.filter = "blur(2.5px)";
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath();
  g.roundRect(18, 22, 28, 84, 8);
  g.fill();
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// Instance colour that turns the clay white into `hex` (same model, colour only).
export function leadTintFor(stageHex: string) {
  const white = new Color(V.clay.body);
  const target = white.clone().lerp(new Color(stageHex), V.leadTint.mix);
  return new Color(target.r / white.r, target.g / white.g, target.b / white.b);
}

export function createVehicles3d(cars: CarSet, traffic: TrafficPayload, wall: boolean) {
  const root = new Group();
  const maxPer = wall ? V.maxPerType.wall : V.maxPerType.screen;
  const ahead = wall ? TR.visible.wallAhead : TR.visible.ahead;
  const side = wall ? TR.visible.wallSide : TR.visible.side;
  const behind = TR.visible.behind;

  const trafficMat = new MeshStandardMaterial({ vertexColors: true, roughness: V.roughness.traffic, metalness: 0, envMapIntensity: 0 });
  const egoMat = new MeshStandardMaterial({ vertexColors: true, roughness: V.roughness.ego, metalness: 0, envMapIntensity: 0 });
  const geos: Record<VehicleType, BufferGeometry> = {
    sedan: geometryOf(cars.sedan), suv: geometryOf(cars.suv), truck: geometryOf(cars.truck), bus: geometryOf(cars.bus),
  };
  // far stand-ins beyond lodMeters (low-poly, same colours)
  const farGeos: Record<VehicleType, BufferGeometry> = {
    sedan: geometryOf(cars.far.sedan), suv: geometryOf(cars.far.suv), truck: geometryOf(cars.far.truck), bus: geometryOf(cars.far.bus),
  };
  const lod = wall ? V.lodMeters.wall : V.lodMeters.screen;
  const makeInst = (g: BufferGeometry) => {
    const m = new InstancedMesh(g, trafficMat, maxPer);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(maxPer * 3).fill(1), 3);
    m.frustumCulled = false;
    m.count = 0;
    root.add(m);
    return m;
  };
  const inst = {} as Record<VehicleType, InstancedMesh>;
  const farInst = {} as Record<VehicleType, InstancedMesh>;
  for (const t of VEHICLE_TYPES) {
    inst[t] = makeInst(geos[t]);
    farInst[t] = makeInst(farGeos[t]);
  }
  const egoGeo = geometryOf(cars.ego);
  const ego = new Mesh(egoGeo, egoMat);
  ego.renderOrder = 2;
  root.add(ego);

  const shTex = shadowTexture();
  const shMat = new MeshBasicMaterial({ map: shTex, color: V.shadow.color, transparent: true, depthWrite: false, opacity: V.shadow.opacity });
  shMat.toneMapped = false;
  const shGeo = new PlaneGeometry(1, 1);
  const shadows = new InstancedMesh(shGeo, shMat, maxPer * VEHICLE_TYPES.length + 2);
  shadows.renderOrder = 1.1;
  shadows.frustumCulled = false;
  shadows.count = 0;
  root.add(shadows);

  // ?trafficCheck=1: gap / overlap statistics every step (verification)
  const check = new URLSearchParams(typeof location === "undefined" ? "" : location.search).get("trafficCheck") === "1";
  const sim = createTrafficSim(traffic, TR.seed, check);
  const routes = sim.routes;

  // Per route: station intervals near the car, recomputed every
  // `refreshMeters` of travel (with that much margin). Segments are scanned
  // in blocks of BLOCK with a precomputed box, so a refresh stays well under
  // a millisecond.
  const BLOCK = 32;
  const blocks = routes.map((f: RouteData) => {
    const P = f.pts;
    const nSeg = P.length / 3 - 1;
    const out = new Float32Array(Math.ceil(nSeg / BLOCK) * 4);
    for (let b = 0; b * BLOCK < nSeg; b++) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = b * BLOCK; i <= Math.min(nSeg, (b + 1) * BLOCK); i++) {
        const x = P[i * 3], y = P[i * 3 + 1];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      out.set([x0, y0, x1, y1], b * 4);
    }
    return out;
  });
  const intervals: number[][] = routes.map(() => []);
  const refreshMeters = TR.refreshMeters;
  let lastX = Infinity, lastY = Infinity;
  const refreshIntervals = (x: number, y: number) => {
    const m = refreshMeters + 15;
    const bx0 = x - side - m, bx1 = x + side + m, by0 = y - behind - m, by1 = y + ahead + m;
    routes.forEach((f, k) => {
      const out: number[] = [];
      const P = f.pts;
      const nSeg = P.length / 3 - 1;
      const B = blocks[k];
      let open = -1;
      for (let b = 0; b * BLOCK < nSeg; b++) {
        const blockHit = B[b * 4 + 2] >= bx0 && B[b * 4] <= bx1 && B[b * 4 + 3] >= by0 && B[b * 4 + 1] <= by1;
        const iEnd = Math.min(nSeg, (b + 1) * BLOCK);
        if (!blockHit) {
          if (open >= 0) { out.push(f.cum[open], f.cum[b * BLOCK]); open = -1; }
          continue;
        }
        for (let i = b * BLOCK; i < iEnd; i++) {
          const ax = P[i * 3], ay = P[i * 3 + 1], cx = P[i * 3 + 3], cy = P[i * 3 + 4];
          const hit = Math.max(ax, cx) >= bx0 && Math.min(ax, cx) <= bx1 && Math.max(ay, cy) >= by0 && Math.min(ay, cy) <= by1;
          if (hit && open < 0) open = i;
          if (!hit && open >= 0) { out.push(f.cum[open], f.cum[i]); open = -1; }
        }
      }
      if (open >= 0) out.push(f.cum[open], f.cum[nSeg]);
      intervals[k] = out;
    });
    lastX = x;
    lastY = y;
  };

  const m4 = new Matrix4();
  const q4 = new Matrix4();
  const sc = new Vector3();
  const WHITE = new Color(1, 1, 1);
  const cnt: Record<VehicleType, number> = { sedan: 0, suv: 0, truck: 0, bus: 0 };
  const farCnt: Record<VehicleType, number> = { sedan: 0, suv: 0, truck: 0, bus: 0 };
  let ns = 0;
  let shown = 0;
  let egoX = 0, egoY = 0;
  const put = (type: VehicleType, x: number, y: number, z: number, yaw: number, tint: Color) => {
    const far = (x - egoX) * (x - egoX) + (y - egoY) * (y - egoY) > lod * lod;
    const counts = far ? farCnt : cnt;
    if (counts[type] >= maxPer) return;
    m4.makeRotationZ(yaw);
    m4.setPosition(x, y, z);
    const im = (far ? farInst : inst)[type];
    const i = counts[type]++;
    im.setMatrixAt(i, m4);
    im.setColorAt(i, tint);
    const [wd, ln] = V.footprint[type];
    q4.makeRotationZ(yaw).scale(sc.set(wd * V.shadow.widthScale, ln * V.shadow.lengthScale, 1));
    q4.setPosition(x + Math.sin(yaw) * V.shadow.rearOffset, y - Math.cos(yaw) * V.shadow.rearOffset, z + 0.04);
    shadows.setMatrixAt(ns++, q4);
    shown++;
  };

  let updMs = 0, updN = 0, updMax = 0;
  const update = (frame: VehicleFrame) => {
    const t0 = performance.now();
    const { t, ego: e } = frame;
    const len = V.lengths;
    sim.advance(t, {
      ego: { x: e.x, y: e.y, v: e.v, len: len.ego },
      lead: frame.lead ? { x: frame.lead.x, y: frame.lead.y, v: frame.lead.v, len: len.sedan } : null,
      egoSoftX: frame.egoSoftX,
    });
    if (frame.merge) {
      const ex = e.x, ey = e.y;
      const d = sim.clearForMerge(frame.merge.plan,
        (x, y) => y - ey > -12 && y - ey < ahead && Math.abs(x - ex) < 60, frame.merge.delays);
      frame.merge.chosen?.(d);
    }
    if (Math.abs(e.x - lastX) > refreshMeters || Math.abs(e.y - lastY) > refreshMeters) refreshIntervals(e.x, e.y);
    for (const k of VEHICLE_TYPES) { cnt[k] = 0; farCnt[k] = 0; }
    egoX = e.x;
    egoY = e.y;
    ns = 0;
    shown = 0;
    // cars between the last two steps (smooth at any frame rate)
    const a = sim.alpha(t);
    for (const c of sim.cars) {
      if (c.dead) continue;
      const iv = intervals[c.r];
      const st = c.pp + (c.p - c.pp) * a;
      let inside = false;
      for (let q = 0; q < iv.length; q += 2) if (st >= iv[q] && st <= iv[q + 1]) { inside = true; break; }
      if (!inside) continue;
      const q = sim.poseAt(c.r, st);
      const dy = q.y - e.y, dx = q.x - e.x;
      if (dy < -behind || dy > ahead || Math.abs(dx) > side) continue;
      put(VEHICLE_TYPES[c.type], q.x, q.y, q.z, Math.atan2(-q.tx, q.ty), WHITE);
    }
    if (frame.lead) {
      const l = frame.lead;
      put("sedan", l.x, l.y, l.z ?? 0, l.yaw, l.tint ?? WHITE);
    }
    // ego and its shadow
    ego.position.set(e.x, e.y, e.z ?? 0);
    ego.rotation.set(0, 0, e.yaw);
    q4.makeRotationZ(e.yaw).scale(sc.set(V.shadow.ego[0], V.shadow.ego[1], 1));
    q4.setPosition(e.x + Math.sin(e.yaw) * V.shadow.rearOffset, e.y - Math.cos(e.yaw) * V.shadow.rearOffset, 0.05);
    shadows.setMatrixAt(ns++, q4);
    for (const k of VEHICLE_TYPES) {
      for (const [im, n] of [[inst[k], cnt[k]], [farInst[k], farCnt[k]]] as const) {
        im.count = n;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
    shadows.count = ns;
    shadows.instanceMatrix.needsUpdate = true;
    const ms = performance.now() - t0;
    updMs += ms;
    updN++;
    if (ms > updMax) updMax = ms;
  };

  const dispose = () => {
    root.removeFromParent();
    for (const g of [...Object.values(geos), ...Object.values(farGeos)]) g.dispose();
    egoGeo.dispose();
    trafficMat.dispose();
    egoMat.dispose();
    shGeo.dispose();
    shMat.dispose();
    shTex.dispose();
  };

  return {
    root,
    update,
    dispose,
    stats: () => ({
      vehicles: shown, near: { ...cnt }, far: { ...farCnt }, routes: routes.length, modelTris: cars.tris,
      updateMs: updN ? +(updMs / updN).toFixed(3) : 0, updateMaxMs: +updMax.toFixed(2),
      traffic: sim.stats(), trafficEvents: sim.events().slice(-8), trafficTime: +sim.time().toFixed(2), ego: { x: +egoX.toFixed(2), y: +egoY.toFixed(2) },
    }),
    // verification: speed table of the cars around the ego (nominal km/h)
    // lateral of a traffic lane (route id, e.g. "AN2") at course position y
    laneX: (id: string, y: number) => sim.laneX(id, y),
    speedTable: (y0: number, y1: number) => sim.speedTable(y0, y1),
    // verification: cars near the ego (route id, position, speed)
    carsNear: (y0: number, y1: number) => sim.cars.filter((c) => !c.dead).map((c) => {
      const q = sim.poseAt(c.r, c.p);
      return { id: c.id, route: routes[c.r].id, x: +q.x.toFixed(2), y: +q.y.toFixed(2), v: +c.v.toFixed(3), len: c.len };
    }).filter((c) => c.y >= y0 && c.y <= y1),
  };
}

export type Vehicles3d = ReturnType<typeof createVehicles3d>;
