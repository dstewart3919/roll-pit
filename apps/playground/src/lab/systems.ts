import type { RigidBody, World } from "@dimforge/rapier3d-compat";
import {
  attractorForceInto,
  cellBuoyancyInto,
  conveyorForceInto,
  fluidForceOnSphereInto,
  rotate3To,
  windForceInto,
  type V3,
} from "@rollpit/physics-core";
import { CONVEYOR, FAN, POOL, WELL } from "./config.ts";
import { applyForceForStep, bodyInfo, forEachDynamicInBox } from "./bodies.ts";

/**
 * Force-field systems. Each runs once per fixed step, before the solver. They hold no React or
 * rendering code, so the scenes and the headless tests run the same functions. A future engine
 * would schedule them the same way, as ECS systems in its pre-solve phase.
 *
 * Performance rules they follow (see bench/systems.bench.ts):
 *   - Find candidates with a broad-phase box query, so cost tracks the bodies inside the field
 *     rather than every body in the world.
 *   - Evaluate forces with physics-core's `…Into` functions and module-level scratch vectors:
 *     zero allocations per body.
 */

const v3 = (): V3 => ({ x: 0, y: 0, z: 0 });
const F = v3();
const W = v3();
const G = v3();

/** Wind speed in the fan column at height y: full at the fan face, fading linearly to zero at the top. */
export function fanWindAt(y: number) {
  const h = Math.max(0, Math.min(1, (y - FAN.position[1]) / FAN.height));
  return FAN.speed * (1 - h);
}

export function fanSystem(world: World, dt: number) {
  const [fx, fy, fz] = FAN.position;
  forEachDynamicInBox(world, fx, fy + FAN.height / 2, fz, FAN.radius, FAN.height / 2, FAN.radius, (b) => {
    const p = b.translation();
    const dx = p.x - fx;
    const dz = p.z - fz;
    const r = Math.sqrt(dx * dx + dz * dz);
    if (r > FAN.radius || p.y > FAN.height) return;
    const info = bodyInfo(b);
    if (!info) return;
    // Soft edge, so bodies are not flung sideways by a hard wall of wind.
    const edge = 1 - Math.max(0, (r - FAN.radius * 0.7) / (FAN.radius * 0.3));
    W.y = fanWindAt(p.y) * edge;
    windForceInto(F, b.linvel(), W, FAN.airDensity, info.cd, info.area);
    // Gentle centering, as a real column's low-pressure core does.
    F.x -= dx * info.mass * 2;
    F.z -= dz * info.mass * 2;
    applyForceForStep(b, F, dt);
  });
}

const water = { surfaceY: POOL.surfaceY, density: POOL.density, linearDamping: POOL.linearDamping, dragCd: POOL.dragCd };
const cellWorld: V3[] = Array.from({ length: 27 }, v3);
const cellForce: V3[] = Array.from({ length: 27 }, v3);
const cellVel: V3[] = Array.from({ length: 27 }, v3);
const R = v3();
const T = v3();
const U = v3();
const UP: V3 = { x: 0, y: 1, z: 0 };
const cellVelAt = (i: number) => cellVel[i]!;

/**
 * Buoyancy and water drag. Spheres use the exact spherical cap at the centre: a uniform sphere
 * feels no buoyant torque. Boxes, cylinders and other shapes use 27 sample cells. Each cell's
 * lift and drag act at the cell, so the summed force carries a torque: tilted boxes right
 * themselves and planks float flat. Forces are summed in JS and applied as one impulse plus one
 * torque impulse per body, not 27 separate engine calls.
 */
export function poolSystem(world: World, dt: number, gravity: number) {
  const [cx, , cz] = POOL.center;
  G.y = -gravity;
  forEachDynamicInBox(world, cx, POOL.surfaceY / 2, cz, POOL.halfX, POOL.surfaceY / 2 + 0.6, POOL.halfZ, (b) => {
    const p = b.translation();
    if (Math.abs(p.x - cx) > POOL.halfX || Math.abs(p.z - cz) > POOL.halfZ) return;
    const info = bodyInfo(b);
    if (!info || p.y - info.radius > POOL.surfaceY) return;
    const v = b.linvel();
    let fraction: number;
    if (info.shape === "sphere" || !info.cells) {
      fraction = fluidForceOnSphereInto(F, p, v, info.radius, info.mass, water, G);
      if (fraction <= 0) return;
      applyForceForStep(b, F, dt);
    } else {
      fraction = applyCellBuoyancy(b, info.cells, info.volume, info.half, info.mass, p, v, dt);
      if (fraction <= 0) return;
    }
    // Water also resists spinning.
    const w = b.angvel();
    const k = Math.exp(-3 * fraction * dt);
    b.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
  });
}

