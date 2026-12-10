import type { RigidBody, World } from "@dimforge/rapier3d-compat";

/**
 * Rapier safety rules. Breaking either one froze the lab.
 *
 * 1. Never call a method on a body that has been removed. Rapier's WASM traps ("unreachable")
 *    and the world's internal sets stay borrowed, so every later call fails with
 *    "recursive use of an object detected". The whole simulation is dead.
 * 2. Do not trust `world.bodies.contains(handle)` for an old handle. Rapier reuses slots, and
 *    `contains` and `getRigidBody` match on the slot index, so a stale handle reports `true`
 *    and resolves to whatever body now lives in that slot.
 *
 * Identity is the reliable test: the body object Rapier hands back for the handle must be the
 * very object you are holding.
 */
export function isAlive(world: World | null | undefined, body: RigidBody | null | undefined): body is RigidBody {
  if (!world || !body) return false;
  try {
    return world.getRigidBody(body.handle) === body;
  } catch {
    // The world itself was freed (scene switch): nothing in it is alive.
    return false;
  }
}

/** Messages Rapier's WASM produces once a world is poisoned. */
export const POISON = /recursive use of an object|unreachable|null pointer passed to rust|memory access out of bounds|already borrowed/i;
