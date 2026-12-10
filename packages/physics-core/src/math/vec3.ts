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
