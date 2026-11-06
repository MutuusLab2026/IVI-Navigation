// 2D map scene (Google 2D map panel grammar, R20 / Xpeng L03), built once
// from the same map world as the 3D view: landcover, water, buildings (fill +
// 1 px outline), roads by class (casing + fill), the scenario carriageways as
// bands from their lane profile. Port of the approved lab lookdev
// (_workspace/ivi-map/lab/render2d/map2d.js, map part only; the route line,
// puck and labels stay with Drive3DLayer in this batch).
//
// Everything is flat at z 0, painted in order without depth (negative render
// orders, so the route line and other overlays always draw on top).
import { Group, LineBasicMaterial } from "three";
import mapV2 from "../../config/map-v2.json";
import { Layer, Lines, basic, nrm, offsetLine, openRing, polyArea, sub, triangulate, type Chunk } from "./mapGeometry";
import type { MapWorld, Pt, Road } from "./worldData";

const C = mapV2.colors2d;
const LANE = mapV2.laneWidthMeters;

// widths shown on the map (m). Google z17 draws small streets wider than they are.
function dispWidth(r: Road) {
  if (r.estate) return 5;
  switch (r.cls) {
    case "local": return Math.min(10, Math.max(7, r.width));
    case "collector": return Math.min(16, Math.max(12, r.width * 0.8));
    case "arterial": return Math.min(26, Math.max(18, r.width * 0.7));
    case "urban_expressway": return 22;
    case "expressway": return 30;
    case "ramp": return 9;
  }
  return r.width;
}
const isHw = (r: Road) => r.cls === "expressway" || r.cls === "ramp";

export type Map2dBuild = { root: Group; chunks: Chunk[]; stats: Record<string, number> };

