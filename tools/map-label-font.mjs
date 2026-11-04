// Map label font subset (map renderer v2, 2D labels): lists every character
// the map labels can draw (labels, pills, area / road names in
// assets/map/m-world.pack.json, plus printable ASCII and a few symbols) into
// assets/fonts/noto-sans-kr-map/chars.txt, and prints the fontTools command
// that makes the woff2 subset from Noto Sans KR (variable, OFL 1.1).
//
//   node tools/map-label-font.mjs
//   pyftsubset NotoSansKR-VF.ttf --text-file=assets/fonts/noto-sans-kr-map/chars.txt \
//     --flavor=woff2 --layout-features=* --output-file=assets/fonts/noto-sans-kr-map/NotoSansKR-map.woff2
//
// (fontTools + brotli: `pip install fonttools brotli`; dev only, not part of
// the app build.) Rerun both after the map labels change: a character missing
// from the subset falls back to the system font for that character.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const world = JSON.parse(readFileSync(join(root, "assets/map/m-world.pack.json"), "utf8"));
const chars = new Set();
for (let c = 0x20; c < 0x7f; c++) chars.add(String.fromCharCode(c));
for (const c of "·→←↑↓") chars.add(c);
const walk = (v) => {
  if (typeof v === "string") for (const c of v) chars.add(c);
  else if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === "object") Object.values(v).forEach(walk);
};
for (const key of ["labels", "pills", "areas", "roads", "carriageways"]) walk(world[key]);
const text = [...chars].sort().join("");
const out = join(root, "assets/fonts/noto-sans-kr-map/chars.txt");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text + "\n", "utf8");
console.log(`${chars.size} characters -> ${out}`);
console.log("pyftsubset NotoSansKR-VF.ttf --text-file=assets/fonts/noto-sans-kr-map/chars.txt --flavor=woff2 --layout-features=* --output-file=assets/fonts/noto-sans-kr-map/NotoSansKR-map.woff2");
