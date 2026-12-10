import { norm3, scale3, type V3 } from "../math/vec3.ts";

/**
 * Force models. Each returns a force in newtons (or an impulse in N·s where
 * noted) for one body. They take plain numbers and vectors, so any backend can
 * call them: Rapier (`addForce` / `applyImpulse`), a custom particle system, or
 * a server-side simulation.
 *
 * Every model comes in two forms:
 *   fooForce(...)            returns a new vector. Convenient, and fine for one-off calls.
 *   fooForceInto(out, ...)   writes into `out` and allocates nothing. Use it in per-body,
 *                            per-step loops (force fields over hundreds of bodies), where
 *                            short-lived vectors become garbage-collector pauses. `out` may
 *                            alias an input.
 * The pure form calls the Into form, so both are always numerically identical.
 *
 * Units: SI. Metres, kilograms, seconds.
 */

export const RHO_AIR = 1.225; // kg/m³ at sea level
export const RHO_WATER = 1000; // kg/m³

/** Drag coefficients for common shapes (high Reynolds number). */
export const CD = {
  sphere: 0.47,
  cube: 1.05,
  cylinderSide: 0.82,
  flatPlate: 1.28,
  streamlined: 0.04,
} as const;

const fresh = (): V3 => ({ x: 0, y: 0, z: 0 });

/** Weight: F = m g. */
export const gravityForce = (mass: number, g: V3): V3 => scale3(g, mass);

/** Viscous (Stokes) drag, F = −b v. Right for slow, small or very damped motion. */
export const linearDrag = (v: V3, b: number): V3 => scale3(v, -b);

/**
 * Quadratic (Newtonian) drag, F = −½ ρ C_d A |v| v. Right for game-scale objects moving through air or water.
 * `v` is velocity relative to the fluid.
 */
export function quadraticDragInto(out: V3, v: V3, rho: number, cd: number, area: number): V3 {
  const k = -0.5 * rho * cd * area * Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  out.x = v.x * k;
  out.y = v.y * k;
  out.z = v.z * k;
  return out;
}
export const quadraticDrag = (v: V3, rho: number, cd: number, area: number): V3 => quadraticDragInto(fresh(), v, rho, cd, area);

/** Terminal velocity where weight balances quadratic drag: v_t = √(2 m g / (ρ C_d A)). */
export function terminalVelocity(mass: number, g: number, rho: number, cd: number, area: number): number {
  return Math.sqrt((2 * mass * Math.abs(g)) / (rho * cd * area));
}

/**
 * Wind is drag against the air's velocity, not a constant push. A body already
 * moving at wind speed feels nothing.
 */
export function windForceInto(out: V3, v: V3, wind: V3, rho: number, cd: number, area: number): V3 {
  const rx = v.x - wind.x;
  const ry = v.y - wind.y;
  const rz = v.z - wind.z;
  const k = -0.5 * rho * cd * area * Math.sqrt(rx * rx + ry * ry + rz * rz);
  out.x = rx * k;
  out.y = ry * k;
  out.z = rz * k;
  return out;
}
export const windForce = (v: V3, wind: V3, rho: number, cd: number, area: number): V3 => windForceInto(fresh(), v, wind, rho, cd, area);

/** Volume of a sphere of radius r below a fluid surface. `depth` = surfaceY − centerY. Spherical cap: V = π h² (3r − h) / 3. */
export function sphereSubmergedVolume(r: number, depth: number): number {
  const h = Math.min(2 * r, Math.max(0, r + depth));
  return (Math.PI * h * h * (3 * r - h)) / 3;
}

/** Submerged volume of an upright box (half extents hx, hy, hz). Tilt is ignored: treat it as the axis-aligned bound. */
export function boxSubmergedVolume(hx: number, hy: number, hz: number, depth: number): number {
  const h = Math.min(2 * hy, Math.max(0, hy + depth));
  return 4 * hx * hz * h;
}

