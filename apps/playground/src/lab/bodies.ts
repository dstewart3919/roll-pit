import { ShapeType, type Collider, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { boxCells, CD, type V3 } from "@rollpit/physics-core";

/**
 * Rapier adapter: the physical facts force systems need about a body (size, drag, the shape it
 * displaces, its true mass), read from its colliders once and cached. This is the seam between
 * engine-agnostic physics-core and one backend. A different backend only needs its own version
 * of this file.
 */
export type BodyInfo = {
  /** Displacement model for buoyancy. */
  shape: "sphere" | "box";
  radius: number;
  half: { x: number; y: number; z: number };
  volume: number;
  /** Frontal area for drag. */
  area: number;
  cd: number;
  /** Sum of collider masses: correct even before Rapier's first mass update. */
  mass: number;
  /** Local-space buoyancy cells for boxes (3×3×3). */
  cells: V3[] | null;
};

// Keyed by the exact handle value, which includes the slot generation, so a reused slot never
// returns the previous body's facts.
const cache = new Map<number, BodyInfo | null>();
export const clearBodyCache = () => cache.clear();

function colliderMass(body: RigidBody): number {
  let m = 0;
  for (let i = 0; i < body.numColliders(); i += 1) m += body.collider(i).mass();
  return m;
}

function fromCollider(c: Collider, mass: number): BodyInfo | null {
  const t = c.shapeType();
  if (t === ShapeType.Ball) {
    const r = c.radius();
    return { shape: "sphere", radius: r, half: { x: r, y: r, z: r }, volume: (4 / 3) * Math.PI * r ** 3, area: Math.PI * r * r, cd: CD.sphere, mass, cells: null };
  }
  if (t === ShapeType.Cuboid || t === ShapeType.RoundCuboid) {
    const h = c.halfExtents();
    const r = Math.cbrt(h.x * h.y * h.z);
    return { shape: "box", radius: Math.hypot(h.x, h.y, h.z), half: { x: h.x, y: h.y, z: h.z }, volume: 8 * h.x * h.y * h.z, area: 4 * r * r, cd: CD.cube, mass, cells: boxCells(h.x, h.y, h.z, 3) };
  }
  if (t === ShapeType.Cylinder || t === ShapeType.Cone || t === ShapeType.Capsule) {
    const r = c.radius();
    const hh = c.halfHeight();
    return { shape: "box", radius: Math.hypot(r, hh), half: { x: r, y: hh, z: r }, volume: Math.PI * r * r * 2 * hh, area: 2 * r * hh, cd: CD.cylinderSide, mass, cells: boxCells(r, hh, r, 3) };
  }
  // Hulls and meshes: approximate by the collider's volume as a sphere.
  const density = c.density();
  const vol = density > 0 ? c.mass() / density : 0.1;
  const r = Math.cbrt((3 * vol) / (4 * Math.PI));
  return { shape: "sphere", radius: r, half: { x: r, y: r, z: r }, volume: vol, area: Math.PI * r * r, cd: CD.sphere, mass, cells: null };
}

/** Physical facts for a dynamic body, cached per handle. Compound bodies use their first collider's shape. */
export function bodyInfo(body: RigidBody): BodyInfo | null {
  const h = body.handle;
  let info = cache.get(h);
  if (info === undefined) {
    info = body.numColliders() > 0 ? fromCollider(body.collider(0), colliderMass(body)) : null;
    cache.set(h, info);
  }
  return info;
}

/**
 * True mass: the sum of the colliders' masses. Rapier recomputes a body's mass lazily, inside
 * `step`, so on a body's first step `body.mass()` is stale (a 1.2 kg shell reads 0.024 kg). An
 * impulse sized for the real mass then gets divided by the stale one, and the first drag kick
 * fired the shell backwards at 36 m/s.
 */
export function bodyMass(body: RigidBody): number {
  return bodyInfo(body)?.mass ?? colliderMass(body);
}

/** Every dynamic body in the world. Prefer `forEachDynamicInBox` for anything with a region. */
export function forEachDynamic(world: World, fn: (b: RigidBody) => void) {
  world.forEachRigidBody((b) => {
    if (b.isDynamic()) fn(b);
  });
}

const seen = new Set<number>();
const found: RigidBody[] = [];
const qCenter = { x: 0, y: 0, z: 0 };
const qHalf = { x: 0, y: 0, z: 0 };

/**
 * Dynamic bodies with a collider whose bounding box overlaps the given box, found through
 * Rapier's broad-phase tree. Cost scales with what is inside the region, not with the whole
 * world, which matters once a scene holds hundreds of bodies. Each body is visited once even
 * if several of its colliders overlap.
 */
export function forEachDynamicInBox(world: World, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, fn: (b: RigidBody) => void) {
  qCenter.x = cx;
  qCenter.y = cy;
  qCenter.z = cz;
  qHalf.x = hx;
  qHalf.y = hy;
  qHalf.z = hz;
  seen.clear();
  found.length = 0;
  world.collidersWithAabbIntersectingAabb(qCenter, qHalf, (c) => {
    const b = c.parent();
    if (b && b.isDynamic() && !seen.has(b.handle)) {
      seen.add(b.handle);
      found.push(b);
    }
    return true;
  });
  // Callbacks run after the query returns, so they may freely touch the bodies.
  for (let i = 0; i < found.length; i += 1) fn(found[i]!);
  found.length = 0;
}

const imp = { x: 0, y: 0, z: 0 };

/**
 * Apply a force for one step as an impulse. Rapier's `addForce` persists across steps, this does not.
 * The impulse is rescaled by Rapier's current mass ÷ true mass, so the velocity change is F·dt / m_true
 * even before Rapier has updated the body's mass.
 */
export function applyForceForStep(body: RigidBody, f: V3, dt: number) {
  imp.x = f.x * dt;
  imp.y = f.y * dt;
  imp.z = f.z * dt;
  applyImpulseTrue(body, imp);
}

/** Apply an impulse as if the body already had its true mass. */
export function applyImpulseTrue(body: RigidBody, j: V3) {
  const internal = body.mass();
  const real = bodyMass(body);
  if (!(internal > 0) || !(real > 0)) return;
  const k = internal / real;
  imp.x = j.x * k;
  imp.y = j.y * k;
  imp.z = j.z * k;
  body.applyImpulse(imp, true);
}