// `px`: metres per screen pixel at the map scale (casing width).
export function buildMap2d(world: MapWorld, wall: boolean, px: number): Map2dBuild {
  const CH = wall ? mapV2.chunkMeters2d.wall : mapV2.chunkMeters2d.screen;
  const root = new Group();
  const chunks: Chunk[] = [];
  const layer = (hex: string, order: number) => new Layer(CH, basic({ color: hex, depthTest: false, depthWrite: false }), order - 200);
  const casing = px * mapV2.map2dCasingPx;

  // order: landcover 1-4, water 5, buildings 6-7, roads 10+, carriageways 40+, over-roads 60+
  const L = {
    riverbank: layer(C.riverbank, 1), park: layer(C.park, 2), forest: layer(C.forest, 2), golf: layer(C.golf, 3), school: layer(C.school, 3),
    water: layer(C.water, 5), bld: layer(C.bldFill, 6),
    estateCase: layer(C.estateCase, 10), estateFill: layer(C.estateFill, 11),
    localCase: layer(C.localCase, 12), localFill: layer(C.localFill, 13),
    majorCase: layer(C.majorCase, 20), majorFill: layer(C.majorFill, 21),
    urbanCase: layer(C.majorCase, 24), urbanFill: layer(C.majorFill, 25),
    hwCase: layer(C.hwCase, 30), hwFill: layer(C.hwFill, 31),
    cwCase: layer(C.hwCase, 40), cwFill: layer(C.hwFill, 41), cwUrbCase: layer(C.majorCase, 40), cwUrbFill: layer(C.majorFill, 42),
    flyCase: layer(C.hwCase, 50), flyFill: layer(C.hwFill, 51),
    overCase: layer(C.majorCase, 60), overFill: layer(C.majorFill, 61),
  };
  const lineMat = new LineBasicMaterial({ color: C.bldLine, depthTest: false, depthWrite: false });
  lineMat.toneMapped = false;
  const bldLine = new Lines(CH, lineMat, 7 - 200);
  const areaLayer: Record<string, Layer> = {
    riverbank: L.riverbank, park: L.park, forest: L.forest, golf: L.golf, school: L.school, water: L.water,
  };
  for (const a of world.areas) {
    const lay = areaLayer[a.kind];
    if (lay) lay.poly(a.poly);
  }
  // buildings: footprint polygons, never overlapping (checked in the generator)
  let nB = 0;
  for (const b of world.buildings.items) {
    const P = openRing(b.fp);
    if (P.length < 3) continue;
    if (wall && (b.k === "greenhouse" || Math.abs(polyArea(P)) < mapV2.wall.minBuildingAreaM2)) continue;
    let cx = 0, cy = 0;
    for (const p of P) { cx += p[0]; cy += p[1]; }
    cx /= P.length; cy /= P.length;
    L.bld.tris(P.map((p) => [p[0], p[1], 0]), triangulate(P), null, cx, cy);
    if (!wall) bldLine.ring(P, cx, cy);
    nB++;
  }
  for (const r of world.roads) {
    const w = dispWidth(r), P = r.pts;
    if (r.grade === "over") { L.overCase.stroke(P, w + 2 * casing, true, 0, 0.8); L.overFill.stroke(P, w, true, 0, 0.8); continue; }
    if (r.estate) { L.estateCase.stroke(P, w + 2 * casing, true, 0, 0.8); L.estateFill.stroke(P, w, true, 0, 0.8); }
    else if (r.cls === "local") { L.localCase.stroke(P, w + 2 * casing, true, 0, 0.8); L.localFill.stroke(P, w, true, 0, 0.8); }
    else if (r.cls === "collector" || r.cls === "arterial") { L.majorCase.stroke(P, w + 2 * casing, true, 0, 0.8); L.majorFill.stroke(P, w, true, 0, 0.8); }
    else if (r.cls === "urban_expressway") { L.urbanCase.stroke(P, w + 2 * casing, true, 0, 0.8); L.urbanFill.stroke(P, w, true, 0, 0.8); }
    else if (isHw(r)) { L.hwCase.stroke(P, w + 2 * casing, true, 0, 0.8); L.hwFill.stroke(P, w, true, 0, 0.8); }
  }
  // carriageways: band between the outer edges of the lane profile (lanes x 3.41 + shoulders)
  type Band = { c: (typeof world.carriageways)[number]; Lf: Pt[]; Rt: Pt[]; kind: (i: number) => "fly" | "ramp" | "urb" };
  const bands: Band[] = [];
  for (const c of world.carriageways) {
    const Lf = offsetLine(c.ref, c.prof.map((p) => -p[1]));
    const Rt = offsetLine(c.ref, c.prof.map((p) => p[0] * LANE + p[2]));
    const cL = offsetLine(Lf, -casing), cR = offsetLine(Rt, casing);
    // IC ramp (blue-grey) vs city expressway (light)
    const isRampAt = (y: number) => c.road === "A" || (c.id === "B-N" ? y < 640 : y < 1000);
    const kind = (i: number) => {
      const y = (c.ref[i][1] + c.ref[i + 1][1]) / 2;
      return c.id === "B-S" && y < 1000 ? "fly" as const : isRampAt(y) ? "ramp" as const : "urb" as const;
    };
    bands.push({ c, Lf, Rt, kind });
    for (let i = 0; i < Lf.length - 1; i++) {
      const k = kind(i);
      const caseL = k === "fly" ? L.flyCase : k === "ramp" ? L.cwCase : L.cwUrbCase;
      const fillL = k === "fly" ? L.flyFill : k === "ramp" ? L.cwFill : L.cwUrbFill;
      caseL.quad([cL[i][0], cL[i][1], 0], [cR[i][0], cR[i][1], 0], [cR[i + 1][0], cR[i + 1][1], 0], [cL[i + 1][0], cL[i + 1][1], 0]);
      fillL.quad([Lf[i][0], Lf[i][1], 0], [Rt[i][0], Rt[i][1], 0], [Rt[i + 1][0], Rt[i + 1][1], 0], [Lf[i + 1][0], Lf[i + 1][1], 0]);
    }
  }
  // Narrow gaps between neighbouring carriageways (the median between the
  // two directions, the strip between the mainline and the IC ramp before
  // the gore) are filled with the road colour: at map scale they would read
  // as a hairline seam or a notch. Gaps wider than `gapFill` stay land (the
  // gore opens as a clean wedge, as on the reference map).
  const GAP = mapV2.map2dGapFillMeters;
  // the flyover (raised part of a carriageway) crosses other roads: never bridged
  const raised = (c: Band["c"], i: number) => (c.zs?.[i] ?? c.z ?? 0) > 0.3;
  // segments of each band edge bucketed by y (20 m), for the nearest-point search
  const BUCKET = 20;
  const segIndex = new Map<Pt[], Map<number, number[]>>();
  for (const b of bands) {
    for (const E of [b.Lf, b.Rt]) {
      const m = new Map<number, number[]>();
      for (let j = 0; j < E.length - 1; j++) {
        if (raised(b.c, j) || raised(b.c, j + 1)) continue;
        const y0 = Math.floor((Math.min(E[j][1], E[j + 1][1]) - GAP) / BUCKET);
        const y1 = Math.floor((Math.max(E[j][1], E[j + 1][1]) + GAP) / BUCKET);
        for (let k = y0; k <= y1; k++) {
          let arr = m.get(k);
          if (!arr) m.set(k, (arr = []));
          arr.push(j);
        }
      }
      segIndex.set(E, m);
    }
  }
  for (const a of bands) {
    for (const b of bands) {
      if (b === a) continue;
      for (const edge of [a.Lf, a.Rt]) {
        const other = [b.Lf, b.Rt];
        // nearest point on b's edges, if it faces this edge across a narrow gap
        const near = edge.map((p, i) => {
          if (raised(a.c, i)) return null;
          const q = edge[Math.min(edge.length - 1, i + 1)], o = edge[Math.max(0, i - 1)];
          const t = nrm(sub(q, o));
          let best: Pt | null = null, bd = GAP;
          for (const E of other) {
            for (const j of segIndex.get(E)!.get(Math.floor(p[1] / BUCKET)) ?? []) {
              const u = E[j], v = E[j + 1];
              const dx = v[0] - u[0], dy = v[1] - u[1], l2 = dx * dx + dy * dy || 1;
              const f = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / l2));
              const x = u[0] + dx * f, y = u[1] + dy * f, d = Math.hypot(x - p[0], y - p[1]);
              // roughly parallel edges only, and the gap runs across the road
              const ed = nrm([dx, dy]);
              if (d < bd && d > 0.02 && Math.abs(ed[0] * t[0] + ed[1] * t[1]) > 0.96 &&
                Math.abs(((x - p[0]) * t[0] + (y - p[1]) * t[1]) / d) < 0.35) {
                bd = d;
                best = [x, y];
              }
            }
          }
          return best;
        });
        for (let i = 0; i < edge.length - 1; i++) {
          const n0 = near[i], n1 = near[i + 1];
          if (!n0 || !n1) continue;
          const k = a.kind(Math.min(i, a.c.ref.length - 2));
          const fillL = k === "ramp" ? L.cwFill : L.cwUrbFill;
          fillL.quad([edge[i][0], edge[i][1], 0], [n0[0], n0[1], 0], [n1[0], n1[1], 0], [edge[i + 1][0], edge[i + 1][1], 0]);
        }
      }
    }
  }
  for (const l of Object.values(L)) l.build(root, chunks);
  bldLine.build(root, chunks);
  return { root, chunks, stats: { buildings: nB, chunks: chunks.length } };
}
