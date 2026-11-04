// Route overlays of the 3D map (v2), painted on the road like the Xpeng SR
// view (user refs 01-03, approved lab lookdev _workspace/ivi-map/lab/render3d/
// map3d.js "route ribbon + lane-change highlight" and "following-distance
// cue"):
//
// - route: a see-through sky band over the ego lane ahead (#8FD0F5 at
//   bandAlpha 0.35, the road and its lane markings show faintly through) with
//   a thin opaque deep-blue centre line (0.22 x band). Caution / danger: the
//   same band and line in the stage colour. All three stages have the same
//   columns, alpha and length (no distance fade, soft edge or breathing), so
//   only the colour changes (user 2026-11-04, lab route-tone B).
// - lane highlight (IC/JC lane change): the whole target lane, a see-through
//   sky fill (laneHighlightColor #4FB6EE at laneHighlightAlpha 0.55, ~#79AFD1
//   over the asphalt, the lane markings show through), no rim (lab target-
//   lane A1, user 2026-11-04). Drive3DLayer fades it out once the lane change
//   is complete.
// - chevrons (B following-distance cue): in the ego lane between the ego and
//   the lead car, one solid deep stage colour (no glow), ~3 at the danger gap.
//
// The overlays are drawn after the map's flat layers (renderOrder), so they
// stay above the lane markings.
// Everything is in the map world frame (x right of travel, y = course
// distance): `root` gets the map's fixed course-heading rotation.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
} from "three";
import mapV2 from "../../config/map-v2.json";
import type { DistanceStage } from "../drive3dModel";

const R = mapV2.route3d;
const CH = R.chevron;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const STAGE_HEX: Record<DistanceStage, string> = R.chevron.colors;

// rows of vertices across a strip, rgba vertex colours
function dynStrip(cols: number, maxRows: number, order: number) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(maxRows * cols * 3), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(maxRows * cols * 4), 4));
  const idx: number[] = [];
  for (let r = 0; r < maxRows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      idx.push(a, a + 1, a + cols + 1, a, a + cols + 1, a + cols);
    }
  }
  g.setIndex(idx);
  g.setDrawRange(0, 0);
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide });
  mat.toneMapped = false;
  const m = new Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = order;
  return { m, g, cols, maxRows, rows: 0 };
}
type Strip = ReturnType<typeof dynStrip>;

function beginRows(s: Strip) {
  s.rows = 0;
}
// one row: x, y per column, z, rgb per column, alpha per column
function pushRow(s: Strip, xs: ArrayLike<number>, ys: ArrayLike<number>, z: number, rgb: (c: number) => Color, alpha: (c: number) => number) {
  if (s.rows >= s.maxRows) return;
  const P = s.g.attributes.position.array as Float32Array;
  const C = s.g.attributes.color.array as Float32Array;
  for (let c = 0; c < s.cols; c++) {
    const k = s.rows * s.cols + c;
    P[k * 3] = xs[c];
    P[k * 3 + 1] = ys[c];
    P[k * 3 + 2] = z;
    const col = rgb(c);
    C[k * 4] = col.r;
    C[k * 4 + 1] = col.g;
    C[k * 4 + 2] = col.b;
    C[k * 4 + 3] = alpha(c);
  }
  s.rows++;
}
function endRows(s: Strip) {
  s.g.setDrawRange(0, Math.max(0, s.rows - 1) * (s.cols - 1) * 6);
  s.g.attributes.position.needsUpdate = true;
  s.g.attributes.color.needsUpdate = true;
}

export type RouteFrame = {
  dt: number;
  egoDistance: number;
  // planned route lateral at a course distance (lane change + exit)
  routeLateral: (d: number) => number;
  // 0..1: 1 = shown (fades out while the car pulls over)
  visible: number;
  // route colour stage (gap stage, as the v1 ribbon)
  stage: DistanceStage;
};

export type LaneHighlightFrame = {
  egoDistance: number;
  // centre of the target lane at a course distance (lane 4, then the exit lane)
  laneLateral: (d: number) => number;
  amount: number;   // 0..1
};

export type ChevronFrame = {
  dt: number;
  egoDistance: number;
  // ego lane centre at a course distance
  laneLateral: (d: number) => number;
  stage: DistanceStage | null;   // B card stage (null: off)
  leadRel: number | null;        // lead car centre, metres ahead of the ego centre
  reducedMotion: boolean;
};

