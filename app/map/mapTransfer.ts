// Moves a built map (buildMap2d / buildMap3d result) between threads: the map
// worker builds it and sends plain typed arrays (transferred, not copied);
// the page rebuilds the three.js objects from them. Only what the builders
// make is supported: Mesh, LineSegments and InstancedMesh with
// MeshBasicMaterial / LineBasicMaterial.
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Sphere,
  Vector3,
  type Material,
  type Object3D,
  type Side,
} from "three";
import type { Chunk } from "./mapGeometry";
import type { MapWorld, Pt } from "./worldData";

type MatSpec = {
  kind: "basic" | "line";
  color: number;
  vertexColors: boolean;
  transparent: boolean;
  opacity: number;
  depthTest: boolean;
  depthWrite: boolean;
  side: number;
  polygonOffset: boolean;
  polygonOffsetFactor: number;
  polygonOffsetUnits: number;
  toneMapped: boolean;
};

type GeoSpec = {
  position: Float32Array;
  color?: Float32Array;
  index?: Uint16Array | Uint32Array;
  sphere: [number, number, number, number];
};

type ObjSpec = {
  type: "mesh" | "lines" | "instanced";
  geo: number;
  mat: number;
  order: number;
  hideAfterIcjc?: boolean;
  chunk: [number, number] | null;
  count?: number;
  matrices?: Float32Array;
  colors?: Float32Array;
  sphere?: [number, number, number, number];
};

export type BuildPayload = {
  materials: MatSpec[];
  geometries: GeoSpec[];
  objects: ObjSpec[];
  stats: Record<string, number>;
};

// What the 2D labels need from the world (much smaller than the world).
export type LabelWorld = {
  labels: MapWorld["labels"];
  pills: MapWorld["pills"];
  route: Pt[];
  areas: Array<{ id: string; kind: string; name: string; poly: Pt[] }>;
  roads: Array<{ id: string; cls: string; estate?: boolean; pts: Pt[] }>;
  carriageways: Array<{ id: string; ref: Pt[] }>;
};

export function labelWorldOf(world: MapWorld): LabelWorld {
  const used = new Set<string>();
  for (const l of world.labels as Array<{ road?: string }>) if (l.road) used.add(l.road);
  return {
    labels: world.labels,
    pills: world.pills,
    route: world.route.pts,
    areas: world.areas
      .filter((a) => a.name && ["park", "forest", "water"].includes(a.kind))
      .map((a, i) => ({ id: a.id ?? `area${i}`, kind: a.kind, name: a.name!, poly: a.poly })),
    roads: world.roads.filter((r) => used.has(r.id)).map((r) => ({ id: r.id, cls: r.cls, estate: r.estate, pts: r.pts })),
    carriageways: world.carriageways.filter((c) => used.has(c.id)).map((c) => ({ id: c.id, ref: c.ref })),
  };
}

const sphereOf = (s: Sphere | null): [number, number, number, number] =>
  s ? [s.center.x, s.center.y, s.center.z, s.radius] : [0, 0, 0, -1];

