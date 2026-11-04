// Packs the virtual map world (m-world.json, written by the M-mode world
// generator) into the compact app asset assets/map/m-world.pack.json.
//
//   node tools/pack-map-world.mjs <path/to/m-world.json> [out]
//
// Every point list ([[x, y], ...]) becomes {"q": [x0, y0, dx1, dy1, ...]}:
// integers, deltas after the first point, in centimetres for the route and the
// carriageways (lane geometry the cars follow) and in decimetres ("u": 10)
// elsewhere; landcover outlines are also thinned (Douglas-Peucker, 5 cm).
// Road lines keep every point (deck heights and underpass cuts are computed
// per point). app/map/worldData.ts restores it. Fields the app does not draw
// (generator contract notes) are dropped. Same input -> byte-identical output.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [src, out = join(root, "assets", "map", "m-world.pack.json")] = process.argv.slice(2);
if (!src) {
  console.error("usage: node tools/pack-map-world.mjs <m-world.json> [out]");
  process.exit(1);
}

const raw = readFileSync(src);
const md5 = createHash("md5").update(raw).digest("hex");
const world = JSON.parse(raw.toString("utf8"));

const isPoint = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";
const isPointList = (v) => Array.isArray(v) && v.length >= 2 && v.every(isPoint);

// Douglas-Peucker (keeps both ends)
function thin(P, tol) {
  if (P.length < 3) return P;
  const keep = new Uint8Array(P.length);
  keep[0] = keep[P.length - 1] = 1;
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = P[a];
    const dx = P[b][0] - ax;
    const dy = P[b][1] - ay;
    const l = Math.hypot(dx, dy) || 1;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / l;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return P.filter((_, i) => keep[i]);
}

function pack(value, unit = 100, tol = 0) {
  if (isPointList(value)) {
    const P = tol > 0 ? thin(value, tol) : value;
    const q = [];
    let px = 0;
    let py = 0;
    P.forEach(([x, y], i) => {
      const cx = Math.round(x * unit);
      const cy = Math.round(y * unit);
      if (i === 0) q.push(cx, cy);
      else q.push(cx - px, cy - py);
      px = cx;
      py = cy;
    });
    return unit === 100 ? { q } : { q, u: unit };
  }
  if (Array.isArray(value)) return value.map((v) => pack(v, unit, tol));
  if (value && typeof value === "object") {
    const o = {};
    for (const [k, v] of Object.entries(value)) o[k] = pack(v, unit, tol);
    return o;
  }
  if (typeof value === "number" && !Number.isInteger(value)) return Math.round(value * 100) / 100;
  return value;
}

const { contract: _contract, generator, ...rest } = world;
const packed = { packVersion: 1, source: { md5, generator } };
for (const [k, v] of Object.entries(rest)) {
  packed[k] = k === "route" || k === "carriageways"
    ? pack(v, 100)
    : k === "areas"
      ? pack(v, 10, 0.05)
      : pack(v, 10);
}
mkdirSync(dirname(out), { recursive: true });
const text = JSON.stringify(packed);
writeFileSync(out, text);
console.log(`[pack-map-world] ${src} (${raw.length} B, md5 ${md5}) -> ${out} (${text.length} B)`);
