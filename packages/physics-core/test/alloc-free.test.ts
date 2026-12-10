import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attractorForce,
  attractorForceInto,
  boxCells,
  boxSubmergedVolume,
  cellBuoyancyInto,
  conveyorForce,
  conveyorForceInto,
  holdForce,
  holdForceInto,
  quadraticDrag,
  quadraticDragInto,
  rotate3To,
  windForce,
  windForceInto,
  type V3,
} from "../src/index.ts";

const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
const eq = (a: V3, b: V3) => {
  assert.ok(Math.abs(a.x - b.x) < 1e-12 && Math.abs(a.y - b.y) < 1e-12 && Math.abs(a.z - b.z) < 1e-12, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
};

test("Into variants match the pure forms and tolerate out aliasing an input", () => {
  const vel = v(3, -2, 5);
  eq(quadraticDragInto(v(0, 0, 0), vel, 1.2, 0.47, 0.3), quadraticDrag(vel, 1.2, 0.47, 0.3));
  eq(windForceInto(v(0, 0, 0), vel, v(1, 0, 0), 1.2, 1, 1), windForce(vel, v(1, 0, 0), 1.2, 1, 1));
  eq(attractorForceInto(v(0, 0, 0), vel, 2, v(1, 1, 1), 50, 0.5), attractorForce(vel, 2, v(1, 1, 1), 50, 0.5));
  eq(holdForceInto(v(0, 0, 0), vel, v(0, 1, 0), v(0, 0, 0), v(0, 0, 0), 3, 4, 1, 50), holdForce(vel, v(0, 1, 0), v(0, 0, 0), v(0, 0, 0), 3, 4, 1, 50));
  eq(conveyorForceInto(v(0, 0, 0), vel, v(3, 0, 0), 2, 8, 9), conveyorForce(vel, v(3, 0, 0), 2, 8, 9));
  const aliased = v(3, -2, 5);
  eq(quadraticDragInto(aliased, aliased, 1.2, 0.47, 0.3), quadraticDrag(vel, 1.2, 0.47, 0.3));
});

test("quaternion rotation matches the rotation-matrix result", () => {
  const a = 0.7;
  const q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
  eq(rotate3To(v(0, 0, 0), v(1, 0, 0), q), v(Math.cos(a), 0, -Math.sin(a)));
});

test("cell buoyancy on an upright box equals the exact displaced volume at any depth", () => {
  const h = { x: 0.5, y: 0.3, z: 0.4 };
  const local = boxCells(h.x, h.y, h.z, 3);
  const n = local.length;
  const cellVol = (8 * h.x * h.y * h.z) / n;
  const cellSize = (2 * h.y) / 3;
  const out = local.map(() => v(0, 0, 0));
  const fluid = { surfaceY: 0, density: 1000, linearDamping: 0, dragCd: 0 };
  const g = v(0, -9.81, 0);
  for (const depth of [-0.4, -0.25, -0.1, 0, 0.07, 0.2, 0.5]) {
    const cells = local.map((c) => v(c.x, c.y - depth, c.z));
    cellBuoyancyInto(out, cells, cellVol, cellSize, () => v(0, 0, 0), fluid, g, 1);
    const lift = out.reduce((s, f) => s + f.y, 0);
    const exact = 1000 * 9.81 * boxSubmergedVolume(h.x, h.y, h.z, depth);
    assert.ok(Math.abs(lift - exact) < 1e-6 * Math.max(1, exact), `depth ${depth}: ${lift} vs ${exact}`);
  }
});
