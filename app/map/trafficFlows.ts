// Ambient traffic routes of the 3D map (v2): the lane centre lines the cars
// drive on, built once with the 3D map (in the map worker) and sent to the
// page as typed arrays. The cars themselves (car-following, speeds, spawning)
// are simulated on the page by trafficSim.ts; vehicles3d.ts draws them.
//
// Only the two carriageways of the drive carry cars (2026-11-04): expressway A
// both ways (A-N = the ego direction, A-S opposite) and, after the exit, urban
// expressway B both ways (B-N, B-S). No city-road cars (they used to pop in
// and out where those roads pass under decks or through underpasses).
//
// Lane 4 of A-N (the exit lane) is one "group" of three routes that share it
// up to the 판교IC ramp: straight on along A-N, the ramp into B-N lane 1
// (right), and the ramp then over to the B-N lane added on the left at
// 620-700 m. So the ramp and B-N are fed from the expressway and nothing
// appears at the start of the ramp. B-S runs on into A-S lanes 5/6 (the
// on-ramp lanes after the B -> A link) and ends there, out of view behind the
// start. Shoulders are never used.
//
// A route is a polyline (x right, y along the course, z up) with its own
// stations (arc length), tangents and a desired base speed per point (scene
// m/s, before the per-car factor and wave).
import mapV2 from "../../config/map-v2.json";
import type { RoadInfo } from "./buildMap3d";
import { Path } from "./mapGeometry";
import type { MapWorld, Pt } from "./worldData";

