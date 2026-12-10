import { overlapAabb, sweepAabb } from "../collision2d/aabb.ts";
import { overlapCircleMesh, sweepCircleMesh } from "../collision2d/mesh.ts";
import { overlapOobb, sweepOobb } from "../collision2d/oobb.ts";
import { overlapCirclePlane, planeFromAngle, sweepCirclePlane } from "../collision2d/plane.ts";
import { overlapCircleCircle, sweepCircleCircle } from "../collision2d/radius.ts";
import { miss, prefer, type Hit } from "../collision2d/types.ts";
import { add, dot, fromAngle, len2, mul, sub, type V } from "../math/vec2.ts";
import { SKIN, STEP, WORLD_H, WORLD_W, type Settings } from "./constants.ts";
import { createSim, type ContactEvent, type Sim } from "./scenes.ts";

function copyHit(h: Hit, kind: ContactEvent["kind"], from: V, to: V): ContactEvent {
  return {
    kind,
    t: h.t,
    n: { ...h.n },
    point: { ...h.point },
    pen: h.pen,
    feature: h.feature,
    dots: h.dots.map((d) => ({ ...d })),
    from: { ...from },
    to: { ...to },
  };
}

function sweepAll(sim: Sim, vel: V): Hit {
  const m = sim.mover;
  let best = miss();
  if (sim.mode === "radius") {
    for (const c of sim.circles) best = prefer(best, sweepCircleCircle(m.p, m.r, c.p, c.r, vel));
  } else if (sim.mode === "aabb") {
    const a = { p: m.p, hx: m.hx, hy: m.hy };
    for (const b of sim.boxes) best = prefer(best, sweepAabb(a, { p: b.p, hx: b.hx, hy: b.hy }, vel));
  } else if (sim.mode === "oobb") {
    const a = { p: m.p, hx: m.hx, hy: m.hy, rot: m.rot };
    for (const b of sim.boxes) best = prefer(best, sweepOobb(a, b, vel));
  } else if (sim.mode === "plane") {
    best = sweepCirclePlane(m.p, m.r, vel, planeFromAngle(sim.planeP, sim.planeAng));
  } else {
    best = sweepCircleMesh(m.p, m.r, vel, sim.tris, sim.edges);
  }
  return best;
}

function overlapAll(sim: Sim): Hit {
  const m = sim.mover;
  let best = miss();
  if (sim.mode === "radius") {
    for (const c of sim.circles) best = prefer(best, overlapCircleCircle(m.p, m.r, c.p, c.r));
  } else if (sim.mode === "aabb") {
    const a = { p: m.p, hx: m.hx, hy: m.hy };
    for (const b of sim.boxes) best = prefer(best, overlapAabb(a, { p: b.p, hx: b.hx, hy: b.hy }));
  } else if (sim.mode === "oobb") {
    const a = { p: m.p, hx: m.hx, hy: m.hy, rot: m.rot };
    for (const b of sim.boxes) best = prefer(best, overlapOobb(a, b));
  } else if (sim.mode === "plane") {
    best = overlapCirclePlane(m.p, m.r, planeFromAngle(sim.planeP, sim.planeAng));
  } else {
    best = overlapCircleMesh(m.p, m.r, sim.tris, sim.edges);
  }
  return best;
}

/** Ignore a skin-depth contact we are already leaving so a rest doesn't bounce. */
function actionable(hit: Hit, vel: V): boolean {
  if (!hit.hit) return false;
  if (!hit.overlapped && hit.t > 1) return false;
  if (dot(hit.n, vel) >= 0 && hit.pen < 1.5) return false;
  return true;
}

function bounce(sim: Sim, n: V, restitution: number) {
  const vn = dot(sim.mover.v, n);
  if (vn >= 0) return;
  const scale = vn < -90 ? (1 + restitution) * vn : vn;
  sim.mover.v = sub(sim.mover.v, mul(n, scale));
}

