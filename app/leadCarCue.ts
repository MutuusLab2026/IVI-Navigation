// Lead-car cue of the B (Beginner Care) 3D screen, kept as one replaceable
// unit (spec v6 "L1"): forward chevrons on the road ahead of the ego car, one
// per 5 m slot, so the number of chevrons reads as the remaining margin, and a
// neutral (darker grey) lead car while the card is shown. No text in the scene.
// Everything visual comes from `distanceStages.beginnerCare.leadCue` in
// config/drive-3d.json; Drive3DLayer only calls `updateScene` before rendering
// and `spriteFor` while placing the lead car. To redesign the cue, replace this
// file (same calls) and its config block.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  type Scene,
} from "three";
import drive3d from "../config/drive-3d.json";
import { poseAtLateral, type DistanceStage, type LatLng } from "./drive3dModel";

const { vehicle } = drive3d;
const cue = drive3d.distanceStages.beginnerCare.leadCue;
const chevron = cue.chevron;

export type LeadCueSceneFrame = {
  // Card stage while the alert is shown (null: no alert, or the card exiting).
  stage: DistanceStage | null;
  dt: number;
  egoDistance: number;
  egoLateral: number;
  anchor: LatLng;
  // Lead car rear bumper gap (its eased, drawn position), null without a lead car.
  leadGap: number | null;
  // Danger breathing multiplier (1 when not breathing).
  pulse: number;
};

type Point = readonly [number, number];

