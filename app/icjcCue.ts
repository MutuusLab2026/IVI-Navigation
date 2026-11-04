// IC/JC road cue of the B (Beginner Care) 3D screen on the v1 road
// (`?map=v1` diagnostics; the v2 map draws the target lane in
// app/map/routeOverlay3d.ts): the target lane (the exit lane,
// `laneChange.toLane`) lit on the road surface while the IC/JC guidance is
// approaching or entering; fades out once it is complete. No chevrons (road
// chevrons are only for the following-distance warning, 2026-11-03; the
// white-chevron code was removed 2026-11-04). Visual only: stage and timing
// come from the shared IC/JC guidance. Drive3DLayer calls `updateScene` before
// rendering, like the lead-car cue.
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
import { egoLateralMeters, poseAtLateral, type LatLng } from "./drive3dModel";
import type { IcJcStage } from "./IcJcGuidance";

const BLUE = "#3D7BF0";
// Target lane: ego + 3 .. ego + 140 m, 2.5 m rows.
const LANE_FROM = 3;
const LANE_TO = 140;
const LANE_STEP = 2.5;
const LANE_HALF = drive3d.lanes.widthMeters / 2;
const EDGE_HALF = 0.09;
const FADE_SECONDS = 0.25;

// Alpha along the lane (t = 0 near .. 1 far).
function laneFillAlpha(t: number) {
  if (t < 0.06) return 0.3 * t / 0.06;
  if (t < 0.75) return 0.3 + (0.1 - 0.3) * (t - 0.06) / 0.69;
  return 0.1 * (1 - (t - 0.75) / 0.25);
}
function laneEdgeAlpha(t: number) {
  if (t < 0.15) return 0.2 + 0.8 * t / 0.15;
  if (t < 0.8) return 1 + (0.55 - 1) * (t - 0.15) / 0.65;
  return 0.55 * (1 - (t - 0.8) / 0.2);
}

const srgb = (hex: string) => new Color(hex).convertLinearToSRGB();

export type IcJcCueFrame = {
  dt: number;
  egoDistance: number;
  anchor: LatLng;
};

export function createIcJcCue(scene: Scene) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const toLane = drive3d.laneChange.toLane;

  // --- target lane: fill + two edge lines, one mesh (3 strips) ---
  const rows = Math.round((LANE_TO - LANE_FROM) / LANE_STEP) + 1;
  // strip: [lateral offset of the centre, half width, z, alpha(t)]
  const strips: Array<[number, number, number, (t: number) => number]> = [
    [0, LANE_HALF, 0.11, laneFillAlpha],
    [-LANE_HALF, EDGE_HALF, 0.115, laneEdgeAlpha],
    [LANE_HALF, EDGE_HALF, 0.115, laneEdgeAlpha],
  ];
  const lanePos = new Float32Array(strips.length * rows * 2 * 3);
  const laneAlpha = new Float32Array(strips.length * rows * 2);
  const laneIndex: number[] = [];
  strips.forEach(([, , , alphaAt], s) => {
    const base = s * rows * 2;
    for (let i = 0; i < rows; i++) {
      laneAlpha[base + i * 2] = laneAlpha[base + i * 2 + 1] = alphaAt(i / (rows - 1));
      if (i < rows - 1) {
        const a = base + i * 2;
        laneIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  });
  const laneGeometry = new BufferGeometry();
  laneGeometry.setAttribute("position", new BufferAttribute(lanePos, 3));
  laneGeometry.setAttribute("alpha", new BufferAttribute(laneAlpha, 1));
  laneGeometry.setIndex(laneIndex);
  const laneMaterial = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { color: { value: srgb(BLUE) }, opacityScale: { value: 0 } },
    vertexShader:
      "attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader:
      "uniform vec3 color; uniform float opacityScale; varying float vA; void main(){ gl_FragColor = vec4(color, vA * opacityScale); }",
  });
  const laneMesh = new Mesh(laneGeometry, laneMaterial);
  laneMesh.renderOrder = 2;
  laneMesh.frustumCulled = false;
  laneMesh.visible = false;
  scene.add(laneMesh);

  let opacity = 0;

  // `stage`: the IC/JC stage on the B screen, null when not shown.
  const updateScene = (stage: IcJcStage | null, f: IcJcCueFrame) => {
    const target = stage === "approach" || stage === "entry" ? 1 : 0;
    opacity = reducedMotion
      ? target
      : Math.max(0, Math.min(1, opacity + (target ? 1 : -1) * f.dt / FADE_SECONDS));
    const shown = opacity > 0.001;
    laneMesh.visible = shown;
    if (!shown) return;

    // Target lane (follows the exit after the split).
    strips.forEach(([offset, half, z], s) => {
      const base = s * rows * 2;
      for (let i = 0; i < rows; i++) {
        const d = f.egoDistance + LANE_FROM + i * LANE_STEP;
        const centre = egoLateralMeters(d, toLane, true) + offset;
        const l = poseAtLateral(d, centre - half, f.anchor);
        const r = poseAtLateral(d, centre + half, f.anchor);
        lanePos.set([l.x, l.y, z, r.x, r.y, z], (base + i * 2) * 3);
      }
    });
    laneGeometry.attributes.position.needsUpdate = true;
    laneMaterial.uniforms.opacityScale.value = opacity;
  };

  const dispose = () => {
    scene.remove(laneMesh);
    laneGeometry.dispose();
    laneMaterial.dispose();
  };

  return { updateScene, dispose };
}
