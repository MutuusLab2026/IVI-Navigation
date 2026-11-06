// Car geometry for the 3D map (v2): the Quaternius CC0 models bundled in
// assets/cars/quaternius-cc0 (sedan, SUV, box truck; the ego is the SUV) and
// a procedural bus, baked once (in the map worker) into one geometry per type
// with vertex colours: white clay for traffic, graphite for the ego. Port of
// the approved lab loader (_workspace/ivi-map/lab/render3d/carModels.js, v2
// render: raw base colours, lit by the scene, creased normals).
//
// Each model is merged into one geometry (node transforms applied), turned so
// its length runs along +y (front = +y), scaled to the type's length, put on
// the ground (min z = 0) and centred. Materials are replaced by colour zones
// picked from the material / node names (glass, tyres, tail lights).
//
// The GLB reader below covers what these files use (no extensions, float
// positions, 8/16/32-bit indices, TRS or matrix nodes); textures are ignored.
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Shape,
  Vector2,
  Vector3,
} from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import mapV2 from "../../config/map-v2.json";
import sedanUrl from "../../assets/cars/quaternius-cc0/car_Cz6yDaUcM9.glb?url";
import suvUrl from "../../assets/cars/quaternius-cc0/suv_xsMtZhBkxL.glb?url";
import truckUrl from "../../assets/cars/quaternius-cc0/truck_cXw6oiFtZ8.glb?url";

export type CarGeo = { position: Float32Array; normal: Float32Array; color: Float32Array };
// far: low-poly stand-ins (the lab's procedural clay cars, no wheels) drawn
// beyond vehicles3d.lodMeters, where a car is a few pixels long.
export type CarSet = {
  sedan: CarGeo; suv: CarGeo; truck: CarGeo; bus: CarGeo; ego: CarGeo;
  far: { sedan: CarGeo; suv: CarGeo; truck: CarGeo; bus: CarGeo };
  tris: number;
};

type Palette = { body: string; glass: string; wheel: string; tail: string; top?: string };
type Part = { pos: Float32Array; matName: string; nodeName: string; matColor: [number, number, number]; transparent: boolean };

const V = mapV2.vehicles3d;
const GLASS = /glass|window|windshield|windscreen|glazing|light_?glass/i;
const TYRE = /tyre|tire|wheel|rubber|rim/i;
const LAMP = /tail|brake|rear_?light|lamp_?r/i;

// --- minimal GLB reader: triangles of every mesh primitive in world space
type GltfJson = {
  scene?: number;
  scenes: Array<{ nodes: number[] }>;
  nodes: Array<{ name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }>;
  meshes: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number>; indices?: number; material?: number; mode?: number }> }>;
  materials?: Array<{ name?: string; alphaMode?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }>;
  accessors: Array<{ bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }>;
  bufferViews: Array<{ byteOffset?: number; byteLength: number; byteStride?: number }>;
};

function readGlb(buf: ArrayBuffer): Part[] {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a GLB");
  let off = 12;
  let json: GltfJson | null = null;
  let bin: DataView | null = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = new DataView(buf, off + 8, len);
    off += 8 + len;
  }
  if (!json || !bin) throw new Error("GLB without JSON or BIN chunk");
  const g = json;
  const b = bin;
  const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const BYTES: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
  const read = (ai: number): number[] => {
    const a = g.accessors[ai];
    const bv = g.bufferViews[a.bufferView ?? 0];
    const n = SIZE[a.type];
    const size = BYTES[a.componentType];
    const stride = bv.byteStride || n * size;
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out: number[] = [];
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < n; k++) {
        const o = base + i * stride + k * size;
        out.push(a.componentType === 5126 ? b.getFloat32(o, true)
          : a.componentType === 5125 ? b.getUint32(o, true)
            : a.componentType === 5123 ? b.getUint16(o, true) : b.getUint8(o));
      }
    }
    return out;
  };
  const parts: Part[] = [];
  const v = new Vector3();
  const walk = (ni: number, parent: Matrix4) => {
    const node = g.nodes[ni];
    const local = new Matrix4();
    if (node.matrix) local.fromArray(node.matrix);
    else {
      const t = node.translation ?? [0, 0, 0];
      const r = node.rotation ?? [0, 0, 0, 1];
      const s = node.scale ?? [1, 1, 1];
      local.compose(new Vector3(t[0], t[1], t[2]), new Quaternion(r[0], r[1], r[2], r[3]), new Vector3(s[0], s[1], s[2]));
    }
    const world = parent.clone().multiply(local);
    if (node.mesh !== undefined) {
      const mesh = g.meshes[node.mesh];
      for (const prim of mesh.primitives) {
        if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) continue;
        const P = read(prim.attributes.POSITION);
        const idx = prim.indices !== undefined ? read(prim.indices) : [...Array(P.length / 3).keys()];
        const pos = new Float32Array(idx.length * 3);
        idx.forEach((k, i) => {
          v.set(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]).applyMatrix4(world);
          pos.set([v.x, v.y, v.z], i * 3);
        });
        const mat = prim.material !== undefined ? g.materials?.[prim.material] : undefined;
        const c = mat?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        parts.push({
          pos,
          matName: mat?.name ?? "",
          nodeName: `${node.name ?? ""} ${mesh.name ?? ""}`,
          matColor: [c[0], c[1], c[2]],
          transparent: mat?.alphaMode === "BLEND",
        });
      }
    }
    for (const ch of node.children ?? []) walk(ch, world);
  };
  for (const ni of g.scenes[g.scene ?? 0].nodes) walk(ni, new Matrix4());
  return parts;
}

