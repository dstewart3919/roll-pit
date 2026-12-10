import type { V } from "../math/vec2.ts";

export type Mode = "radius" | "aabb" | "oobb" | "plane" | "mesh";
export type Solver = "discrete" | "continuous";

export type Dot = { k: string; v: number };

/** Contact from one narrowphase query. `n` points out of the static surface, toward the mover. */
export type Hit = {
  hit: boolean;
  overlapped: boolean;
  t: number;
  n: V;
  point: V;
  pen: number;
  feature: string;
  dots: Dot[];
};

export function miss(dots: Dot[] = []): Hit {
  return {
    hit: false,
    overlapped: false,
    t: Number.POSITIVE_INFINITY,
    n: { x: 0, y: 0 },
    point: { x: 0, y: 0 },
    pen: 0,
    feature: "",
    dots,
  };
}

export function prefer(a: Hit, b: Hit): Hit {
  if (!a.hit) return b;
  if (!b.hit) return a;
  if (a.overlapped !== b.overlapped) return a.overlapped ? a : b;
  if (a.overlapped && b.overlapped) return a.pen >= b.pen ? a : b;
  return a.t <= b.t ? a : b;
}