/** Archimedes: buoyant force = weight of displaced fluid, F = ρ_fluid V_sub |g|, opposite gravity. */
export function buoyancyForce(submergedVolume: number, fluidDensity: number, g: V3): V3 {
  return scale3(g, -fluidDensity * submergedVolume);
}

export type FluidVolume = {
  /** World Y of the fluid surface. */
  surfaceY: number;
  density: number;
  /** Linear drag per kg inside the fluid, so floating bodies settle instead of bobbing forever. */
  linearDamping: number;
  /** Quadratic drag coefficient × area per m² of submerged cross-section. */
  dragCd: number;
  /** Current flowing through the fluid. */
  flow?: V3;
};

/**
 * Buoyancy plus fluid drag for a sphere, written into `out`. Drag scales with how much of the
 * body is wet. Returns the submerged fraction (0 above the surface, `out` zeroed).
 */
export function fluidForceOnSphereInto(out: V3, center: V3, v: V3, radius: number, mass: number, fluid: FluidVolume, g: V3): number {
  const vol = sphereSubmergedVolume(radius, fluid.surfaceY - center.y);
  if (vol <= 0) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return 0;
  }
  const fraction = vol / ((4 / 3) * Math.PI * radius * radius * radius);
  const rx = fluid.flow ? v.x - fluid.flow.x : v.x;
  const ry = fluid.flow ? v.y - fluid.flow.y : v.y;
  const rz = fluid.flow ? v.z - fluid.flow.z : v.z;
  const lin = -fluid.linearDamping * mass * fraction;
  const quad = -0.5 * fluid.density * fluid.dragCd * Math.PI * radius * radius * fraction * Math.sqrt(rx * rx + ry * ry + rz * rz);
  const b = -fluid.density * vol;
  out.x = g.x * b + rx * (lin + quad);
  out.y = g.y * b + ry * (lin + quad);
  out.z = g.z * b + rz * (lin + quad);
  return fraction;
}

export function fluidForceOnSphere(center: V3, v: V3, radius: number, mass: number, fluid: FluidVolume, g: V3): { force: V3; submerged: number; fraction: number } {
  const force = fresh();
  const fraction = fluidForceOnSphereInto(force, center, v, radius, mass, fluid, g);
  return { force, submerged: fraction * (4 / 3) * Math.PI * radius ** 3, fraction };
}

/**
 * Sample-point ("voxel") buoyancy for any shape and orientation, the method used for boats in
 * games. The body is split into cells. Each cell carries a share of the volume, and the part
 * of each cell below the surface pushes up at the cell's own position. Because the forces act
 * at different points, the result includes torque: a tilted box rights itself, and a plank
 * floats flat.
 *
 * `cells` are cell centres in world space, each of height `cellSize`. `vel(i)` gives the
 * velocity of cell i (body velocity at that point), for per-cell drag. Cell forces are
 * written into `outForces` (length ≥ cells), and the call returns the total submerged
 * fraction. Apply each force at its cell.
 */
export function cellBuoyancyInto(
  outForces: V3[],
  cells: V3[],
  cellVolume: number,
  cellSize: number,
  vel: (i: number) => V3,
  fluid: FluidVolume,
  g: V3,
  massPerCell: number,
): number {
  let wet = 0;
  const gm = Math.sqrt(g.x * g.x + g.y * g.y + g.z * g.z);
  for (let i = 0; i < cells.length; i += 1) {
    const c = cells[i]!;
    const out = outForces[i]!;
    // Fraction of the cell below the surface, treating it as a cube of side cellSize.
    const f = Math.min(1, Math.max(0, (fluid.surfaceY - (c.y - cellSize / 2)) / cellSize));
    if (f <= 0) {
      out.x = 0;
      out.y = 0;
      out.z = 0;
      continue;
    }
    wet += f;
    const v = vel(i);
    const rx = fluid.flow ? v.x - fluid.flow.x : v.x;
    const ry = fluid.flow ? v.y - fluid.flow.y : v.y;
    const rz = fluid.flow ? v.z - fluid.flow.z : v.z;
    const lin = -fluid.linearDamping * massPerCell * f;
    const quad = -0.5 * fluid.density * fluid.dragCd * cellSize * cellSize * f * Math.sqrt(rx * rx + ry * ry + rz * rz);
    const lift = fluid.density * cellVolume * f * gm;
    out.x = rx * (lin + quad) - (g.x / (gm || 1)) * lift;
    out.y = ry * (lin + quad) - (g.y / (gm || 1)) * lift;
    out.z = rz * (lin + quad) - (g.z / (gm || 1)) * lift;
  }
  return cells.length ? wet / cells.length : 0;
}

