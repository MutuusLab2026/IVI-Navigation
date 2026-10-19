import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
} from "three";
import drive3d from "../config/drive-3d.json";
import { poseAtLateral, type LatLng } from "./drive3dModel";

const { map2d } = drive3d;

// Same seed every time, so the city always looks the same.
function mulberry32(seed: number) {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Box = { d: number; l: number; len: number; wid: number; h: number; s: number; rot: number };

// City layer of the 2D navigation map (A/B view A), modelled on a dense
// city-block vector map: narrow side streets forming small blocks on both
// sides of the virtual highway, packed with many small buildings drawn flat
// (plain 2D footprints: light lavender fill with a thin, slightly darker
// outline, no extrusion). Nothing crosses the highway or the exit ramp.
// (`h` only keeps the seeded layout unchanged; the map is flat.)
export function buildCity2d(
  origin: LatLng,
  leftEdge: (d: number) => number,
  rightEdge: (d: number) => number,
  from: number,
  to: number,
) {
  const { city, colors } = map2d;
  const group = new Group();
  const random = mulberry32(city.seed);
  const rr = (a: number, b: number) => a + random() * (b - a);
  const streets: number[] = [];
  const boxes: Box[] = [];
  const quad = (d0: number, d1: number, l0: number, l1: number) => {
    const p = [
      poseAtLateral(d0, l0, origin),
      poseAtLateral(d0, l1, origin),
      poseAtLateral(d1, l0, origin),
      poseAtLateral(d1, l1, origin),
    ];
    const z = -0.02;
    streets.push(
      p[0].x, p[0].y, z, p[1].x, p[1].y, z, p[2].x, p[2].y, z,
      p[1].x, p[1].y, z, p[3].x, p[3].y, z, p[2].x, p[2].y, z,
    );
  };
  const far = city.farMeters;
  const street = city.streetMeters;

  for (const side of [-1, 1]) {
    const edge = (d: number) => (side < 0 ? leftEdge(d) : rightEdge(d));
    let d = from;
    while (d < to) {
      const d0 = d;
      const d1 = d + rr(city.blockLengthMeters[0], city.blockLengthMeters[1]);
      // Blocks start a small gap away from the road edge (widest point of the block).
      const base = side < 0 ? Math.min(edge(d0), edge(d1)) : Math.max(edge(d0), edge(d1));
      // Cross street at the end of the block, from the road outwards.
      quad(d1, d1 + street, base + side * city.gapMeters, side * far);
      let lat = base + side * city.gapMeters;
      while (Math.abs(lat) < far) {
        const inner = lat;
        const outer = lat + side * rr(city.blockDepthMeters[0], city.blockDepthMeters[1]);
        quad(d0, d1 + street, outer, outer + side * street);
        // Two rows of lots back to back, each facing a street.
        const lo = Math.min(inner, outer);
        const hi = Math.max(inner, outer);
        const mid = (lo + hi) / 2 + rr(-6, 6);
        for (const [r0, r1, frontLow] of [[lo + 1, mid - 0.6, true], [mid + 0.6, hi - 1, false]] as const) {
          if (random() < 0.06) continue; // open lot
          if (random() < 0.12) {
            // one large building
            boxes.push({
              d: (d0 + d1) / 2, l: (r0 + r1) / 2,
              len: d1 - d0 - rr(3, 10), wid: r1 - r0 - rr(1, 4),
              h: rr(14, 40), s: random(), rot: 0,
            });
            continue;
          }
          const depthMax = r1 - r0;
          let x = d0 + rr(0.8, 2);
          while (x < d1 - 4) {
            const w = Math.min(d1 - 1 - x, rr(6, 15));
            if (w < 4) break;
            if (random() > 0.08) {
              // Depth varies; buildings sit toward the street they face.
              const wid = depthMax * rr(0.45, 0.95);
              const face = frontLow ? r0 + wid / 2 : r1 - wid / 2;
              const h = rr(5, 16) * (random() < 0.15 ? 2 : 1);
              const rot = random() < 0.12 ? rr(-0.08, 0.08) : 0;
              boxes.push({ d: x + w / 2, l: face, len: w - rr(0.6, 1.8), wid, h, s: random(), rot });
              if (random() < 0.25 && wid < depthMax * 0.8) {
                // L-shape: a lower wing toward the back of the lot.
                const wing = depthMax - wid - rr(0.5, 2);
                if (wing > 3) {
                  const back = frontLow ? r0 + wid + wing / 2 : r1 - wid - wing / 2;
                  const ww = w * rr(0.4, 0.7);
                  boxes.push({
                    d: x + (random() < 0.5 ? ww / 2 : w - ww / 2), l: back,
                    len: ww, wid: wing, h: h * rr(0.5, 0.9), s: random(), rot: 0,
                  });
                }
              }
            }
            x += w + rr(0.5, 2.5);
          }
        }
        lat = outer + side * street;
      }
      d = d1 + street;
    }
  }

  const streetGeometry = new BufferGeometry();
  streetGeometry.setAttribute("position", new BufferAttribute(new Float32Array(streets), 3));
  group.add(new Mesh(streetGeometry, new MeshBasicMaterial({ color: colors.street, side: DoubleSide })));

  // Flat footprints: fill triangles (slight per-building shade) and a thin
  // outline. Footprint x runs along the course.
  const fill: number[] = [];
  const fillColors: number[] = [];
  const outline: number[] = [];
  const base = new Color(colors.building);
  const shade = new Color();
  for (const box of boxes) {
    const pose = poseAtLateral(box.d, box.l, origin);
    const angle = Math.PI / 2 - pose.headingRad + box.rot;
    const ax = Math.cos(angle) * box.len / 2;
    const ay = Math.sin(angle) * box.len / 2;
    const bx = -Math.sin(angle) * box.wid / 2;
    const by = Math.cos(angle) * box.wid / 2;
    const corners = [
      [pose.x - ax - bx, pose.y - ay - by],
      [pose.x + ax - bx, pose.y + ay - by],
      [pose.x + ax + bx, pose.y + ay + by],
      [pose.x - ax + bx, pose.y - ay + by],
    ];
    shade.copy(base).multiplyScalar(0.99 + box.s * 0.02);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      fill.push(corners[k][0], corners[k][1], 0.01);
      fillColors.push(shade.r, shade.g, shade.b);
    }
    for (let k = 0; k < 4; k++) {
      const p = corners[k];
      const q = corners[(k + 1) % 4];
      outline.push(p[0], p[1], 0.011, q[0], q[1], 0.011);
    }
  }
  const fillGeometry = new BufferGeometry();
  fillGeometry.setAttribute("position", new BufferAttribute(new Float32Array(fill), 3));
  fillGeometry.setAttribute("color", new BufferAttribute(new Float32Array(fillColors), 3));
  group.add(new Mesh(fillGeometry, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })));
  const outlineGeometry = new BufferGeometry();
  outlineGeometry.setAttribute("position", new BufferAttribute(new Float32Array(outline), 3));
  group.add(new LineSegments(outlineGeometry, new LineBasicMaterial({ color: colors.buildingEdge })));
  return group;
}
