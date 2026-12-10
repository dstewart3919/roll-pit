import { cross3, scale3, type V3 } from "../math/vec3.ts";

/**
 * Rolling, inclines, and moment of inertia. Inertia factor k = I / (m R²) is
 * what makes a hoop lose a ramp race to a marble of the same mass.
 */

export const INERTIA_FACTOR = {
  solidSphere: 2 / 5,
  hollowSphere: 2 / 3,
  solidCylinder: 1 / 2,
  hoop: 1,
  /** Point mass sliding without rotation (a frictionless block). */
  block: 0,
} as const;
export type RollerKind = keyof typeof INERTIA_FACTOR;

/** Principal moments of inertia about the center of mass. */
export const inertia = {
  solidSphere: (m: number, r: number) => (2 / 5) * m * r * r,
  hollowSphere: (m: number, r: number) => (2 / 3) * m * r * r,
  /** About the symmetry axis. */
  solidCylinderAxis: (m: number, r: number) => 0.5 * m * r * r,
  /** About a diameter through the center. h is the full length. */
  solidCylinderTransverse: (m: number, r: number, h: number) => (m * (3 * r * r + h * h)) / 12,
  hoopAxis: (m: number, r: number) => m * r * r,
  /** Box with full side lengths (w, h, d): returns [Ixx, Iyy, Izz]. */
  box: (m: number, w: number, h: number, d: number): [number, number, number] => [
    (m * (h * h + d * d)) / 12,
    (m * (w * w + d * d)) / 12,
    (m * (w * w + h * h)) / 12,
  ],
  /** Thin rod of length L about its center. */
  rodCenter: (m: number, L: number) => (m * L * L) / 12,
  /** Thin rod about one end. */
  rodEnd: (m: number, L: number) => (m * L * L) / 3,
};

/** Parallel axis theorem: I = I_cm + m d². */
export const parallelAxis = (iCm: number, mass: number, d: number): number => iCm + mass * d * d;

/** Acceleration of a body rolling without slipping down an incline: a = g sinθ / (1 + k). */
export const rollingAcceleration = (g: number, angle: number, k: number): number => (Math.abs(g) * Math.sin(angle)) / (1 + k);

/** Least static friction that keeps a body rolling instead of skidding: μ ≥ tanθ · k / (1 + k). */
export const minFrictionToRoll = (angle: number, k: number): number => (Math.tan(angle) * k) / (1 + k);

/** A block starts sliding when tanθ exceeds the static friction coefficient. */
export const blockSlides = (angle: number, muStatic: number): boolean => Math.tan(angle) > muStatic;

/** Angle of repose: the steepest slope a block can rest on, θ = atan(μ_s). */
export const angleOfRepose = (muStatic: number): number => Math.atan(muStatic);

/** Sliding block acceleration down the slope: a = g (sinθ − μ_k cosθ). Zero if friction wins. */
export function slidingAcceleration(g: number, angle: number, muKinetic: number): number {
  return Math.max(0, Math.abs(g) * (Math.sin(angle) - muKinetic * Math.cos(angle)));
}

/** Time to cover distance d from rest at constant acceleration: t = √(2d/a). */
export const timeFromRest = (d: number, a: number): number => (a > 0 ? Math.sqrt((2 * d) / a) : Infinity);

/** Speed after distance d from rest: v = √(2 a d). */
export const speedFromRest = (d: number, a: number): number => Math.sqrt(Math.max(0, 2 * a * d));

/**
 * Angular velocity for rolling without slipping on a surface with normal `up`:
 * ω = (up × v) / r. The contact point has zero velocity. Use it to spawn balls that
 * roll instead of skid.
 */
export const rollingAngularVelocity = (v: V3, radius: number, up: V3 = { x: 0, y: 1, z: 0 }): V3 =>
  scale3(cross3(up, v), 1 / radius);

/** Velocity of the contact point (0 means pure rolling): v_c = v + ω × (−r up). */
export function contactPointVelocity(v: V3, omega: V3, radius: number, up: V3 = { x: 0, y: 1, z: 0 }): V3 {
  const r = scale3(up, -radius);
  const w = cross3(omega, r);
  return { x: v.x + w.x, y: v.y + w.y, z: v.z + w.z };
}
