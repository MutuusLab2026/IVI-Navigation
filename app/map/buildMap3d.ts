// 3D map scene (Xpeng x AMap SR grammar, render method v2 blue-grey road),
// built once from the map world: landcover, city roads (flat, elevated decks,
// underpass cuts), the scenario carriageways extruded from their lane profile
// with markings, barriers and the gore, buildings extruded from their
// footprints, and trees. Port of the approved lab lookdev
// (_workspace/ivi-map/lab/render3d/map3d.js, world part only; vehicles,
// route, cues and labels stay with Drive3DLayer in this batch).
//
// Map surfaces are unlit with baked shading (exact palette); flat ground
// layers are painted in order without depth, solids (decks, walls,
// buildings) use depth.
import {
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  FrontSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Vector3,
  Color,
  type BufferAttribute,
} from "three";
import mapV2 from "../../config/map-v2.json";
import {
  Layer,
  Path,
  basic,
  dedupe,
  edges,
  lowerBound,
  mulberry,
  nrm,
  openRing,
  pointInPoly,
  polyArea,
  rgb,
  smooth,
  sub,
  triangulate,
  type Chunk,
  type RGB,
  type V3,
} from "./mapGeometry";
import type { Building, Carriageway, MapWorld, Pt, Road } from "./worldData";

const C = mapV2.colors3d;
const LANE = mapV2.laneWidthMeters;
const LIGHT = new Vector3(0.35, -0.55, 0.76).normalize();

// unlit baked shading: top faces bright, sides by light direction
function shade(hex: string, nx: number, ny: number, nz: number): RGB {
  const c = new Color(hex);
  if (nz > 0.7) return [c.r, c.g, c.b];
  const f = 0.78 + 0.24 * Math.max(0, nx * LIGHT.x + ny * LIGHT.y + nz * LIGHT.z) - (nz < -0.5 ? 0.2 : 0);
  return [c.r * f, c.g * f, c.b * f];
}
function shadeSmooth(hex: string, nx: number, ny: number, nz: number): RGB {
  const c = new Color(hex);
  const f = Math.min(1.06, 0.8 + 0.16 * Math.max(0, nx * LIGHT.x + ny * LIGHT.y + nz * LIGHT.z) + 0.1 * Math.max(0, nz) - 0.12 * Math.max(0, -nz));
  return [c.r * f, c.g * f, c.b * f];
}

type CW = Carriageway & {
  path: Path;
  ys: number[];
  sign: number;
  lanes: (i: number) => number;
  lsh: (i: number) => number;
  rsh: (i: number) => number;
};

// Per city road (world.roads order): deck heights and underpass cut mask, for
// the traffic flows (trafficFlows.ts) built from the same map.
export type RoadInfo = { r: Road; Zr: number[] | null; cut: boolean[] | null };

export type Map3dBuild = { root: Group; chunks: Chunk[]; stats: Record<string, number>; roadInfo: RoadInfo[] };

// Build in two parts (first frame sooner): the chunk rows near the start
// first (`inside` true: chunk centre y in [y0, y1)), then all other rows
// (`inside` false). Each part only works on the world features that can put
// geometry into its rows, so the two parts together are the whole map with
// no chunk built twice. The world runs along y (= route distance s).
export type BuildRows = { y0: number; y1: number; inside: boolean };

// Seeded random per tree candidate (not one sequence over the whole map), so
// a tree does not move when the map is built in parts.
function cellRnd(...keys: number[]) {
  let h = mapV2.trees.seed | 0;
  for (const k of keys) h = Math.imul(h ^ (Math.round(k) | 0), 0x9e3779b1) ^ (h >>> 15);
  return mulberry(h);
}

