import { add, cross, dot, len, mul, sub, type V } from "../math/vec2.ts";
import type { Aabb } from "./aabb.ts";
import type { Plane } from "./plane.ts";

/**
 * 2D ray casts: line of sight, hitscan weapons, mouse picking, ground probes.
 * A ray is `origin + dir · t` for `t` in [0, maxT]. `dir` need not be unit
 * length; `t` is measured in multiples of it.
 */
export type RayHit = { t: number; point: V; n: V } | null;

/** Ray vs circle: |o + d t − c|² = r². Starting inside reports t = 0 with the normal pointing out. */
export function rayCircle(o: V, d: V, c: V, r: number, maxT = Infinity): RayHit {
  const m = sub(o, c);
  const a = dot(d, d);
  if (a < 1e-12) return null;
  const b = dot(m, d);
  const cc = dot(m, m) - r * r;
  if (cc <= 0) {
    const l = len(m);
    return { t: 0, point: { ...o }, n: l > 1e-9 ? mul(m, 1 / l) : { x: 1, y: 0 } };
  }
  if (b > 0) return null;
  const disc = b * b - a * cc;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  if (t < 0 || t > maxT) return null;
  const point = add(o, mul(d, t));
  return { t, point, n: mul(sub(point, c), 1 / r) };
}

/** Ray vs axis-aligned box (slab method). */
export function rayAabb(o: V, d: V, box: Aabb, maxT = Infinity): RayHit {
  let tmin = 0;
  let tmax = maxT;
  let n: V = { x: 0, y: 0 };
  const axes = [
    { o: o.x, d: d.x, lo: box.p.x - box.hx, hi: box.p.x + box.hx, nx: 1, ny: 0 },
    { o: o.y, d: d.y, lo: box.p.y - box.hy, hi: box.p.y + box.hy, nx: 0, ny: 1 },
  ];
  for (const ax of axes) {
    if (Math.abs(ax.d) < 1e-12) {
      if (ax.o < ax.lo || ax.o > ax.hi) return null;
      continue;
    }
    let t1 = (ax.lo - ax.o) / ax.d;
    let t2 = (ax.hi - ax.o) / ax.d;
    let sign = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      n = { x: ax.nx * sign, y: ax.ny * sign };
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return { t: tmin, point: add(o, mul(d, tmin)), n };
}

/** Ray vs segment ab. The normal faces the ray's origin. */
export function raySegment(o: V, d: V, a: V, b: V, maxT = Infinity): RayHit {
  const e = sub(b, a);
  const denom = cross(d, e);
  if (Math.abs(denom) < 1e-12) return null;
  const ao = sub(a, o);
  const t = cross(ao, e) / denom;
  const u = cross(ao, d) / denom;
  if (t < 0 || t > maxT || u < 0 || u > 1) return null;
  const el = len(e);
  let n = { x: -e.y / el, y: e.x / el };
  if (dot(n, d) > 0) n = mul(n, -1);
  return { t, point: add(o, mul(d, t)), n };
}

/** Ray vs infinite line (the plane's sheet). */
export function rayPlane(o: V, d: V, plane: Plane, maxT = Infinity): RayHit {
  const dn = dot(plane.n, d);
  if (Math.abs(dn) < 1e-12) return null;
  const t = dot(plane.n, sub(plane.p, o)) / dn;
  if (t < 0 || t > maxT) return null;
  const n = dn > 0 ? mul(plane.n, -1) : plane.n;
  return { t, point: add(o, mul(d, t)), n };
}

/** Ray vs closed polygon (any winding). Returns the nearest edge hit. */
export function rayPolygon(o: V, d: V, pts: V[], maxT = Infinity): RayHit {
  let best: RayHit = null;
  for (let i = 0; i < pts.length; i += 1) {
    const h = raySegment(o, d, pts[i]!, pts[(i + 1) % pts.length]!, best ? best.t : maxT);
    if (h && (!best || h.t < best.t)) best = h;
  }
  return best;
}