// Filled chevron (pointing ahead), local metres: x across the lane (+ right),
// y along the course from the slot distance (+ ahead).
export function chevronShape(): { fill: Point[]; ring: Point[] } {
  const { halfWidth: hw, apex, thickness: t, ringWidth: w } = chevron;
  const fill: Point[] = [[-hw, 0], [0, apex], [hw, 0], [hw, -t], [0, apex - t], [-hw, -t]];
  // Ring = the fill offset outward by `ringWidth` (mitred). Outward normals
  // depend on the winding.
  const n = fill.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = fill[i];
    const [bx, by] = fill[(i + 1) % n];
    area += ax * by - bx * ay;
  }
  const sign = area > 0 ? 1 : -1; // CCW: outward normal of edge (dx, dy) is (dy, -dx)
  const normal = (a: Point, b: Point): Point => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    return [sign * dy / len, -sign * dx / len];
  };
  const ring = fill.map((p, i): Point => {
    const n1 = normal(fill[(i + n - 1) % n], p);
    const n2 = normal(p, fill[(i + 1) % n]);
    const k = w / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
  return { fill, ring };
}

// Neutral grey copy of a car sprite (same luma formula as the traffic sprites).
function bakeGray(image: HTMLImageElement, gray: number) {
  const canvas = document.createElement("canvas");
  canvas.width = vehicle.spriteWidthPx;
  canvas.height = Math.round(vehicle.spriteWidthPx * image.naturalHeight / image.naturalWidth);
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.min(255, (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * gray);
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

type Tone = { fill: Color; ring: Color; fillOpacity: number };
// The shader writes its colour as is, so keep the sRGB values of the config
// hex (Color stores linear values) to show exactly the spec colours.
const srgb = (hex: string) => new Color(hex).convertLinearToSRGB();
const toneOf = (stage: DistanceStage): Tone => {
  const t = chevron.tone[stage];
  return { fill: srgb(t.fill), ring: srgb(t.ring), fillOpacity: t.fillOpacity };
};

export function createLeadCarCue(
  scene: Scene,
  // Kept for the cue interface (DOM cues live here); L1 draws no DOM.
  _carsEl: HTMLElement,
  baseSprites: Array<{ src: string; image: HTMLImageElement }>,
) {
  // base (0.82 grey) sprite src -> darker neutral copy for the lead car
  const neutral = new Map<string, string>();
  for (const { src, image } of baseSprites) neutral.set(src, bakeGray(image, cue.leadGray));

  // One mesh for every slot: per slot 6 ring vertices + 6 fill vertices copied
  // for the ring's inner edge + 6 fill vertices (18), ring 12 + fill 4 triangles.
  const { fill, ring } = chevronShape();
  const slots = chevron.slotsMeters;
  const perSlot = 18;
  const positions = new Float32Array(slots.length * perSlot * 3);
  const part = new Float32Array(slots.length * perSlot);
  const alphaAttr = new Float32Array(slots.length * perSlot);
  const index: number[] = [];
  slots.forEach((_, s) => {
    const o = s * perSlot; // ring outer 0..5, ring inner 6..11, fill 12..17
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      index.push(o + i, o + j, o + 6 + j, o + i, o + 6 + j, o + 6 + i);
    }
    const f = o + 12;
    index.push(f, f + 1, f + 4, f, f + 4, f + 5, f + 1, f + 2, f + 3, f + 1, f + 3, f + 4);
    for (let i = 12; i < perSlot; i++) part[o + i] = 1;
  });
  const local: Point[] = [...ring, ...fill, ...fill];
  const ringFront = Math.max(...ring.map(([, y]) => y));

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("part", new BufferAttribute(part, 1));
  geometry.setAttribute("alpha", new BufferAttribute(alphaAttr, 1));
  geometry.setIndex(index);
  const current = toneOf("caution");
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      fillColor: { value: current.fill.clone() },
      ringColor: { value: current.ring.clone() },
      fillOpacity: { value: current.fillOpacity },
      opacityScale: { value: 1 },
    },
    vertexShader:
      "attribute float part; attribute float alpha; varying float vPart; varying float vA;" +
      " void main(){ vPart = part; vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader:
      "uniform vec3 fillColor; uniform vec3 ringColor; uniform float fillOpacity; uniform float opacityScale;" +
      " varying float vPart; varying float vA;" +
      " void main(){ gl_FragColor = vec4(mix(ringColor, fillColor, vPart), vA * mix(1.0, fillOpacity, vPart) * opacityScale); }",
  });
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const alpha = slots.map(() => 0);
  const lit = slots.map(() => false);
  let enabled = false;
  let shownStage: DistanceStage | null = null;
  let sinceAlert = 0;
  // Colour cross-fade between stage tones.
  let toneStage: DistanceStage | null = null;
  let from = toneOf("caution");
  let to = from;
  let toneT = 1;

  const reset = () => {
    alpha.fill(0);
    lit.fill(false);
    shownStage = null;
    toneStage = null;
    mesh.visible = false;
  };

  // Before rendering: slot targets, fades, colours and the mesh.
  const updateScene = (on: boolean, f: LeadCueSceneFrame) => {
    enabled = on;
    if (!on) {
      reset();
      return;
    }
    if (f.stage !== null && shownStage === null) sinceAlert = 0;
    shownStage = f.stage;
    sinceAlert += f.dt;

    if (f.stage !== null && f.stage !== toneStage) {
      const target = toneOf(f.stage);
      if (toneStage === null) {
        from = target;
        toneT = 1;
      } else {
        // Start from the value shown now (a change during a fade continues).
        from = {
          fill: current.fill.clone(),
          ring: current.ring.clone(),
          fillOpacity: current.fillOpacity,
        };
        toneT = 0;
      }
      to = target;
      toneStage = f.stage;
    }
    toneT = reducedMotion ? 1 : Math.min(1, toneT + f.dt / cue.colourFadeSeconds);
    current.fill.copy(from.fill).lerp(to.fill, toneT);
    current.ring.copy(from.ring).lerp(to.ring, toneT);
    current.fillOpacity = from.fillOpacity + (to.fillOpacity - from.fillOpacity) * toneT;

    const g = f.leadGap;
    const cap = f.stage === null ? 0 : chevron.maxByStage[f.stage];
    let any = false;
    slots.forEach((s, i) => {
      // Fits before the lead car's rear bumper, with hysteresis.
      if (g === null) lit[i] = false;
      else if (s + chevron.apex <= g - chevron.onClearanceMeters) lit[i] = true;
      else if (s + chevron.apex > g - chevron.offClearanceMeters) lit[i] = false;
      const stagger = reducedMotion ? 0 : cue.staggerSeconds * i;
      const target = i < cap && lit[i] && sinceAlert >= stagger;
      const seconds = target ? cue.fadeSeconds : f.stage === null ? cue.exitFadeSeconds : cue.fadeOutSeconds;
      alpha[i] = reducedMotion
        ? (target ? 1 : 0)
        : Math.max(0, Math.min(1, alpha[i] + (target ? 1 : -1) * f.dt / seconds));
      // Hard rule: never past the lead car's rear bumper.
      if (g === null || s + ringFront > g) alpha[i] = 0;
      if (alpha[i] > 0.001) any = true;
    });
    mesh.visible = any;
    // Faded out after the alert: the next alert starts in its own colour.
    if (!any && f.stage === null) toneStage = null;
    if (!any) return;

    const front = f.egoDistance + drive3d.leadCar.carLengthMeters / 2;
    slots.forEach((s, i) => {
      const o = i * perSlot;
      alphaAttr.fill(alpha[i], o, o + perSlot);
      if (alpha[i] <= 0.001) return;
      local.forEach(([x, y], k) => {
        const p = poseAtLateral(front + s + y, f.egoLateral + x, f.anchor);
        positions.set([p.x, p.y, chevron.z], (o + k) * 3);
      });
    });
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.alpha.needsUpdate = true;
    const u = material.uniforms;
    (u.fillColor.value as Color).copy(current.fill);
    (u.ringColor.value as Color).copy(current.ring);
    u.fillOpacity.value = current.fillOpacity;
    u.opacityScale.value = f.stage === "danger" ? f.pulse : 1;
  };

  // Lead car sprite: the darker neutral copy while the card is shown.
  const spriteFor = (baseSrc: string, stage: DistanceStage | null) => {
    if (!enabled || stage === null) return baseSrc;
    return neutral.get(baseSrc) ?? baseSrc;
  };

  const dispose = () => {
    scene.remove(mesh);
    geometry.dispose();
    material.dispose();
  };

  return { updateScene, spriteFor, dispose };
}