/** Local-space cell centres for an n×n×n grid filling a box with half extents h. */
export function boxCells(hx: number, hy: number, hz: number, n = 3): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < n; i += 1)
    for (let j = 0; j < n; j += 1)
      for (let k = 0; k < n; k += 1)
        out.push({ x: -hx + ((2 * i + 1) * hx) / n, y: -hy + ((2 * j + 1) * hy) / n, z: -hz + ((2 * k + 1) * hz) / n });
  return out;
}

/**
 * Point attractor (a "gravity well") with Plummer softening:
 * F = G M m r̂ / (r² + ε²). Softening stops the force blowing up as r → 0.
 * Pass a negative `gm` for a repulsor.
 */
export function attractorForceInto(out: V3, pos: V3, mass: number, center: V3, gm: number, softening = 0.5): V3 {
  const dx = center.x - pos.x;
  const dy = center.y - pos.y;
  const dz = center.z - pos.z;
  const r2 = dx * dx + dy * dy + dz * dz + softening * softening;
  const k = (gm * mass) / (r2 * Math.sqrt(r2));
  out.x = dx * k;
  out.y = dy * k;
  out.z = dz * k;
  return out;
}
export const attractorForce = (pos: V3, mass: number, center: V3, gm: number, softening = 0.5): V3 =>
  attractorForceInto(fresh(), pos, mass, center, gm, softening);

/** Orbital speed of a circular orbit at radius r around an attractor of strength GM (unsoftened): v = √(GM / r). */
export const circularOrbitSpeed = (gm: number, r: number): number => Math.sqrt(gm / r);

/** Circular orbit speed for the softened attractor above: v² = GM r² / (r² + ε²)^{3/2}. */
export const softenedOrbitSpeed = (gm: number, r: number, softening: number): number =>
  Math.sqrt((gm * r * r) / Math.pow(r * r + softening * softening, 1.5));

/**
 * Damped spring between a body point and an anchor (Hooke's law + dashpot):
 * F = −k (|d| − L₀) d̂ − c (Δv · d̂) d̂. Damping acts only along the spring axis, so it does not eat swing.
 * Use `restLength = 0` for a pull-to-point spring (grab tools, magnets).
 */
export function springDamperForceInto(out: V3, pos: V3, vel: V3, anchor: V3, anchorVel: V3, k: number, c: number, restLength = 0): V3 {
  const dx = pos.x - anchor.x;
  const dy = pos.y - anchor.y;
  const dz = pos.z - anchor.z;
  const vx = vel.x - anchorVel.x;
  const vy = vel.y - anchorVel.y;
  const vz = vel.z - anchorVel.z;
  const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (L < 1e-9) {
    out.x = -c * vx;
    out.y = -c * vy;
    out.z = -c * vz;
    return out;
  }
  const nx = dx / L;
  const ny = dy / L;
  const nz = dz / L;
  const s = -k * (L - restLength) - c * (vx * nx + vy * ny + vz * nz);
  out.x = nx * s;
  out.y = ny * s;
  out.z = nz * s;
  return out;
}
export const springDamperForce = (pos: V3, vel: V3, anchor: V3, anchorVel: V3, k: number, c: number, restLength = 0): V3 =>
  springDamperForceInto(fresh(), pos, vel, anchor, anchorVel, k, c, restLength);

