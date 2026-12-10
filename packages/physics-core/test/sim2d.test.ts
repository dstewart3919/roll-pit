import assert from "node:assert/strict";
import { test } from "node:test";
import { sweepAabb } from "../src/collision2d/aabb.ts";
import { sweepOobb } from "../src/collision2d/oobb.ts";
import { sweepCirclePlane } from "../src/collision2d/plane.ts";
import { sweepCircleCircle } from "../src/collision2d/radius.ts";
import { dot } from "../src/math/vec2.ts";
import { PRESET, type Settings } from "../src/sim2d/constants.ts";
import { forecast, stepSim } from "../src/sim2d/engine.ts";
import { createSim } from "../src/sim2d/scenes.ts";

const base: Settings = {
  solver: "discrete",
  speed: 1000,
  restitution: 0.45,
  substeps: 1,
  gravity: 0,
  playback: 1,
  shape: 8,
};

test("swept circle solves the quadratic", () => {
  const hit = sweepCircleCircle({ x: 0, y: 0 }, 10, { x: 100, y: 0 }, 10, { x: 100, y: 0 });
  assert.equal(hit.hit, true);
  assert.ok(Math.abs(hit.t - 0.8) < 1e-6);
  assert.ok(hit.n.x < -0.99);
  assert.ok(dot(hit.n, { x: 100, y: 0 }) < 0);
});

test("swept aabb slab time and normal", () => {
  const hit = sweepAabb(
    { p: { x: 0, y: 0 }, hx: 10, hy: 10 },
    { p: { x: 100, y: 0 }, hx: 10, hy: 10 },
    { x: 100, y: 0 },
  );
  assert.equal(hit.hit, true);
  assert.ok(Math.abs(hit.t - 0.8) < 1e-6);
  assert.equal(hit.n.x, -1);
});

test("oriented box matches aabb when rotation is zero", () => {
  const vel = { x: 100, y: 0 };
  const aabb = sweepAabb(
    { p: { x: 0, y: 0 }, hx: 10, hy: 10 },
    { p: { x: 100, y: 0 }, hx: 10, hy: 40 },
    vel,
  );
  const oobb = sweepOobb(
    { p: { x: 0, y: 0 }, hx: 10, hy: 10, rot: 0 },
    { p: { x: 100, y: 0 }, hx: 10, hy: 40, rot: 0 },
    vel,
  );
  assert.equal(oobb.hit, aabb.hit);
  assert.ok(Math.abs(oobb.t - aabb.t) < 1e-6);
  assert.ok(Math.abs(oobb.n.x - aabb.n.x) < 1e-6);
});

test("thin plane is missed by the sample and caught by the dot product", () => {
  const start = { x: 0, y: 0 };
  const vel = { x: 100, y: 0 };
  const plane = { p: { x: 40, y: 0 }, n: { x: -1, y: 0 } };
  const end = { x: 100, y: 0 };
  const atEnd = sweepCirclePlane(end, 10, { x: 0, y: 0 }, plane);
  assert.equal(atEnd.hit, false);
  const swept = sweepCirclePlane(start, 10, vel, plane);
  assert.equal(swept.hit, true);
  assert.ok(swept.t > 0 && swept.t < 1);
  assert.ok(dot(swept.n, vel) < 0);
});

test("each default scene tunnels discrete and stops continuous", () => {
  const modes = ["radius", "aabb", "oobb", "plane", "mesh"] as const;
  for (const mode of modes) {
    const settings: Settings = { ...base, ...PRESET[mode], solver: "discrete" };
    const sim = createSim(mode);
    const discrete = forecast(sim, settings, "discrete");
    const continuous = forecast(sim, settings, "continuous");
    assert.equal(discrete.tunneled, true, `${mode} discrete should tunnel ${JSON.stringify(discrete.first)}`);
    assert.equal(continuous.tunneled, false, `${mode} continuous tunneled`);
    assert.equal(continuous.first?.kind, "hit", `${mode} continuous missed`);
    assert.ok(continuous.first && dot(continuous.first.n, { x: 1, y: 0 }) < 0, `${mode} normal`);
    const stopped = continuous.trail[continuous.trail.length - 1].p.x;
    const jumped = discrete.trail[discrete.trail.length - 1].p.x;
    assert.ok(stopped < jumped, `${mode} continuous ${stopped} should stay behind discrete ${jumped}`);
  }
});

test("more substeps removes the radius tunnel", () => {
  const settings: Settings = { ...base, ...PRESET.radius, substeps: 8, solver: "discrete" };
  const discrete = forecast(createSim("radius"), settings, "discrete");
  assert.equal(discrete.tunneled, false);
  assert.equal(discrete.first?.kind, "hit");
});

test("live discrete step latches the tunnel", () => {
  const settings: Settings = { ...base, ...PRESET.aabb, solver: "discrete" };
  const sim = createSim("aabb");
  sim.mover.v = { x: settings.speed, y: 0 };
  sim.running = true;
  sim.launched = true;
  for (let i = 0; i < 12 && !sim.tunneled; i++) stepSim(sim, 1 / 60, settings);
  assert.equal(sim.tunneled, true);
});
