import type { V3 } from "@rollpit/physics-core";

/** Collider handle → world-space top of a one-way slab. Solid only from above. */
export const oneWayTop = new Map<number, number>();

/**
 * Collider handle → surface velocity for static colliders that move their surface
 * (conveyor belts, treadmills). The character motor treats it like a moving floor,
 * and the conveyor force system treats it as belt speed.
 */
export const surfaceVelocity = new Map<number, V3>();
