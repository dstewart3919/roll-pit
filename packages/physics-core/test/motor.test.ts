import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createMotorState,
  DEFAULT_MOTOR,
  kinematicDisplacement,
  motorPostStep,
  motorPreStep,
  summarizeContacts,
  wishVelocity,
  type MotorContact,
  type MotorInput,
} from "../src/index.ts";

const idle: MotorInput = { moveX: 0, moveZ: 0, yaw: 0, sprint: false, jump: false };
const floor = (extra: Partial<MotorContact> = {}): MotorContact => ({ normal: { x: 0, y: 1, z: 0 }, friction: 0.9, restitution: 0.1, ...extra });
const dt = 1 / 60;

test("wish velocity: W is −Z at yaw 0, D is +X, diagonals are not faster", () => {
  const w = wishVelocity({ ...idle, moveZ: 1 }, 6);
  assert.ok(Math.abs(w.x) < 1e-12 && Math.abs(w.z + 6) < 1e-12);
  const d = wishVelocity({ ...idle, moveX: 1 }, 6);
  assert.ok(Math.abs(d.x - 6) < 1e-12 && Math.abs(d.z) < 1e-12);
  const diag = wishVelocity({ ...idle, moveX: 1, moveZ: 1 }, 6);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.z) - 6) < 1e-9);
});

test("jump fires on the press edge only, and gravity integrates in the air", () => {
  const s = createMotorState();
  s.grounded = true;
  s.wasGrounded = true;
  const a = motorPreStep(s, { ...idle, jump: true }, DEFAULT_MOTOR, dt);
  assert.equal(s.jumped, true);
  assert.equal(s.vy, DEFAULT_MOTOR.jumpSpeed);
  assert.equal(a.snap, false, "no ground snap during a jump");
  motorPostStep(s, [], a.desired, a.desired, DEFAULT_MOTOR, dt);
  assert.equal(s.grounded, false);
  motorPreStep(s, { ...idle, jump: true }, DEFAULT_MOTOR, dt);
  assert.equal(s.jumped, false, "holding jump does not re-fire");
  assert.ok(Math.abs(s.vy - (DEFAULT_MOTOR.jumpSpeed - DEFAULT_MOTOR.gravity * dt)) < 1e-12);
});

test("steep faces and sideways edges are walls, not floors", () => {
  const steep = (49 * Math.PI) / 180;
  const n = { x: Math.sin(steep), y: Math.cos(steep), z: 0 };
  assert.equal(summarizeContacts([{ normal: n, friction: 1, restitution: 0 }], DEFAULT_MOTOR.maxSlope).floor, false);
  const ok = (47 * Math.PI) / 180;
  assert.equal(summarizeContacts([{ normal: { x: Math.sin(ok), y: Math.cos(ok), z: 0 }, friction: 1, restitution: 0 }], DEFAULT_MOTOR.maxSlope).floor, true);
  assert.equal(summarizeContacts([{ normal: { x: 0, y: -1, z: 0 }, friction: 1, restitution: 0 }], DEFAULT_MOTOR.maxSlope).ceiling, true);
});

test("ice eases toward the stick instead of snapping", () => {
  const s = createMotorState();
  s.grounded = true;
  s.grip = 0.02;
  motorPreStep(s, { ...idle, moveX: 1 }, DEFAULT_MOTOR, dt);
  assert.ok(s.slide.x > 0 && s.slide.x < DEFAULT_MOTOR.walkSpeed * 0.1, `slide ${s.slide.x}`);
  const g = createMotorState();
  g.grounded = true;
  g.grip = 0.9;
  motorPreStep(g, { ...idle, moveX: 1 }, DEFAULT_MOTOR, dt);
  assert.equal(g.slide.x, DEFAULT_MOTOR.walkSpeed);
});

test("bounce pad fires only on a landing from the air", () => {
  const pad = floor({ restitution: 0.96 });
  const s = createMotorState();
  s.vy = -8;
  const a = motorPreStep(s, idle, DEFAULT_MOTOR, dt);
  motorPostStep(s, [pad], a.desired, a.desired, DEFAULT_MOTOR, dt);
  assert.equal(s.bounced, true);
  assert.ok(s.vy > 7 && s.vy <= DEFAULT_MOTOR.bounceMaxSpeed);
  const w = createMotorState();
  w.grounded = true;
  w.wasGrounded = true;
  const b = motorPreStep(w, { ...idle, moveX: 1 }, DEFAULT_MOTOR, dt);
  motorPostStep(w, [pad], b.desired, b.desired, DEFAULT_MOTOR, dt);
  assert.equal(w.bounced, false, "walking onto the pad does not launch");
});

test("ceiling cancels upward speed and keeps only intended horizontal travel", () => {
  const s = createMotorState();
  s.vy = 5;
  const desired = { x: 0.1, y: 0.08, z: 0 };
  const moved = motorPostStep(s, [{ normal: { x: 0, y: -1, z: 0 }, friction: 1, restitution: 0 }], desired, { x: 0.05, y: 0.02, z: 0.07 }, DEFAULT_MOTOR, dt);
  assert.equal(s.vy, 0);
  assert.equal(moved.y, 0);
  assert.equal(moved.z, 0, "no skating sideways along the underside");
  assert.ok(Math.abs(moved.x - 0.05) < 1e-12);
});

test("moving platform carries, spinning edge pushes without dragging", () => {
  const plat = { x: 0, y: 0, z: 1.2 };
  const s = createMotorState();
  s.grounded = true;
  s.wasGrounded = true;
  let a = motorPreStep(s, idle, DEFAULT_MOTOR, dt);
  motorPostStep(s, [floor({ surfaceVelocity: plat })], a.desired, a.desired, DEFAULT_MOTOR, dt);
  a = motorPreStep(s, idle, DEFAULT_MOTOR, dt);
  assert.ok(Math.abs(a.carry.z - 1.2 * dt) < 1e-12, "floor velocity becomes next step's carry");
  assert.ok(Math.abs(a.desired.z) < 1e-12, "and stays out of the slide query");

  const edgeN = { x: -1, y: 0, z: 0 };
  const dragOnly = kinematicDisplacement({ normal: edgeN, friction: 1, restitution: 0, surfaceVelocity: { x: 0, y: 0, z: 3 } }, false, dt);
  assert.deepEqual(dragOnly, { x: 0, y: 0, z: 0 }, "tangential edge speed does not drag");
  const pushing = kinematicDisplacement({ normal: edgeN, friction: 1, restitution: 0, surfaceVelocity: { x: -2, y: 0, z: 3 } }, false, dt);
  assert.ok(Math.abs(pushing.x + 2 * dt) < 1e-12 && pushing.z === 0, "only the closing component pushes");
  const leaving = kinematicDisplacement({ normal: edgeN, friction: 1, restitution: 0, surfaceVelocity: { x: 2, y: 0, z: 0 } }, false, dt);
  assert.deepEqual(leaving, { x: 0, y: 0, z: 0 }, "a receding wall does not pull");
});

test("jumping off a moving platform keeps its momentum", () => {
  const s = createMotorState();
  s.grounded = true;
  s.wasGrounded = true;
  s.carry = { x: 0, y: 0, z: 2 };
  motorPreStep(s, { ...idle, jump: true }, DEFAULT_MOTOR, dt);
  assert.ok(Math.abs(s.slide.z - 2) < 0.1, `inherited ${s.slide.z}`);
});
