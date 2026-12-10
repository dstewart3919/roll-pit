import type { World } from "@dimforge/rapier3d-compat";
import {
  attractorForce,
  boxSubmergedVolume,
  conveyorForce,
  fluidForceOnSphere,
  quadraticDrag,
  windForce,
  type V3,
} from "@rollpit/physics-core";
import { CONVEYOR, FAN, POOL, WELL } from "./config.ts";
import { applyForceForStep, bodyInfo, bodyMass, forEachDynamic } from "./bodies.ts";

/**
 * Force-field systems. Each runs once per fixed step, before the solver, over
 * every dynamic body. They hold no React or rendering code, so the scenes and
 * the headless tests run the same functions. A future engine would schedule
 * them the same way, as ECS systems in its pre-solve phase.
 */

/** Wind speed in the fan column at height y: full at the fan face, fading linearly to zero at the top. */
export function fanWindAt(y: number) {
  const h = Math.max(0, Math.min(1, (y - FAN.position[1]) / FAN.height));
  return FAN.speed * (1 - h);
}

export function fanSystem(world: World, dt: number) {
  const [fx, , fz] = FAN.position;
  forEachDynamic(world, (b) => {
    const p = b.translation();
    const dx = p.x - fx;
    const dz = p.z - fz;
    const r = Math.hypot(dx, dz);
    if (r > FAN.radius || p.y > FAN.height) return;
    const info = bodyInfo(b);
    if (!info) return;
    // Soft edge, so bodies are not flung sideways by a hard wall of wind.
    const edge = 1 - Math.max(0, (r - FAN.radius * 0.7) / (FAN.radius * 0.3));
    const wind: V3 = { x: 0, y: fanWindAt(p.y) * edge, z: 0 };
    const f = windForce(b.linvel(), wind, FAN.airDensity, info.cd, info.area);
    // Gentle centering, as a real column's low-pressure core does.
    const m = bodyMass(b);
    f.x -= dx * m * 2;
    f.z -= dz * m * 2;
    applyForceForStep(b, f, dt);
  });
}

const water = { surfaceY: POOL.surfaceY, density: POOL.density, linearDamping: POOL.linearDamping, dragCd: POOL.dragCd };

export function poolSystem(world: World, dt: number, gravity: number) {
  const [cx, , cz] = POOL.center;
  const g = { x: 0, y: -gravity, z: 0 };
  forEachDynamic(world, (b) => {
    const p = b.translation();
    if (Math.abs(p.x - cx) > POOL.halfX || Math.abs(p.z - cz) > POOL.halfZ) return;
    const info = bodyInfo(b);
    if (!info || p.y - info.radius > POOL.surfaceY) return;
    const v = b.linvel();
    const m = bodyMass(b);
    let f: V3;
    let fraction: number;
    if (info.shape === "sphere") {
      const r = fluidForceOnSphere(p, v, info.radius, m, water, g);
      f = r.force;
      fraction = r.fraction;
    } else {
      const vol = boxSubmergedVolume(info.half.x, info.half.y, info.half.z, POOL.surfaceY - p.y);
      fraction = vol / info.volume;
      f = { x: 0, y: POOL.density * vol * gravity, z: 0 };
      const k = POOL.linearDamping * m * fraction;
      const drag = quadraticDrag(v, POOL.density, POOL.dragCd, info.area * fraction);
      f = { x: f.x - v.x * k + drag.x, y: f.y - v.y * k + drag.y, z: f.z - v.z * k + drag.z };
    }
    if (fraction <= 0) return;
    applyForceForStep(b, f, dt);
    // Water also resists spinning.
    const w = b.angvel();
    const k = Math.exp(-3 * fraction * dt);
    b.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
  });
}

export const WELL_CENTER = { x: WELL.center[0], y: WELL.center[1], z: WELL.center[2] };

export function wellSystem(world: World, dt: number) {
  const c = WELL_CENTER;
  forEachDynamic(world, (b) => {
    const p = b.translation();
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const dz = p.z - c.z;
    if (dx * dx + dy * dy + dz * dz > WELL.reach * WELL.reach) return;
    applyForceForStep(b, attractorForce(p, bodyMass(b), c, WELL.gm, WELL.softening), dt);
  });
}

export const BELT_VELOCITY: V3 = { x: CONVEYOR.speed, y: 0, z: 0 };

export function conveyorSystem(world: World, dt: number) {
  const [cx, cy, cz] = CONVEYOR.center;
  const top = cy + CONVEYOR.halfY;
  forEachDynamic(world, (b) => {
    const p = b.translation();
    if (Math.abs(p.x - cx) > CONVEYOR.halfX || Math.abs(p.z - cz) > CONVEYOR.halfZ) return;
    const info = bodyInfo(b);
    if (!info) return;
    const bottom = p.y - info.half.y;
    if (bottom > top + 0.08 || p.y < top) return;
    applyForceForStep(b, conveyorForce(b.linvel(), BELT_VELOCITY, bodyMass(b), CONVEYOR.grip, CONVEYOR.maxAccel), dt);
  });
}
