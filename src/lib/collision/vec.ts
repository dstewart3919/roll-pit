export type V = { x: number; y: number };

export const v = (x = 0, y = 0): V => ({ x, y });

export const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: V, s: number): V => ({ x: a.x * s, y: a.y * s });
export const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y;
export const cross = (a: V, b: V): number => a.x * b.y - a.y * b.x;
export const len2 = (a: V): number => dot(a, a);
export const len = (a: V): number => Math.hypot(a.x, a.y);

export function norm(a: V): V {
  const l = len(a);
  return l < 1e-8 ? { x: 0, y: 0 } : mul(a, 1 / l);
}

export function perp(a: V): V {
  return { x: -a.y, y: a.x };
}

export function rot(a: V, ang: number): V {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}

export function clamp(n: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, n));
}

export function fromAngle(ang: number, mag = 1): V {
  return { x: Math.cos(ang) * mag, y: Math.sin(ang) * mag };
}
