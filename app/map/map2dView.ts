// 2D map view (A slot, map renderer v2): Google 2D map panel grammar (R20 /
// Xpeng L03), ported from the approved lab lookdev
// (_workspace/ivi-map/lab/render2d/map2d.js). Owns what moves with the car on
// the 2D map; the map itself (landcover, buildings, roads) is the shared
// build in mapScene.ts.
//
//   - heading-up orthographic camera, fixed scale (config/map-v2.json camera2d)
//   - the blue navigation route from the car on (world.route, exit included)
//   - screen-space labels drawn as a second pass in the same WebGL context:
//     curved road names, POIs, park / water names, IC box, expressway shield,
//     the current-road pill and the navigation puck. They are a base map
//     layer: the cards and banners (DOM) simply cover them.
//
// Units: map world metres (x right of travel, y along the course, see
// worldData.ts) and stage pixels (Drive3DLayer's fixed design stage).
import {
  CanvasTexture,
  DoubleSide,
  BufferAttribute,
  BufferGeometry,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  type WebGLRenderer,
} from "three";
import labelFontUrl from "../../assets/fonts/noto-sans-kr-map/NotoSansKR-map.woff2?url";
import mapV2 from "../../config/map-v2.json";
import { Layer, basic, dedupe, smooth } from "./mapGeometry";
import type { LabelWorld } from "./mapTransfer";
import type { Pt } from "./worldData";

const CAM = mapV2.camera2d;
const ROUTE = mapV2.route2d;
const LB = mapV2.labels2d;
const LC = LB.colors;
const LANE = mapV2.laneWidthMeters;

type RoadLabel = { kind: "road"; road: string; text: string; every?: number; pri: number };
type PoiLabel = { kind: "poi"; cat: "food" | "cafe" | "fuel" | "conv"; text: string; at: Pt; pri: number };
type IcLabel = { kind: "ic"; text: string; at: Pt; pri: number };
type ShieldLabel = { kind: "shield"; road: string; text: string };
type AnyLabel = { kind: string } & Record<string, unknown>;
type Pill = { fromS: number; toS: number; text: string };
type Geom = { P: Pt[]; cum: number[]; total: number; bb: [number, number, number, number] };
type Box = [number, number, number, number];
type SpriteMesh = Mesh<PlaneGeometry, MeshBasicMaterial> & { userData: { w: number; h: number; wpos?: Pt } };

const LABEL_FONT_FAMILY = "IVI Map Noto Sans KR";
let labelFont: Promise<unknown> | null = null;
function loadLabelFont() {
  labelFont ??= (async () => {
    const face = new FontFace(LABEL_FONT_FAMILY, `url(${labelFontUrl}) format("woff2")`, { weight: "100 900" });
    document.fonts.add(face);
    return face.load();
  })();
  labelFont.catch(() => { labelFont = null; });
  return labelFont;
}

export type Map2dViewOptions = {
  wall: boolean;
  stageWidth: number;
  stageHeight: number;
  // drawing-buffer pixels per stage pixel (label textures are drawn at the
  // real output resolution)
  pixelScale: number;
  // metres per displayed screen pixel (route casing width)
  metersPerScreenPx: number;
  // course heading (rad): map world -> Drive3DLayer frame rotation
  courseHeadingRad: number;
};

export type Map2dView = {
  camera: OrthographicCamera;
  // Puts the camera on the car (heading-up, puck at camera2d.puckStageY) and
  // refreshes the route line and labels. `egoLateral` is the car's position
  // across the course (lane change, exit and pull-over included);
  // `headingRad` the road direction in the map world (0 = along the course).
  place(egoDistance: number, egoLateral: number, headingRad: number): void;
  // Label / puck pass, after the map has been rendered.
  renderOverlay(renderer: WebGLRenderer): void;
  stats(): Record<string, unknown>;
  dispose(): void;
};