function applyCellBuoyancy(b: RigidBody, cells: V3[], volume: number, half: V3, mass: number, p: V3, v: V3, dt: number): number {
  const q = b.rotation();
  const w = b.angvel();
  const n = cells.length;
  // Vertical extent of one cell at the current tilt: world up expressed in the body frame, projected on
  // the cell's half extents. Exact for an upright box, and it tracks the box as it rolls.
  rotate3To(U, UP, { x: -q.x, y: -q.y, z: -q.z, w: q.w });
  const layers = Math.round(Math.cbrt(n));
  const cellSize = Math.max(1e-3, (2 * (Math.abs(U.x) * half.x + Math.abs(U.y) * half.y + Math.abs(U.z) * half.z)) / layers);
  for (let i = 0; i < n; i += 1) {
    rotate3To(R, cells[i]!, q);
    const c = cellWorld[i]!;
    c.x = p.x + R.x;
    c.y = p.y + R.y;
    c.z = p.z + R.z;
    // Point velocity v + ω × r, computed here to avoid an engine call per cell.
    const cv = cellVel[i]!;
    cv.x = v.x + w.y * R.z - w.z * R.y;
    cv.y = v.y + w.z * R.x - w.x * R.z;
    cv.z = v.z + w.x * R.y - w.y * R.x;
  }
  const fraction = cellBuoyancyInto(cellForce, cellWorld, volume / n, cellSize, cellVelAt, water, G, mass / n);
  if (fraction <= 0) return 0;
  F.x = F.y = F.z = 0;
  T.x = T.y = T.z = 0;
  for (let i = 0; i < n; i += 1) {
    const f = cellForce[i]!;
    const c = cellWorld[i]!;
    F.x += f.x;
    F.y += f.y;
    F.z += f.z;
    const rx = c.x - p.x;
    const ry = c.y - p.y;
    const rz = c.z - p.z;
    T.x += ry * f.z - rz * f.y;
    T.y += rz * f.x - rx * f.z;
    T.z += rx * f.y - ry * f.x;
  }
  applyForceForStep(b, F, dt);
  b.applyTorqueImpulse({ x: T.x * dt, y: T.y * dt, z: T.z * dt }, true);
  return fraction;
}

export const WELL_CENTER = { x: WELL.center[0], y: WELL.center[1], z: WELL.center[2] };

export function wellSystem(world: World, dt: number) {
  const c = WELL_CENTER;
  const r = WELL.reach;
  forEachDynamicInBox(world, c.x, c.y, c.z, r, r, r, (b) => {
    const p = b.translation();
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const dz = p.z - c.z;
    if (dx * dx + dy * dy + dz * dz > r * r) return;
    const info = bodyInfo(b);
    if (!info) return;
    applyForceForStep(b, attractorForceInto(F, p, info.mass, c, WELL.gm, WELL.softening), dt);
  });
}

export const BELT_VELOCITY: V3 = { x: CONVEYOR.speed, y: 0, z: 0 };

export function conveyorSystem(world: World, dt: number) {
  const [cx, cy, cz] = CONVEYOR.center;
  const top = cy + CONVEYOR.halfY;
  forEachDynamicInBox(world, cx, top + 0.5, cz, CONVEYOR.halfX, 0.5, CONVEYOR.halfZ, (b) => {
    const p = b.translation();
    if (Math.abs(p.x - cx) > CONVEYOR.halfX || Math.abs(p.z - cz) > CONVEYOR.halfZ) return;
    const info = bodyInfo(b);
    if (!info) return;
    const bottom = p.y - info.half.y;
    if (bottom > top + 0.08 || p.y < top) return;
    applyForceForStep(b, conveyorForceInto(F, b.linvel(), BELT_VELOCITY, info.mass, CONVEYOR.grip, CONVEYOR.maxAccel), dt);
  });
}
