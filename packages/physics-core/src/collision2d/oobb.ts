import { miss, type Hit } from "./types.ts";
import { add, dot, mul, sub, type V } from "../math/vec2.ts";

export type Oobb = { p: V; hx: number; hy: number; rot: number };

export function axesOf(b: Oobb): { x: V; y: V } {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  return { x: { x: c, y: s }, y: { x: -s, y: c } };
}

export function oobbCorners(b: Oobb): V[] {
  const { x, y } = axesOf(b);
  const wx = mul(x, b.hx);
  const wy = mul(y, b.hy);
  return [
    add(b.p, add(wx, wy)),
    add(b.p, add(mul(wx, -1), wy)),
    add(b.p, sub(mul(wx, -1), wy)),
    add(b.p, sub(wx, wy)),
  ];
}

function project(b: Oobb, axis: V): { min: number; max: number } {
  const { x, y } = axesOf(b);
  const c = dot(b.p, axis);
  const r = b.hx * Math.abs(dot(x, axis)) + b.hy * Math.abs(dot(y, axis));
  return { min: c - r, max: c + r };
}

function uniqueAxes(a: Oobb, b: Oobb): V[] {
  const aa = axesOf(a);
  const bb = axesOf(b);
  return [aa.x, aa.y, bb.x, bb.y];
}

/** SAT. A gap on any face normal means separated. The smallest overlap is the MTV. */
export function overlapOobb(a: Oobb, b: Oobb): Hit {
  let best = Number.POSITIVE_INFINITY;
  let axis = { x: 1, y: 0 };
  const dots: { k: string; v: number }[] = [];
  let i = 0;
  for (const ax of uniqueAxes(a, b)) {
    const pa = project(a, ax);
    const pb = project(b, ax);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    dots.push({ k: `axis ${i} ·`, v: overlap });
    i += 1;
    if (overlap <= 0) return miss(dots);
    if (overlap < best) {
      best = overlap;
      axis = ax;
    }
  }
  if (dot(sub(a.p, b.p), axis) < 0) axis = mul(axis, -1);
  // Contact point: the corner of A pushed deepest into B (least along the normal).
  let point = a.p;
  let low = Number.POSITIVE_INFINITY;
  for (const c of oobbCorners(a)) {
    const d = dot(c, axis);
    if (d < low - 1e-9) {
      low = d;
      point = c;
    } else if (Math.abs(d - low) <= 1e-9) {
      point = mul(add(point, c), 0.5);
    }
  }
  return {
    hit: true,
    overlapped: best > 1e-3,
    t: 0,
    n: axis,
    point: { ...point },
    pen: best,
    feature: "oobb",
    dots,
  };
}

/**
 * Swept SAT. On each face normal, the projected intervals give an entry and exit
 * time. TOI is the latest entry. The axis that produced it is the contact normal.
 */
export function sweepOobb(a: Oobb, b: Oobb, vel: V): Hit {
  let tEnter = Number.NEGATIVE_INFINITY;
  let tExit = Number.POSITIVE_INFINITY;
  let nEnter: V = { x: 0, y: 1 };
  const dots: { k: string; v: number }[] = [];
  let i = 0;

  for (const axis of uniqueAxes(a, b)) {
    const pa = project(a, axis);
    const pb = project(b, axis);
    const vn = dot(vel, axis);
    dots.push({ k: `n${i}·v`, v: vn });
    i += 1;
    if (Math.abs(vn) < 1e-9) {
      if (pa.max < pb.min || pb.max < pa.min) return miss(dots);
      continue;
    }
    let t1 = (pb.min - pa.max) / vn;
    let t2 = (pb.max - pa.min) / vn;
    let face = mul(axis, -1);
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
      face = axis;
    }
    if (t1 > tEnter) {
      tEnter = t1;
      nEnter = face;
    }
    if (t2 < tExit) tExit = t2;
    if (tEnter > tExit || tExit < 0) return miss(dots);
  }

  dots.push({ k: "tEnter", v: tEnter }, { k: "tExit", v: tExit });
  if (tEnter > 1) return miss(dots);
  if (tEnter < 0) {
    const ov = overlapOobb(a, b);
    return ov.hit ? { ...ov, dots: [...dots, ...ov.dots] } : miss(dots);
  }
  if (dot(nEnter, vel) > 0) nEnter = mul(nEnter, -1);
  return {
    hit: true,
    overlapped: false,
    t: tEnter,
    n: nEnter,
    point: add(a.p, mul(vel, tEnter)),
    pen: 0,
    feature: "oobb",
    dots,
  };
}
