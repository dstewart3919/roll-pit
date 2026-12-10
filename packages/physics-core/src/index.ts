/**
 * @rollpit/physics-core
 *
 * Physics math with no engine attached. It has no dependencies and touches no
 * DOM, renderer, or physics backend, so it runs in a browser, in Node, in a
 * worker, or on a game server.
 *
 *   math/        vec2, vec3
 *   collision2d/ narrowphase: circle, AABB, OBB, convex polygon, plane, triangle mesh, ray casts
 *   sim2d/       the Contact workbench simulation (discrete vs continuous)
 *   dynamics/    integrators, forces, contact impulses, projectiles, oscillators, rolling, materials
 *   character/   backend-agnostic kinematic character motor
 */
export * as vec2 from "./math/vec2.ts";
export * from "./math/vec3.ts";
export * from "./collision2d/index.ts";
export * from "./dynamics/integrators.ts";
export * from "./dynamics/forces.ts";
export * from "./dynamics/contact.ts";
export * from "./dynamics/projectile.ts";
export * from "./dynamics/oscillators.ts";
export * from "./dynamics/rolling.ts";
export * from "./dynamics/materials.ts";
export * from "./character/motor.ts";