export function serializeBuild(build: { root: Group; chunks: Chunk[]; stats: Record<string, number> }) {
  const materials: MatSpec[] = [];
  const geometries: GeoSpec[] = [];
  const objects: ObjSpec[] = [];
  const transfer: ArrayBuffer[] = [];
  const owned = new Set<ArrayBuffer>();
  const matIds = new Map<Material, number>();
  const geoIds = new Map<BufferGeometry, number>();
  const chunkOf = new Map<Object3D, [number, number]>(build.chunks.map((c) => [c.object, [c.x, c.y]]));
  const own = (a: ArrayLike<number> & { buffer: ArrayBufferLike }) => {
    const b = a.buffer as ArrayBuffer;
    if (!owned.has(b)) {
      owned.add(b);
      transfer.push(b);
    }
  };
  const matId = (m: Material) => {
    let id = matIds.get(m);
    if (id === undefined) {
      const b = m as MeshBasicMaterial;
      materials.push({
        kind: (m as LineBasicMaterial).isLineBasicMaterial ? "line" : "basic",
        color: b.color.getHex(),
        vertexColors: b.vertexColors,
        transparent: b.transparent,
        opacity: b.opacity,
        depthTest: b.depthTest,
        depthWrite: b.depthWrite,
        side: b.side,
        polygonOffset: b.polygonOffset,
        polygonOffsetFactor: b.polygonOffsetFactor,
        polygonOffsetUnits: b.polygonOffsetUnits,
        toneMapped: b.toneMapped,
      });
      matIds.set(m, (id = materials.length - 1));
    }
    return id;
  };
  const geoId = (g: BufferGeometry) => {
    let id = geoIds.get(g);
    if (id === undefined) {
      if (!g.boundingSphere) g.computeBoundingSphere();
      const position = g.attributes.position.array as Float32Array;
      const color = g.attributes.color?.array as Float32Array | undefined;
      const index = g.index?.array as Uint16Array | Uint32Array | undefined;
      own(position);
      if (color) own(color);
      if (index) own(index);
      geometries.push({ position, color, index, sphere: sphereOf(g.boundingSphere) });
      geoIds.set(g, (id = geometries.length - 1));
    }
    return id;
  };
  for (const o of build.root.children) {
    const chunk = chunkOf.get(o) ?? null;
    const hideAfterIcjc = o.userData.hideAfterIcjc === true;
    if ((o as InstancedMesh).isInstancedMesh) {
      const im = o as InstancedMesh;
      if (!im.boundingSphere) im.computeBoundingSphere();
      const matrices = im.instanceMatrix.array as Float32Array;
      const colors = im.instanceColor?.array as Float32Array | undefined;
      own(matrices);
      if (colors) own(colors);
      objects.push({
        type: "instanced", geo: geoId(im.geometry), mat: matId(im.material as Material), order: im.renderOrder,
        chunk, hideAfterIcjc, count: im.count, matrices, colors, sphere: sphereOf(im.boundingSphere),
      });
    } else if ((o as LineSegments).isLineSegments) {
      const l = o as LineSegments;
      objects.push({ type: "lines", geo: geoId(l.geometry), mat: matId(l.material as Material), order: l.renderOrder, chunk, hideAfterIcjc });
    } else if ((o as Mesh).isMesh) {
      const m = o as Mesh;
      objects.push({ type: "mesh", geo: geoId(m.geometry), mat: matId(m.material as Material), order: m.renderOrder, chunk, hideAfterIcjc });
    }
  }
  const payload: BuildPayload = { materials, geometries, objects, stats: build.stats };
  return { payload, transfer };
}

const toSphere = (s: [number, number, number, number]) => new Sphere(new Vector3(s[0], s[1], s[2]), s[3]);

export function deserializeBuild(p: BuildPayload) {
  const materials = p.materials.map((s) => {
    const params = {
      color: s.color,
      vertexColors: s.vertexColors,
      transparent: s.transparent,
      opacity: s.opacity,
      depthTest: s.depthTest,
      depthWrite: s.depthWrite,
      side: s.side as Side,
      polygonOffset: s.polygonOffset,
      polygonOffsetFactor: s.polygonOffsetFactor,
      polygonOffsetUnits: s.polygonOffsetUnits,
    };
    const m = s.kind === "line" ? new LineBasicMaterial(params) : new MeshBasicMaterial(params);
    m.toneMapped = s.toneMapped;
    return m;
  });
  const geometries = p.geometries.map((s) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(s.position, 3));
    if (s.color) g.setAttribute("color", new BufferAttribute(s.color, 3));
    if (s.index) g.setIndex(new BufferAttribute(s.index, 1));
    g.boundingSphere = toSphere(s.sphere);
    return g;
  });
  const root = new Group();
  const chunks: Chunk[] = [];
  for (const s of p.objects) {
    let o: Mesh | LineSegments | InstancedMesh;
    if (s.type === "instanced") {
      const im = new InstancedMesh(geometries[s.geo], materials[s.mat], s.count!);
      im.instanceMatrix = new InstancedBufferAttribute(s.matrices!, 16);
      if (s.colors) im.instanceColor = new InstancedBufferAttribute(s.colors, 3);
      im.boundingSphere = toSphere(s.sphere!);
      o = im;
    } else if (s.type === "lines") {
      o = new LineSegments(geometries[s.geo], materials[s.mat]);
    } else {
      o = new Mesh(geometries[s.geo], materials[s.mat]);
    }
    o.renderOrder = s.order;
    o.userData.hideAfterIcjc = s.hideAfterIcjc === true;
    o.matrixAutoUpdate = false;
    root.add(o);
    if (s.chunk) chunks.push({ object: o, x: s.chunk[0], y: s.chunk[1] });
  }
  return { root, chunks, stats: p.stats };
}
