// Ambient traffic simulation of the 3D map (v2), on the routes of
// trafficFlows.ts. Pure (no three.js): vehicles3d.ts steps and draws it, the
// check tools run it in node.
//
// - Every car has a route, a station and a speed. Its desired speed is the
//   route's base speed at its station x its own factor (config carFactor) x a
//   slow wave (waveAmp, wavePeriodSeconds), so cars of neighbouring lanes pass
//   and fall behind each other.
// - Car-following (IDM) per lane; a hard minimum bumper gap (hardGapMeters)
//   is enforced after every step, so two cars of one lane never overlap.
//   Routes of one group are one lane up to where they part (`shared`).
// - Cars enter at the start of their route (far away, out of view) on a
//   seeded schedule and leave at its end.
// - The ego car and the lead car of the following-distance script are not
//   simulated (they follow the scenario) but are obstacles in the lanes they
//   occupy: cars behind follow them, cars just ahead are pushed on; while
//   both are in one lane they are one span, so nothing gets in between.
//   A lane the ego is about to enter is cleared softly ahead of time.
// - Fixed time step (stepSeconds) from traffic time 0: the same seed and the
//   same ego / lead positions over time give the same traffic.
import drive3d from "../../config/drive-3d.json";
import mapV2 from "../../config/map-v2.json";
import { VEHICLE_TYPES, type RouteData, type TrafficPayload, type VehicleType } from "./trafficFlows";
import { mulberry } from "./mapGeometry";

const TR = mapV2.traffic3d;
const leadOtherLanesBeforeY = drive3d.course.exitGoreMeters;
// a body (2.0 m wide) is in a lane while it overlaps it by more than 0.25 m
const LANE_HALF = 1.0 + mapV2.laneWidthMeters / 2 - 0.25;
const DIM = mapV2.vehicles3d.footprint;
const IDM = TR.idm;
const HARD = TR.hardGapMeters;

export type SimCar = {
  id: number;
  r: number;          // route index
  p: number;          // station of the car centre
  pp: number;         // station one step earlier (drawing interpolates)
  v: number;          // m/s
  len: number;
  type: number;       // VEHICLE_TYPES index
  f: number;          // speed factor
  om: number;         // wave angular speed
  ph: number;         // wave phase
  dead: boolean;
};

// Ego / lead seen by the traffic (map world frame).
export type SimBody = { x: number; y: number; v: number; len: number };

export type SimInput = {
  ego: SimBody | null;
  lead: SimBody | null;
  // lateral position of a lane the ego is about to move into (cars there make
  // room ahead of time), or null
  egoSoftX: number | null;
};

// A member of a merge plan: where it will be `t` seconds from now.
export type MergeTrack = (t: number) => { x: number; y: number; len: number } | null;
export type MergePlan = { tracks: MergeTrack[]; between: ((t: number) => { x: number; y0: number; y1: number } | null) | null };

// `ahead`: the ego alone in a lane: cars ahead of its front (station) up to
// aheadSoftMeters drive at least its speed + aheadBoostMs, so they keep away
// from the ego (it is faster than some lanes) instead of being pushed.
type Obstacle = { r: number; p: number; len: number; v: number; hard: boolean; soft: boolean; ahead?: number };

