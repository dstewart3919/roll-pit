import { QueryFilterFlags, type Collider, type DynamicRayCastVehicleController, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { BUGGY } from "./config.ts";

/** Build the buggy's wheels on a chassis body. Shared by the scene and the headless test. */
export function createBuggy(world: World, chassis: RigidBody): DynamicRayCastVehicleController {
  const v = world.createVehicleController(chassis);
  const down = { x: 0, y: -1, z: 0 };
  // Axle +Z with suspension −Y makes positive engine force drive along local +X.
  const axle = { x: 0, y: 0, z: 1 };
  BUGGY.wheels.forEach(([x, y, z], i) => {
    v.addWheel({ x, y, z }, down, axle, BUGGY.restLength, BUGGY.wheelRadius);
    v.setWheelSuspensionStiffness(i, BUGGY.stiffness);
    v.setWheelSuspensionCompression(i, BUGGY.compression);
    v.setWheelSuspensionRelaxation(i, BUGGY.relaxation);
    v.setWheelMaxSuspensionTravel(i, BUGGY.maxTravel);
    v.setWheelFrictionSlip(i, BUGGY.frictionSlip);
    v.setWheelSideFrictionStiffness(i, BUGGY.sideFrictionStiffness);
    v.setWheelMaxSuspensionForce(i, BUGGY.maxSuspensionForce);
  });
  return v;
}

export type DriveInput = { throttle: number; steer: number; brake: boolean };

/** One step of driver input. Front wheels steer; all four drive. Throttle below zero reverses. */
export function driveBuggy(v: DynamicRayCastVehicleController, input: DriveInput, dt: number, ignore?: (c: Collider) => boolean) {
  const steer = Math.max(-1, Math.min(1, input.steer)) * BUGGY.maxSteer;
  const force = Math.max(-1, Math.min(1, input.throttle)) * BUGGY.engineForce;
  for (let i = 0; i < v.numWheels(); i += 1) {
    v.setWheelSteering(i, i < 2 ? steer : 0);
    v.setWheelEngineForce(i, input.brake ? 0 : force);
    v.setWheelBrake(i, input.brake ? BUGGY.brake : 0);
  }
  v.updateVehicle(dt, QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore);
}