function substep(sim: Sim, h: number, settings: Settings): boolean {
  sim.mover.v.y -= settings.gravity * h;
  const vel = sim.mover.v;
  const disp = mul(vel, h);
  const from = { ...sim.mover.p };
  const truth = sweepAll(sim, disp);

  let gap = false;
  let eventHit: Hit | null = null;
  let kind: ContactEvent["kind"] = "hit";

  if (settings.solver === "continuous") {
    // Advance to the time of impact, respond, then spend the rest of the step on the new
    // velocity. Without the remainder loop every bounce silently loses (1 − t) of a step.
    let rem = 1;
    for (let iter = 0; iter < 4 && rem > 1e-6; iter += 1) {
      const step = mul(sim.mover.v, h * rem);
      const hit = iter === 0 ? truth : sweepAll(sim, step);
      if (hit.hit && hit.overlapped && actionable(hit, sim.mover.v)) {
        sim.mover.p = add(sim.mover.p, mul(hit.n, hit.pen + SKIN));
        bounce(sim, hit.n, settings.restitution);
        eventHit = eventHit ?? hit;
        break;
      } else if (hit.hit && !hit.overlapped && hit.t >= 0 && hit.t <= 1 && actionable(hit, sim.mover.v)) {
        sim.mover.p = add(sim.mover.p, add(mul(step, hit.t), mul(hit.n, SKIN)));
        bounce(sim, hit.n, settings.restitution);
        eventHit = eventHit ?? hit;
        rem *= 1 - hit.t;
      } else {
        sim.mover.p = add(sim.mover.p, step);
        rem = 0;
      }
    }
  } else {
    sim.mover.p = add(from, disp);
    const ov = overlapAll(sim);
    if (ov.hit && actionable(ov, sim.mover.v)) {
      sim.mover.p = add(sim.mover.p, mul(ov.n, ov.pen + SKIN));
      bounce(sim, ov.n, settings.restitution);
      eventHit = ov;
    } else if (truth.hit && !truth.overlapped && truth.t > 0 && truth.t <= 1) {
      gap = true;
      kind = "tunnel";
      sim.tunneled = true;
      eventHit = truth;
    }
  }

  const to = { ...sim.mover.p };
  sim.dots = truth.dots.map((d) => ({ ...d }));
  sim.trail.push({ p: to, gap });
  if (sim.trail.length > 96) sim.trail.shift();
  if (eventHit) {
    sim.last = copyHit(eventHit, kind, from, to);
    if (!sim.first) sim.first = sim.last;
  }

  const p = sim.mover.p;
  const left = p.x < -40 || p.x > WORLD_W + 40 || p.y < -50 || p.y > WORLD_H + 50;
  const resting = sim.first !== null && len2(sim.mover.v) < 25 * 25;
  if (left || resting) sim.running = false;
  return !left && !resting;
}

/** One fixed frame. `dt` should be 1/60 — substeps split it, they do not change the frame. */
export function stepSim(sim: Sim, dt: number, settings: Settings) {
  const n = Math.max(1, Math.round(settings.substeps));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const keep = substep(sim, h, settings);
    if (!keep) break;
  }
  sim.time += dt;
  if (sim.time > 8) sim.running = false;
}

export function disarm(sim: Sim) {
  sim.running = false;
  sim.launched = false;
  sim.tunneled = false;
  sim.time = 0;
  sim.mover.v = { x: 0, y: 0 };
  sim.trail = [{ p: { ...sim.mover.p }, gap: false }];
  sim.dots = [];
  sim.last = null;
  sim.first = null;
}

export function launch(sim: Sim, settings: Settings) {
  sim.mover.v = fromAngle(sim.mover.aim, settings.speed);
  sim.running = true;
  sim.launched = true;
  sim.tunneled = false;
  sim.time = 0;
  sim.trail = [{ p: { ...sim.mover.p }, gap: false }];
  sim.dots = [];
  sim.last = null;
  sim.first = null;
}

export type Forecast = {
  tunneled: boolean;
  trail: { p: V; gap: boolean }[];
  first: ContactEvent | null;
};

export function forecast(sim: Sim, settings: Settings, solver: Settings["solver"]): Forecast {
  const clone = structuredClone(sim) as Sim;
  clone.mover.v = fromAngle(clone.mover.aim, settings.speed);
  clone.running = true;
  clone.launched = true;
  clone.tunneled = false;
  clone.time = 0;
  clone.trail = [{ p: { ...clone.mover.p }, gap: false }];
  clone.last = null;
  clone.first = null;
  const tuned = { ...settings, solver };
  for (let i = 0; i < 48 && clone.running; i++) {
    stepSim(clone, STEP, tuned);
    const event = clone.first as ContactEvent | null;
    if (!event) continue;
    if (solver === "continuous") break;
    if (event.kind === "hit") break;
  }
  return { tunneled: clone.tunneled, trail: clone.trail, first: clone.first };
}

export function phaseOf(sim: Sim): "idle" | "running" | "paused" {
  if (!sim.launched) return "idle";
  return sim.running ? "running" : "paused";
}

export { createSim };
