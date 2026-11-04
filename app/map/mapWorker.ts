// Map worker: loads the map world and builds the 2D or 3D map off the page's
// main thread. The nine wall screens are same-site iframes sharing one main
// thread, so building there serialised nine data loads and builds; in
// workers they run in parallel. The result goes back as transferred typed
// arrays (mapTransfer.ts). The 3D map also brings its cars: the traffic flows
// (trafficFlows.ts) and the baked car models (carModels.ts).
//
// 3D with `rows`: two replies. "first" holds the chunk rows around the start
// (and the cars), so the page can draw its first frame; "rest" follows with
// every other row (buildMap3d BuildRows). Otherwise one reply ("all").
import { buildMap2d } from "./buildMap2d";
import { buildMap3d, type Map3dBuild } from "./buildMap3d";
import { carSetTransfer, loadCarSet } from "./carModels";
import { labelWorldOf, serializeBuild } from "./mapTransfer";
import { buildTrafficFlows, trafficTransfer } from "./trafficFlows";
import { loadMapWorld } from "./worldData";

export type MapWorkerRequest =
  | { view: "2d" | "3d"; wall: boolean; metersPerPx2d: number; rows?: { y0: number; y1: number } }
  // started with the page (mapScene warmMapWorker): fetch the world now,
  // the build request follows
  | { prefetch: true };

const post = (message: unknown, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = async (event: MessageEvent<MapWorkerRequest>) => {
  if ("prefetch" in event.data) {
    loadMapWorld().catch(() => {});
    return;
  }
  const { view, wall, metersPerPx2d, rows } = event.data;
  try {
    const t0 = performance.now();
    // car models load while the world loads and builds
    const carsPromise = view === "3d" ? loadCarSet() : null;
    carsPromise?.catch(() => {});
    const world = await loadMapWorld();
    const t1 = performance.now();
    const split = view === "3d" && rows ? rows : null;
    const built = view === "3d"
      ? buildMap3d(world, wall, split ? { ...split, inside: true } : undefined)
      : buildMap2d(world, wall, metersPerPx2d);
    const t2 = performance.now();
    const { payload, transfer } = serializeBuild(built);
    let vehicles = null;
    let vehiclesError: string | null = null;
    if (view === "3d") {
      try {
        // every road's deck / cut info is in the first part too
        const traffic = buildTrafficFlows(world, (built as Map3dBuild).roadInfo);
        const cars = await carsPromise!;
        vehicles = { traffic, cars };
        transfer.push(...trafficTransfer(traffic), ...carSetTransfer(cars));
      } catch (error) {
        vehiclesError = String(error);
      }
    }
    post({
      ok: true,
      part: split ? "first" : "all",
      payload,
      labelWorld: view === "2d" ? labelWorldOf(world) : null,
      vehicles,
      vehiclesError,
      worldMd5: world.source.md5,
      loadMs: Math.round(t1 - t0),
      buildMs: Math.round(t2 - t1),
      vehiclesMs: Math.round(performance.now() - t2),
    }, transfer);
    if (split) {
      const t3 = performance.now();
      const rest = serializeBuild(buildMap3d(world, wall, { ...split, inside: false }));
      post({ ok: true, part: "rest", payload: rest.payload, buildMs: Math.round(performance.now() - t3) }, rest.transfer);
    }
  } catch (error) {
    post({ ok: false, error: String(error) });
  }
};