const lin = (hex: string) => new Color(hex).toArray() as [number, number, number];

// One geometry per model: +y forward, length `targetLen`, colour zones baked.
function bake(parts: Part[], forward: "+z" | "-z", targetLen: number, pal: Palette, creaseDeg: number): CarGeo {
  // glTF is +Y up: X-rotation by +90 deg maps y -> z and -z -> +y; a "+z"
  // forward model is turned around (yaw 180 deg).
  const m = new Matrix4().makeRotationX(Math.PI / 2);
  if (forward === "+z") m.premultiply(new Matrix4().makeRotationZ(Math.PI));
  const v = new Vector3();
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of parts) {
    for (let i = 0; i < p.pos.length; i += 3) {
      v.set(p.pos[i], p.pos[i + 1], p.pos[i + 2]).applyMatrix4(m);
      p.pos[i] = v.x; p.pos[i + 1] = v.y; p.pos[i + 2] = v.z;
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      z0 = Math.min(z0, v.z);
    }
  }
  const s = targetLen / Math.max(1e-6, y1 - y0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const C = { body: lin(pal.body), glass: lin(pal.glass), wheel: lin(pal.wheel), tail: lin(pal.tail), top: pal.top ? lin(pal.top) : null };
  const pos: number[] = [];
  const col: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), t = new Vector3();
  for (const p of parts) {
    const name = `${p.matName} ${p.nodeName}`;
    const dark = (p.matColor[0] + p.matColor[1] + p.matColor[2]) / 3 < 0.12;
    const zone = TYRE.test(name) ? C.wheel : LAMP.test(name) ? C.tail
      : (GLASS.test(name) || p.transparent || dark) ? C.glass : C.body;
    for (let i = 0; i < p.pos.length; i += 9) {
      for (const [w, k] of [[a, 0], [b, 3], [c, 6]] as const) {
        w.set((p.pos[i + k] - cx) * s, (p.pos[i + k + 1] - cy) * s, (p.pos[i + k + 2] - z0) * s);
      }
      n.copy(b).sub(a).cross(t.copy(c).sub(a)).normalize();
      const rgb = zone === C.body && C.top && n.z > 0.75 ? C.top : zone;
      for (const w of [a, b, c]) { pos.push(w.x, w.y, w.z); col.push(...rgb); }
    }
  }
  return creased(pos, col, creaseDeg);
}

function creased(pos: number[], col: number[], creaseDeg = V.creaseDeg.procedural): CarGeo {
  let g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  // smooth across small facets, sharp at real edges (lit render); the angle
  // is per model (config vehicles3d.creaseDeg: sedan / SUV / ego 45, box
  // truck 35, procedural cars and the bus 35)
  g = toCreasedNormals(g, creaseDeg * Math.PI / 180);
  return {
    position: g.attributes.position.array as Float32Array,
    normal: g.attributes.normal.array as Float32Array,
    color: g.attributes.color.array as Float32Array,
  };
}