export const VEHICLE_TYPES = ["sedan", "suv", "truck", "bus"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export type RouteData = {
  id: string;            // "AN0".."AN3", "X0" (ramp -> B-N lane 1), "X1" (ramp -> B-N lane 2), "AS0".."AS3", "BS0", "BS1"
  group: number;         // routes of one group share the start of their lane (see `shared`)
  pts: Float32Array;     // x, y, z per point (lane centre)
  tan: Float32Array;     // tx, ty per point
  cum: Float32Array;     // station per point
  vdes: Float32Array;    // desired base speed per point (scene m/s)
  length: number;
  share: number;         // spawn share within its group
  right: boolean;        // more trucks / buses (outer lanes)
  gaps: [number, number];// bumper gaps (m) of the initial population and the spawns
};

export type TrafficPayload = {
  routes: RouteData[];
  // [route a, route b, station]: a and b are the same lane up to `station`
  shared: Array<[number, number, number]>;
  cars: number;          // (kept for stats; the population is made by the sim)
};

const TR = mapV2.traffic3d;
const LANE = mapV2.laneWidthMeters;
const K = TR.sceneKmhPerNominal / 3.6;   // nominal km/h -> scene m/s

export function buildTrafficFlows(world: MapWorld, _roadInfo?: RoadInfo[]): TrafficPayload {
  const cw = new Map(world.carriageways.map((c) => [c.id, c]));
  const routes: RouteData[] = [];

  type Seg = { P: Pt[]; Z: number[]; v: number[] };
  // lane centre points of carriageway `id`, lane `off(i)` (offset from its
  // reference line), points kept while `keep(i, y)`
  const lanePts = (id: string, off: (i: number) => number, keep: (i: number, y: number) => boolean, kmh: (i: number, y: number) => number): Seg => {
    const c = cw.get(id);
    const out: Seg = { P: [], Z: [], v: [] };
    if (!c) return out;
    const path = new Path(c.ref);
    for (let i = 0; i < c.ref.length; i++) {
      const o = off(i);
      const x = path.P[i][0] + path.N[i][0] * o;
      const y = path.P[i][1] + path.N[i][1] * o;
      if (!keep(i, y)) continue;
      out.P.push([x, y]);
      out.Z.push(c.zs ? c.zs[i] : c.z || 0);
      out.v.push(kmh(i, y) * K);
    }
    return out;
  };
  const lanesOf = (id: string) => (i: number) => cw.get(id)!.prof[i][0];

  const add = (id: string, group: number, segs: Seg[], share: number, right: boolean, gaps: number[]) => {
    const P: Pt[] = [];
    const Z: number[] = [];
    const v: number[] = [];
    for (const s of segs) {
      for (let i = 0; i < s.P.length; i++) {
        const last = P[P.length - 1];
        if (last && Math.hypot(s.P[i][0] - last[0], s.P[i][1] - last[1]) < 0.05) continue;
        P.push(s.P[i]); Z.push(s.Z[i]); v.push(s.v[i]);
      }
    }
    if (P.length < 2) return;
    const path = new Path(P, Z);
    const n = P.length;
    const pts = new Float32Array(n * 3);
    const tan = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      pts.set([P[i][0], P[i][1], Z[i]], i * 3);
      tan.set(path.T[i], i * 2);
    }
    // desired speed eased over ~60 m (speed changes between sections)
    const vdes = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0, w = 0;
      for (let j = i; j >= 0 && path.cum[i] - path.cum[j] <= 30; j--) { sum += v[j]; w++; }
      for (let j = i + 1; j < n && path.cum[j] - path.cum[i] <= 30; j++) { sum += v[j]; w++; }
      vdes[i] = sum / w;
    }
    routes.push({
      id, group, pts, tan, cum: new Float32Array(path.cum), vdes, length: path.L, share, right,
      gaps: [gaps[0], gaps[1]],
    });
  };

  const L = TR.lanesKmh;
  const G = TR.gapsMeters;
  const all = () => true;
  let group = 0;

  // A-N: lanes 1-3 (k = 0..2 from the left) on their own; lane 4 (k = 3) with the exit routes.
  for (let k = 0; k < 3; k++) {
    add(`AN${k}`, group++, [lanePts("A-N", () => (k + 0.5) * LANE, all, () => L.aNorth[k])], 1, k >= 2, G.aNorth);
  }
  {
    const g = group++;
    const exitY = cw.get("B-N")?.ref[0][1] ?? 300;
    const an3 = (keep: (i: number, y: number) => boolean) =>
      lanePts("A-N", () => 3.5 * LANE, keep, () => L.aNorth[3]);
    const bnLanes = lanesOf("B-N");
    // B-N: reference = left edge, lanes counted from the right; the ramp is
    // one lane until the left lane is added at 620-700 m.
    const widened = (i: number) => Math.min(1, Math.max(0, bnLanes(i) - 1));
    const rampKmh = (lane: number) => (i: number) => {
      const w = widened(i);
      return L.ramp + (L.bNorthRightLeft[lane] - L.ramp) * w;
    };
    const bn0 = lanePts("B-N", (i) => (bnLanes(i) - 0.5) * LANE, all, rampKmh(0));
    const ease = (u: number) => u * u * (3 - 2 * u);
    const bn1 = lanePts("B-N", (i) => (bnLanes(i) - 0.5) * LANE - LANE * ease(widened(i)), all, rampKmh(1));
    const S = TR.exitShare;
    add("AN3", g, [an3(all)], S.straight, true, G.aNorthLane4);
    add("X0", g, [an3((_, y) => y < exitY), bn0], S.exitRight, true, G.aNorthLane4);
    add("X1", g, [an3((_, y) => y < exitY), bn1], S.exitLeft, true, G.aNorthLane4);
  }
  // A-S: lanes 1-4 from its left (the median side).
  for (let k = 0; k < 4; k++) {
    add(`AS${k}`, group++, [lanePts("A-S", () => (k + 0.5) * LANE, all, () => L.aSouth[k])], 1, k >= 2, G.aSouth);
  }
  // B-S lane k (from its left), then on along A-S lane 5 + k while that lane
  // is there (it tapers out behind the start).
  {
    const bs = cw.get("B-S");
    const asLanes = lanesOf("A-S");
    if (bs) {
      const endY = bs.ref[bs.ref.length - 1][1];
      for (let k = 0; k < 2; k++) {
        const seg = lanePts("B-S", () => (k + 0.5) * LANE, all, () => L.bSouthLeftRight[k]);
        let ended = false;
        const tail = lanePts("A-S", () => (4 + k + 0.5) * LANE, (i, y) => {
          if (y >= endY - 2 || ended) return false;
          if (asLanes(i) - (4 + k) <= 0.7) { ended = true; return false; }
          return true;
        }, () => L.aSouthAux);
        add(`BS${k}`, group++, [seg, tail], 1, k === 1, G.b);
      }
    }
  }

  // Where routes of one group part: the first station at which their centre
  // lines are more than 2.2 m apart (the cars no longer overlap).
  const shared: Array<[number, number, number]> = [];
  for (let a = 0; a < routes.length; a++) {
    for (let b = a + 1; b < routes.length; b++) {
      if (routes[a].group !== routes[b].group) continue;
      const A = routes[a], B = routes[b];
      const at = (r: RouteData, st: number) => {
        let lo = 0, hi = r.cum.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.cum[m] <= st) lo = m; else hi = m; }
        const f = Math.min(1, Math.max(0, (st - r.cum[lo]) / ((r.cum[hi] - r.cum[lo]) || 1)));
        return [r.pts[lo * 3] + (r.pts[hi * 3] - r.pts[lo * 3]) * f, r.pts[lo * 3 + 1] + (r.pts[hi * 3 + 1] - r.pts[lo * 3 + 1]) * f];
      };
      let st = 0;
      const end = Math.min(A.length, B.length);
      for (; st < end; st += 1) {
        const p = at(A, st), q = at(B, st);
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 2.2) break;
      }
      shared.push([a, b, st]);
    }
  }
  return { routes, shared, cars: 0 };
}

export function trafficTransfer(t: TrafficPayload): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const r of t.routes) {
    for (const a of [r.pts, r.tan, r.cum, r.vdes]) out.push(a.buffer as ArrayBuffer);
  }
  return out;
}
