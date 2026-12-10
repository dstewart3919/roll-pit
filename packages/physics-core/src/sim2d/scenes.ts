import { outwardNormal, triCentroid, type Edge, type Tri } from "../collision2d/mesh.ts";
import type { Mode } from "../collision2d/types.ts";
import type { V } from "../math/vec2.ts";
import { PRESET } from "./constants.ts";

export type Mover = {
  p: V;
  v: V;
  aim: number;
  r: number;
  hx: number;
  hy: number;
  rot: number;
};

export type CircleBody = { p: V; r: number };
export type BoxBody = { p: V; hx: number; hy: number; rot: number };

export type ContactEvent = {
  kind: "hit" | "tunnel";
  t: number;
  n: V;
  point: V;
  pen: number;
  feature: string;
  dots: { k: string; v: number }[];
  from: V;
  to: V;
};

export type Sim = {
  mode: Mode;
  mover: Mover;
  circles: CircleBody[];
  boxes: BoxBody[];
  planeP: V;
  planeAng: number;
  wallX: number;
  wallT: number;
  tris: Tri[];
  edges: Edge[];
  running: boolean;
  launched: boolean;
  tunneled: boolean;
  time: number;
  trail: { p: V; gap: boolean }[];
  dots: { k: string; v: number }[];
  last: ContactEvent | null;
  first: ContactEvent | null;
};

function moverAt(p: V, r: number, hx: number, hy: number, rot: number): Mover {
  return { p: { ...p }, v: { x: 0, y: 0 }, aim: 0, r, hx, hy, rot };
}

function edge(a: V, b: V, inside: V, id: string): Edge {
  return { a, b, n: outwardNormal(a, b, inside), id };
}

export function rebuildMesh(sim: Sim) {
  const x0 = sim.wallX;
  const x1 = sim.wallX + Math.max(2, sim.wallT);
  const y0 = 20;
  const y1 = 200;
  const wallA: Tri = { a: { x: x0, y: y0 }, b: { x: x1, y: y0 }, c: { x: x1, y: y1 } };
  const wallB: Tri = { a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, c: { x: x0, y: y1 } };
  const ramp: Tri = { a: { x: 28, y: 16 }, b: { x: 150, y: 16 }, c: { x: 150, y: 62 } };
  const wallIn = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const rampIn = triCentroid(ramp);
  sim.tris = [wallA, wallB, ramp];
  sim.edges = [
    edge({ x: x0, y: y0 }, { x: x1, y: y0 }, wallIn, "wall base"),
    edge({ x: x1, y: y0 }, { x: x1, y: y1 }, wallIn, "wall right"),
    edge({ x: x1, y: y1 }, { x: x0, y: y1 }, wallIn, "wall top"),
    edge({ x: x0, y: y1 }, { x: x0, y: y0 }, wallIn, "wall left"),
    edge(ramp.a, ramp.b, rampIn, "ramp base"),
    edge(ramp.b, ramp.c, rampIn, "ramp side"),
    edge(ramp.c, ramp.a, rampIn, "ramp slope"),
  ];
}

export function createSim(mode: Mode): Sim {
  const sim: Sim = {
    mode,
    mover: moverAt({ x: 36, y: 112 }, 16, 16, 16, 0),
    circles: [],
    boxes: [],
    planeP: { x: 240, y: 112 },
    planeAng: 0,
    wallX: 230,
    wallT: 8,
    tris: [],
    edges: [],
    running: false,
    launched: false,
    tunneled: false,
    time: 0,
    trail: [],
    dots: [],
    last: null,
    first: null,
  };

  if (mode === "radius") {
    sim.mover = moverAt({ x: 36, y: 112 }, 16, 16, 16, 0);
    sim.circles = [{ p: { x: 250, y: 112 }, r: PRESET.radius.shape }];
  } else if (mode === "aabb") {
    sim.mover = moverAt({ x: 24, y: 112 }, 20, 14, 14, 0);
    sim.boxes = [
      { p: { x: 234, y: 112 }, hx: PRESET.aabb.shape / 2, hy: 90, rot: 0 },
      { p: { x: 200, y: 14 }, hx: 200, hy: 14, rot: 0 },
    ];
  } else if (mode === "oobb") {
    sim.mover = moverAt({ x: 24, y: 118 }, 22, 16, 12, 0.18);
    sim.boxes = [
      { p: { x: 250, y: 118 }, hx: 5, hy: 78, rot: PRESET.oobb.shape },
      { p: { x: 200, y: 16 }, hx: 200, hy: 14, rot: 0 },
    ];
  } else if (mode === "plane") {
    sim.mover = moverAt({ x: 24, y: 112 }, 16, 16, 16, 0);
    sim.planeAng = PRESET.plane.shape;
  } else {
    sim.mover = moverAt({ x: 24, y: 112 }, 16, 16, 16, 0);
    sim.wallT = PRESET.mesh.shape;
    rebuildMesh(sim);
  }

  sim.trail = [{ p: { ...sim.mover.p }, gap: false }];
  return sim;
}

export function applyShape(sim: Sim, shape: number) {
  if (sim.mode === "radius" && sim.circles[0]) sim.circles[0].r = shape;
  if (sim.mode === "aabb" && sim.boxes[0]) sim.boxes[0].hx = Math.max(1, shape) / 2;
  if (sim.mode === "oobb" && sim.boxes[0]) sim.boxes[0].rot = shape;
  if (sim.mode === "plane") sim.planeAng = shape;
  if (sim.mode === "mesh") {
    sim.wallT = Math.max(2, shape);
    rebuildMesh(sim);
  }
}

export function hitsMover(sim: Sim, p: V): boolean {
  const m = sim.mover;
  const dx = p.x - m.p.x;
  const dy = p.y - m.p.y;
  if (sim.mode === "aabb" || sim.mode === "oobb") {
    const c = Math.cos(-m.rot);
    const s = Math.sin(-m.rot);
    const lx = Math.abs(dx * c - dy * s);
    const ly = Math.abs(dx * s + dy * c);
    return lx <= m.hx + 14 && ly <= m.hy + 14;
  }
  return dx * dx + dy * dy <= (m.r + 14) * (m.r + 14);
}