export function buildMap3d(world: MapWorld, wall: boolean, rows?: BuildRows): Map3dBuild {
  const CH = wall ? mapV2.chunkMeters.wall : mapV2.chunkMeters.screen;
  // Chunk rows kept by this part, and whether a feature spanning y (lo..hi,
  // plus how far its geometry reaches beyond its points) can reach them.
  const keepRow = (ky: number) => !rows || (((ky + 0.5) * CH >= rows.y0 && (ky + 0.5) * CH < rows.y1) === rows.inside);
  const keepY = (y: number) => keepRow(Math.floor(y / CH));
  const reaches = (lo: number, hi: number, pad: number) => {
    if (!rows) return true;
    for (let ky = Math.floor((lo - pad) / CH); ky <= Math.floor((hi + pad) / CH); ky++) if (keepRow(ky)) return true;
    return false;
  };
  const ySpan = (P: ArrayLike<Pt>) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i++) { const y = P[i][1]; if (y < lo) lo = y; if (y > hi) hi = y; }
    return [lo, hi] as const;
  };
  const root = new Group();
  const chunks: Chunk[] = [];
  const flat = (hex: string, order: number) => new Layer(CH, basic({ color: hex, depthTest: false, depthWrite: false }), order);
  const trans = (hex: string, order: number, opacity: number) =>
    new Layer(CH, basic({ color: hex, transparent: true, opacity, depthWrite: false }), order);
  const deckline = (hex: string) =>
    new Layer(CH, basic({ color: hex, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), 1);
  const solid = () => new Layer(CH, basic({ vertexColors: true }), 0, true);

  const L = {
    riverbank: flat(C.riverbank, -90), park: flat(C.park, -89), forest: flat(C.forest, -89),
    golf: flat(C.golf, -88), school: flat(C.school, -88), water: flat(C.water, -85),
    sidewalk: flat(C.sidewalk, -80), estate: flat(C.estate, -76), local: flat(C.local, -75),
    collector: flat(C.collector, -73), arterial: flat(C.arterial, -72), cityYellow: flat(C.yellow, -70), cityWhite: flat(C.white, -70),
    hwCity: flat(C.asphalt, -68), hwCityLine: flat(C.white, -66),
    grass: flat(C.park, -61), cwAsphalt: flat(C.asphalt, -60), cwMedian: flat(C.median, -59),
    cwWhite: flat(C.white, -55), cwYellow: flat(C.yellow, -55),
    // transparent ground shading under decks: before the route overlays
    underShadow: trans(C.underShadow, -50, C.underShadowOpacity),
    solid: solid(), bld: solid(),
    bridgeSolid: solid(), bridgeShadow: trans(C.underShadow, -50, C.underShadowOpacity),
    bridgeYellow: deckline(C.yellow),
    deckWhite: deckline(C.white), deckYellow: deckline(C.yellow),
  };
  const areaLayer: Record<string, Layer> = {
    riverbank: L.riverbank, park: L.park, forest: L.forest, golf: L.golf, school: L.school, water: L.water,
  };

  // --- walls, boxes
  const wallTop = rgb(C.wallTop);
  function wallStrip(lay: Layer, Pts: V3[], Ns: Pt[], h = 0.9, t = 0.36, base = 0) {
    for (let i = 0; i < Pts.length - 1; i++) {
      const a = Pts[i], b = Pts[i + 1], na = Ns[i], nb = Ns[i + 1];
      const al: Pt = [a[0] - na[0] * t / 2, a[1] - na[1] * t / 2], ar: Pt = [a[0] + na[0] * t / 2, a[1] + na[1] * t / 2];
      const bl: Pt = [b[0] - nb[0] * t / 2, b[1] - nb[1] * t / 2], br: Pt = [b[0] + nb[0] * t / 2, b[1] + nb[1] * t / 2];
      const za0 = a[2] - base, zb0 = b[2] - base, za1 = a[2] + h, zb1 = b[2] + h;
      lay.quad([...al, za1], [...ar, za1], [...br, zb1], [...bl, zb1], wallTop);
      lay.quad([...al, za0], [...al, za1], [...bl, zb1], [...bl, zb0], shade(C.wallSide, -na[0], -na[1], 0));
      lay.quad([...ar, za0], [...br, zb0], [...br, zb1], [...ar, za1], shade(C.wallSide, na[0], na[1], 0));
    }
  }
  function box(lay: Layer, cx: number, cy: number, z0: number, z1: number, sx: number, sy: number, hex: string, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = [[-sx, -sy], [sx, -sy], [sx, sy], [-sx, sy]].map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c] as Pt);
    lay.quad([...P[0], z1], [...P[1], z1], [...P[2], z1], [...P[3], z1], shade(hex, 0, 0, 1));
    for (let k = 0; k < 4; k++) {
      const a = P[k], b = P[(k + 1) % 4], n = nrm([b[1] - a[1], -(b[0] - a[0])]);
      lay.quad([...a, z0], [...b, z0], [...b, z1], [...a, z1], shade(hex, n[0], n[1], 0));
    }
  }
  function dashedFlat(lay: Layer, P: Pt[], w: number, dash: number, gap: number, phase = 0) {
    const path = new Path(P);
    for (let a = phase; a < path.L; a += dash + gap) {
      const b = Math.min(path.L, a + dash), pa = path.at(a), pb = path.at(b), hw = w / 2;
      const na = [pa.ty, -pa.tx], nb = [pb.ty, -pb.tx];
      lay.quad([pa.x - na[0] * hw, pa.y - na[1] * hw, 0], [pa.x + na[0] * hw, pa.y + na[1] * hw, 0],
        [pb.x + nb[0] * hw, pb.y + nb[1] * hw, 0], [pb.x - nb[0] * hw, pb.y - nb[1] * hw, 0]);
    }
  }

  // --- route and carriageways
  const route = world.route.pts;
  const egoX = (s: number) => {
    let lo = 0, hi = route.length - 1;
    if (s <= route[0][1]) return route[0][0];
    if (s >= route[hi][1]) return route[hi][0];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (route[m][1] <= s) lo = m; else hi = m; }
    const a = route[lo], b = route[hi];
    return a[0] + (b[0] - a[0]) * (s - a[1]) / (b[1] - a[1]);
  };
  const CWS: Record<string, CW> = {};
  for (const c of world.carriageways) {
    const Z = c.zs ? c.zs : c.ref.map(() => c.z || 0);
    CWS[c.id] = {
      ...c, path: new Path(c.ref, Z), ys: c.ref.map((p) => p[1]), sign: c.dir === "+" ? 1 : -1,
      lanes: (i) => c.prof[i][0], lsh: (i) => c.prof[i][1], rsh: (i) => c.prof[i][2],
    };
  }
  const stAtY = (cw: CW, y: number) => {
    const i = Math.min(cw.ys.length - 2, lowerBound(cw.ys, y, cw.sign));
    const f = Math.min(1, Math.max(0, (y - cw.ys[i]) / ((cw.ys[i + 1] - cw.ys[i]) || 1)));
    return cw.path.cum[i] + (cw.path.cum[i + 1] - cw.path.cum[i]) * f;
  };
  const cwPt = (cw: CW, y: number, o: number | ((i: number) => number)) => cw.path.at(stAtY(cw, y), o);
  function nearCw(cw: CW, x: number, y: number) {
    let best = { d: 1e9, u: 0, i: 0 };
    const P = cw.path.P, N = cw.path.N;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1];
      if (Math.abs(a[1] - y) > 400 && Math.abs(b[1] - y) > 400) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      const px = a[0] + dx * t, py = a[1] + dy * t, d = Math.hypot(x - px, y - py);
      if (d < best.d) best = { d, u: (x - px) * N[i][0] + (y - py) * N[i][1], i };
    }
    return best;
  }
  const crossIds: Record<string, string[]> = { A: ["A-N", "A-S"], B: ["B-N", "B-S"] };
  function inCorridor(x: number, y: number, ids: string[], pad = 2.5) {
    for (const id of ids) {
      const cw = CWS[id], n = nearCw(cw, x, y), i = n.i;
      if (cw.path.Z[i] > 3) continue;     // elevated part: the road passes below at grade
      if (n.u > -cw.lsh(i) - pad && n.u < cw.lanes(i) * LANE + cw.rsh(i) + pad && n.d < 60) return true;
    }
    return false;
  }
  const distCw = (x: number, y: number, ids: string[]) => {
    let d = 1e9;
    for (const id of ids) d = Math.min(d, nearCw(CWS[id], x, y).d);
    return d;
  };

  // --- landcover
  for (const a of world.areas) {
    const lay = areaLayer[a.kind];
    if (!lay) continue;
    if (rows) {
      // the whole polygon goes to the chunk of its vertex mean (Layer.poly)
      const P = openRing(a.poly);
      let cy = 0;
      for (const p of P) cy += p[1];
      if (!keepY(cy / P.length)) continue;
    }
    lay.poly(a.poly);
  }

  // --- city roads: flat parts in painter layers, elevated parts as 3D decks,
  // under-passes cut at the crossing corridor
  const rampEnds: Pt[] = [];
  for (const r of world.roads) if (r.cls === "ramp") rampEnds.push(r.pts[0], r.pts[r.pts.length - 1]);
  const roadZ = (r: Road) => {
    // overpasses ("over") and the 수도권제1순환 viaduct (H4): elevated around the crossing, ramps either side
    if (!(r.grade === "over" || r.id === "H4")) return null;
    const ids = crossIds[r.cross ?? ""] || crossIds.B;
    const Hh = r.id === "H4" ? 9.5 : 7.5, flatLen = r.id === "H4" ? 90 : 45, ramp = r.id === "H4" ? 380 : 170;
    return r.pts.map(([x, y]) => Hh * (1 - smooth(flatLen, flatLen + ramp, distCw(x, y, ids))));
  };
  const cutMask = (r: Road) => {
    if (r.grade !== "under" || r.id === "H4") return null;
    const ids = crossIds[r.cross ?? ""] || [];
    return r.pts.map(([x, y]) => inCorridor(x, y, ids));
  };
  const asphaltTop = shade(C.asphalt, 0, 0, 1);
  function deckRoad(P: Pt[], Z: number[], w: number, nLanes: number) {
    const [Lf, Rt] = edges(P, w / 2);
    const sk = 1.1;
    for (let i = 0; i < P.length - 1; i++) {
      if (Z[i] < 0.25 && Z[i + 1] < 0.25) continue;
      const za = Z[i], zb = Z[i + 1];
      L.bridgeSolid.quad([...Lf[i], za], [...Rt[i], za], [...Rt[i + 1], zb], [...Lf[i + 1], zb], asphaltTop);
      const t = nrm(sub(P[i + 1], P[i])), n: Pt = [t[1], -t[0]];
      L.bridgeSolid.quad([...Lf[i], za - sk], [...Lf[i], za], [...Lf[i + 1], zb], [...Lf[i + 1], zb - sk], shade(C.concrete, -n[0], -n[1], 0));
      L.bridgeSolid.quad([...Rt[i], za - sk], [...Rt[i + 1], zb - sk], [...Rt[i + 1], zb], [...Rt[i], za], shade(C.concrete, n[0], n[1], 0));
      L.bridgeSolid.quad([...Lf[i], za - sk], [...Lf[i + 1], zb - sk], [...Rt[i + 1], zb - sk], [...Rt[i], za - sk], shade(C.concrete, 0, 0, -1));
      wallStrip(L.bridgeSolid, [[...Lf[i], za], [...Lf[i + 1], zb]], [n, n], 0.8, 0.22);
      wallStrip(L.bridgeSolid, [[...Rt[i], za], [...Rt[i + 1], zb]], [n, n], 0.8, 0.22);
      const hw = 0.09, c0 = P[i], c1 = P[i + 1];
      for (const o of nLanes > 2 ? [-0.18, 0.18] : [0]) {
        L.bridgeYellow.quad([c0[0] + n[0] * (o - hw), c0[1] + n[1] * (o - hw), za + 0.02], [c0[0] + n[0] * (o + hw), c0[1] + n[1] * (o + hw), za + 0.02],
          [c1[0] + n[0] * (o + hw), c1[1] + n[1] * (o + hw), zb + 0.02], [c1[0] + n[0] * (o - hw), c1[1] + n[1] * (o - hw), zb + 0.02]);
      }
      const off = [-za * 0.25, za * 0.12];
      L.bridgeShadow.quad([Lf[i][0] + off[0], Lf[i][1] + off[1], 0.03], [Rt[i][0] + off[0], Rt[i][1] + off[1], 0.03],
        [Rt[i + 1][0] + off[0], Rt[i + 1][1] + off[1], 0.03], [Lf[i + 1][0] + off[0], Lf[i + 1][1] + off[1], 0.03]);
    }
    // piers every ~32 m where the deck is high
    const path = new Path(P, Z);
    for (let a = 16; a < path.L; a += 32) {
      const p = path.at(a);
      if (p.z < 3.2) continue;
      const rot = Math.atan2(p.ty, p.tx);
      if (w > 20) { for (const o of [-w / 4, w / 4]) box(L.bridgeSolid, p.x + p.ty * o, p.y - p.tx * o, 0, p.z - 1.1, 0.9, 0.9, C.concrete, rot); }
      else box(L.bridgeSolid, p.x, p.y, 0, p.z - 1.1, 0.9, w * 0.3, C.concrete, rot);
    }
  }
  const roadLayer = (r: Road) =>
    r.estate ? L.estate : r.cls === "local" ? L.local : r.cls === "collector" ? L.collector : r.cls === "arterial" ? L.arterial : L.hwCity;
  let nRoads = 0;
  const roadInfo: RoadInfo[] = [];
  for (const sourceRoad of world.roads) {
    // Refine only underpass boundaries; sparse vertices cut approaches early.
    let r = sourceRoad;
    if (r.grade === "under" && r.id !== "H4") {
      const p = new Path(r.pts);
      const pts: Pt[] = [];
      for (let st = 0; st < p.L; st += 2) { const q = p.at(st); pts.push([q.x, q.y]); }
      pts.push(r.pts[r.pts.length - 1]);
      r = { ...r, pts };
    }
    const Zr = roadZ(r), cut = cutMask(r);
    roadInfo.push({ r, Zr, cut });
    nRoads++;
    // geometry: w/2 + sidewalk from the points, deck shadows and piers a few m more
    if (rows) { const [lo, hi] = ySpan(r.pts); if (!reaches(lo, hi, r.width / 2 + 12)) continue; }
    const w = r.width;
    const runs: Pt[][] = [];
    let cur: Pt[] = [];
    for (let i = 0; i < r.pts.length; i++) {
      const isFlat = (!Zr || Zr[i] < 0.25) && !(cut && cut[i]);
      if (isFlat) cur.push(r.pts[i]);
      else {
        if (cur.length) {
          if (Zr && Zr[i] >= 0.25) cur.push(r.pts[i]);
          runs.push(cur);
        }
        cur = [];
      }
    }
    if (cur.length) runs.push(cur);
    const lay = roadLayer(r);
    const sw = r.cls === "local" || r.estate ? 1.4 : 3;
    for (const run of runs) {
      if (run.length < 2) continue;
      const caps = !cut;     // square ends where the road is cut for an underpass
      if (r.cls !== "expressway" && r.cls !== "ramp" && r.cls !== "urban_expressway") L.sidewalk.stroke(run, w + 2 * sw, caps);
      lay.stroke(run, w, caps);
      const [D] = dedupe(run);
      if (D.length < 2) continue;
      if (r.cls === "arterial") {
        for (const o of [-0.17, 0.17]) { const [Lf] = edges(D, -o); L.cityYellow.stroke(Lf, 0.14, false); }
        for (let k = 1; k * LANE < w / 2 - 1.2; k++) for (const sgn of [-1, 1]) { const [Lf] = edges(D, sgn * k * LANE); dashedFlat(L.cityWhite, Lf, 0.13, 3, 5); }
      } else if (r.cls === "collector") L.cityYellow.stroke(run, 0.14, false);
      else if (r.cls === "expressway" || r.cls === "urban_expressway") {
        for (let k = 1; k * LANE < w / 2 - 1; k++) for (const sgn of [-1, 1]) { const [Lf] = edges(D, sgn * k * LANE); dashedFlat(L.hwCityLine, Lf, 0.15, 8, 12); }
      }
    }
    if (Zr) { const [P, Z] = dedupe(r.pts, Zr); deckRoad(P, Z, w, w > 20 ? 4 : 2); }
    // Underpass entrance shade: on the visible road end only (6 m back from
    // the last point outside the crossing corridor). The lab quad reached 4 m
    // into the corridor and, drawn as a transparent overlay, darkened the
    // expressway lanes where the drive passes over the underpass (s ~120).
    if (cut) for (let i = 1; i < r.pts.length; i++) if (cut[i] !== cut[i - 1]) {
      const a = cut[i] ? r.pts[i - 1] : r.pts[i], b = cut[i] ? r.pts[i] : r.pts[i - 1], t = nrm(sub(b, a)), n: Pt = [t[1], -t[0]], hw = w / 2;
      const a0: Pt = [a[0] - t[0] * 6, a[1] - t[1] * 6];
      // Retaining walls distinguish an underpass from an unfinished road.
      for (const side of [-1, 1]) {
        const off = side * (hw + 0.25);
        wallStrip(L.solid, [[a0[0] + n[0] * off, a0[1] + n[1] * off, 0],
          [a[0] + n[0] * off, a[1] + n[1] * off, 0]], [n, n], 0.8, 0.3);
      }
      L.underShadow.quad([a0[0] - n[0] * hw, a0[1] - n[1] * hw, 0.03], [a0[0] + n[0] * hw, a0[1] + n[1] * hw, 0.03],
        [a[0] + n[0] * hw, a[1] + n[1] * hw, 0.03], [a[0] - n[0] * hw, a[1] - n[1] * hw, 0.03]);
    }
  }

  // --- carriageways (expressway A, urban expressway B)
  const AN = CWS["A-N"], AS = CWS["A-S"], BN = CWS["B-N"], BS = CWS["B-S"];
  const nearRamp = (x: number, y: number) => rampEnds.some((p) => Math.hypot(p[0] - x, p[1] - y) < 22);
  type Offset = number | ((i: number) => number);
  function laneLine(cw: CW, offFn: Offset, existFn: (i: number, y: number) => boolean,
    colorFn: (y: number, z: number) => "white" | "yellow", dash: number, gap: number, w = 0.2) {
    const p = cw.path, n = p.P.length;
    const emit = (a: number, b: number, colr: string, z0: number, z1: number) => {
      const lay = (z0 > 0.25 || z1 > 0.25) ? (colr === "yellow" ? L.deckYellow : L.deckWhite) : (colr === "yellow" ? L.cwYellow : L.cwWhite);
      const pa = p.at(a, offFn), pb = p.at(b, offFn), hw = w / 2, na = [pa.ty, -pa.tx], nb = [pb.ty, -pb.tx];
      const za = pa.z + (pa.z > 0.25 ? 0.03 : 0), zb = pb.z + (pb.z > 0.25 ? 0.03 : 0);
      lay.quad([pa.x - na[0] * hw, pa.y - na[1] * hw, za], [pa.x + na[0] * hw, pa.y + na[1] * hw, za],
        [pb.x + nb[0] * hw, pb.y + nb[1] * hw, zb], [pb.x - nb[0] * hw, pb.y - nb[1] * hw, zb]);
    };
    if (dash) {
      for (let a = 0; a < p.L; a += dash + gap) {
        const m = p.at(a + dash / 2);
        if (!existFn(m.i, m.y)) continue;
        const b = Math.min(p.L, a + dash), mid = (a + b) / 2;
        emit(a, mid, colorFn(m.y, m.z), p.at(a).z, m.z);
        emit(mid, b, colorFn(m.y, m.z), m.z, p.at(b).z);
      }
    } else {
      for (let i = 0; i < n - 1; i++) {
        const y = (p.P[i][1] + p.P[i + 1][1]) / 2;
        if (!existFn(i, y)) continue;
        const seg = p.cum[i + 1] - p.cum[i], steps = Math.max(1, Math.ceil(seg / 10));
        for (let k = 0; k < steps; k++) emit(p.cum[i] + seg * k / steps, p.cum[i] + seg * (k + 1) / steps, colorFn(y, p.Z[i]), 0, 0);
      }
    }
  }
  const concreteBottom = shade(C.concrete, 0, 0, -1);
  for (const cw of [AN, AS, BN, BS]) {
    const p = cw.path, n = p.P.length;
    const left = (i: number) => -cw.lsh(i), right = (i: number) => cw.lanes(i) * LANE + cw.rsh(i);
    for (let i = 0; i < n - 1; i++) {
      const z0 = p.Z[i], z1 = p.Z[i + 1];
      const seg = p.cum[i + 1] - p.cum[i], steps = Math.max(1, Math.ceil(seg / 10));
      for (let k = 0; k < steps; k++) {
        const a = p.at(p.cum[i] + seg * k / steps, left), b = p.at(p.cum[i] + seg * (k + 1) / steps, left);
        const c = p.at(p.cum[i] + seg * (k + 1) / steps, right), d = p.at(p.cum[i] + seg * k / steps, right);
        if (z0 < 0.25 && z1 < 0.25) L.cwAsphalt.quad([a.x, a.y, 0], [d.x, d.y, 0], [c.x, c.y, 0], [b.x, b.y, 0]);
        else {
          const sk = 1.3, nn: Pt = [a.ty, -a.tx];
          L.solid.quad([a.x, a.y, a.z], [d.x, d.y, d.z], [c.x, c.y, c.z], [b.x, b.y, b.z], asphaltTop);
          L.solid.quad([a.x, a.y, a.z - sk], [a.x, a.y, a.z], [b.x, b.y, b.z], [b.x, b.y, b.z - sk], shade(C.concrete, -nn[0], -nn[1], 0));
          L.solid.quad([d.x, d.y, d.z - sk], [c.x, c.y, c.z - sk], [c.x, c.y, c.z], [d.x, d.y, d.z], shade(C.concrete, nn[0], nn[1], 0));
          L.solid.quad([a.x, a.y, a.z - sk], [b.x, b.y, b.z - sk], [c.x, c.y, c.z - sk], [d.x, d.y, d.z - sk], concreteBottom);
          wallStrip(L.solid, [[a.x, a.y, a.z], [b.x, b.y, b.z]], [nn, nn], 0.9, 0.24);
          wallStrip(L.solid, [[d.x, d.y, d.z], [c.x, c.y, c.z]], [nn, nn], 0.9, 0.24);
          const zz = (a.z + b.z) / 2, off = [-zz * 0.25, zz * 0.12];
          L.underShadow.quad([a.x + off[0], a.y + off[1], 0.03], [d.x + off[0], d.y + off[1], 0.03], [c.x + off[0], c.y + off[1], 0.03], [b.x + off[0], b.y + off[1], 0.03]);
        }
      }
    }
    for (let a = 10; a < p.L; a += 30) {
      const q = p.at(a, (i) => cw.lanes(i) * LANE / 2);
      if (q.z > 3.2) box(L.solid, q.x, q.y, 0, q.z - 1.3, 1.0, 2.6, C.concrete, Math.atan2(q.ty, q.tx));
    }
    // markings: lane boundaries (dashed 8/12), left edge (yellow on the median side), right edge (white)
    const maxL = Math.ceil(Math.max(...cw.prof.map((q) => q[0])));
    const fromRight = cw === BN;
    for (let k = 1; k < maxL; k++) {
      const off = fromRight ? (i: number) => (cw.lanes(i) - k) * LANE : () => k * LANE;
      laneLine(cw, off, (i) => cw.lanes(i) - k > 0.3, () => "white", 8, 12);
    }
    laneLine(cw, () => 0, (_i, y) => !(cw === BN && y < 361),
      (y, z) => (cw === AN || cw === AS) || (cw === BN && y > 660) || (cw === BS && z < 0.25 && y > 950) ? "yellow" : "white", 0, 0, 0.2);
    if (cw === BN) laneLine(cw, () => 0, (_i, y) => y >= 300 && y < 361, () => "white", 2.5, 2.5, 0.32);     // exit taper (dashed)
    laneLine(cw, (i) => cw.lanes(i) * LANE, (_i, y) => !(cw === AN && y > 300 && y < 361), () => "white", 0, 0, 0.2);
    // walls: outer (right) barrier; median barrier shared with the opposite carriageway when close
    const other = ({ "A-N": AS, "A-S": AN, "B-N": BS, "B-S": BN } as Record<string, CW>)[cw.id];
    const otherYMin = other ? Math.min(...other.ys) : 0, otherYMax = other ? Math.max(...other.ys) : 0;
    const RW: V3[] = [], RN: Pt[] = [], LW: V3[] = [], LN: Pt[] = [], MW: V3[] = [], MN: Pt[] = [];
    const flush = (Pts: V3[], Ns: Pt[]) => {
      if (Pts.length > 1) wallStrip(L.solid, Pts.slice(), Ns.slice(), 0.7, 0.2);
      Pts.length = 0;
      Ns.length = 0;
    };
    for (let i = 0; i < n; i++) {
      const P = p.P[i], N = p.N[i], y = P[1], z = p.Z[i];
      if (z > 0.25) { flush(RW, RN); flush(LW, LN); flush(MW, MN); continue; }
      const ro = cw.lanes(i) * LANE + cw.rsh(i) + 0.3, rx = P[0] + N[0] * ro, ry = P[1] + N[1] * ro;
      const skipR = (cw === AN && y > 282 && y < 495) || nearRamp(rx, ry);
      if (skipR) flush(RW, RN); else { RW.push([rx, ry, 0]); RN.push(N); }
      const lo = -cw.lsh(i) - 0.3, lx = P[0] + N[0] * lo, ly = P[1] + N[1] * lo;
      let oth: ReturnType<typeof cwPt> | null = null;
      if (other && y > otherYMin && y < otherYMax) {
        const q = cwPt(other, y, (j) => -other.lsh(j));
        if (q.z < 0.25 && Math.hypot(q.x - (P[0] - N[0] * cw.lsh(i)), q.y - y) < 5) oth = q;
      }
      if (oth) {
        flush(LW, LN);
        if (cw.dir === "+") {        // one shared median barrier + median strip
          const ex = P[0] - N[0] * cw.lsh(i), mx = (ex + oth.x) / 2;
          MW.push([mx, y, 0]); MN.push(N);
          if (i < n - 1) {
            const P2 = p.P[i + 1], N2 = p.N[i + 1], e2 = P2[0] - N2[0] * cw.lsh(i + 1), q2 = cwPt(other, P2[1], (j) => -other.lsh(j));
            if (Math.abs(q2.x - e2) < 5) L.cwMedian.quad([ex, y, 0], [oth.x, y, 0], [q2.x, P2[1], 0], [e2, P2[1], 0]);
          }
        }
      } else {
        flush(MW, MN);
        const skipL = (cw === BN && y < 495) || nearRamp(lx, ly);
        if (skipL) flush(LW, LN); else { LW.push([lx, ly, 0]); LN.push(N); }
      }
    }
    flush(RW, RN); flush(LW, LN); flush(MW, MN);
  }
  // gore (도류대) between the A-N lane edge and the exit ramp: asphalt fill + white chevron hatch, then grass
  {
    const aEdge = (y: number) => cwPt(AN, y, () => 4 * LANE), bEdge = (y: number) => cwPt(BN, y, () => 0);
    for (let y = 330; y < 500; y += 2) {
      const a0 = aEdge(y), a1 = aEdge(y + 2), b0 = bEdge(y), b1 = bEdge(y + 2);
      if (b0.x > a0.x) L.cwAsphalt.quad([a0.x, a0.y, 0], [b0.x, b0.y, 0], [b1.x, b1.y, 0], [a1.x, a1.y, 0]);
    }
    for (let y = 364; y < 492; y += 4.5) {
      const a = aEdge(y), b = bEdge(y + 4);
      if (b.x - a.x < 0.6) continue;
      const t = nrm([b.x - a.x, b.y - a.y]), n = [t[1], -t[0]], hw = 0.25;
      L.cwWhite.quad([a.x - n[0] * hw, a.y - n[1] * hw, 0], [a.x + n[0] * hw, a.y + n[1] * hw, 0], [b.x + n[0] * hw, b.y + n[1] * hw, 0], [b.x - n[0] * hw, b.y - n[1] * hw, 0]);
    }
    for (const [cw, o] of [[AN, () => 4 * LANE], [BN, () => 0]] as Array<[CW, () => number]>) {     // gore boundary lines
      for (let y = 361; y < 495; y += 3) {
        const a = cwPt(cw, y, o), b = cwPt(cw, y + 3, o);
        L.cwWhite.quad([a.x - 0.11, a.y, 0], [a.x + 0.11, a.y, 0], [b.x + 0.11, b.y, 0], [b.x - 0.11, b.y, 0]);
      }
    }
    for (let y = 495; y < 700; y += 5) {      // grass between the separated roads (behind the barriers)
      const a0 = cwPt(AN, y, (j) => 4 * LANE + AN.rsh(j) + 0.5), a1 = cwPt(AN, y + 5, (j) => 4 * LANE + AN.rsh(j) + 0.5);
      const b0 = cwPt(BN, y, (j) => -BN.lsh(j) - 0.5), b1 = cwPt(BN, y + 5, (j) => -BN.lsh(j) - 0.5);
      if (b0.x > a0.x + 1) L.grass.quad([a0.x, a0.y, 0], [b0.x, b0.y, 0], [b1.x, b1.y, 0], [a1.x, a1.y, 0]);
    }
  }

  // --- buildings: footprint extruded to its height (white matte, no outlines)
  const footprints = (B: { items: Building[] }) => {
    const out: Array<{ P: Pt[]; h: number; kind: string }> = [];
    for (const it of B.items) {
      const kind = it.k || "house";
      out.push({ P: it.fp, h: it.h, kind });
      if (it.parts) for (const p of it.parts) out.push({ P: p.fp, h: p.h, kind });
    }
    return out;
  };
  const allFootprints = footprints(world.buildings);
  const topC = rgb(C.bldTop);
  const sideDark = new Color(C.bldSideDark), sideLit = new Color(C.bldSide);
  let nB = 0;
  for (const b of allFootprints) {
    let P = b.P;
    if (!P || P.length < 3 || !(b.h > 0)) continue;
    P = openRing(P);
    const area = polyArea(P), aa = Math.abs(area);
    if (wall && (aa < mapV2.wall.minBuildingAreaM2 || b.kind === "greenhouse")) continue;
    const h = b.kind === "greenhouse" ? 3 : b.h;
    let cx = 0, cy = 0;
    for (const p of P) { cx += p[0]; cy += p[1]; }
    cx /= P.length; cy /= P.length;
    if (!keepY(cy)) continue;
    L.bld.tris(P.map((p) => [p[0], p[1], h]), triangulate(P), topC, cx, cy);
    const ccw = area > 0;
    const B2 = L.bld.B(cx, cy);
    for (let i = 0; i < P.length; i++) {
      const a = P[i], c2 = P[(i + 1) % P.length];
      let nx = c2[1] - a[1], ny = -(c2[0] - a[0]);
      if (!ccw) { nx = -nx; ny = -ny; }
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      const lit = Math.max(0, nx * 0.55 + ny * -0.83);
      const s0 = sideDark.clone().lerp(sideLit, 0.35 + 0.65 * lit).toArray();
      const sb = s0.map((v) => v * 0.93);
      const k = B2.p.length / 3;
      B2.p.push(a[0], a[1], 0, c2[0], c2[1], 0, c2[0], c2[1], h, a[0], a[1], h);
      B2.c.push(...sb, ...sb, ...s0, ...s0);
      B2.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    nB++;
  }

  // --- trees (instanced, chunked): parks / forest, expressway verges, street trees
  let nTrees = 0;
  if (mapV2.trees.enabled) {
    // occupancy grid (4 m cells): 1 = road incl. sidewalk, 2 = building, 8 = asphalt only
    const OG = 4, OX0 = -900, OY0 = -1600, ONX = 450, ONY = Math.ceil((21200 - OY0) / OG);
    const occ = new Uint8Array(ONX * ONY);
    const stampDisk = (x: number, y: number, r: number, v: number) => {
      const n = Math.ceil(r / OG), i0 = Math.floor((x - OX0) / OG), j0 = Math.floor((y - OY0) / OG), rr = (r + OG * 0.5) ** 2;
      for (let dj = -n; dj <= n; dj++) {
        const j = j0 + dj;
        if (j < 0 || j >= ONY) continue;
        for (let di = -n; di <= n; di++) {
          const i = i0 + di;
          if (i < 0 || i >= ONX) continue;
          if ((di * OG) ** 2 + (dj * OG) ** 2 <= rr) occ[j * ONX + i] |= v;
        }
      }
    };
    const stampLine = (P: Pt[], r: number, v: number) => {
      for (let k = 0; k < P.length - 1; k++) {
        const a = P[k], b = P[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 3));
        for (let t = 0; t <= n; t++) stampDisk(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n, r, v);
      }
    };
    const occAt = (x: number, y: number) => {
      const i = Math.floor((x - OX0) / OG), j = Math.floor((y - OY0) / OG);
      return i < 0 || j < 0 || i >= ONX || j >= ONY ? 255 : occ[j * ONX + i];
    };
    // (only around the rows this part keeps: trees are placed there only)
    for (const r of world.roads) {
      if (rows) { const [lo, hi] = ySpan(r.pts); if (!reaches(lo, hi, r.width / 2 + 12)) continue; }
      const sw = r.cls === "local" || r.estate ? 1.4 : 3;
      stampLine(r.pts, r.width / 2, 8);
      stampLine(r.pts, r.width / 2 + sw, 1);
    }
    for (const cw of [AN, AS, BN, BS]) {
      const p = cw.path;
      stampLine(p.P.map((q, i) => [q[0] + p.N[i][0] * cw.lanes(i) * LANE / 2, q[1] + p.N[i][1] * cw.lanes(i) * LANE / 2] as Pt), 13, 9);
    }
    for (const b of allFootprints) {
      if (!b.P) continue;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const [x, y] of b.P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (!reaches(y0, y1, 8)) continue;
      for (let y = y0; y <= y1 + OG; y += OG) for (let x = x0; x <= x1 + OG; x += OG) {
        const i = Math.floor((x - OX0) / OG), j = Math.floor((y - OY0) / OG);
        if (i >= 0 && j >= 0 && i < ONX && j < ONY) occ[j * ONX + i] |= 2;
      }
    }

    const can = new IcosahedronGeometry(1, 0); can.scale(1, 1, 1.15); can.translate(0, 0, 1.55);
    const trunk = new CylinderGeometry(0.09, 0.12, 0.9, 5); trunk.rotateX(Math.PI / 2); trunk.translate(0, 0, 0.45);
    const geo = (() => {
      const parts: Array<[BufferGeometry, string]> = [[can.index ? can.toNonIndexed() : can, C.tree], [trunk.toNonIndexed(), C.trunk]];
      const pos: number[] = [], cl: number[] = [];
      const a = new Vector3(), b = new Vector3(), c = new Vector3(), e = new Vector3();
      for (const [g, hex] of parts) {
        const p = g.attributes.position as BufferAttribute;
        for (let i = 0; i < p.count; i += 3) {
          a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
          const nn = e.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
          const s = shadeSmooth(hex, nn.x, nn.y, nn.z);
          for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); cl.push(...s); }
        }
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new Float32BufferAttribute(cl, 3));
      return g;
    })();
    const mat = basic({ vertexColors: true, side: FrontSide });     // closed solids
    const byChunk = new Map<string, Array<[number, number, number, number]>>();
    const add = (px: number, py: number, s: number, rnd: () => number) => {
      if (!keepY(py)) return;
      const k = `${Math.floor(px / CH)},${Math.floor(py / CH)}`;
      let arr = byChunk.get(k);
      if (!arr) byChunk.set(k, (arr = []));
      arr.push([px, py, s, rnd()]);
    };
    const T = mapV2.trees, step = wall ? mapV2.wall.treeStepMeters : T.stepMeters;
    world.areas.forEach((a, ai) => {
      if (a.kind !== "park" && a.kind !== "forest" && a.kind !== "riverbank") return;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const [x, y] of a.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      x0 = Math.max(x0, -420); x1 = Math.min(x1, 420);
      const st = a.kind === "forest" ? step * 0.9 : step * (a.kind === "riverbank" ? 1.8 : 1.3);
      if (!reaches(y0, y1, st)) return;
      for (let x = x0, ix = 0; x < x1; x += st, ix++) for (let y = y0, iy = 0; y < y1; y += st, iy++) {
        if (rows && !reaches(y, y, st)) continue;
        const rnd = cellRnd(1, ai, ix, iy);
        const px = x + (rnd() - 0.5) * st * 0.8, py = y + (rnd() - 0.5) * st * 0.8;
        if (!keepY(py) || !pointInPoly(px, py, a.poly) || (occAt(px, py) & 11)) continue;
        if (Math.abs(px - egoX(py)) > T.maxFromRouteMeters) continue;
        add(px, py, 1.3 + rnd() * 0.9, rnd);
      }
    });
    [AN, AS, BN, BS].forEach((cw, ci) => {
      const p = cw.path;
      const vStep = wall ? mapV2.wall.vergeStepMeters : T.vergeStepMeters;
      for (let st = 0, is = 0; st < p.L; st += vStep, is++) {
        const q = p.at(st);
        if (q.z > 0.25 || (rows && !reaches(q.y, q.y, 40))) continue;
        for (let row = 0; row < 3; row++) {
          const rnd = cellRnd(2, ci, is, row);
          if (rnd() < 0.3) continue;
          const pt = p.at(st + rnd() * 4, (j) => cw.lanes(j) * LANE + cw.rsh(j) + 4 + row * 6 + rnd() * 3);
          if (occAt(pt.x, pt.y) & 11) continue;
          add(pt.x, pt.y, 1.1 + rnd() * 0.7, rnd);
        }
      }
    });
    world.roads.forEach((r, ri) => {
      if (!(r.cls === "arterial" || r.cls === "collector")) return;
      if (rows) { const [lo, hi] = ySpan(r.pts); if (!reaches(lo, hi, r.width / 2 + 12)) return; }
      const [P] = dedupe(r.pts), path = new Path(P), off = r.width / 2 + 2.2;
      const sStep = wall ? mapV2.wall.streetTreeStepMeters : T.streetTreeStepMeters;
      for (let st = 4, is = 0; st < path.L; st += sStep, is++) for (const sg of [-1, 1]) {
        const q = path.at(st, sg * off);
        if (Math.abs(q.x) > 600 || !keepY(q.y)) continue;
        if (occAt(q.x, q.y) & 10) continue;
        const rnd = cellRnd(3, ri, is, sg);
        add(q.x, q.y, 0.95 + rnd() * 0.45, rnd);
      }
    });
    const m4 = new Matrix4();
    const base = new Color(C.tree);
    const tc = C.treeTints.map((h) => { const c = new Color(h); return new Color(c.r / base.r, c.g / base.g, c.b / base.b); });
    for (const [k, arr] of byChunk) {
      const im = new InstancedMesh(geo, mat, arr.length);
      arr.forEach(([x, y, s, r], i) => {
        m4.makeScale(s, s, s * 1.15);
        m4.setPosition(x, y, 0);
        im.setMatrixAt(i, m4);
        im.setColorAt(i, tc[Math.floor(r * 3)]);
      });
      im.computeBoundingSphere();
      im.matrixAutoUpdate = false;
      root.add(im);
      const [cx, cy] = k.split(",").map((v) => (+v + 0.5) * CH);
      chunks.push({ object: im, x: cx, y: cy });
      nTrees += arr.length;
    }
  }

  for (const [name, l] of Object.entries(L)) {
    const first = chunks.length;
    l.build(root, chunks, rows ? (_x, y) => keepY(y) : undefined);
    if (name.startsWith("bridge")) {
      for (let i = first; i < chunks.length; i++) chunks[i].object.userData.hideAfterIcjc = true;
    }
  }
  return { root, chunks, stats: { roads: nRoads, buildings: nB, trees: nTrees, chunks: chunks.length }, roadInfo };
}
