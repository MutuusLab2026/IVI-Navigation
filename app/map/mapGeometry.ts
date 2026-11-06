// Geometry helpers shared by the 2D and 3D map builders (app/map/buildMap2d.ts,
// buildMap3d.ts). All in the map world frame (worldData.ts): x right of
// travel, y along the course, z up, metres.
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  ShapeUtils,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
  Vector2,
  type Material,
  type Object3D,
} from "three";
import type { Pt } from "./worldData";

export type V3 = [number, number, number];
export type RGB = [number, number, number];

export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const nrm = (v: Pt): Pt => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const rgb = (hex: string): RGB => new Color(hex).toArray() as RGB;

// Same seeded random as the lab and the generator (mulberry32).
export function mulberry(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function lowerBound(arr: number[], v: number, sign: number) {
  let lo = 0;
  let hi = arr.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if ((arr[m] - v) * sign <= 0) lo = m;
    else hi = m;
  }
  return lo;
}

export function dedupe(P: Pt[], Z?: number[] | null): [Pt[], number[]] {
  const o: Pt[] = [P[0]];
  const oz: number[] = [Z ? Z[0] : 0];
  for (let i = 1; i < P.length; i++) {
    const q = o[o.length - 1];
    if (Math.hypot(P[i][0] - q[0], P[i][1] - q[1]) > 0.05) {
      o.push(P[i]);
      oz.push(Z ? Z[i] : 0);
    }
  }
  return [o, oz];
}

// Mitred offset edges of a polyline (left = -normal, right = +normal).
export function edges(P: Pt[], hw: number): [Pt[], Pt[]] {
  const n = P.length;
  const Lf: Pt[] = [];
  const Rt: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = P[i];
    let t0: Pt | null = i > 0 ? nrm(sub(p, P[i - 1])) : null;
    let t1: Pt | null = i < n - 1 ? nrm(sub(P[i + 1], p)) : null;
    if (!t0) t0 = t1!;
    if (!t1) t1 = t0;
    const n0: Pt = [t0[1], -t0[0]];
    const n1: Pt = [t1[1], -t1[0]];
    let m: Pt = [n0[0] + n1[0], n0[1] + n1[1]];
    const ml = Math.hypot(m[0], m[1]);
    let len = hw;
    if (ml > 1e-6) {
      m = [m[0] / ml, m[1] / ml];
      len = hw / Math.max(m[0] * n1[0] + m[1] * n1[1], 0.5);
    } else m = n1;
    Lf.push([p[0] - m[0] * len, p[1] - m[1] * len]);
    Rt.push([p[0] + m[0] * len, p[1] + m[1] * len]);
  }
  return [Lf, Rt];
}

// Per-vertex normal offset (2D map carriageway edges).
export function offsetLine(P: Pt[], d: number | number[]): Pt[] {
  return P.map((p, i) => {
    const a = P[Math.max(0, i - 1)];
    const b = P[Math.min(P.length - 1, i + 1)];
    const t = nrm(sub(b, a));
    const v = Array.isArray(d) ? d[i] : d;
    return [p[0] + t[1] * v, p[1] - t[0] * v];
  });
}

export const polyArea = (P: Pt[]) => {
  let s = 0;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]);
  return s / 2;
};

export const openRing = (P: Pt[]) =>
  P.length > 2 && P[0][0] === P[P.length - 1][0] && P[0][1] === P[P.length - 1][1] ? P.slice(0, -1) : P;

export const triangulate = (P: Pt[]) =>
  ShapeUtils.triangulateShape(P.map((p) => new Vector2(p[0], p[1])), []).flat();

export const pointInPoly = (x: number, y: number, P: Pt[]) => {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i];
    const [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi) ins = !ins;
  }
  return ins;
};

export type PathPoint = { x: number; y: number; z: number; tx: number; ty: number; i: number; f: number };

