import { overlapCircleCircle, sweepCircleCircle } from "./radius.ts";
import { miss, prefer, type Hit } from "./types.ts";
import { add, clamp, dot, len, mul, sub, type V } from "../math/vec2.ts";

export type Tri = { a: V; b: V; c: V };
export type Edge = { a: V; b: V; n: V; id: string };

export function triCentroid(t: Tri): V {
  return { x: (t.a.x + t.b.x + t.c.x) / 3, y: (t.a.y + t.b.y + t.c.y) / 3 };
}

/** Outward unit normal of ab, pointing away from a point known to be inside. */
export function outwardNormal(a: V, b: V, inside: V): V {
  const ab = sub(b, a);
  const L = len(ab) || 1;
  let n = { x: -ab.y / L, y: ab.x / L };
  const mid = mul(add(a, b), 0.5);
  if (dot(n, sub(inside, mid)) > 0) n = mul(n, -1);
  return n;
}

/** Barycentric weights from edge dots. Inside when u, v, w ≥ 0. */
export function barycentric(p: V, t: Tri): { u: number; v: number; w: number } {
  const v0 = sub(t.b, t.a);
  const v1 = sub(t.c, t.a);
  const v2 = sub(p, t.a);
  const d00 = dot(v0, v0);
  const d01 = dot(v0, v1);
  const d11 = dot(v1, v1);
  const d20 = dot(v2, v0);
  const d21 = dot(v2, v1);
  const denom = d00 * d11 - d01 * d01;
  if (Math.abs(denom) < 1e-12) return { u: 1, v: 0, w: 0 };
  const inv = 1 / denom;
  const v = (d11 * d20 - d01 * d21) * inv;
  const w = (d00 * d21 - d01 * d20) * inv;
  return { u: 1 - v - w, v, w };
}

export function pointInTri(p: V, t: Tri): boolean {
  const b = barycentric(p, t);
  return b.u >= -1e-4 && b.v >= -1e-4 && b.w >= -1e-4;
}

function closestOnSegment(p: V, a: V, b: V): { point: V; t: number } {
  const ab = sub(b, a);
  const d = dot(ab, ab);
  const t = d < 1e-12 ? 0 : clamp(dot(sub(p, a), ab) / d, 0, 1);
  return { point: add(a, mul(ab, t)), t };
}

/** Push the center out to `radius` past the nearest boundary feature. */
function pushOut(c: V, r: number, point: V, outward: V, feature: string, dots: Hit["dots"]): Hit {
  const rest = add(point, mul(outward, r));
  const corr = sub(rest, c);
  const plen = len(corr);
  const n = plen > 1e-8 ? mul(corr, 1 / plen) : outward;
  const dist = len(sub(c, point));
  return {
    hit: true,
    overlapped: r - dist > 1e-3 || plen > r * 0.5,
    t: 0,
    n,
    point,
    pen: plen,
    feature,
    dots,
  };
}

function overlapEdge(c: V, r: number, e: Edge): Hit {
  const closest = closestOnSegment(c, e.a, e.b);
  if (closest.t <= 1e-4 || closest.t >= 1 - 1e-4) return miss();
  const dist = len(sub(c, closest.point));
  const dots = [
    { k: "edge t", v: closest.t },
    { k: "(p−a)·(b−a)", v: dot(sub(c, e.a), sub(e.b, e.a)) },
  ];
  if (dist > r) return miss(dots);
  return pushOut(c, r, closest.point, e.n, e.id, dots);
}

export function overlapCircleMesh(c: V, r: number, tris: Tri[], edges: Edge[]): Hit {
  let best = miss();
  for (const e of edges) {
    best = prefer(best, overlapEdge(c, r, e));
    const va = overlapCircleCircle(c, r, e.a, 0);
    if (va.hit) best = prefer(best, { ...va, feature: `${e.id} vertex` });
    const vb = overlapCircleCircle(c, r, e.b, 0);
    if (vb.hit) best = prefer(best, { ...vb, feature: `${e.id} vertex` });
  }
  for (const t of tris) {
    if (!pointInTri(c, t)) continue;
    const b = barycentric(c, t);
    const dots = [
      { k: "bary u", v: b.u },
      { k: "bary v", v: b.v },
      { k: "bary w", v: b.w },
    ];
    let nearest: { e: Edge; dist: number; point: V } | null = null;
    for (const e of edges) {
      const cl = closestOnSegment(c, e.a, e.b);
      const dist = len(sub(c, cl.point));
      if (!nearest || dist < nearest.dist) nearest = { e, dist, point: cl.point };
    }
    if (!nearest) continue;
    best = prefer(best, pushOut(c, r, nearest.point, nearest.e.n, "interior", dots));
  }
  return best;
}

function sweepEdge(c: V, r: number, vel: V, e: Edge): Hit {
  let best = miss();
  const va = sweepCircleCircle(c, r, e.a, 0, vel);
  if (va.hit) best = prefer(best, { ...va, feature: `${e.id} vertex` });
  const vb = sweepCircleCircle(c, r, e.b, 0, vel);
  if (vb.hit) best = prefer(best, { ...vb, feature: `${e.id} vertex` });

  const ab = sub(e.b, e.a);
  const L = len(ab);
  if (L < 1e-8) return best;
  const side = dot(e.n, sub(c, e.a));
  const n = side >= 0 ? e.n : mul(e.n, -1);
  const sd = Math.abs(side);
  const vn = dot(n, vel);
  const dots = [
    { k: "n·Δ", v: sd },
    { k: "n·v", v: vn },
    { k: "(b−a)·(b−a)", v: dot(ab, ab) },
  ];

  if (sd <= r) {
    const proj = dot(sub(c, e.a), ab) / (L * L);
    if (proj > 0 && proj < 1) {
      best = prefer(best, {
        hit: true,
        overlapped: true,
        t: 0,
        n,
        point: add(e.a, mul(ab, proj)),
        pen: r - sd,
        feature: e.id,
        dots: [...dots, { k: "edge t", v: proj }],
      });
    }
  } else if (vn < -1e-8) {
    const t = (r - sd) / vn;
    if (t >= 0 && t <= 1) {
      const ct = add(c, mul(vel, t));
      const proj = dot(sub(ct, e.a), ab) / (L * L);
      const row = [...dots, { k: "edge t", v: proj }, { k: "t", v: t }];
      if (proj >= 0 && proj <= 1) {
        best = prefer(best, {
          hit: true,
          overlapped: false,
          t,
          n,
          point: add(e.a, mul(ab, proj)),
          pen: 0,
          feature: e.id,
          dots: row,
        });
      }
    }
  }
  return best;
}

/** Moving circle vs a triangle mesh. Interior uses barycentric dots; edges reuse the radius quadratic. */
export function sweepCircleMesh(c: V, r: number, vel: V, tris: Tri[], edges: Edge[]): Hit {
  const embedded = overlapCircleMesh(c, r, tris, edges);
  if (embedded.hit && embedded.pen > 1e-2) return { ...embedded, t: 0, overlapped: true };
  let best = miss();
  for (const e of edges) best = prefer(best, sweepEdge(c, r, vel, e));
  return best;
}