// Rear detail for the procedural bus (seen from behind on the expressway):
// rear window, two lamp blocks and a bumper bar, flat boxes on the back face
// in the clay greys (no red: red is the lead car's danger tint). The box
// truck model already has its rear (roller door, lamps, plate).
type RearBox = [x0: number, x1: number, z0: number, z1: number, depth: number, rgb: [number, number, number]];
function withRearDetail(geo: CarGeo, boxes: (halfW: number) => RearBox[]): CarGeo {
  const P = geo.position;
  let y = Infinity;
  for (let i = 1; i < P.length; i += 3) y = Math.min(y, P[i]);
  let halfW = 0;
  for (let i = 0; i < P.length; i += 3) if (P[i + 1] <= y + 0.06) halfW = Math.max(halfW, Math.abs(P[i]));
  const pos = Array.from(geo.position), nor = Array.from(geo.normal), col = Array.from(geo.color);
  for (const [x0, x1, z0, z1, depth, rgb] of boxes(halfW)) {
    // `depth` proud of the back face (its back and sides are what is seen)
    const g = new BoxGeometry(x1 - x0, depth, z1 - z0).toNonIndexed();
    g.translate((x0 + x1) / 2, y - depth / 2, (z0 + z1) / 2);
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
    for (let k = 0; k < g.attributes.position.count; k++) col.push(...rgb);
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nor), color: new Float32Array(col) };
}
function busRear(geo: CarGeo) {
  const dark = lin(V.clay.wheel), glass = lin(V.clay.glass);
  return withRearDetail(geo, (halfW) => [
    [-halfW + 0.3, halfW - 0.3, 1.75, 2.75, 0.1, glass],                         // rear window
    [-halfW + 0.1, -halfW + 0.42, 0.85, 1.25, 0.04, glass],                     // lamps
    [halfW - 0.42, halfW - 0.1, 0.85, 1.25, 0.04, glass],
    [-halfW + 0.05, halfW - 0.05, 0.42, 0.62, 0.08, dark],                      // bumper bar
  ]);
}

