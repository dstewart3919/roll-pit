import { addScaled3, dot3, len3, norm3, scale3, sub3, type V3 } from "../math/vec3.ts";

/**
 * Force models. Each returns a force in newtons (or an impulse in N·s where
 * noted) for one body. They take plain numbers and vectors, so any backend can
 * call them: Rapier (`addForce` / `applyImpulse`), a custom particle system, or
 * a server-side simulation.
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

/** Weight: F = m g. */
export const gravityForce = (mass: number, g: V3): V3 => scale3(g, mass);

/** Viscous (Stokes) drag, F = −b v. Right for slow, small or very damped motion. */
export const linearDrag = (v: V3, b: number): V3 => scale3(v, -b);

/**
 * Quadratic (Newtonian) drag, F = −½ ρ C_d A |v| v. Right for game-scale objects moving through air or water.
 * `v` is velocity relative to the fluid.
 */
export function quadraticDrag(v: V3, rho: number, cd: number, area: number): V3 {
  const speed = len3(v);
  return scale3(v, -0.5 * rho * cd * area * speed);
}

/** Terminal velocity where weight balances quadratic drag: v_t = √(2 m g / (ρ C_d A)). */
export function terminalVelocity(mass: number, g: number, rho: number, cd: number, area: number): number {
  return Math.sqrt((2 * mass * Math.abs(g)) / (rho * cd * area));
}

/**
 * Wind is drag against the air's velocity, not a constant push. A body already
 * moving at wind speed feels nothing.
 */
export function windForce(v: V3, wind: V3, rho: number, cd: number, area: number): V3 {
  return quadraticDrag(sub3(v, wind), rho, cd, area);
}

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
 * Buoyancy plus fluid drag for a sphere, in one call. Drag scales with how much of the body is wet.
 * Returns zero above the surface.
 */
export function fluidForceOnSphere(
  center: V3,
  v: V3,
  radius: number,
  mass: number,
  fluid: FluidVolume,
  g: V3,
): { force: V3; submerged: number; fraction: number } {
  const depth = fluid.surfaceY - center.y;
  const vol = sphereSubmergedVolume(radius, depth);
  const total = (4 / 3) * Math.PI * radius ** 3;
  const fraction = total > 0 ? vol / total : 0;
  if (vol <= 0) return { force: { x: 0, y: 0, z: 0 }, submerged: 0, fraction: 0 };
  const rel = fluid.flow ? sub3(v, fluid.flow) : v;
  let f = buoyancyForce(vol, fluid.density, g);
  f = addScaled3(f, rel, -fluid.linearDamping * mass * fraction);
  const area = Math.PI * radius * radius * fraction;
  f = addScaled3(f, quadraticDrag(rel, fluid.density, fluid.dragCd, area), 1);
  return { force: f, submerged: vol, fraction };
}

/**
 * Point attractor (a "gravity well") with Plummer softening:
 * F = G M m r̂ / (r² + ε²). Softening stops the force blowing up as r → 0.
 * Pass a negative `gm` for a repulsor.
 */
export function attractorForce(pos: V3, mass: number, center: V3, gm: number, softening = 0.5): V3 {
  const d = sub3(center, pos);
  const r2 = dot3(d, d) + softening * softening;
  const r = Math.sqrt(r2);
  return scale3(d, (gm * mass) / (r2 * r));
}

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
export function springDamperForce(
  pos: V3,
  vel: V3,
  anchor: V3,
  anchorVel: V3,
  k: number,
  c: number,
  restLength = 0,
): V3 {
  const d = sub3(pos, anchor);
  const L = len3(d);
  if (L < 1e-9) return scale3(sub3(vel, anchorVel), -c);
  const n = scale3(d, 1 / L);
  const relV = dot3(sub3(vel, anchorVel), n);
  return scale3(n, -k * (L - restLength) - c * relV);
}

/**
 * Pull-to-point controller as a stable spring-damper, tuned by frequency and damping ratio rather than k and c,
 * so it behaves the same for light and heavy bodies.
 * ω = 2π f, k = m ω², c = 2 m ζ ω. A ζ of 1 is critically damped.
 */
export function holdForce(pos: V3, vel: V3, target: V3, targetVel: V3, mass: number, hz = 4, zeta = 1, maxForce = Infinity): V3 {
  const w = 2 * Math.PI * hz;
  const k = mass * w * w;
  const c = 2 * mass * zeta * w;
  const f = springDamperForce(pos, vel, target, targetVel, k, c, 0);
  const m = len3(f);
  return m > maxForce ? scale3(f, maxForce / m) : f;
}

export type Falloff = "none" | "linear" | "quadratic";

/**
 * Explosion impulse. Radial from `center`, scaled by falloff and capped at `radius`.
 * `lift` tilts the direction upward (0–1) for the classic game look. Returns N·s, so apply it once.
 */
export function radialImpulse(
  pos: V3,
  center: V3,
  strength: number,
  radius: number,
  falloff: Falloff = "linear",
  lift = 0,
): V3 {
  const d = sub3(pos, center);
  const r = len3(d);
  if (r > radius) return { x: 0, y: 0, z: 0 };
  const t = r / radius;
  const k = falloff === "none" ? 1 : falloff === "linear" ? 1 - t : (1 - t) * (1 - t);
  let dir = r > 1e-6 ? scale3(d, 1 / r) : { x: 0, y: 1, z: 0 };
  if (lift > 0) dir = norm3({ x: dir.x, y: dir.y + lift, z: dir.z });
  return scale3(dir, strength * k);
}

/**
 * Conveyor belt: friction drags the body's in-plane velocity toward the belt velocity.
 * `grip` is the response rate in 1/s. `maxAccel` stands in for μ g, the most friction can deliver.
 */
export function conveyorForce(v: V3, beltVelocity: V3, mass: number, grip: number, maxAccel: number, up: V3 = { x: 0, y: 1, z: 0 }): V3 {
  const vPlane = sub3(v, scale3(up, dot3(v, up)));
  const slip = sub3(beltVelocity, vPlane);
  let a = scale3(slip, grip);
  const am = len3(a);
  if (am > maxAccel) a = scale3(a, maxAccel / am);
  return scale3(a, mass);
}

/** Impulse that changes a body's velocity by Δv: J = m Δv. Handy for "launch at exactly this speed". */
export const impulseForDeltaV = (mass: number, dv: V3): V3 => scale3(dv, mass);

/** Convert a force held over one step into the impulse to apply this step: J = F dt. */
export const forceToImpulse = (f: V3, dt: number): V3 => scale3(f, dt);