// Polyline with cumulative length, tangents, right normals and z.
export class Path {
  P: Pt[];
  Z: number[];
  cum: number[];
  L: number;
  T: Pt[];
  N: Pt[];
  constructor(P: Pt[], Z?: number[] | null) {
    this.P = P;
    this.Z = Z ?? P.map(() => 0);
    const n = P.length;
    this.cum = [0];
    for (let i = 1; i < n; i++) this.cum.push(this.cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    this.L = this.cum[n - 1];
    this.T = P.map((_, i) => {
      const a = P[Math.max(0, i - 1)];
      const b = P[Math.min(n - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as Pt;
    });
    this.N = this.T.map(([tx, ty]) => [ty, -tx] as Pt);
  }
  idx(st: number): [number, number] {
    const i = Math.min(this.P.length - 2, lowerBound(this.cum, st, 1));
    const f = Math.min(1, Math.max(0, (st - this.cum[i]) / ((this.cum[i + 1] - this.cum[i]) || 1)));
    return [i, f];
  }
  // point at station `st` with lateral offset `o` (number, or fn(vertex i) interpolated)
  at(st: number, o: number | ((i: number) => number) = 0): PathPoint {
    const [i, f] = this.idx(st);
    const a = this.P[i];
    const b = this.P[i + 1];
    const oa = typeof o === "function" ? o(i) : o;
    const ob = typeof o === "function" ? o(i + 1) : o;
    const na = this.N[i];
    const nb = this.N[i + 1];
    const xa = a[0] + na[0] * oa;
    const ya = a[1] + na[1] * oa;
    const xb = b[0] + nb[0] * ob;
    const yb = b[1] + nb[1] * ob;
    const tx = this.T[i][0] * (1 - f) + this.T[i + 1][0] * f;
    const ty = this.T[i][1] * (1 - f) + this.T[i + 1][1] * f;
    return { x: xa + (xb - xa) * f, y: ya + (yb - ya) * f, z: this.Z[i] + (this.Z[i + 1] - this.Z[i]) * f, tx, ty, i, f };
  }
}

// A built chunk, for distance culling (centre in the world frame).
export type Chunk = { object: Object3D; x: number; y: number };

type ChunkData = { p: number[]; c: number[]; i: number[]; x: number; y: number };

// Triangles collected into square chunks (fewer, larger draw calls; whole
// chunks are culled by distance and by the camera frustum).
export class Layer {
  ch = new Map<string, ChunkData>();
  constructor(
    readonly size: number,
    readonly material: Material,
    readonly order: number,
    readonly vertexColors = false,
  ) {}
  B(x: number, y: number) {
    const kx = Math.floor(x / this.size);
    const ky = Math.floor(y / this.size);
    const k = `${kx},${ky}`;
    let c = this.ch.get(k);
    if (!c) {
      c = { p: [], c: [], i: [], x: (kx + 0.5) * this.size, y: (ky + 0.5) * this.size };
      this.ch.set(k, c);
    }
    return c;
  }
  quad(a: V3, b: V3, c: V3, d: V3, cl?: RGB) {
    const B = this.B((a[0] + c[0]) / 2, (a[1] + c[1]) / 2);
    const n = B.p.length / 3;
    B.p.push(...a, ...b, ...c, ...d);
    B.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
    if (cl) for (let k = 0; k < 4; k++) B.c.push(cl[0], cl[1], cl[2]);
  }
  tris(P: V3[], idx: number[], cl: RGB | null, cx: number, cy: number) {
    const B = this.B(cx, cy);
    const n = B.p.length / 3;
    for (const p of P) {
      B.p.push(p[0], p[1], p[2]);
      if (cl) B.c.push(cl[0], cl[1], cl[2]);
    }
    for (const t of idx) B.i.push(n + t);
  }
  fan(c: Pt, r: number, z: number, seg = 10) {
    const B = this.B(c[0], c[1]);
    const n = B.p.length / 3;
    B.p.push(c[0], c[1], z);
    for (let k = 0; k <= seg; k++) {
      const a = k / seg * Math.PI * 2;
      B.p.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z);
    }
    for (let k = 0; k < seg; k++) B.i.push(n, n + 1 + k, n + 2 + k);
  }
  poly(P: Pt[], z = 0, cl: RGB | null = null) {
    P = openRing(P);
    if (P.length < 3) return;
    let cx = 0;
    let cy = 0;
    for (const p of P) {
      cx += p[0];
      cy += p[1];
    }
    this.tris(P.map((p) => [p[0], p[1], z]), triangulate(P), cl, cx / P.length, cy / P.length);
  }
  // flat stroke: band + round joins / caps
  stroke(P: Pt[], w: number, caps = true, z = 0, joinDot = 0.9) {
    [P] = dedupe(P);
    if (P.length < 2) return;
    const hw = w / 2;
    const [Lf, Rt] = edges(P, hw);
    for (let i = 0; i < P.length - 1; i++) {
      this.quad([Lf[i][0], Lf[i][1], z], [Rt[i][0], Rt[i][1], z], [Rt[i + 1][0], Rt[i + 1][1], z], [Lf[i + 1][0], Lf[i + 1][1], z]);
    }
    for (let i = 1; i < P.length - 1; i++) {
      const t0 = nrm(sub(P[i], P[i - 1]));
      const t1 = nrm(sub(P[i + 1], P[i]));
      if (t0[0] * t1[0] + t0[1] * t1[1] < joinDot) this.fan(P[i], hw, z);
    }
    if (caps) {
      this.fan(P[0], hw, z);
      this.fan(P[P.length - 1], hw, z);
    }
  }
  // keep: chunk centre filter (a map built in parts, buildMap3d BuildRows)
  build(target: Group, chunks: Chunk[], keep?: (x: number, y: number) => boolean) {
    for (const c of this.ch.values()) {
      if (!c.i.length || (keep && !keep(c.x, c.y))) continue;
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(c.p, 3));
      if (this.vertexColors) g.setAttribute("color", new Float32BufferAttribute(c.c, 3));
      g.setIndex(c.p.length / 3 > 65535 ? new Uint32BufferAttribute(c.i, 1) : new Uint16BufferAttribute(c.i, 1));
      g.computeBoundingSphere();
      const m = new Mesh(g, this.material);
      m.renderOrder = this.order;
      m.matrixAutoUpdate = false;
      target.add(m);
      chunks.push({ object: m, x: c.x, y: c.y });
    }
    this.ch.clear();
  }
}

// 1 px outlines (2D buildings), chunked like Layer.
export class Lines {
  ch = new Map<string, { p: number[]; x: number; y: number }>();
  constructor(readonly size: number, readonly material: LineBasicMaterial, readonly order: number) {}
  ring(P: Pt[], cx: number, cy: number, z = 0) {
    const kx = Math.floor(cx / this.size);
    const ky = Math.floor(cy / this.size);
    const k = `${kx},${ky}`;
    let c = this.ch.get(k);
    if (!c) {
      c = { p: [], x: (kx + 0.5) * this.size, y: (ky + 0.5) * this.size };
      this.ch.set(k, c);
    }
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      const b = P[(i + 1) % P.length];
      c.p.push(a[0], a[1], z, b[0], b[1], z);
    }
  }
  build(target: Group, chunks: Chunk[]) {
    for (const c of this.ch.values()) {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(c.p, 3));
      g.computeBoundingSphere();
      const m = new LineSegments(g, this.material);
      m.renderOrder = this.order;
      m.matrixAutoUpdate = false;
      target.add(m);
      chunks.push({ object: m, x: c.x, y: c.y });
    }
    this.ch.clear();
  }
}

// Unlit map materials keep their exact palette colour (no tone mapping).
export function basic(params: ConstructorParameters<typeof MeshBasicMaterial>[0]) {
  const m = new MeshBasicMaterial({ side: DoubleSide, ...params });
  m.toneMapped = false;
  return m;
}
