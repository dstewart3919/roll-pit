import { ShapeType, type Collider, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { CD } from "@rollpit/physics-core";

/**
 * Rapier adapter: the physical facts force systems need about a body (size, drag, and the shape it
 * displaces), read from its first collider. This is the seam between engine-agnostic
 * physics-core and one backend. A different backend only needs its own version of this file.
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
};

const cache = new Map<number, BodyInfo | null>();
export const clearBodyCache = () => cache.clear();

function fromCollider(c: Collider): BodyInfo | null {
  const t = c.shapeType();
  if (t === ShapeType.Ball) {
    const r = c.radius();
    return { shape: "sphere", radius: r, half: { x: r, y: r, z: r }, volume: (4 / 3) * Math.PI * r ** 3, area: Math.PI * r * r, cd: CD.sphere };
  }
  if (t === ShapeType.Cuboid || t === ShapeType.RoundCuboid) {
    const h = c.halfExtents();
    const r = Math.cbrt(h.x * h.y * h.z);
    return { shape: "box", radius: Math.hypot(h.x, h.y, h.z), half: { x: h.x, y: h.y, z: h.z }, volume: 8 * h.x * h.y * h.z, area: 4 * r * r, cd: CD.cube };
  }
  if (t === ShapeType.Cylinder || t === ShapeType.Cone || t === ShapeType.Capsule) {
    const r = c.radius();
    const hh = c.halfHeight();
    return { shape: "box", radius: Math.hypot(r, hh), half: { x: r, y: hh, z: r }, volume: Math.PI * r * r * 2 * hh, area: 2 * r * hh, cd: CD.cylinderSide };
  }
  // Hulls and meshes: approximate by the collider's volume as a sphere.
  const mass = c.mass();
  const density = c.density();
  const vol = density > 0 ? mass / density : 0.1;
  const r = Math.cbrt((3 * vol) / (4 * Math.PI));
  return { shape: "sphere", radius: r, half: { x: r, y: r, z: r }, volume: vol, area: Math.PI * r * r, cd: CD.sphere };
}

/** Physical facts for a dynamic body, cached per handle. Compound bodies use their first collider. */
export function bodyInfo(body: RigidBody): BodyInfo | null {
  const h = body.handle;
  let info = cache.get(h);
  if (info === undefined) {
    info = body.numColliders() > 0 ? fromCollider(body.collider(0)) : null;
    cache.set(h, info);
  }
  return info;
}

/** Every awake-able dynamic body in the world. */
export function forEachDynamic(world: World, fn: (b: RigidBody) => void) {
  world.forEachRigidBody((b) => {
    if (b.isDynamic()) fn(b);
  });
}

/**
 * True mass: the sum of the colliders' masses. Rapier recomputes a body's mass lazily, inside
 * `step`, so on a body's first step `body.mass()` is stale (a 1.2 kg shell reads 0.024 kg). An
 * impulse sized for the real mass then gets divided by the stale one, and the first drag kick
 * fired the shell backwards at 36 m/s.
 */
export function bodyMass(body: RigidBody): number {
  let m = 0;
  for (let i = 0; i < body.numColliders(); i += 1) m += body.collider(i).mass();
  return m;
}

/**
 * Apply a force for one step as an impulse. Rapier's `addForce` persists across steps, this does not.
 * The impulse is rescaled by Rapier's current mass ÷ true mass, so the velocity change is F·dt / m_true
 * even before Rapier has updated the body's mass.
 */
export function applyForceForStep(body: RigidBody, f: { x: number; y: number; z: number }, dt: number) {
  applyImpulseTrue(body, { x: f.x * dt, y: f.y * dt, z: f.z * dt });
}

/** Apply an impulse as if the body already had its true mass. */
export function applyImpulseTrue(body: RigidBody, j: { x: number; y: number; z: number }) {
  const internal = body.mass();
  const real = bodyMass(body);
  if (!(internal > 0) || !(real > 0)) return;
  const k = internal / real;
  body.applyImpulse({ x: j.x * k, y: j.y * k, z: j.z * k }, true);
}
