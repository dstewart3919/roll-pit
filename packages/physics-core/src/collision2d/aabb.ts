import { miss, type Hit } from "./types.ts";
import { add, mul, type V } from "../math/vec2.ts";

export type Aabb = { p: V; hx: number; hy: number };

function bounds(a: Aabb) {
  return {
    minX: a.p.x - a.hx,
    maxX: a.p.x + a.hx,
    minY: a.p.y - a.hy,
    maxY: a.p.y + a.hy,
  };
}

/** Classic overlap on both axes. Normal is the axis of least penetration. */
export function overlapAabb(a: Aabb, b: Aabb): Hit {
  const A = bounds(a);
  const B = bounds(b);
  const ox = Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX);
  const oy = Math.min(A.maxY, B.maxY) - Math.max(A.minY, B.minY);
  const dots = [
    { k: "overlap x", v: ox },
    { k: "overlap y", v: oy },
  ];
  if (ox <= 0 || oy <= 0) return miss(dots);
  let n: V;
  let pen: number;
  if (ox < oy) {
    n = { x: a.p.x < b.p.x ? -1 : 1, y: 0 };
    pen = ox;
  } else {
    n = { x: 0, y: a.p.y < b.p.y ? -1 : 1 };
    pen = oy;
  }
  const ext = Math.abs(n.x) > 0.5 ? a.hx : a.hy;
  return {
    hit: true,
    overlapped: pen > 1e-3,
    t: 0,
    n,
    point: add(a.p, mul(n, -ext)),
    pen,
    feature: "aabb",
    dots,
  };
}

/**
 * Swept AABB. Expand the static box by the mover's half extents, then ray-slab
 * the mover center. tNear = max(tx, ty), tFar = min of the far slabs.
 */
export function sweepAabb(a: Aabb, b: Aabb, vel: V): Hit {
  const minX = b.p.x - (b.hx + a.hx);
  const maxX = b.p.x + (b.hx + a.hx);
  const minY = b.p.y - (b.hy + a.hy);
  const maxY = b.p.y + (b.hy + a.hy);

  let tNear = Number.NEGATIVE_INFINITY;
  let tFar = Number.POSITIVE_INFINITY;
  let n: V = { x: 0, y: 0 };
  const dots = [
    { k: "vx", v: vel.x },
    { k: "vy", v: vel.y },
  ];

  const axes: { o: number; d: number; min: number; max: number; axis: "x" | "y" }[] = [
    { o: a.p.x, d: vel.x, min: minX, max: maxX, axis: "x" },
    { o: a.p.y, d: vel.y, min: minY, max: maxY, axis: "y" },
  ];

  for (const ax of axes) {
    if (Math.abs(ax.d) < 1e-9) {
      if (ax.o < ax.min || ax.o > ax.max) return miss(dots);
      continue;
    }
    let t1 = (ax.min - ax.o) / ax.d;
    let t2 = (ax.max - ax.o) / ax.d;
    let face: V = ax.axis === "x" ? { x: -1, y: 0 } : { x: 0, y: -1 };
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
      face = ax.axis === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 };
    }
    if (t1 > tNear) {
      tNear = t1;
      n = face;
    }
    if (t2 < tFar) tFar = t2;
    if (tNear > tFar || tFar < 0) return miss(dots);
  }

  dots.push({ k: "tNear", v: tNear }, { k: "tFar", v: tFar });

  if (tNear > 1) return miss(dots);
  if (tNear < 0) {
    const ov = overlapAabb(a, b);
    return ov.hit ? { ...ov, dots: [...dots, ...ov.dots] } : miss(dots);
  }
  const point = add(a.p, mul(vel, tNear));
  return {
    hit: true,
    overlapped: false,
    t: tNear,
    n,
    point,
    pen: 0,
    feature: "aabb",
    dots,
  };
}