// `checks`: gap / overlap statistics every step (verification; costs time).
export function createTrafficSim(payload: TrafficPayload, seed = TR.seed, checks = false) {
  const routes = payload.routes;
  const nR = routes.length;
  // shared[a][b]: station up to which routes a and b are one lane (0: never)
  const shared = routes.map(() => new Float64Array(nR));
  for (const [a, b, st] of payload.shared) { shared[a][b] = st; shared[b][a] = st; }
  const groups = new Map<number, number[]>();
  routes.forEach((r, i) => {
    if (!groups.has(r.group)) groups.set(r.group, []);
    groups.get(r.group)!.push(i);
  });

  // ---- geometry helpers -------------------------------------------------
  const segAt = (r: RouteData, st: number) => {
    let lo = 0, hi = r.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.cum[m] <= st) lo = m; else hi = m; }
    return lo;
  };
  const vdesAt = (r: RouteData, st: number) => r.vdes[segAt(r, Math.max(0, Math.min(r.length, st)))];
  const poseAt = (ri: number, st: number) => {
    const r = routes[ri];
    const i = segAt(r, st);
    const c0 = r.cum[i], c1 = r.cum[i + 1];
    const u = Math.min(1, Math.max(0, (st - c0) / ((c1 - c0) || 1)));
    const P = r.pts;
    return {
      i, u,
      x: P[i * 3] + (P[i * 3 + 3] - P[i * 3]) * u,
      y: P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * u,
      z: P[i * 3 + 2] + (P[i * 3 + 5] - P[i * 3 + 2]) * u,
      tx: r.tan[i * 2] * (1 - u) + r.tan[i * 2 + 2] * u,
      ty: r.tan[i * 2 + 1] * (1 - u) + r.tan[i * 2 + 3] * u,
    };
  };
  // station of a route at course position y (routes run monotonically in y)
  const stationAtY = (ri: number, y: number) => {
    const r = routes[ri];
    const P = r.pts;
    const n = r.cum.length;
    const up = P[(n - 1) * 3 + 1] > P[1];
    if (up ? y <= P[1] : y >= P[1]) return { st: 0, x: P[0], inside: false };
    if (up ? y >= P[(n - 1) * 3 + 1] : y <= P[(n - 1) * 3 + 1]) return { st: r.length, x: P[(n - 1) * 3], inside: false };
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if ((P[m * 3 + 1] <= y) === up) lo = m; else hi = m;
    }
    const y0 = P[lo * 3 + 1], y1 = P[hi * 3 + 1];
    const u = Math.min(1, Math.max(0, (y - y0) / ((y1 - y0) || 1)));
    return { st: r.cum[lo] + (r.cum[hi] - r.cum[lo]) * u, x: P[lo * 3] + (P[hi * 3] - P[lo * 3]) * u, inside: true };
  };
  // one lane at station st (of route a), for routes a and b
  const sameLane = (a: number, b: number, st: number) => a === b || shared[a][b] > st;

  // ---- population -------------------------------------------------------
  const rnd = mulberry(seed);
  const cars: SimCar[] = [];
  let nextId = 0;
  const pickType = (right: boolean): number => {
    const q = rnd();
    const t: VehicleType = right
      ? (q < 0.5 ? "sedan" : q < 0.72 ? "suv" : q < 0.9 ? "truck" : "bus")
      : (q < 0.62 ? "sedan" : q < 0.9 ? "suv" : q < 0.97 ? "truck" : "bus");
    return VEHICLE_TYPES.indexOf(t);
  };
  const [p0, p1] = TR.wavePeriodSeconds;
  const makeCar = (r: number, p: number, T: number): SimCar => {
    const type = pickType(routes[r].right);
    const f = 1 + (rnd() * 2 - 1) * TR.carFactor;
    const om = 2 * Math.PI / (p0 + rnd() * (p1 - p0));
    const ph = rnd() * 2 * Math.PI;
    const car: SimCar = { id: nextId++, r, p, pp: p, v: 0, len: DIM[VEHICLE_TYPES[type]][1], type, f, om, ph, dead: false };
    car.v = desired(car, T);
    return car;
  };
  const desired = (c: SimCar, T: number) =>
    vdesAt(routes[c.r], c.p) * c.f * (1 + TR.waveAmp * Math.sin(c.om * T + c.ph));
  // route for a car at station st of group g (shares among the routes that
  // are still one lane there)
  const pickRoute = (g: number[], st: number, base: number) => {
    const cand = g.filter((ri) => sameLane(base, ri, st));
    let total = 0;
    for (const ri of cand) total += routes[ri].share;
    let q = rnd() * total;
    for (const ri of cand) { q -= routes[ri].share; if (q <= 0) return ri; }
    return cand[cand.length - 1];
  };
  // initial cars along every route (each route from where it stops sharing
  // its lane with an earlier route of its group)
  for (const g of groups.values()) {
    g.forEach((ri, k) => {
      const r = routes[ri];
      let from = 0;
      for (let j = 0; j < k; j++) from = Math.max(from, shared[ri][g[j]]);
      const [gMin, gMax] = r.gaps;
      for (let st = from + rnd() * gMax; st < r.length;) {
        const route = pickRoute(g.slice(k), st, ri);
        const c = makeCar(route, st, 0);
        cars.push(c);
        st += c.len + gMin + rnd() * (gMax - gMin);
      }
    });
  }
  // entry schedule per group (start of the route, out of view)
  const entry = [...groups.entries()].map(([, g]) => ({ g, next: 0, rnd: mulberry(seed + 7919 * (g[0] + 1)) }));

  // ---- step -------------------------------------------------------------
  let T = 0;
  const dt = TR.stepSeconds;
  const sqrtAB = Math.sqrt(IDM.accelMs2 * IDM.decelMs2);
  const stats = {
    steps: 0, minGap: Infinity, gapViolations: 0, bodyOverlaps: 0, pushes: 0, clamps: 0, bigMoves: 0,
    removed: 0, removedNear: 0, spawned: 0,
  };
  let input: SimInput = { ego: null, lead: null, egoSoftX: null };
  // verification: the last moves larger than 0.3 m in one step and removals
  const events: Array<{ T: number; kind: string; route: string; y: number; d: number }> = [];
  const note = (kind: string, c: SimCar, d: number) => {
    if (events.length < 400) events.push({ T: +T.toFixed(2), kind, route: routes[c.r].id, y: +poseAt(c.r, c.p).y.toFixed(1), d: +d.toFixed(2) });
  };

  // ego / lead obstacles in a group (lanes they overlap), one span per route.
  // The margins in front of / behind the bodies grow over marginSeconds from
  // when a body enters a lane, so the cars there make room smoothly.
  const since = new Map<string, number>();
  const ramp = (key: string, on: boolean) => {
    if (!on) { since.delete(key); return 0; }
    if (!since.has(key)) since.set(key, T);
    return Math.min(1, (T - since.get(key)!) / TR.ego.marginSeconds);
  };
  const obstaclesFor = (g: number[]): Obstacle[] => {
    const out: Obstacle[] = [];
    const E = TR.ego;
    const gk = String(routes[g[0]].group);
    const half = LANE_HALF;
    const inLane = (b: SimBody, ri: number) => {
      const s = stationAtY(ri, b.y);
      return s.inside && Math.abs(b.x - s.x) < half ? s.st : null;
    };
    // the ego is taken on the last route of its group it can be on (the exit
    // route X0 in the A-N lane 4 group): it is one lane with the others until they part
    const egoRoute = g[g.length > 1 ? 1 : 0];
    const e = input.ego;
    // The lead car follows the straight scenario lane (lane 3); it only meets
    // lane 4 while pulling out from the home shoulder. Past the exit gore the
    // map's A-N bends left under its straight path, so it is only an obstacle
    // in its own lane there.
    const l = input.lead && (routes[g[0]].id === "AN2" || input.lead.y < leadOtherLanesBeforeY) ? input.lead : null;
    const eSt = e ? inLane(e, egoRoute) : null;
    // the lead car on the ego's route (same lane as the ego there), else on
    // the group's first route
    let lSt = l ? inLane(l, egoRoute) : null;
    let lRoute = egoRoute;
    if (l && lSt === null) { lSt = inLane(l, g[0]); lRoute = g[0]; }
    const oneLane = eSt !== null && lSt !== null && lRoute === egoRoute && lSt > eSt;
    const ke = ramp(gk + "e", eSt !== null), kl = ramp(gk + "l", lSt !== null);
    if (oneLane) {
      const rear = eSt - e!.len / 2 - E.rearMeters * ke;
      const front = lSt! + l!.len / 2 + E.leadFrontMeters * kl;
      out.push({ r: egoRoute, p: (rear + front) / 2, len: front - rear, v: Math.min(e!.v, l!.v), hard: true, soft: false });
    } else {
      if (eSt !== null) {
        const rear = eSt - e!.len / 2 - E.rearMeters * ke, front = eSt + e!.len / 2 + E.frontMeters * ke;
        out.push({ r: egoRoute, p: (rear + front) / 2, len: front - rear, v: e!.v, hard: true, soft: false, ahead: eSt + e!.len / 2 });
      }
      if (lSt !== null) {
        const rear = lSt - l!.len / 2 - E.rearMeters * kl, front = lSt + l!.len / 2 + E.leadFrontMeters * kl;
        out.push({ r: lRoute, p: (rear + front) / 2, len: front - rear, v: l!.v, hard: true, soft: false });
      }
    }
    if (e && eSt === null && input.egoSoftX !== null) {
      const s = stationAtY(egoRoute, e.y);
      if (s.inside && Math.abs(input.egoSoftX - s.x) < mapV2.laneWidthMeters / 2) {
        out.push({ r: egoRoute, p: s.st + (E.softZone[0] + E.softZone[1]) / 2, len: E.softZone[1] - E.softZone[0], v: e.v, hard: false, soft: true });
      }
    }
    return out;
  };

  type Item = { car: SimCar | null; ob: Obstacle | null; r: number; p: number; len: number; v: number };
  const lists = new Map<number[], Item[]>();

  const stepGroup = (g: number[], members: SimCar[]) => {
    const obs = obstaclesFor(g);
    const items: Item[] = [];
    for (const c of members) items.push({ car: c, ob: null, r: c.r, p: c.p, len: c.len, v: c.v });
    for (const o of obs) if (o.hard) items.push({ car: null, ob: o, r: o.r, p: o.p, len: o.len, v: o.v });
    items.sort((a, b) => b.p - a.p);   // front first
    lists.set(g, items);
    // leader of item i: nearest item ahead in the same lane
    const leaderOf = (i: number) => {
      const it = items[i];
      for (let j = i - 1; j >= 0; j--) {
        const o = items[j];
        if (o.p - it.p > 250) return null;
        if (sameLane(it.r, o.r, o.p - o.len / 2) && sameLane(it.r, o.r, it.p)) return o;
      }
      return null;
    };
    const softs = obs.filter((o) => o.soft);
    const aheads = obs.filter((o) => o.ahead !== undefined);
    // IDM
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const c = it.car;
      if (!c) continue;
      let v0 = Math.max(0.5, desired(c, T));
      let lead: { gap: number; v: number } | null = null;
      const L = leaderOf(i);
      if (L) lead = { gap: (L.p - L.len / 2) - (c.p + c.len / 2), v: L.v };
      for (const o of aheads) {
        const d = c.p - c.len / 2 - o.ahead!;
        if (d > 0 && d < TR.ego.aheadSoftMeters && sameLane(c.r, o.r, c.p)) v0 = Math.max(v0, o.v + TR.ego.aheadBoostMs);
      }
      for (const o of softs) {
        if (!sameLane(c.r, o.r, c.p)) continue;
        const d = c.p - (o.p - o.len / 2);
        if (d < -60 || d > o.len + 10) continue;
        const centre = o.p - o.len / 2 - TR.ego.softZone[0];   // ego station
        if (c.p >= centre) v0 = Math.max(v0, o.v + TR.ego.softDeltaMs);
        else {
          v0 = Math.min(v0, Math.max(0.5, o.v - TR.ego.softDeltaMs));
          const gap = (o.p - o.len / 2) - (c.p + c.len / 2);
          if (gap > 0 && (!lead || gap < lead.gap)) lead = { gap, v: o.v };
        }
      }
      let acc = IDM.accelMs2 * (1 - Math.pow(c.v / v0, 4));
      if (lead) {
        const s = Math.max(0.1, lead.gap);
        const sStar = IDM.minGapMeters + Math.max(0, c.v * IDM.headwaySeconds + c.v * (c.v - lead.v) / (2 * sqrtAB));
        acc -= IDM.accelMs2 * (sStar / s) * (sStar / s);
      }
      acc = Math.max(-IDM.maxBrakeMs2, Math.min(IDM.accelMs2, acc));
      const v1 = Math.max(0, c.v + acc * dt);
      c.pp = c.p;
      c.p += (c.v + v1) / 2 * dt;
      c.v = v1;
      it.p = c.p;
      it.v = c.v;
    }
    items.sort((a, b) => b.p - a.p);
    // hard gaps: followers stay behind (front to back) ...
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const c = it.car;
      if (!c) continue;
      const L = leaderOf(i);
      if (!L) continue;
      const maxP = L.p - L.len / 2 - HARD - c.len / 2;
      if (c.p > maxP) {
        if (c.p - maxP > 0.3) { stats.bigMoves++; note("clamp", c, c.p - maxP); }
        c.p = maxP;   // never into the leader
        c.v = Math.min(c.v, L.v);
        it.p = c.p;
        it.v = c.v;
        stats.clamps++;
      }
    }
    // ... and cars just ahead of an obstacle are pushed on (back to front)
    for (let i = items.length - 1; i >= 0; i--) {
      if (!items[i].ob) continue;
      let pusher = items[i];
      for (let j = i - 1; j >= 0; j--) {
        const it = items[j];
        if (!sameLane(it.r, pusher.r, pusher.p) && !sameLane(pusher.r, it.r, it.p - it.len / 2)) continue;
        const minP = pusher.p + pusher.len / 2 + HARD + it.len / 2;
        if (it.p >= minP) break;
        if (!it.car) break;
        if (minP - it.p > 0.3) { stats.bigMoves++; note("push", it.car, minP - it.p); }
        it.car.p = minP;
        it.car.v = Math.max(it.car.v, pusher.v);
        it.p = minP;
        it.v = it.car.v;
        stats.pushes++;
        pusher = it;
      }
    }
  };

  const enter = (byGroup: Map<number, SimCar[]>) => {
    for (const e of entry) {
      if (T < e.next) continue;
      const g = e.g;
      const r0 = routes[g[0]];
      // room at the start of the lane? (longest car + the smallest gap)
      let first = Infinity;
      for (const c of byGroup.get(r0.group) ?? []) if (c.p - c.len / 2 < first) first = c.p - c.len / 2;
      if (first < r0.gaps[0] + 11.4) { e.next = T + 0.5; continue; }
      const route = (() => {
        let total = 0;
        for (const ri of g) total += routes[ri].share;
        let q = e.rnd() * total;
        for (const ri of g) { q -= routes[ri].share; if (q <= 0) return ri; }
        return g[g.length - 1];
      })();
      const c = makeCar(route, 0, T);
      c.p = c.pp = c.len / 2;
      cars.push(c);
      stats.spawned++;
      const gap = r0.gaps[0] + e.rnd() * (r0.gaps[1] - r0.gaps[0]);
      e.next = T + (gap + c.len) / Math.max(1, c.v);
    }
  };

  const groupList = [...groups.values()];
  const byGroup = new Map<number, SimCar[]>();
  const step = () => {
    T += dt;
    for (const g of groupList) byGroup.set(routes[g[0]].group, []);
    for (const c of cars) if (!c.dead) byGroup.get(routes[c.r].group)!.push(c);
    for (const g of groupList) stepGroup(g, byGroup.get(routes[g[0]].group)!);
    for (const c of cars) if (!c.dead && c.p > routes[c.r].length) c.dead = true;
    enter(byGroup);
    // compact now and then
    if (stats.steps % 200 === 0) {
      for (let i = cars.length - 1; i >= 0; i--) if (cars[i].dead) cars.splice(i, 1);
    }
    stats.steps++;
    if (checks) check();
  };

  // ---- checks (stats only) ---------------------------------------------
  const check = () => {
    for (const items of lists.values()) {
      for (let i = 0; i < items.length; i++) {
        const a = items[i];
        if (!a.car) continue;
        for (let j = i - 1; j >= 0; j--) {
          const b = items[j];
          if (b.p - a.p > 60) break;
          if (!b.car) continue;
          if (!(sameLane(a.r, b.r, b.p - b.len / 2) && sameLane(a.r, b.r, a.p))) continue;
          const gap = (b.car.p - b.car.len / 2) - (a.car.p + a.car.len / 2);
          if (gap < stats.minGap) stats.minGap = gap;
          if (gap < HARD - 1e-3) stats.gapViolations++;
          break;
        }
      }
    }
    // ego / lead bodies vs cars (real overlap of the drawn bodies)
    for (const b of [input.ego, input.lead]) {
      if (!b) continue;
      for (const c of cars) {
        if (c.dead || Math.abs(c.p) > 1e9) continue;
        const q = poseAt(c.r, c.p);
        if (Math.abs(q.y - b.y) > 20) continue;
        const w = (DIM[VEHICLE_TYPES[c.type]][0] + 2.0) / 2;
        if (Math.abs(q.x - b.x) < w - 0.1 && Math.abs(q.y - b.y) < (c.len + b.len) / 2) {
          if (stats.bodyOverlaps++ < 5) note(b === input.ego ? "overlapEgo" : "overlapLead", c, q.y - b.y);
        }
      }
    }
  };

  // ---- public -----------------------------------------------------------
  // Advance to traffic time `t` (fixed steps; never backwards).
  const advance = (t: number, next: SimInput) => {
    input = next;
    let n = 0;
    while (T + dt <= t + 1e-9 && n < 2400) { step(); n++; }
    if (n === 2400) T = t;   // a long gap (hidden tab): skip ahead
  };
  // Interpolate the last completed step using the remaining accumulator.
  // T <= t: adding 1 here clamps every frame to the current position.
  const alpha = (t: number) => Math.min(1, Math.max(0, (t - T) / dt));

  // Before a car pulls out from a shoulder: cars that would meet any of the
  // tracks (or end up between the ego and the lead, `between`) within the
  // horizon, assuming they keep their speed, are taken out. `nearY`, `isNear`
  // only count how many of them were on screen (stats).
  const conflicts = (plan: MergePlan, isNear: (x: number, y: number) => boolean, remove: boolean) => {
    const { tracks, between } = plan;
    const H = TR.merge.horizonSeconds;
    const now0 = tracks.map((tr) => tr(0)).filter(Boolean) as Array<{ x: number; y: number; len: number }>;
    const out = { near: 0, far: 0 };
    if (!now0.length) return out;
    const yMid = now0[0].y;
    for (const c of cars) {
      if (c.dead) continue;
      const q0 = poseAt(c.r, c.p);
      if (Math.abs(q0.y - yMid) > TR.merge.scanMeters || Math.abs(q0.x - now0[0].x) > 14) continue;
      let hit = false;
      for (let t = 0; t <= H && !hit; t += 0.1) {
        const st = c.p + c.v * t;
        if (st > routes[c.r].length) break;
        const q = poseAt(c.r, st);
        const ms: Array<{ x: number; y: number; len: number }> = [];
        let ego0: { x: number; y: number; len: number } | null = null;
        for (const tr of tracks) {
          const m = tr(t);
          if (tr === tracks[0]) ego0 = m;
          if (!m) continue;
          // same lane as the car (the sim's obstacle rule) and close
          if (Math.abs(q.x - m.x) >= LANE_HALF) continue;
          ms.push(m);
          const dy = q.y - m.y;
          const reach = (c.len + m.len) / 2 + HARD + TR.merge.clearMeters;
          // the ego (track 0) also keeps its front gap to a car ahead in its lane
          if (Math.abs(dy) < reach || (m === ego0 && dy > 0 && dy < (c.len + m.len) / 2 + TR.ego.frontMeters)) { hit = true; break; }
        }
        // between two tracks in the car's lane (one span in the sim)
        if (!hit && ms.length >= 2) {
          const y0 = Math.min(ms[0].y, ms[1].y), y1 = Math.max(ms[0].y, ms[1].y);
          if (q.y + c.len / 2 > y0 && q.y - c.len / 2 < y1) hit = true;
        }
        if (!hit && between) {
          const b = between(t);
          if (b && Math.abs(q.x - b.x) < mapV2.laneWidthMeters / 2 && q.y + c.len / 2 > b.y0 && q.y - c.len / 2 < b.y1) hit = true;
        }
      }
      if (!hit) continue;
      const near = isNear(q0.x, q0.y);
      if (near) out.near++; else out.far++;
      if (remove) {
        c.dead = true;
        stats.removed++;
        if (near) stats.removedNear++;
        note(near ? "removeNear" : "remove", c, 0);
      }
    }
    return out;
  };

  // Before cars pull out from a shoulder (`plan(d0, d1)`: their tracks with
  // the pull-out of track 0 / track 1 started d0 / d1 s later): the delays
  // (from `delays`) with the fewest on-screen conflicts are chosen, then the
  // cars that would still meet a track (or end up between the two in their
  // lane), assuming they keep their speed, are taken out. Returns the delays.
  const clearForMerge = (
    plan: (d0: number, d1: number) => MergePlan,
    isNear: (x: number, y: number) => boolean,
    delays: number[] = [0],
  ): [number, number] => {
    let best: [number, number] = [0, 0];
    let bestScore = Infinity;
    if (delays.length > 1) {
      for (const d0 of delays) {
        for (const d1 of delays) {
          const c = conflicts(plan(d0, d1), isNear, false);
          const score = c.near * 1000 + c.far + (d0 + d1) * 0.01;
          if (score < bestScore) { bestScore = score; best = [d0, d1]; }
        }
      }
    }
    conflicts(plan(best[0], best[1]), isNear, true);
    return best;
  };

  // Speed table (nominal km/h) of the cars near y0..y1, per route.
  const speedTable = (y0: number, y1: number) => {
    const out: Record<string, { n: number; min: number; max: number; mean: number; desMin: number; desMax: number }> = {};
    const k = 3.6 / TR.sceneKmhPerNominal;
    for (const c of cars) {
      if (c.dead) continue;
      const q = poseAt(c.r, c.p);
      if (q.y < y0 || q.y > y1) continue;
      const id = routes[c.r].id;
      const o = out[id] ?? (out[id] = { n: 0, min: Infinity, max: -Infinity, mean: 0, desMin: Infinity, desMax: -Infinity });
      const v = c.v * k, d = desired(c, T) * k;
      o.n++; o.mean += v; o.min = Math.min(o.min, v); o.max = Math.max(o.max, v);
      o.desMin = Math.min(o.desMin, d); o.desMax = Math.max(o.desMax, d);
    }
    for (const o of Object.values(out)) o.mean /= o.n;
    return out;
  };

  return {
    routes,
    cars,
    advance,
    alpha,
    poseAt,
    stationAtY,
    clearForMerge,
    speedTable,
    time: () => T,
    // lateral of a route's lane at course position y (null outside it)
    laneX: (id: string, y: number) => {
      const ri = routes.findIndex((r) => r.id === id);
      if (ri < 0) return null;
      const st = stationAtY(ri, y);
      return st.inside ? st.x : null;
    },
    events: () => events.slice(),
    stats: () => ({ ...stats, cars: cars.filter((c) => !c.dead).length, minGap: +stats.minGap.toFixed(3) }),
  };
}

export type TrafficSim = ReturnType<typeof createTrafficSim>;
