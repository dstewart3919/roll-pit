import { miss, type Hit } from "./types.ts";
import { add, dot, mul, sub, type V } from "../math/vec2.ts";

/** Thin plane: n·x = d. Collision is a sheet, not a solid half-space — a step can land on the other side. */
export type Plane = { p: V; n: V };

export function planeFromAngle(p: V, ang: number): Plane {
  return { p, n: { x: -Math.cos(ang), y: Math.sin(ang) } };
}

function signed(c: V, plane: Plane): number {
  return dot(plane.n, sub(c, plane.p));
}

export function overlapCirclePlane(c: V, r: number, plane: Plane): Hit {
  const s = signed(c, plane);
  const n = s >= 0 ? plane.n : mul(plane.n, -1);
  const abs = Math.abs(s);
  const dots = [
    { k: "n·p", v: dot(plane.n, c) },
    { k: "n·p₀", v: dot(plane.n, plane.p) },
    { k: "s", v: s },
  ];
  if (abs > r) return miss(dots);
  return {
    hit: true,
    overlapped: r - abs > 1e-3,
    t: 0,
    n,
    point: add(c, mul(n, -abs)),
    pen: r - abs,
    feature: "plane",
    dots,
  };
}

/** t = (r − s) / (n·v) when the center is moving toward the sheet. */
export function sweepCirclePlane(c: V, r: number, vel: V, plane: Plane): Hit {
  const s = signed(c, plane);
  const side = s >= 0 ? 1 : -1;
  const n = mul(plane.n, side);
  const sd = s * side;
  const vn = dot(n, vel);
  const dots = [
    { k: "n·p", v: dot(n, c) },
    { k: "s", v: sd },
    { k: "n·v", v: vn },
  ];

  if (sd <= r) {
    return {
      hit: true,
      overlapped: true,
      t: 0,
      n,
      point: add(c, mul(n, -sd)),
      pen: r - sd,
      feature: "plane",
      dots,
    };
  }
  if (vn >= -1e-8) return miss(dots);
  const t = (r - sd) / vn;
  dots.push({ k: "t", v: t });
  if (t < 0 || t > 1) return miss(dots);
  const ct = add(c, mul(vel, t));
  return {
    hit: true,
    overlapped: false,
    t,
    n,
    point: add(ct, mul(n, -r)),
    pen: 0,
    feature: "plane",
    dots,
  };
}
