// B (Beginner Care) 3D screen: the shared danger breathing. Values come from
// `distanceStages.beginnerCare` in config/drive-3d.json. The lead-car cue
// (road chevrons, neutral lead car) is in leadCarCue.ts.
import drive3d from "../config/drive-3d.json";

const care = drive3d.distanceStages.beginnerCare;

// One breathing phase for every danger effect (ribbon, screen frame, card
// glow, road chevron). `u` = seconds since the card turned danger.
// level: .5 -> 1 over `riseSeconds`; pulse: 1 at the end of the rise, then
// 1 - 2A .. 1 at `pulseHz` (A = pulseAmplitude).
export function dangerBreath(u: number, reducedMotion: boolean) {
  const rise = Math.min(1, u / care.riseSeconds);
  const level = 0.5 + 0.5 * rise;
  if (reducedMotion) return { rise, level: 1, pulse: 1 };
  const a = care.pulseAmplitude;
  const pulse = 1 - a + a * Math.cos(2 * Math.PI * care.pulseHz * Math.max(0, u - care.riseSeconds));
  return { rise, level, pulse };
}

// Card glow opacity for a pulse value: 0 at the low point, 1 at the peak.
export const cardGlowFor = (pulse: number) =>
  Math.max(0, Math.min(1, (pulse - (1 - 2 * care.pulseAmplitude)) / (2 * care.pulseAmplitude)));