// Procedural clay cars (lab VEH): side-profile extrusions + wheels inside the
// body. The bus is always this one (no model file); sedan / SUV / truck are
// the far stand-ins (no wheels).
type Prof = Array<[number, number]>;
function extrude(profile: Prof, width: number, bevel = 0.04) {
  const sh = new Shape(profile.map(([u, w]) => new Vector2(u, w)));
  const g = new ExtrudeGeometry(sh, { depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
  g.applyMatrix4(new Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));   // (u,v,w) -> x=w, y=u, z=v
  g.translate(-(width - 2 * bevel) / 2, 0, 0);
  return g.index ? g.toNonIndexed() : g;
}
type ZoneFn = (n: Vector3, c: Vector3) => [number, number, number];
function wheelsIn(r: number, w: number, W: number, ys: number[], rgb: [number, number, number]): Array<[BufferGeometry, ZoneFn]> {
  const x = W / 2 - 0.2 - w / 2;
  const out: Array<[BufferGeometry, ZoneFn]> = [];
  for (const y of ys) for (const sx of [-x, x]) {
    const g = new CylinderGeometry(r, r, w, 12);
    g.rotateZ(Math.PI / 2);
    g.translate(sx, y, r);
    out.push([g.toNonIndexed(), () => rgb]);
  }
  return out;
}
function assemble(parts: Array<[BufferGeometry, ZoneFn]>): CarGeo {
  const pos: number[] = [];
  const col: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), t = new Vector3(), m = new Vector3();
  for (const [g, fn] of parts) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      n.copy(b).sub(a).cross(t.copy(c).sub(a)).normalize();
      m.copy(a).add(b).add(c).divideScalar(3);
      const rgb = fn(n, m);
      for (const w of [a, b, c]) { pos.push(w.x, w.y, w.z); col.push(...rgb); }
    }
  }
  return creased(pos, col);
}
function proceduralCars() {
  const car = lin(V.clay.body), bus = lin(V.clay.bus), glass = lin(V.clay.glass), wheel = lin(V.clay.wheel);
  const truck = lin(V.clay.truck), box = lin(V.clay.truckBox);
  const same = (rgb: [number, number, number]): ZoneFn => () => rgb;
  const roofOr = (body: [number, number, number]): ZoneFn => (n) => n.z > 0.8 ? body : glass;
  return {
    sedan: assemble([
      [extrude([[-2.32, 0.3], [2.28, 0.3], [2.35, 0.5], [2.3, 0.7], [1.2, 0.86], [-1.72, 0.92], [-2.28, 0.88], [-2.35, 0.6]], 1.84), same(car)],
      [extrude([[-1.75, 0.88], [1.22, 0.86], [0.32, 1.4], [-0.95, 1.43]], 1.52), roofOr(car)],
    ]),
    suv: assemble([
      [extrude([[-2.38, 0.38], [2.32, 0.38], [2.42, 0.6], [2.36, 0.94], [1.45, 1.08], [-2.2, 1.12], [-2.42, 1.0]], 1.92), same(car)],
      [extrude([[-2.16, 1.06], [1.38, 1.06], [0.55, 1.68], [-1.95, 1.72]], 1.66), roofOr(car)],
    ]),
    truck: assemble([
      [extrude([[1.55, 0.5], [3.75, 0.5], [3.8, 1.35], [1.55, 1.35]], 2.24), same(truck)],
      [extrude([[1.55, 1.3], [3.78, 1.3], [3.6, 2.5], [1.55, 2.55]], 2.18), (n, c) => n.z > 0.8 ? truck : (n.y > 0.3 || (Math.abs(n.x) > 0.8 && c.y > 2.3)) ? glass : truck],
      [extrude([[-3.8, 0.68], [1.45, 0.68], [1.45, 3.25], [-3.8, 3.25]], 2.36), same(box)],
    ]),
    bus: busRear(assemble([
      [extrude([[-5.6, 0.42], [5.55, 0.42], [5.62, 3.0], [-5.55, 3.05]], 2.5, 0.06), same(bus)],
      [extrude([[-5.3, 1.45], [5.63, 1.45], [5.56, 2.6], [-5.3, 2.6]], 2.54, 0.02), (n) => Math.abs(n.z) > 0.75 ? bus : glass],
      ...wheelsIn(0.5, 0.3, 2.5, [-3.7, 3.6], wheel),
    ])),
    busFar: assemble([
      [extrude([[-5.6, 0.42], [5.55, 0.42], [5.62, 3.0], [-5.55, 3.05]], 2.5, 0.06), same(bus)],
      [extrude([[-5.3, 1.45], [5.63, 1.45], [5.56, 2.6], [-5.3, 2.6]], 2.54, 0.02), (n) => Math.abs(n.z) > 0.75 ? bus : glass],
    ]),
  };
}

// Loads the three model files once (per page) and bakes every type.
export async function loadCarSet(): Promise<CarSet> {
  const [sedanBuf, suvBuf, truckBuf] = await Promise.all([sedanUrl, suvUrl, truckUrl].map(async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`car model: HTTP ${r.status}`);
    return r.arrayBuffer();
  }));
  const clay: Palette = { body: V.clay.body, glass: V.clay.glass, wheel: V.clay.wheel, tail: V.clay.body };
  const L = V.lengths;
  const proc = proceduralCars();
  const set = {
    sedan: bake(readGlb(sedanBuf), "+z", L.sedan, clay, V.creaseDeg.sedan),
    suv: bake(readGlb(suvBuf), "+z", L.suv, clay, V.creaseDeg.suv),
    truck: bake(readGlb(truckBuf), "+z", L.truck, clay, V.creaseDeg.truck),
    bus: proc.bus,
    ego: bake(readGlb(suvBuf), "+z", L.ego, { body: V.ego.body, top: V.ego.top, glass: V.ego.glass, wheel: V.ego.wheel, tail: V.ego.tail }, V.creaseDeg.ego),
  };
  const far = { sedan: proc.sedan, suv: proc.suv, truck: proc.truck, bus: proc.busFar };
  const tris = Object.values(set).reduce((sum, g) => sum + g.position.length / 9, 0);
  return { ...set, far, tris };
}

export function carSetTransfer(set: CarSet): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const g of [set.sedan, set.suv, set.truck, set.bus, set.ego, ...Object.values(set.far)]) {
    for (const a of [g.position, g.normal, g.color]) out.push(a.buffer as ArrayBuffer);
  }
  return out;
}
