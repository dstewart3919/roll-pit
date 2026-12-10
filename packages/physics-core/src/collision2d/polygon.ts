import { add, dot, len, mul, sub, type V } from "../math/vec2.ts";
import { miss, type Hit } from "./types.ts";

/**
 * Convex polygon SAT. It generalizes the oriented-box test to any convex
 * outline (triangles, hexagons, hull-generated sprites). In 2D the face
 * normals of both shapes are the only axes needed.
 */

function axes(pts: V[]): V[] {
  const out: V[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const e = sub(b, a);
    const l = len(e);
    if (l > 1e-12) out.push({ x: -e.y / l, y: e.x / l });
  }
  return out;
}

function project(pts: V[], axis: V): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const p of pts) {
    const d = dot(p, axis);
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

export function centroid(pts: V[]): V {
  let c = { x: 0, y: 0 };
  for (const p of pts) c = add(c, p);
  return mul(c, 1 / Math.max(1, pts.length));
}

/** Signed area (shoelace). Positive for counter-clockwise winding. */
export function polygonArea(pts: V[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/**
 * Overlap of convex polygons A (mover) and B. The normal points from B toward A,
 * the same convention as every other `Hit`. The contact point is A's deepest
 * vertex along the normal.
 */
export function overlapPolygons(a: V[], b: V[]): Hit {
  let best = Infinity;
  let axis: V = { x: 1, y: 0 };
  const dots: { k: string; v: number }[] = [];
  for (const ax of [...axes(a), ...axes(b)]) {
    const pa = project(a, ax);
    const pb = project(b, ax);
    const o = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    dots.push({ k: `axis ${dots.length}`, v: o });
    if (o <= 0) return miss(dots);
    if (o < best) {
      best = o;
      axis = ax;
    }
  }
  if (dot(sub(centroid(a), centroid(b)), axis) < 0) axis = mul(axis, -1);
  let deepest = a[0]!;
  let dmin = Infinity;
  for (const p of a) {
    const d = dot(p, axis);
    if (d < dmin) {
      dmin = d;
      deepest = p;
    }
  }
  return { hit: true, overlapped: best > 1e-3, t: 0, n: axis, point: { ...deepest }, pen: best, feature: "polygon", dots };
}

/** Swept convex polygons: latest entry time across all face normals. A translates by `vel` over t ∈ [0, 1]. */
export function sweepPolygons(a: V[], b: V[], vel: V): Hit {
  let tEnter = -Infinity;
  let tExit = Infinity;
  let n: V = { x: 0, y: 1 };
  const dots: { k: string; v: number }[] = [];
  for (const ax of [...axes(a), ...axes(b)]) {
    const pa = project(a, ax);
    const pb = project(b, ax);
    const vn = dot(vel, ax);
    if (Math.abs(vn) < 1e-12) {
      if (pa.max < pb.min || pb.max < pa.min) return miss(dots);
      continue;
    }
    let t1 = (pb.min - pa.max) / vn;
    let t2 = (pb.max - pa.min) / vn;
    let face = mul(ax, -1);
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      face = ax;
    }
    if (t1 > tEnter) {
      tEnter = t1;
      n = face;
    }
    tExit = Math.min(tExit, t2);
    if (tEnter > tExit || tExit < 0) return miss(dots);
  }
  dots.push({ k: "tEnter", v: tEnter }, { k: "tExit", v: tExit });
  if (tEnter > 1) return miss(dots);
  if (tEnter < 0) return overlapPolygons(a, b);
  if (dot(n, vel) > 0) n = mul(n, -1);
  return { hit: true, overlapped: false, t: tEnter, n, point: add(centroid(a), mul(vel, tEnter)), pen: 0, feature: "polygon", dots };
}

/** Regular n-gon centered at c, for tests and procedural shapes. */
export function regularPolygon(c: V, radius: number, sides: number, rot = 0): V[] {
  return Array.from({ length: sides }, (_, i) => {
    const a = rot + (i / sides) * Math.PI * 2;
    return { x: c.x + Math.cos(a) * radius, y: c.y + Math.sin(a) * radius };
  });
}
