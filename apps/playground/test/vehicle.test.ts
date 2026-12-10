/** Headless checks for the ray-cast buggy: suspension sag, engine acceleration, braking, steering. */
import assert from "node:assert/strict";
import { before, test } from "node:test";
import RAPIER, { type World } from "@dimforge/rapier3d-compat";
import { BASE_DT, BUGGY, buggySag } from "../src/lab/config.ts";
import { createBuggy, driveBuggy } from "../src/lab/vehicle.ts";

const R = RAPIER;
const G = 18;
before(async () => {
  await R.init();
});

function setup() {
  const w = new R.World({ x: 0, y: -G, z: 0 });
  w.timestep = BASE_DT;
  const g = w.createRigidBody(R.RigidBodyDesc.fixed());
  w.createCollider(R.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(0, -0.5, 0).setFriction(1), g);
  const chassis = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 1.0, 0).setCanSleep(false));
  const [hx, hy, hz] = BUGGY.half;
  w.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setMass(BUGGY.mass), chassis);
  const v = createBuggy(w, chassis);
  return { w, chassis, v };
}
const run = (w: World, v: ReturnType<typeof createBuggy>, n: number, input = { throttle: 0, steer: 0, brake: false }) => {
  for (let i = 0; i < n; i += 1) {
    driveBuggy(v, input, BASE_DT);
    w.step();
  }
};

test("buggy settles on all four wheels with the predicted suspension sag", () => {
  const { w, v } = setup();
  run(w, v, 180);
  for (let i = 0; i < 4; i += 1) assert.ok(v.wheelIsInContact(i), `wheel ${i} on the ground`);
  const sag = BUGGY.restLength - (v.wheelSuspensionLength(0) ?? 0);
  const pred = buggySag(G);
  assert.ok(Math.abs(sag - pred) < 0.35 * pred + 0.01, `sag ${sag.toFixed(3)} m, predicted ${pred.toFixed(3)} m`);
});

test("engine force accelerates at about F/m, and the brake stops it", () => {
  const { w, chassis, v } = setup();
  run(w, v, 120);
  const x0 = chassis.translation().x;
  run(w, v, 60, { throttle: 1, steer: 0, brake: false });
  const speed = v.currentVehicleSpeed();
  const a = speed / 1;
  const pred = (BUGGY.engineForce * 4) / BUGGY.mass;
  assert.ok(chassis.translation().x > x0 + 1, "drives forward along local +X");
  assert.ok(a > 0.6 * pred && a < 1.2 * pred, `accel ${a.toFixed(2)} m/s², F/m = ${pred.toFixed(2)}`);
  run(w, v, 120, { throttle: 0, steer: 0, brake: true });
  assert.ok(Math.abs(v.currentVehicleSpeed()) < 0.5, `braked to ${v.currentVehicleSpeed().toFixed(2)} m/s`);
});

test("positive steer turns left: toward −Z when driving +X with +Y up (right = forward × up = +Z)", () => {
  const { w, chassis, v } = setup();
  run(w, v, 120);
  run(w, v, 120, { throttle: 0.6, steer: 1, brake: false });
  assert.ok(chassis.translation().z < -1, `turned left, z = ${chassis.translation().z.toFixed(2)}`);
});
