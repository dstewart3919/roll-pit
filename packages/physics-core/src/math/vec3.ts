/**
 * Plain-object 3D vectors. Structural type, so Rapier's `{x,y,z}`, three.js
 * `Vector3`, and engine-native vectors can all be passed in without copying.
 * Every function returns a new object and never mutates its inputs.
 */
export type V3 = { x: number; y: number; z: number };

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const ZERO3: Readonly<V3> = Object.freeze({ x: 0, y: 0, z: 0 });
export const UP: Readonly<V3> = Object.freeze({ x: 0, y: 1, z: 0 });

export const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale3 = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addScaled3 = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot3 = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross3 = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const lenSq3 = (a: V3): number => dot3(a, a);
export const len3 = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export const dist3 = (a: V3, b: V3): number => len3(sub3(a, b));

export function norm3(a: V3): V3 {
  const l = len3(a);
  return l < 1e-12 ? { x: 0, y: 0, z: 0 } : scale3(a, 1 / l);
}

/** Component of `a` along unit vector `n`. */
export const project3 = (a: V3, n: V3): V3 => scale3(n, dot3(a, n));
/** Component of `a` perpendicular to unit vector `n`. */
export const reject3 = (a: V3, n: V3): V3 => sub3(a, project3(a, n));

export const lerp3 = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

export function clampLen3(a: V3, max: number): V3 {
  const l = len3(a);
  return l > max && l > 0 ? scale3(a, max / l) : { ...a };
}

export const copy3 = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z });
export const near3 = (a: V3, b: V3, eps = 1e-9): boolean =>
  Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs(a.z - b.z) <= eps;

// ───────────── Allocation-free variants ─────────────
// Same math, written into a caller-owned `out`. Use these in per-body, per-step loops: a
// steady stream of short-lived vectors makes the garbage collector pause between frames.
// `out` may alias an input.

export function set3(out: V3, x: number, y: number, z: number): V3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}
export function copy3To(out: V3, a: V3): V3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}
export function add3To(out: V3, a: V3, b: V3): V3 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  out.z = a.z + b.z;
  return out;
}
export function sub3To(out: V3, a: V3, b: V3): V3 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  out.z = a.z - b.z;
  return out;
}
export function scale3To(out: V3, a: V3, s: number): V3 {
  out.x = a.x * s;
  out.y = a.y * s;
  out.z = a.z * s;
  return out;
}
export function addScaled3To(out: V3, a: V3, b: V3, s: number): V3 {
  out.x = a.x + b.x * s;
  out.y = a.y + b.y * s;
  out.z = a.z + b.z * s;
  return out;
}
export function cross3To(out: V3, a: V3, b: V3): V3 {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}
/** Rotate v by unit quaternion q (x, y, z, w) into out. */
export function rotate3To(out: V3, v: V3, q: { x: number; y: number; z: number; w: number }): V3 {
  // t = 2 (q.xyz × v); v' = v + w t + q.xyz × t
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  out.x = v.x + q.w * tx + (q.y * tz - q.z * ty);
  out.y = v.y + q.w * ty + (q.z * tx - q.x * tz);
  out.z = v.z + q.w * tz + (q.x * ty - q.y * tx);
  return out;
}
