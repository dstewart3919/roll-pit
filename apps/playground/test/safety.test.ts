/** Regression tests for the Forces-tab crash: stale Rapier bodies poison the world. */
import assert from "node:assert/strict";
import { before, test } from "node:test";
import RAPIER from "@dimforge/rapier3d-compat";
import { isAlive, POISON } from "../src/lab/safe.ts";

const R = RAPIER;
before(async () => {
  await R.init();
});

test("touching a removed body poisons the whole world (why every access goes through isAlive)", () => {
  const w = new R.World({ x: 0, y: -9.81, z: 0 });
  const b = w.createRigidBody(R.RigidBodyDesc.dynamic());
  w.createCollider(R.ColliderDesc.ball(0.3), b);
  w.step();
  w.removeRigidBody(b);
  assert.throws(() => b.translation(), POISON);
  // After one bad call even fresh bodies are unusable.
  assert.throws(() => {
    const c = w.createRigidBody(R.RigidBodyDesc.dynamic());
    w.createCollider(R.ColliderDesc.ball(0.3), c);
    w.step();
  }, POISON);
});

test("contains() is fooled by slot reuse; isAlive() is not", () => {
  const w = new R.World({ x: 0, y: -9.81, z: 0 });
  const a = w.createRigidBody(R.RigidBodyDesc.dynamic());
  assert.equal(isAlive(w, a), true);
  w.removeRigidBody(a);
  assert.equal(isAlive(w, a), false);
  const b = w.createRigidBody(R.RigidBodyDesc.dynamic());
  assert.equal(w.bodies.contains(a.handle), true, "Rapier reports the stale handle as present");
  assert.equal(isAlive(w, a), false, "identity check sees through the reused slot");
  assert.equal(isAlive(w, b), true);
});

test("isAlive is false, not a crash, once the world is freed", () => {
  const w = new R.World({ x: 0, y: -9.81, z: 0 });
  const a = w.createRigidBody(R.RigidBodyDesc.dynamic());
  w.free();
  assert.equal(isAlive(w, a), false);
});
