import { miss, type Hit } from "./types.ts";
import { add, dot, len, mul, sub, type V } from "../math/vec2.ts";

/** Discrete circle-circle. Squared distance, no sqrt until a hit is confirmed. */
export function overlapCircleCircle(c1: V, r1: number, c2: V, r2: number): Hit {
  const d = sub(c1, c2);
  const dist2 = dot(d, d);
  const R = r1 + r2;
  const dots = [
    { k: "|Δ|²", v: dist2 },
    { k: "R²", v: R * R },
  ];
  if (dist2 > R * R) return miss(dots);
  const dist = Math.sqrt(dist2);
  const n = dist > 1e-8 ? mul(d, 1 / dist) : { x: 1, y: 0 };
  return {
    hit: true,
    overlapped: R - dist > 1e-3,
    t: 0,
    n,
    point: add(c2, mul(n, r2)),
    pen: R - dist,
    feature: "radius",
    dots,
  };
}

/**
 * Swept circle vs circle. Relative motion of A, B treated as still.
 * |c1 + v t − c2|² = (r1+r2)² → A t² + B t + C = 0.
 */
export function sweepCircleCircle(c1: V, r1: number, c2: V, r2: number, vel: V): Hit {
  const R = r1 + r2;
  const d = sub(c1, c2);
  const A = dot(vel, vel);
  const B = 2 * dot(d, vel);
  const C = dot(d, d) - R * R;
  const dots = [
    { k: "v·v", v: A },
    { k: "Δ·v", v: dot(d, vel) },
    { k: "|Δ|²", v: dot(d, d) },
    { k: "R²", v: R * R },
  ];

  if (C <= 0) {
    const dist = len(d);
    const n = dist > 1e-8 ? mul(d, 1 / dist) : { x: 1, y: 0 };
    return {
      hit: true,
      overlapped: true,
      t: 0,
      n,
      point: add(c2, mul(n, r2)),
      pen: R - dist,
      feature: "radius",
      dots,
    };
  }
  if (A < 1e-10) return miss(dots);
  const disc = B * B - 4 * A * C;
  dots.push({ k: "disc", v: disc });
  if (disc < 0) return miss(dots);
  const sqrtD = Math.sqrt(disc);
  const t0 = (-B - sqrtD) / (2 * A);
  const t1 = (-B + sqrtD) / (2 * A);
  const t = t0 >= 0 ? t0 : t1;
  if (t < 0 || t > 1) return miss(dots);
  const ct = add(c1, mul(vel, t));
  const delta = sub(ct, c2);
  const dist = len(delta);
  const n = dist > 1e-8 ? mul(delta, 1 / dist) : { x: 1, y: 0 };
  dots.push({ k: "t", v: t });
  return {
    hit: true,
    overlapped: false,
    t,
    n,
    point: add(c2, mul(n, r2)),
    pen: 0,
    feature: "radius",
    dots,
  };
}
