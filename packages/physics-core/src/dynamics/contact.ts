import { add3, addScaled3, dot3, len3, scale3, sub3, type V3 } from "../math/vec3.ts";

/**
 * Impulse-based contact resolution for two point masses (or spheres, ignoring
 * spin). It is the same math a sequential-impulse solver runs per contact,
 * exposed so gameplay code can predict outcomes (pool shots, knockback).
 *
 * Use `mass = Infinity` for static or kinematic bodies.
 */
export type ContactBody = { mass: number; v: V3 };

export type ContactResult = {
  va: V3;
  vb: V3;
  /** Normal impulse magnitude (N·s), ≥ 0. */
  jn: number;
  /** Tangential (friction) impulse magnitude, ≤ μ jn. */
  jt: number;
  /** Closing speed along the normal before the hit (positive = approaching). */
  closing: number;
};

/**
 * Resolve one contact. `n` is the unit normal pointing from A to B.
 * Restitution e: 0 sticks, 1 is perfectly elastic. Friction uses Coulomb's
 * model, |jt| ≤ μ jn, and cannot reverse tangential motion.
 */
export function resolveContact(a: ContactBody, b: ContactBody, n: V3, restitution: number, friction: number): ContactResult {
  const invA = Number.isFinite(a.mass) && a.mass > 0 ? 1 / a.mass : 0;
  const invB = Number.isFinite(b.mass) && b.mass > 0 ? 1 / b.mass : 0;
  const invSum = invA + invB;
  const rel = sub3(b.v, a.v);
  const vn = dot3(rel, n);
  if (vn >= 0 || invSum === 0) return { va: { ...a.v }, vb: { ...b.v }, jn: 0, jt: 0, closing: -vn };

  const jn = (-(1 + restitution) * vn) / invSum;
  let va = addScaled3(a.v, n, -jn * invA);
  let vb = addScaled3(b.v, n, jn * invB);

  const rel2 = sub3(vb, va);
  const tangent = sub3(rel2, scale3(n, dot3(rel2, n)));
  const vt = len3(tangent);
  let jt = 0;
  if (vt > 1e-9 && friction > 0) {
    const t = scale3(tangent, 1 / vt);
    jt = Math.min(vt / invSum, friction * jn);
    va = addScaled3(va, t, jt * invA);
    vb = addScaled3(vb, t, -jt * invB);
  }
  return { va, vb, jn, jt, closing: -vn };
}

/** 1D elastic collision, closed form. */
export function elastic1D(m1: number, v1: number, m2: number, v2: number): [number, number] {
  const s = m1 + m2;
  return [((m1 - m2) * v1 + 2 * m2 * v2) / s, ((m2 - m1) * v2 + 2 * m1 * v1) / s];
}

/** 1D collision with coefficient of restitution e. */
export function collide1D(m1: number, v1: number, m2: number, v2: number, e: number): [number, number] {
  const s = m1 + m2;
  const p = m1 * v1 + m2 * v2;
  return [(p + m2 * e * (v2 - v1)) / s, (p + m1 * e * (v1 - v2)) / s];
}

export const momentum = (m: number, v: V3): V3 => scale3(v, m);
export const kineticEnergy = (m: number, v: V3): number => 0.5 * m * dot3(v, v);
/** Rotational kinetic energy about a principal axis: ½ I ω². */
export const rotationalEnergy = (inertia: number, omega: number): number => 0.5 * inertia * omega * omega;
/** Gravitational potential energy relative to y = 0, for gravity along −Y with magnitude g. */
export const potentialEnergy = (m: number, g: number, y: number): number => m * Math.abs(g) * y;

export function totalMomentum(bodies: ContactBody[]): V3 {
  let p = { x: 0, y: 0, z: 0 };
  for (const b of bodies) if (Number.isFinite(b.mass)) p = add3(p, momentum(b.mass, b.v));
  return p;
}

/** Restitution from a drop test: e = √(h_bounce / h_drop). */
export const restitutionFromBounce = (dropHeight: number, bounceHeight: number): number =>
  dropHeight > 0 ? Math.sqrt(Math.max(0, bounceHeight) / dropHeight) : 0;

/** Rebound height after one bounce: h' = e² h. */
export const bounceHeight = (dropHeight: number, e: number): number => e * e * dropHeight;
