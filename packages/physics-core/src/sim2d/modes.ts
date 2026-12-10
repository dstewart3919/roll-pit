import type { Mode } from "../collision2d/types.ts";

export type ModeInfo = {
  id: Mode;
  label: string;
  blurb: string;
  formula: string[];
  shape: { label: string; min: number; max: number; step: number; unit: string };
};

export const MODES: ModeInfo[] = [
  {
    id: "radius",
    label: "Radius",
    blurb: "Two circles. Compare squared distance to the summed radii. The swept test is a quadratic along the step.",
    formula: ["|c₁ − c₂|² ≤ (r₁ + r₂)²", "A t² + B t + C = 0", "A = v·v    B = 2 Δ·v    C = |Δ|² − R²"],
    shape: { label: "Target radius", min: 8, max: 64, step: 1, unit: "px" },
  },
  {
    id: "aabb",
    label: "Axis-aligned box",
    blurb: "Overlap on both axes. Swept: expand the static box by the mover, then ray-slab the center.",
    formula: ["overlap on x and on y", "tNear = max(tx, ty)", "tFar = min(far slabs)", "hit when tNear ≤ tFar and tNear ≤ 1"],
    shape: { label: "Wall thickness", min: 2, max: 80, step: 1, unit: "px" },
  },
  {
    id: "oobb",
    label: "Oriented box",
    blurb: "Separating axis theorem on both boxes' face normals. Swept SAT takes the latest axis entry as the time of impact.",
    formula: ["project both boxes on each normal", "a gap on any axis means miss", "TOI = max tEnter", "normal = the axis that entered last"],
    shape: { label: "Wall angle", min: -1.2, max: 1.2, step: 0.01, unit: "rad" },
  },
  {
    id: "plane",
    label: "Plane dot product",
    blurb: "A thin sheet, not a solid half-space. Signed distance is a dot. A discrete sample can land on the other side.",
    formula: ["s = n·p − n·p₀", "contact when |s| = r", "t = (r − s) / (n·v)", "only while n·v is closing"],
    shape: { label: "Plane angle", min: -1.1, max: 1.1, step: 0.01, unit: "rad" },
  },
  {
    id: "mesh",
    label: "Triangle mesh",
    blurb: "Still dots. Barycentric weights for the interior, an edge parameter along each boundary, and the same radius quadratic swept against those edges.",
    formula: ["bary u, v, w from edge dots", "edge t = (p−a)·(b−a) / |b−a|²", "reject the hit if t leaves the segment", "earliest edge or vertex wins"],
    shape: { label: "Wall thickness", min: 2, max: 48, step: 1, unit: "px" },
  },
];

export function modeInfo(id: Mode): ModeInfo {
  return MODES.find((m) => m.id === id) ?? MODES[0];
}
