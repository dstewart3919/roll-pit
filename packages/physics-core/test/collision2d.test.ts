import assert from "node:assert/strict";
import { test } from "node:test";
import {
  oobbCorners,
  overlapOobb,
  overlapPolygons,
  polygonArea,
  rayAabb,
  rayCircle,
  rayPlane,
  rayPolygon,
  raySegment,
  regularPolygon,
  sweepOobb,
  sweepPolygons,
} from "../src/index.ts";
import { PRESET, type Settings } from "../src/sim2d/constants.ts";
import { launch, stepSim } from "../src/sim2d/engine.ts";
import { createSim } from "../src/sim2d/scenes.ts";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `expected ${b}, got ${a}`);

test("ray casts hit the right t and face the ray", () => {
  const h = rayCircle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 10, y: 0 }, 2)!;
  close(h.t, 8);
  close(h.n.x, -1);
  assert.equal(rayCircle({ x: 0, y: 5 }, { x: 1, y: 0 }, { x: 10, y: 0 }, 2), null);
  const b = rayAabb({ x: 0, y: 0 }, { x: 1, y: 0.5 }, { p: { x: 10, y: 5 }, hx: 1, hy: 1 })!;
  close(b.t, 9);
  close(b.n.x, -1);
  const s = raySegment({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 3 }, { x: 1, y: 3 })!;
  close(s.t, 3);
  close(s.n.y, -1);
  const p = rayPlane({ x: 0, y: 0 }, { x: 1, y: 0 }, { p: { x: 4, y: 0 }, n: { x: 1, y: 0 } })!;
  close(p.t, 4);
  close(p.n.x, -1);
  const sq = rayPolygon({ x: -5, y: 0 }, { x: 1, y: 0 }, regularPolygon({ x: 0, y: 0 }, Math.SQRT2, 4, Math.PI / 4))!;
  close(sq.t, 4);
});

test("polygon SAT matches the oriented-box test for boxes", () => {
  const a = { p: { x: 0, y: 0 }, hx: 2, hy: 1, rot: 0.3 };
  const b = { p: { x: 2.5, y: 0.5 }, hx: 1, hy: 2, rot: -0.4 };
  const box = overlapOobb(a, b);
  const poly = overlapPolygons(oobbCorners(a), oobbCorners(b));
  assert.equal(box.hit, poly.hit);
  close(box.pen, poly.pen, 1e-9);
  close(box.n.x, poly.n.x, 1e-9);
  close(box.n.y, poly.n.y, 1e-9);
  const vel = { x: 10, y: 0 };
  const a2 = { ...a, p: { x: -8, y: 0 } };
  const sb = sweepOobb(a2, b, vel);
  const sp = sweepPolygons(oobbCorners(a2), oobbCorners(b), vel);
  close(sb.t, sp.t, 1e-9);
});

test("oriented box contact point is a real corner, not the center", () => {
  const a = { p: { x: 0, y: 1.9 }, hx: 1, hy: 1, rot: Math.PI / 4 };
  const ground = { p: { x: 0, y: 0 }, hx: 10, hy: 0.5, rot: 0 };
  const hit = overlapOobb(a, ground);
  assert.ok(hit.hit);
  close(hit.point.x, 0, 1e-9);
  close(hit.point.y, 1.9 - Math.SQRT2, 1e-9);
});

test("polygon area and winding", () => {
  close(polygonArea([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]), 4);
  close(polygonArea([{ x: 0, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 0 }]), -4);
});

test("continuous solver spends the remainder of the step after a bounce", () => {
  const settings: Settings = { solver: "continuous", speed: PRESET.radius.speed, restitution: 1, substeps: 1, gravity: 0, playback: 1, shape: PRESET.radius.shape };
  const sim = createSim("radius");
  sim.mover.aim = 0;
  launch(sim, settings);
  // Run until the first contact, then check that position reflects post-bounce travel in the same step.
  for (let i = 0; i < 20 && !sim.first; i += 1) stepSim(sim, 1 / 60, settings);
  assert.ok(sim.first, "hit");
  const target = sim.circles[0]!;
  const gap = Math.abs(sim.mover.p.x - target.p.x) - (sim.mover.r + target.r);
  assert.ok(gap > 1, `mover moved away from the surface within the same step (gap ${gap.toFixed(2)})`);
  assert.ok(sim.mover.v.x < 0, "bounced back");
});
