// Virtual map world for the M-mode map renderer (v2): the scenario road
// (expressway A -> 판교IC ramp -> urban expressway B) and the city around it,
// in the drive's own frame: x = metres right of travel (= egoLateralMeters),
// y = metres along the course (= drive distance s), z = up. Origin = course
// reference line at s 0 (= pointAlongCourse(0), the Drive3DLayer origin).
//
// The data ships with the build (assets/map/m-world.pack.json, written by
// tools/pack-map-world.mjs) as a hashed static file served by the app itself:
// no request outside the app. Loaded and decoded once per page.
import worldUrl from "../../assets/map/m-world.pack.json?url";

export type Pt = [number, number];

export type Carriageway = {
  id: string;
  road: string;
  cls: string;
  dir: "+" | "-";
  ref: Pt[];
  // per ref vertex: [lanes, left shoulder m, right shoulder m]
  prof: Array<[number, number, number]>;
  zs?: number[];
  z?: number;
};

export type Road = {
  id: string;
  cls: string;
  name?: string;
  width: number;
  grade?: string;
  cross?: string;
  estate?: boolean;
  pts: Pt[];
};

export type Area = { id?: string; kind: string; name?: string; poly: Pt[] };

export type Building = { k?: string; h: number; fp: Pt[]; parts?: Array<{ fp: Pt[]; h: number }> };

export type MapWorld = {
  source: { md5: string; generator?: string };
  seed: number;
  extent: { xMin: number; xMax: number; yMin: number; yMax: number };
  carriageways: Carriageway[];
  roads: Road[];
  areas: Area[];
  buildings: { format?: string; items: Building[] };
  route: { pts: Pt[] };
  // Kept for the label batch (not drawn yet).
  labels: unknown[];
  pills: unknown[];
  districts: unknown[];
};

type Packed = { q: number[]; u?: number };

const isPacked = (v: unknown): v is Packed =>
  typeof v === "object" && v !== null && Array.isArray((v as Packed).q) && Object.keys(v).every((k) => k === "q" || k === "u");

function unpack(q: number[], unit: number): Pt[] {
  const out: Pt[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < q.length; i += 2) {
    x += q[i];
    y += q[i + 1];
    out.push([x / unit, y / unit]);
  }
  return out;
}

function decode(value: unknown): unknown {
  if (isPacked(value)) return unpack(value.q, value.u ?? 100);
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) o[k] = decode(v);
    return o;
  }
  return value;
}

let worldPromise: Promise<MapWorld> | null = null;

export function loadMapWorld(): Promise<MapWorld> {
  worldPromise ??= fetch(worldUrl)
    .then((response) => {
      if (!response.ok) throw new Error(`map world: HTTP ${response.status}`);
      return response.json();
    })
    .then((packed: unknown) => decode(packed) as MapWorld);
  worldPromise.catch(() => {
    worldPromise = null;
  });
  return worldPromise;
}