export async function createMap2dView(lw: LabelWorld, scene: Scene, o: Map2dViewOptions): Promise<Map2dView> {
  const W = o.stageWidth;
  const H = o.stageHeight;
  const WALL = o.wall;
  const pr = o.pixelScale;
  // stage px per 1920 design px: layout (proportional), pill / puck (the wall
  // keeps them at half the 1920 size on its 640 cell, 1.5x proportional) and
  // map labels (road names, IC boxes, park / water names, shields: the wall
  // draws them labels2d.wallLabelScale x proportional so they stay legible
  // on the 640 cell)
  const ku = W / 1920;
  const tu = ku * (WALL ? 1.5 : 1);
  const tl = ku * (WALL ? LB.wallLabelScale : 1);
  // stage px per lab canvas px (lab canvases were 1920 or 640 wide)
  const cpx = ku * (WALL ? 3 : 1);
  // metres per stage px (the wall keeps the same field of view)
  const M = CAM.metersPerDesignPx / ku;
  const PUCK_Y = CAM.puckStageY * H;
  const LIMITS = WALL ? LB.limits.wall : LB.limits.screen;
  const ch = Math.cos(o.courseHeadingRad);
  const sh = Math.sin(o.courseHeadingRad);

  // ---------------------------------------------------------------- camera
  const camera = new OrthographicCamera(-W / 2 * M, W / 2 * M, H / 2 * M, -H / 2 * M, 1, 200);
  camera.up.set(0, 1, 0);
  let HEAD = 0;
  let CX = 0;
  let CY = 0;
  const toScreen = (x: number, y: number): Pt => {
    const dx = x - CX, dy = y - CY, c = Math.cos(HEAD), s = Math.sin(HEAD);
    const rx = dx * c - dy * s, ry = dx * s + dy * c;
    return [W / 2 + rx / M, H / 2 - ry / M];
  };
  const toWorld = (sx: number, sy: number): Pt => {
    const rx = (sx - W / 2) * M, ry = (H / 2 - sy) * M, c = Math.cos(HEAD), s = Math.sin(HEAD);
    return [CX + rx * c + ry * s, CY - rx * s + ry * c];
  };

  // ---------------------------------------------------------------- route line
  // Lateral of a route polyline at course distance s (points ordered by s).
  const lateralOn = (pts: Pt[], s: number) => {
    let lo = 0, hi = pts.length - 1;
    if (s <= pts[0][1]) return pts[0][0];
    if (s >= pts[hi][1]) return pts[hi][0];
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (pts[m][1] <= s) lo = m;
      else hi = m;
    }
    const a = pts[lo], b = pts[hi];
    return a[0] + (b[0] - a[0]) * (s - a[1]) / (b[1] - a[1]);
  };
  // Line only (the roads keep their shape): the route's bends (lane change and
  // exit before Pangyo IC, ~5 deg within ~15 m) eased over cornerSmoothMeters
  // (triangular average of the lateral along the course, 2026-11-04), so the
  // line curves into the exit like Google's instead of kinking. Stays within
  // a few dm of the lane centre it follows.
  const SMOOTH = ROUTE.cornerSmoothMeters;
  const route: Pt[] = lw.route.map(([, y]) => {
    let sum = 0, wsum = 0;
    for (let u = -SMOOTH / 2; u <= SMOOTH / 2 + 1e-6; u += 2.5) {
      const w = 1 - Math.abs(u) / (SMOOTH / 2 + 2.5);
      sum += w * lateralOn(lw.route, y + u);
      wsum += w;
    }
    return [sum / wsum, y];
  });
  const routeX = (s: number) => lateralOn(route, s);
  const RW = ROUTE.widthPx * CAM.metersPerDesignPx * (WALL ? ROUTE.wallWidthScale : 1);
  const routeGroup = new Group();
  routeGroup.rotation.z = -o.courseHeadingRad;
  scene.add(routeGroup);
  const routeCaseMat = basic({ color: ROUTE.casing, depthTest: false, depthWrite: false });
  const routeFillMat = basic({ color: ROUTE.color, depthTest: false, depthWrite: false });
  const updateRoute = (s: number, ex: number) => {
    for (const m of [...routeGroup.children] as Mesh[]) {
      routeGroup.remove(m);
      m.geometry.dispose();
    }
    const ahead = H * ROUTE.aheadScreens * M;
    // from the car, easing onto the route (the car may be a lane off it
    // before the lane change, or on the shoulder)
    const off = ex - routeX(s);
    const P: Pt[] = [[ex, s]];
    for (const p of route) {
      if (p[1] > s + 1 && p[1] < s + ahead) P.push([p[0] + off * (1 - smooth(0, ROUTE.blendMeters, p[1] - s)), p[1]]);
    }
    if (P.length < 2) return;
    const big = 1e7;
    const rc = new Layer(big, routeCaseMat, -130);
    const rf = new Layer(big, routeFillMat, -129);
    rc.stroke(P, RW + 2 * ROUTE.casingPx * o.metersPerScreenPx);
    rf.stroke(P, RW);
    rc.build(routeGroup, []);
    rf.build(routeGroup, []);
    for (const m of routeGroup.children) m.frustumCulled = false;
  };

  // ---------------------------------------------------------------- text
  // Bundled label font (Noto Sans KR subset, assets/fonts/noto-sans-kr-map,
  // OFL 1.1) under its own family name, so the labels look the same on any
  // PC and the app UI's "Noto Sans KR" stays the system font.
  const FONT = LB.font;
  try {
    await Promise.race([
      loadLabelFont().then(() => document.fonts.load(`500 16px ${FONT}`, "가나다판교")),
      new Promise((r) => setTimeout(r, 800)),
    ]);
  } catch {
    // system font fallback (the rest of the font stack)
  }
  const ui = new Scene();
  const uiCam = new OrthographicCamera(0, W, 0, H, -10, 10);
  uiCam.position.z = 5;
  uiCam.updateMatrixWorld();
  const textures: CanvasTexture[] = [];
  // canvas drawn at the output resolution, used at w x h stage px
  const canvas = (w: number, h: number) => {
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.ceil(w * pr));
    cv.height = Math.max(1, Math.ceil(h * pr));
    const g = cv.getContext("2d")!;
    g.scale(pr, pr);
    return { cv, g, w: cv.width / pr, h: cv.height / pr };
  };
  const measure = (font: string, text: string) => {
    const g = document.createElement("canvas").getContext("2d")!;
    g.font = font;
    return g.measureText(text).width;
  };
  const haloText = (g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, halo = 3) => {
    g.lineJoin = "round";
    g.strokeStyle = "rgba(255,255,255,0.95)";
    g.lineWidth = halo;
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  };
  const tex = (cv: HTMLCanvasElement) => {
    const t = new CanvasTexture(cv);
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearFilter;
    t.generateMipmaps = false;
    textures.push(t);
    return t;
  };
  const texMesh = (c: { cv: HTMLCanvasElement; w: number; h: number }, order = 100): SpriteMesh => {
    const mat = new MeshBasicMaterial({ map: tex(c.cv), transparent: true, depthTest: false, depthWrite: false, side: DoubleSide });
    mat.toneMapped = false;
    const m = new Mesh(new PlaneGeometry(c.w, c.h), mat) as SpriteMesh;
    m.scale.y = -1;
    m.renderOrder = order;
    m.userData.w = c.w;
    m.userData.h = c.h;
    return m;
  };

  const roadById = new Map(lw.roads.map((r) => [r.id, r]));
  const cwById = new Map(lw.carriageways.map((c) => [c.id, c]));
  const isHw = (cls: string) => cls === "expressway" || cls === "ramp";
  const labels = lw.labels as AnyLabel[];
  const roadLabels = labels.filter((l): l is AnyLabel & RoadLabel =>
    l.kind === "road" && roadById.has(l.road as string) && !isHw(roadById.get(l.road as string)!.cls));

  // glyph atlas for the curved road names (one draw call)
  const RFS = Math.max(8, Math.round(LB.roadPx * tl));
  const glyphs = new Map<string, { u0: number; v0: number; u1: number; v1: number; adv: number; cell: number }>();
  let atlasTex: CanvasTexture;
  {
    const chars = [...new Set(roadLabels.map((l) => l.text).join(""))];
    const cell = Math.ceil(RFS * 1.7);
    const cellPx = Math.ceil(cell * pr);
    const cols = Math.floor(2048 / cellPx);
    const cv = document.createElement("canvas");
    cv.width = 2048;
    cv.height = Math.max(1, Math.ceil(chars.length / cols + 1) * cellPx);
    const g = cv.getContext("2d")!;
    g.font = `500 ${RFS * pr}px ${FONT}`;
    g.textBaseline = "middle";
    g.textAlign = "center";
    chars.forEach((c, i) => {
      const cx = (i % cols) * cellPx + cellPx / 2;
      const cy = Math.floor(i / cols) * cellPx + cellPx / 2;
      haloText(g, c, cx, cy, LC.road, Math.max(2, 3 * tl) * pr);
      glyphs.set(c, {
        u0: (cx - cellPx / 2) / cv.width, v0: (cy - cellPx / 2) / cv.height,
        u1: (cx + cellPx / 2) / cv.width, v1: (cy + cellPx / 2) / cv.height,
        adv: g.measureText(c).width / pr, cell,
      });
    });
    atlasTex = tex(cv);
    atlasTex.flipY = false;
  }
  const MAXQ = 800;
  const gGeo = new BufferGeometry();
  gGeo.setAttribute("position", new BufferAttribute(new Float32Array(MAXQ * 4 * 3), 3));
  gGeo.setAttribute("uv", new BufferAttribute(new Float32Array(MAXQ * 4 * 2), 2));
  {
    const idx: number[] = [];
    for (let q = 0; q < MAXQ; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    gGeo.setIndex(idx);
  }
  const gMat = new MeshBasicMaterial({ map: atlasTex, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide });
  gMat.toneMapped = false;
  const gMesh = new Mesh(gGeo, gMat);
  gMesh.renderOrder = 90;
  gMesh.frustumCulled = false;
  ui.add(gMesh);

  // cached sprite labels (POI, park, water, IC box, shield, pill)
  const spriteCache = new Map<string, SpriteMesh>();
  const sprite = (key: string, draw: () => { cv: HTMLCanvasElement; w: number; h: number }) => {
    let m = spriteCache.get(key);
    if (!m) {
      m = texMesh(draw());
      m.visible = false;
      spriteCache.set(key, m);
      ui.add(m);
    }
    return m;
  };
  const icon = (g: CanvasRenderingContext2D, kind: string, cx: number, cy: number, r: number, col: string) => {
    g.fillStyle = "#fff"; g.beginPath(); g.arc(cx, cy, r + 1.5 * tl, 0, 7); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.strokeStyle = "#fff"; g.fillStyle = "#fff"; g.lineWidth = Math.max(0.7, r * 0.16); g.lineCap = "round";
    const u = r / 10;
    if (kind === "food") {
      g.beginPath(); g.moveTo(cx - 3 * u, cy - 5 * u); g.lineTo(cx - 3 * u, cy + 5 * u); g.moveTo(cx - 5 * u, cy - 5 * u); g.lineTo(cx - 5 * u, cy - 1 * u);
      g.lineTo(cx - 1 * u, cy - 1 * u); g.lineTo(cx - 1 * u, cy - 5 * u); g.moveTo(cx + 3 * u, cy + 5 * u); g.lineTo(cx + 3 * u, cy - 5 * u); g.lineTo(cx + 5 * u, cy - 2 * u); g.lineTo(cx + 3 * u, cy - 1 * u); g.stroke();
    } else if (kind === "cafe") {
      g.beginPath(); g.moveTo(cx - 5 * u, cy - 3 * u); g.lineTo(cx + 3 * u, cy - 3 * u); g.lineTo(cx + 2 * u, cy + 4 * u); g.lineTo(cx - 4 * u, cy + 4 * u); g.closePath(); g.fill();
      g.beginPath(); g.arc(cx + 4 * u, cy, 2 * u, -1.5, 1.5); g.stroke();
    } else if (kind === "conv") {
      g.fillRect(cx - 4 * u, cy - 2 * u, 8 * u, 7 * u); g.beginPath(); g.arc(cx, cy - 2 * u, 2.5 * u, Math.PI, 0); g.stroke();
    } else if (kind === "fuel") {
      g.fillRect(cx - 5 * u, cy - 5 * u, 6 * u, 10 * u); g.fillStyle = col; g.fillRect(cx - 4 * u, cy - 4 * u, 4 * u, 3 * u);
      g.beginPath(); g.moveTo(cx + 1 * u, cy - 2 * u); g.lineTo(cx + 4 * u, cy); g.lineTo(cx + 4 * u, cy + 4 * u); g.stroke();
    } else if (kind === "park") {
      g.beginPath(); g.moveTo(cx, cy - 6 * u); g.lineTo(cx + 5 * u, cy + 2 * u); g.lineTo(cx - 5 * u, cy + 2 * u); g.closePath(); g.fill(); g.fillRect(cx - 1 * u, cy + 2 * u, 2 * u, 4 * u);
    }
  };
  // POI / park / water label: icon + text in the category colour
  const drawPoi = (text: string, cat: string) => {
    const fs = LB.poiPx * tl, r = 12 * tl;
    const italic = cat === "water" ? "italic " : "";
    const font = `${italic}500 ${fs}px ${FONT}`;
    const [ic, tc] = cat === "park" ? [LC.parkIcon, LC.park] : cat === "water" ? [null, LC.water] : (LC as unknown as Record<string, [string, string]>)[cat];
    const tw = Math.ceil(measure(font, text));
    const c = canvas((ic ? r * 2 + 8 * tl : 4 * tl) + tw + 8 * tl, Math.max(r * 2 + 6 * tl, fs + 10 * tl));
    c.g.font = font;
    c.g.textBaseline = "middle";
    if (ic) icon(c.g, cat, r + 2 * tl, c.h / 2, r, ic);
    haloText(c.g, text, ic ? r * 2 + 8 * tl : 4 * tl, c.h / 2 + tl, tc, 3 * tl);
    return c;
  };
  // IC / JC: white box, dark 1 px border (Google KR)
  const drawBox = (text: string) => {
    const fs = LB.poiPx * tl, font = `500 ${fs}px ${FONT}`;
    const tw = Math.ceil(measure(font, text));
    const c = canvas(tw + 14 * tl + 2, fs + 10 * tl + 2);
    const px = 1 / pr;
    c.g.fillStyle = "#fff"; c.g.fillRect(px, px, c.w - 2 * px, c.h - 2 * px);
    c.g.strokeStyle = LC.icBorder; c.g.lineWidth = Math.max(px, 0.75 * tl); c.g.strokeRect(1.5 * px, 1.5 * px, c.w - 3 * px, c.h - 3 * px);
    c.g.font = font; c.g.fillStyle = LC.text; c.g.textBaseline = "middle"; c.g.textAlign = "center"; c.g.fillText(text, c.w / 2, c.h / 2 + tl * 0.6);
    return c;
  };
  const drawShield = (num: string) => {
    const fs = LB.shieldPx * tl, font = `700 ${fs}px ${FONT}`;
    const tw = Math.ceil(measure(font, num));
    const w = Math.max(fs * 1.6, tw + 10 * tl), h = fs * 1.55;
    const c = canvas(w + 4 * tl, h + 4 * tl);
    const g = c.g, x0 = 2 * tl, y0 = 2 * tl;
    g.beginPath(); g.moveTo(x0, y0 + 2 * tl); g.quadraticCurveTo(x0 + w / 2, y0 - 2 * tl, x0 + w, y0 + 2 * tl); g.lineTo(x0 + w, y0 + h * 0.55);
    g.quadraticCurveTo(x0 + w, y0 + h * 0.85, x0 + w / 2, y0 + h); g.quadraticCurveTo(x0, y0 + h * 0.85, x0, y0 + h * 0.55); g.closePath();
    g.fillStyle = LC.shield; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5 * tl; g.stroke();
    g.font = font; g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(num, x0 + w / 2, y0 + h * 0.48);
    return c;
  };
  const drawPill = (text: string) => {
    const fs = LB.pillPx * tu, font = `500 ${fs}px ${FONT}`;
    const tw = Math.ceil(measure(font, text));
    const pw = tw + 40 * tu, ph = fs + 20 * tu, pad = 10 * tu;
    const c = canvas(pw + pad * 2, ph + pad * 2);
    const g = c.g;
    g.shadowColor = "rgba(0,0,0,0.28)"; g.shadowBlur = 8 * tu * pr; g.shadowOffsetY = 2 * tu * pr;
    g.fillStyle = "#fff"; g.beginPath(); g.roundRect(pad, pad, pw, ph, ph / 2); g.fill();
    g.shadowColor = "transparent"; g.font = font; g.fillStyle = LC.text; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, c.w / 2, c.h / 2 + tu * 0.6);
    return c;
  };
  // white disc + blue ring, blue navigation arrow, soft shadow and halo
  const drawPuck = () => {
    const r = LB.puckRadiusPx * tu;
    const c = canvas(r * 4, r * 4);
    const g = c.g, m = c.w / 2;
    g.fillStyle = "rgba(66,133,244,0.16)"; g.beginPath(); g.arc(m, m, r * 1.75, 0, 7); g.fill();
    g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = r * 0.35 * pr; g.shadowOffsetY = r * 0.08 * pr;
    g.fillStyle = "#fff"; g.beginPath(); g.arc(m, m, r, 0, 7); g.fill(); g.shadowColor = "transparent";
    g.strokeStyle = LC.puckRing; g.lineWidth = r * 0.1; g.beginPath(); g.arc(m, m, r * 0.93, 0, 7); g.stroke();
    g.fillStyle = LC.puckArrow; g.beginPath(); g.moveTo(m, m - r * 0.62); g.lineTo(m + r * 0.48, m + r * 0.5); g.lineTo(m, m + r * 0.27); g.lineTo(m - r * 0.48, m + r * 0.5); g.closePath(); g.fill();
    return c;
  };
  const puck = texMesh(drawPuck(), 120);
  puck.position.set(W / 2, PUCK_Y, 0);
  ui.add(puck);

  // ---------------------------------------------------------------- label placement (screen space)
  const inView = (x0: number, y0: number, x1: number, y1: number, m = 4) =>
    x0 > m * cpx && y0 > m * cpx && x1 < W - m * cpx && y1 < H - m * cpx;
  let routeScr: Pt[] = [];
  let routeMinX = 0;
  let routeMaxX = 0;
  const distRoute = (x: number, y: number) => {
    if (x < routeMinX - 300 * cpx || x > routeMaxX + 300 * cpx) return 999;
    let best = 1e9;
    for (let i = 0; i < routeScr.length - 1; i++) {
      const a = routeScr[i], b = routeScr[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
      best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
    }
    return best;
  };
  const geomCache = new Map<string, Geom>();
  const geomOfPts = (P0: Pt[]): Geom => {
    const [P] = dedupe(P0);
    const cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const bb = P.reduce<Box>((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
    return { P, cum, total: cum[cum.length - 1], bb };
  };
  const geomOf = (id: string) => {
    let g = geomCache.get(id);
    if (!g) {
      g = geomOfPts(roadById.get(id)!.pts);
      geomCache.set(id, g);
    }
    return g;
  };
  const along = (g: Geom, a: number) => {
    a = Math.max(0, Math.min(g.total, a));
    let lo = 0, hi = g.cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (g.cum[m] <= a) lo = m;
      else hi = m;
    }
    const t = (a - g.cum[lo]) / ((g.cum[hi] - g.cum[lo]) || 1), p = g.P[lo], q = g.P[hi];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, q[0] - p[0], q[1] - p[1]];
  };
  const sortedRoadLabels = roadLabels.slice().sort((a, b) => (b.pri - a.pri) || (a.road < b.road ? -1 : a.road > b.road ? 1 : 0));
  // food / cafe / fuel first; marts only fill up to 2 (R70: POI 2-4)
  const poiLabels = labels.filter((l): l is AnyLabel & PoiLabel => l.kind === "poi" && ["food", "cafe", "fuel", "conv"].includes(l.cat as string));
  const icLabels = labels.filter((l): l is AnyLabel & IcLabel => l.kind === "ic");
  const shieldLabels = labels.filter((l): l is AnyLabel & ShieldLabel => l.kind === "shield");
  const shieldGeoms = new Map<string, Geom>();
  for (const l of shieldLabels) {
    if (roadById.has(l.road)) shieldGeoms.set(l.road, geomOf(l.road));
    else if (cwById.has(l.road)) shieldGeoms.set(l.road, geomOfPts(cwById.get(l.road)!.ref.map((p) => [p[0] + 2 * LANE, p[1]] as Pt)));
  }
  const namedAreas = lw.areas.filter((a) => !a.name.endsWith("둔치"));
  const areaBB = new Map(namedAreas.map((a) => [a.id, a.poly.reduce<Box>((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9])]));
  const pip = (x: number, y: number, P: Pt[]) => {
    let ins = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi) ins = !ins;
    }
    return ins;
  };
  const pills = lw.pills as Pill[];
  const placed = { road: [] as string[], poi: [] as string[], park: [] as string[], water: [] as string[], ic: [] as string[], shield: [] as string[], pill: "" };
  // placed glyphs: [worldX, worldY, screen angle, glyph]
  const glyphW: Array<[number, number, number, { cell: number }]> = [];
  const pin = (m: SpriteMesh, sx: number, sy: number) => {
    m.visible = true;
    m.position.set(sx, sy, 0);
    m.userData.wpos = toWorld(sx, sy);
  };
  let pillMesh: SpriteMesh | null = null;
  // between full placements labels stay anchored to the map and are only re-projected
  const reproject = () => {
    for (const m of spriteCache.values()) {
      if (!m.visible || !m.userData.wpos || m === pillMesh) continue;
      const [sx, sy] = toScreen(m.userData.wpos[0], m.userData.wpos[1]);
      if (!inView(sx - m.userData.w / 2, sy - m.userData.h / 2, sx + m.userData.w / 2, sy + m.userData.h / 2, 2)) {
        m.visible = false;
        continue;
      }
      m.position.set(sx, sy, 0);
    }
    const pos = gGeo.attributes.position.array as Float32Array;
    glyphW.forEach(([x, y, ang, gl], q) => {
      let [sx, sy] = toScreen(x, y);
      const hs = gl.cell / 2, c = Math.cos(ang), sn = Math.sin(ang);
      if (!inView(sx - hs, sy - hs, sx + hs, sy + hs, 2)) { sx = -9999; sy = -9999; }
      [[-hs, -hs], [hs, -hs], [hs, hs], [-hs, hs]].forEach(([u, v], k) => {
        pos[(q * 4 + k) * 3] = sx + u * c - v * sn;
        pos[(q * 4 + k) * 3 + 1] = sy + u * sn + v * c;
      });
    });
    gGeo.attributes.position.needsUpdate = true;
  };
  const placeLabels = (s: number, ex: number) => {
    const occ: Box[] = [];
    const free = (b: Box, pad = 4) => {
      const p = pad * cpx;
      return !occ.some((q) => b[2] + p > q[0] && b[0] - p < q[2] && b[3] + p > q[1] && b[1] - p < q[3]);
    };
    const pb = 60 * ku;
    occ.push([W / 2 - pb, PUCK_Y - pb, W / 2 + pb, PUCK_Y + pb]);
    routeScr = [];
    for (const p of route) if (p[1] > s - 300 && p[1] < s + H * M * 1.2) routeScr.push(toScreen(p[0], p[1]));
    routeMinX = Math.min(...routeScr.map((p) => p[0]));
    routeMaxX = Math.max(...routeScr.map((p) => p[0]));
    glyphW.length = 0;
    for (const m of spriteCache.values()) m.visible = false;
    for (const k of ["road", "poi", "park", "water", "ic", "shield"] as const) placed[k] = [];
    const rwPx = RW / M;

    // pill (current road), always
    const pill = (pills.find((p) => s >= p.fromS && s < p.toS) ?? pills[pills.length - 1])?.text;
    if (pill) {
      const pm = sprite("pill:" + pill, () => drawPill(pill));
      pillMesh = pm;
      pm.visible = true;
      pm.position.set(W / 2, PUCK_Y + (WALL ? LB.pillOffsetPx.wall : LB.pillOffsetPx.screen) * ku, 0);
      occ.push([pm.position.x - pm.userData.w / 2, pm.position.y - pm.userData.h / 2, pm.position.x + pm.userData.w / 2, pm.position.y + pm.userData.h / 2]);
      placed.pill = pill;
    }
    // IC / JC boxes (kept off the route line)
    for (const l of icLabels) {
      if (placed.ic.length >= LIMITS.ic) break;
      const m = sprite("ic:" + l.text, () => drawBox(l.text));
      const [ax, ay] = toScreen(l.at[0], l.at[1]);
      for (const dx of [0, 1, -1]) {
        const sx = ax + dx * (m.userData.w / 2 + rwPx + 10 * ku), sy = ay;
        const b: Box = [sx - m.userData.w / 2, sy - m.userData.h / 2, sx + m.userData.w / 2, sy + m.userData.h / 2];
        if (!inView(...b) || !free(b) || distRoute(sx, sy) < m.userData.w / 2 + rwPx / 2 + 2 * cpx) continue;
        pin(m, sx, sy);
        occ.push(b);
        placed.ic.push(l.text);
        break;
      }
    }
    // shields on expressways (never on the route line)
    for (const l of shieldLabels) {
      if (placed.shield.length >= LIMITS.shield) break;
      const g = shieldGeoms.get(l.road);
      if (!g) continue;
      const m = sprite("sh:" + l.text, () => drawShield(l.text));
      for (let a = 60; a < g.total; a += 80) {
        const [x, y] = along(g, a);
        const [sx, sy] = toScreen(x, y);
        const b: Box = [sx - m.userData.w / 2, sy - m.userData.h / 2, sx + m.userData.w / 2, sy + m.userData.h / 2];
        if (!inView(...b, 30) || distRoute(sx, sy) < 40 * ku + m.userData.w / 2 || !free(b, 10)) continue;
        pin(m, sx, sy);
        occ.push(b);
        placed.shield.push(l.text);
        break;
      }
    }
    const corners = [toWorld(0, 0), toWorld(W, 0), toWorld(0, H), toWorld(W, H)];
    const vb: Box = [
      Math.min(...corners.map((p) => p[0])), Math.min(...corners.map((p) => p[1])),
      Math.max(...corners.map((p) => p[0])), Math.max(...corners.map((p) => p[1])),
    ];
    // POI: food / cafe / fuel near the route, 2-4
    if (LIMITS.poi) {
      const cand = poiLabels
        .filter((l) => l.at[1] > s - 150 && l.at[1] < s + H * M && l.at[0] > vb[0] && l.at[0] < vb[2])
        .sort((a, b) => (+(a.cat === "conv") - +(b.cat === "conv")) ||
          (+(Math.abs(a.at[0] - ex) > 350) - +(Math.abs(b.at[0] - ex) > 350)) || (b.pri - a.pri));
      for (const l of cand) {
        if (placed.poi.length >= LIMITS.poi) break;
        if (l.cat === "conv" && placed.poi.length >= 2) continue;
        const m = sprite("poi:" + l.text + l.cat, () => drawPoi(l.text, l.cat));
        const [sx, sy] = toScreen(l.at[0], l.at[1]);
        const iconC = 14 * tl;
        const b: Box = [sx - iconC, sy - m.userData.h / 2, sx - iconC + m.userData.w, sy + m.userData.h / 2];
        if (!inView(...b) || distRoute(sx, sy) < 40 * ku || !free(b, 14)) continue;
        pin(m, sx - iconC + m.userData.w / 2, sy);
        occ.push(b);
        placed.poi.push(l.text);
      }
    }
    // park / mountain name and water name: one each, only when big on screen
    const grid: Pt[] = [];
    for (let gy = 1; gy < 9; gy++) for (let gx = 1; gx < 14; gx++) grid.push([gx * W / 14, gy * H / 9]);
    for (const kind of ["park", "water"] as const) {
      if (!LIMITS[kind]) continue;
      let best: { a: (typeof namedAreas)[number]; hits: Pt[]; score: number; crosses: boolean } | null = null;
      for (const a of namedAreas) {
        if ((kind === "water") !== (a.kind === "water")) continue;
        const bb = areaBB.get(a.id)!;
        if (bb[2] < vb[0] || bb[0] > vb[2] || bb[3] < vb[1] || bb[1] > vb[3]) continue;
        const hits = grid.filter(([sx, sy]) => {
          const [x, y] = toWorld(sx, sy);
          return pip(x, y, a.poly);
        });
        const crosses = a.poly.some((p) => Math.abs(p[0] - routeX(s)) < 60 && p[1] > s && p[1] < s + H * M);
        if (hits.length < (kind === "water" ? (crosses ? 2 : 5) : 7)) continue;
        const score = hits.length + (crosses ? 40 : 0);
        if (!best || score > best.score) best = { a, hits, score, crosses };
      }
      if (!best) continue;
      if (best.crosses) {
        best.hits = [];
        for (let gy = 1; gy < 24; gy++) {
          for (let gx = 1; gx < 40; gx++) {
            const sx = gx * W / 40, sy = gy * H / 24;
            const [x, y] = toWorld(sx, sy);
            if (pip(x, y, best.a.poly)) best.hits.push([sx, sy]);
          }
        }
      }
      const text = best.a.name.replace(" 둔치", "");
      const m = sprite(kind + ":" + text, () => drawPoi(text, kind));
      const hs = best.hits;
      const cxs = hs.reduce((t, p) => t + p[0], 0) / hs.length, cys = hs.reduce((t, p) => t + p[1], 0) / hs.length;
      const cand = hs.slice().sort((p, q) => Math.hypot(p[0] - cxs, p[1] - cys) - Math.hypot(q[0] - cxs, q[1] - cys));
      for (const [sx, sy] of cand) {
        const b: Box = [sx - m.userData.w / 2, sy - m.userData.h / 2, sx + m.userData.w / 2, sy + m.userData.h / 2];
        if (!inView(...b) || !free(b, 8) || distRoute(sx, sy) < 30 * ku + m.userData.w / 2) continue;
        pin(m, sx, sy);
        occ.push(b);
        placed[kind].push(text);
        break;
      }
    }
    // curved road names (glyph quads)
    const pos = gGeo.attributes.position.array as Float32Array;
    const uv = gGeo.attributes.uv.array as Float32Array;
    let q = 0;
    const maxRoad = s < LB.expresswayUntilMeters ? Math.min(LIMITS.road, LIMITS.roadOnExpressway) : LIMITS.road;
    const usedNames = new Set<string>();
    for (const l of sortedRoadLabels) {
      if (placed.road.length >= maxRoad) break;
      if (usedNames.has(l.text)) continue;
      const g = geomOf(l.road);
      if (g.bb[2] < vb[0] || g.bb[0] > vb[2] || g.bb[3] < vb[1] || g.bb[1] > vb[3]) continue;
      const chars = [...l.text];
      const adv = chars.map((c) => glyphs.get(c)?.adv ?? RFS);
      const Lpx = adv.reduce((a, b) => a + b, 0) + chars.length * 0.5 * tl;
      const Lw = Lpx * M;
      if (Lw > g.total * 0.9) continue;
      const every = Math.max(l.every || 300, 160);
      let done = false;
      for (let a = every * 0.5; a < g.total && !done; a += every) {
        const s0 = a - Lw / 2, s1 = a + Lw / 2;
        if (s0 < 0 || s1 > g.total) continue;
        const pa = along(g, s0), pb2 = along(g, s1);
        const A = toScreen(pa[0], pa[1]), Bp = toScreen(pb2[0], pb2[1]);
        const ddx = Bp[0] - A[0], ddy = Bp[1] - A[1];
        // near-vertical: read top -> bottom (Google KR)
        const rev = Math.abs(ddx) < 0.35 * Math.abs(ddy) ? ddy < 0 : ddx < 0;
        const quads: Array<[Pt, number, string, Box]> = [];
        let ok = true, acc = 0, prevAng: number | null = null, minA = 1e9, maxA = -1e9;
        for (let i = 0; i < chars.length && ok; i++) {
          const mid = (acc + adv[i] / 2) * M;
          acc += adv[i] + 0.5 * tl;
          const ar = rev ? s1 - mid : s0 + mid;
          const p = along(g, ar);
          const sp = toScreen(p[0], p[1]);
          const t1 = toScreen(p[0] + p[2] * 0.01, p[1] + p[3] * 0.01);
          let ang = Math.atan2(t1[1] - sp[1], t1[0] - sp[0]);
          if (rev) ang += Math.PI;
          while (ang > Math.PI) ang -= 2 * Math.PI;
          while (ang < -Math.PI) ang += 2 * Math.PI;
          if (prevAng !== null) {
            let d = Math.abs(ang - prevAng);
            if (d > Math.PI) d = 2 * Math.PI - d;
            if (d > 0.4) ok = false;
          }
          prevAng = ang;
          minA = Math.min(minA, ang);
          maxA = Math.max(maxA, ang);
          const hs = RFS * 0.62;
          const b: Box = [sp[0] - hs, sp[1] - hs, sp[0] + hs, sp[1] + hs];
          if (!inView(...b, 6) || distRoute(sp[0], sp[1]) < rwPx / 2 + RFS * 0.7) ok = false;
          quads.push([sp, ang, chars[i], b]);
        }
        if (!ok || maxA - minA > 0.9) continue;
        if (!quads.every((qd) => free(qd[3], 3))) continue;
        for (const [sp, ang, c, b] of quads) {
          const gl = glyphs.get(c);
          if (!gl || q >= MAXQ) continue;
          const hs = gl.cell / 2, co = Math.cos(ang), sn = Math.sin(ang);
          [[-hs, -hs], [hs, -hs], [hs, hs], [-hs, hs]].forEach(([u, v], k) => {
            pos[(q * 4 + k) * 3] = sp[0] + u * co - v * sn;
            pos[(q * 4 + k) * 3 + 1] = sp[1] + u * sn + v * co;
            pos[(q * 4 + k) * 3 + 2] = 0;
          });
          [[gl.u0, gl.v0], [gl.u1, gl.v0], [gl.u1, gl.v1], [gl.u0, gl.v1]].forEach(([u, v], k) => {
            uv[(q * 4 + k) * 2] = u;
            uv[(q * 4 + k) * 2 + 1] = v;
          });
          q++;
          occ.push(b);
          const w = toWorld(sp[0], sp[1]);
          glyphW.push([w[0], w[1], ang, gl]);
        }
        usedNames.add(l.text);
        placed.road.push(l.text);
        done = true;
      }
    }
    gGeo.attributes.position.needsUpdate = true;
    gGeo.attributes.uv.needsUpdate = true;
    gGeo.setDrawRange(0, q * 6);
  };

  let lastRouteS = -1e9;
  let lastRouteX = -1e9;
  let lastPlaceS = -1e9;
  let lastHead = 0;
  let placeMsMax = 0;
  return {
    camera,
    place(egoDistance, egoLateral, headingRad) {
      const s = egoDistance;
      HEAD = headingRad;
      const ahead = (PUCK_Y - H / 2) * M;
      CX = egoLateral + Math.sin(HEAD) * ahead;
      CY = s + Math.cos(HEAD) * ahead;
      // map world -> Drive3DLayer frame (rotation by -course heading)
      camera.position.set(CX * ch + CY * sh, -CX * sh + CY * ch, 100);
      camera.rotation.set(0, 0, -(HEAD + o.courseHeadingRad));
      camera.updateMatrixWorld();
      if (Math.abs(s - lastRouteS) > ROUTE.rebuildMeters || Math.abs(egoLateral - lastRouteX) > 0.5) {
        updateRoute(s, egoLateral);
        lastRouteS = s;
        lastRouteX = egoLateral;
      }
      if (Math.abs(s - lastPlaceS) > LB.placeEveryMeters || Math.abs(HEAD - lastHead) > 0.05) {
        const t0 = performance.now();
        placeLabels(s, egoLateral);
        placeMsMax = Math.max(placeMsMax, performance.now() - t0);
        lastPlaceS = s;
        lastHead = HEAD;
      } else {
        reproject();
      }
    },
    renderOverlay(renderer) {
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(ui, uiCam);
      renderer.autoClear = auto;
    },
    stats() {
      return { ...placed, metersPerStagePx: +M.toFixed(3), routeWidthMeters: +RW.toFixed(2), placeMsMax: +placeMsMax.toFixed(1) };
    },
    dispose() {
      for (const m of [...routeGroup.children] as Mesh[]) m.geometry.dispose();
      scene.remove(routeGroup);
      routeCaseMat.dispose();
      routeFillMat.dispose();
      for (const m of spriteCache.values()) {
        m.geometry.dispose();
        m.material.dispose();
      }
      puck.geometry.dispose();
      puck.material.dispose();
      gGeo.dispose();
      gMat.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