// wall: the 640 wall cell draws the chevrons wider (chevron.wallHalfWidth;
// lateral only, so how many fit before the lead car does not change).
export function createRouteOverlay3d(options: { wall?: boolean } = {}) {
  const root = new Group();
  const LANE = mapV2.laneWidthMeters;

  // --- route band + centre line
  const RIB = R.columns;
  const ribbon = dynStrip(RIB.length, 110, 1.5);
  root.add(ribbon.m);
  const BAND_A = R.bandAlpha;
  const theme = (stage: DistanceStage) => stage === "normal"
    ? { band: new Color(R.band), line: new Color(R.line) }
    : { band: new Color(STAGE_HEX[stage]), line: new Color(STAGE_HEX[stage]) };
  const band = theme("normal").band;
  const line = theme("normal").line;
  const xs = new Float32Array(RIB.length);
  const ys = new Float32Array(RIB.length);
  const lc = new Color();
  // gap the chevrons own: the centre line is hidden from the ego to past the lead car
  const lineGap = { to: -1, amount: 0 };

  const updateRoute = (f: RouteFrame) => {
    const target = theme(f.stage);
    const rate = Math.min(1, f.dt * 14);       // = distanceStages.colorRatePerSecond
    band.lerp(target.band, rate);
    line.lerp(target.line, rate);
    if (f.visible <= 0.001) {
      ribbon.g.setDrawRange(0, 0);
      return;
    }
    beginRows(ribbon);
    const ahead = R.aheadMeters;
    for (let d = -1; d <= ahead; d += d < 40 ? 1.5 : 5) {
      const y = f.egoDistance + d;
      const x = f.routeLateral(y);
      const x2 = f.routeLateral(y + 2);
      const l = Math.hypot(x2 - x, 2);
      const nx = 2 / l, ny = -(x2 - x) / l;     // right normal of (x2 - x, 2)
      for (let c = 0; c < RIB.length; c++) { xs[c] = x + nx * RIB[c]; ys[c] = y + ny * RIB[c]; }
      // even along its length: only a short cap at both ends (no distance fade)
      const a = f.visible * (1 - smooth(ahead - R.endFadeMeters, ahead, d)) * smooth(-1, 3, d);
      // line hidden in the cue gap (back to the see-through band)
      const hide = lineGap.amount * (1 - smooth(lineGap.to, lineGap.to + 3, d));
      lc.copy(line).lerp(band, hide);
      const lineA = a * (1 + (BAND_A - 1) * hide);
      pushRow(ribbon, xs, ys, 0.05, (c) => (c === 3 || c === 4 ? lc : band),
        (c) => (c === 0 || c === RIB.length - 1 ? 0 : c === 3 || c === 4 ? lineA : a * BAND_A));
    }
    endRows(ribbon);
  };

  // --- lane-change highlight (target lane, whole visible length):
  // raw colour + alpha (lab A1: hi=4FB6EE, hia=0.55, no edge lines)
  const HI = new Color(R.laneHighlightColor);
  const HI_A = R.laneHighlightAlpha;
  const hiOff = [-(LANE / 2 + 0.4), -(LANE / 2 + 0.15), LANE / 2 + 0.15, LANE / 2 + 0.4];
  const laneHi = dynStrip(4, 90, 1);
  root.add(laneHi.m);
  const hx = new Float32Array(4), hy = new Float32Array(4);
  const updateLaneHighlight = (f: LaneHighlightFrame) => {
    if (f.amount <= 0.001) {
      laneHi.g.setDrawRange(0, 0);
      return;
    }
    beginRows(laneHi);
    const s = f.egoDistance;
    for (let y = s - 24; y <= s + 230; y += y < s + 40 ? 3 : 6) {
      const cx = f.laneLateral(y);
      const a = f.amount * HI_A * (1 - smooth(s + 150, s + 230, y));
      for (let c = 0; c < 4; c++) { hx[c] = cx + hiOff[c]; hy[c] = y; }
      pushRow(laneHi, hx, hy, 0.04, () => HI, (c) => (c === 0 || c === 3 ? 0 : a));
    }
    endRows(laneHi);
  };

  // --- following-distance chevrons (B): one solid deep stage colour
  const MAXC = 16;
  const chevGeo = new BufferGeometry();
  chevGeo.setAttribute("position", new BufferAttribute(new Float32Array(MAXC * 6 * 3), 3));
  chevGeo.setAttribute("color", new BufferAttribute(new Float32Array(MAXC * 6 * 4), 4));
  const cidx: number[] = [];
  for (let k = 0; k < MAXC; k++) {
    const b = k * 6;
    cidx.push(b, b + 1, b + 4, b, b + 4, b + 5, b + 1, b + 2, b + 3, b + 1, b + 3, b + 4);
  }
  chevGeo.setIndex(cidx);
  const chevMat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide });
  chevMat.toneMapped = false;
  const chevMesh = new Mesh(chevGeo, chevMat);
  chevMesh.renderOrder = 2.4;
  chevMesh.frustumCulled = false;
  root.add(chevMesh);
  chevGeo.setDrawRange(0, 0);
  const slotAlpha = new Float32Array(MAXC);
  const slotLit = new Uint8Array(MAXC);
  let cueOpacity = 0;
  let cueStage: DistanceStage | null = null;
  const cueColor = new Color(CH.colors.normal);
  const cueFrom = new Color();
  const cueTo = new Color();
  let cueT = 1;
  const HW = options.wall ? CH.wallHalfWidth : CH.halfWidth;
  const shape: Array<[number, number]> = [[-HW, 0], [0, CH.apex], [HW, 0], [HW, -CH.thickness], [0, CH.apex - CH.thickness], [-HW, -CH.thickness]];

  const updateChevrons = (f: ChevronFrame) => {
    const on = f.stage !== null && f.leadRel !== null;
    const step = (target: number, seconds: number, v: number) =>
      f.reducedMotion ? target : Math.max(0, Math.min(1, v + Math.sign(target - v) * f.dt / seconds));
    cueOpacity = step(on ? 1 : 0, CH.fadeSeconds, cueOpacity);
    if (f.stage !== null && f.stage !== cueStage) {
      cueFrom.copy(cueStage === null ? new Color(STAGE_HEX[f.stage]) : cueColor);
      cueTo.set(STAGE_HEX[f.stage]);
      cueT = cueStage === null ? 1 : 0;
      cueStage = f.stage;
    }
    cueT = f.reducedMotion ? 1 : Math.min(1, cueT + f.dt / CH.colourFadeSeconds);
    cueColor.copy(cueFrom).lerp(cueTo, cueT);
    if (f.leadRel !== null) lineGap.to = f.leadRel + 3;
    lineGap.amount = cueOpacity;
    if (cueOpacity <= 0.001 || f.leadRel === null) {
      if (cueOpacity <= 0.001) cueStage = null;
      chevGeo.setDrawRange(0, 0);
      slotAlpha.fill(0);
      slotLit.fill(0);
      return;
    }
    const front = CH.frontMeters;
    // lead car rear bumper (model length) minus the clearance
    const rear = f.leadRel - mapV2.vehicles3d.lengths.sedan / 2 - CH.leadClearanceMeters;
    const P = chevGeo.attributes.position.array as Float32Array;
    const C = chevGeo.attributes.color.array as Float32Array;
    const c = cueColor;
    let n = 0;
    for (let k = 0; k < MAXC; k++) {
      const d = front + 0.3 + CH.thickness + k * CH.pitch;   // base line; spans d - thickness .. d + apex
      // fits before the lead car (with hysteresis), never past its rear bumper
      if (d + CH.apex <= rear) slotLit[k] = 1;
      else if (d + CH.apex > rear + 0.3) slotLit[k] = 0;
      slotAlpha[k] = step(slotLit[k] ? 1 : 0, slotLit[k] ? CH.fadeSeconds : 0.12, slotAlpha[k]);
      if (d + CH.apex > rear + CH.leadClearanceMeters) slotAlpha[k] = 0;
      if (slotAlpha[k] <= 0.001) continue;
      const y0 = f.egoDistance + d;
      const cx = f.laneLateral(y0);
      // solid: full colour at every distance and through the danger breathing;
      // alpha moves only while a chevron (or the whole cue) fades in or out
      const a = slotAlpha[k] * cueOpacity;
      for (let i = 0; i < 6; i++) {
        const [u, v] = shape[i];
        const o = (n * 6 + i);
        P[o * 3] = cx + u; P[o * 3 + 1] = y0 + v; P[o * 3 + 2] = 0.06;
        C[o * 4] = c.r; C[o * 4 + 1] = c.g; C[o * 4 + 2] = c.b; C[o * 4 + 3] = a;
      }
      n++;
    }
    chevGeo.setDrawRange(0, n * 12);
    chevGeo.attributes.position.needsUpdate = true;
    chevGeo.attributes.color.needsUpdate = true;
  };

  const dispose = () => {
    root.removeFromParent();
    for (const m of [ribbon.m, laneHi.m, chevMesh]) {
      m.geometry.dispose();
      (m.material as MeshBasicMaterial).dispose();
    }
  };

  return {
    root, updateRoute, updateLaneHighlight, updateChevrons, dispose,
    stats: () => ({ chevrons: chevGeo.drawRange.count / 12 | 0, cueOpacity: +cueOpacity.toFixed(2) }),
  };
}

export type RouteOverlay3d = ReturnType<typeof createRouteOverlay3d>;