/**
 * Pull-to-point controller as a stable spring-damper, tuned by frequency and damping ratio rather than k and c,
 * so it behaves the same for light and heavy bodies.
 * ω = 2π f, k = m ω², c = 2 m ζ ω. A ζ of 1 is critically damped.
 */
export function holdForceInto(out: V3, pos: V3, vel: V3, target: V3, targetVel: V3, mass: number, hz = 4, zeta = 1, maxForce = Infinity): V3 {
  const w = 2 * Math.PI * hz;
  springDamperForceInto(out, pos, vel, target, targetVel, mass * w * w, 2 * mass * zeta * w, 0);
  const m = Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z);
  if (m > maxForce) {
    const s = maxForce / m;
    out.x *= s;
    out.y *= s;
    out.z *= s;
  }
  return out;
}
export const holdForce = (pos: V3, vel: V3, target: V3, targetVel: V3, mass: number, hz = 4, zeta = 1, maxForce = Infinity): V3 =>
  holdForceInto(fresh(), pos, vel, target, targetVel, mass, hz, zeta, maxForce);

export type Falloff = "none" | "linear" | "quadratic";

/**
 * Explosion impulse. Radial from `center`, scaled by falloff and capped at `radius`.
 * `lift` tilts the direction upward (0–1) for the classic game look. Returns N·s, so apply it once.
 */
export function radialImpulse(pos: V3, center: V3, strength: number, radius: number, falloff: Falloff = "linear", lift = 0): V3 {
  const dx = pos.x - center.x;
  const dy = pos.y - center.y;
  const dz = pos.z - center.z;
  const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (r > radius) return fresh();
  const t = r / radius;
  const k = falloff === "none" ? 1 : falloff === "linear" ? 1 - t : (1 - t) * (1 - t);
  let dir = r > 1e-6 ? { x: dx / r, y: dy / r, z: dz / r } : { x: 0, y: 1, z: 0 };
  if (lift > 0) dir = norm3({ x: dir.x, y: dir.y + lift, z: dir.z });
  return scale3(dir, strength * k);
}

/**
 * Conveyor belt: friction drags the body's in-plane velocity toward the belt velocity.
 * `grip` is the response rate in 1/s. `maxAccel` stands in for μ g, the most friction can deliver.
 */
export function conveyorForceInto(out: V3, v: V3, beltVelocity: V3, mass: number, grip: number, maxAccel: number, up: V3 = UP_Y): V3 {
  const vu = v.x * up.x + v.y * up.y + v.z * up.z;
  let ax = (beltVelocity.x - (v.x - up.x * vu)) * grip;
  let ay = (beltVelocity.y - (v.y - up.y * vu)) * grip;
  let az = (beltVelocity.z - (v.z - up.z * vu)) * grip;
  const am = Math.sqrt(ax * ax + ay * ay + az * az);
  if (am > maxAccel) {
    const s = maxAccel / am;
    ax *= s;
    ay *= s;
    az *= s;
  }
  out.x = ax * mass;
  out.y = ay * mass;
  out.z = az * mass;
  return out;
}
const UP_Y: V3 = Object.freeze({ x: 0, y: 1, z: 0 }) as V3;
export const conveyorForce = (v: V3, beltVelocity: V3, mass: number, grip: number, maxAccel: number, up: V3 = UP_Y): V3 =>
  conveyorForceInto(fresh(), v, beltVelocity, mass, grip, maxAccel, up);

/** Impulse that changes a body's velocity by Δv: J = m Δv. Handy for "launch at exactly this speed". */
export const impulseForDeltaV = (mass: number, dv: V3): V3 => scale3(dv, mass);

/** Convert a force held over one step into the impulse to apply this step: J = F dt. */
export const forceToImpulse = (f: V3, dt: number): V3 => scale3(f, dt);
