/**
 * Headless integration tests: real Rapier (the version the app ships), the
 * same station config, the same force systems, and the same pill step the
 * browser runs. Each test checks the engine against physics-core's closed-form
 * prediction.
 */
import assert from "node:assert/strict";
import { before, test } from "node:test";
import RAPIER, { type RigidBody, type World } from "@dimforge/rapier3d-compat";
import {
  DEFAULT_MOTOR,
  INERTIA_FACTOR,
  collide1D,
  createMotorState,
  pendulumPeriodExact,
  rollingAcceleration,
  simulateTrajectory,
  slidingAcceleration,
  softenedOrbitSpeed,
  timeFromRest,
  type RollerKind,
} from "@rollpit/physics-core";
import { BASE_DT, CCD_LANE, CONVEYOR, FAN, POOL, SOLVER_ITERATIONS, WELL } from "../src/lab/config.ts";
import { clearBodyCache } from "../src/lab/bodies.ts";
import { BELT_VELOCITY, conveyorSystem, fanSystem, poolSystem, WELL_CENTER, wellSystem } from "../src/lab/systems.ts";
import { stepPill } from "../src/lab/pillStep.ts";

const R = RAPIER;
const G = 18;

before(async () => {
  await R.init();
});

function world(g = G): World {
  const w = new R.World({ x: 0, y: -g, z: 0 });
  w.timestep = BASE_DT;
  clearBodyCache();
  return w;
}

function ground(w: World, friction = 1) {
  const b = w.createRigidBody(R.RigidBodyDesc.fixed());
  w.createCollider(R.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(friction), b);
  return b;
}

const quatX = (a: number) => ({ x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) });

// ───────────── Character ─────────────

/** Same controller settings as the pill in src/pit/player.tsx. */
function makePill(w: World, x: number, y: number, z: number) {
  const body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
  const collider = w.createCollider(R.ColliderDesc.capsule(0.48, 0.34), body);
  const controller = w.createCharacterController(0.05);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setMaxSlopeClimbAngle(DEFAULT_MOTOR.maxSlope);
  controller.setMinSlopeSlideAngle((56 * Math.PI) / 180);
  controller.setSlideEnabled(true);
  controller.setNormalNudgeFactor(0.005);
  return { world: w, body, collider, controller, motor: createMotorState() };
}

const idle = { moveX: 0, moveZ: 0, yaw: 0, sprint: false, jump: false };

test("pill rides moving platforms of any size from any start height, without drift", () => {
  for (const [hx, hz] of [[0.95, 0.7], [3, 3]] as const) {
    for (const lift of [0, 0.06]) {
      for (const motion of ["const", "sin"] as const) {
        const w = world();
        ground(w);
        const plat = w.createRigidBody(R.RigidBodyDesc.kinematicVelocityBased().setTranslation(0, 0.28, 0));
        w.createCollider(R.ColliderDesc.cuboid(hx, 0.1, hz), plat);
        const pill = makePill(w, 0, 0.38 + 0.82 + 0.05 + lift, 0);
        let phase = 0;
        let ref: number | null = null;
        let worst = 0;
        for (let i = 0; i < 300; i += 1) {
          // Same order as the app: the platform sets its velocity for this step, then the pill steps.
          phase += 0.65 * BASE_DT;
          const target = motion === "const" ? (i + 1) * BASE_DT : Math.sin(phase) * 1.6;
          plat.setLinvel({ x: 0, y: 0, z: (target - plat.translation().z) / BASE_DT }, true);
          stepPill({ ...pill, input: idle, cfg: DEFAULT_MOTOR, dt: BASE_DT, footOffset: 0.82 });
          w.step();
          const gap = plat.translation().z - pill.body.translation().z;
          if (i === 30) ref = gap;
          if (ref !== null) worst = Math.max(worst, Math.abs(gap - ref));
        }
        assert.ok(pill.motor.grounded, "still standing on it");
        assert.ok(worst < 0.03, `${hx}×${hz} +${lift} ${motion}: drift ${worst.toFixed(3)} m`);
      }
    }
  }
});

test("pill walking off a ledge onto a conveyor is carried at belt speed", () => {
  const w = world();
  ground(w);
  const belt = w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, 0.15, 0));
  const c = w.createCollider(R.ColliderDesc.cuboid(6, 0.15, 1), belt);
  const pill = makePill(w, -4, 0.3 + 0.82 + 0.05, 0);
  const surfaces = new Map([[c.handle, BELT_VELOCITY]]);
  for (let i = 0; i < 20; i += 1) {
    stepPill({ ...pill, input: idle, cfg: DEFAULT_MOTOR, dt: BASE_DT, footOffset: 0.82, surfaceVelocity: surfaces });
    w.step();
  }
  const x0 = pill.body.translation().x;
  for (let i = 0; i < 60; i += 1) {
    stepPill({ ...pill, input: idle, cfg: DEFAULT_MOTOR, dt: BASE_DT, footOffset: 0.82, surfaceVelocity: surfaces });
    w.step();
  }
  const v = pill.body.translation().x - x0;
  assert.ok(Math.abs(v - CONVEYOR.speed) < 0.1, `moved ${v.toFixed(3)} m in 1 s, belt ${CONVEYOR.speed}`);
});

test("a spinning kinematic edge pushes the pill but does not drag it sideways", () => {
  const w = world();
  ground(w);
  const pill = makePill(w, 0, 0.82 + 0.05, 0);
  // A wall sliding past tangentially (along z), touching the pill on +x. Rapier's controller alone drags the pill along with it.
  const wall = w.createRigidBody(R.RigidBodyDesc.kinematicVelocityBased().setTranslation(0.34 + 0.06 + 0.1, 1, 0));
  w.createCollider(R.ColliderDesc.cuboid(0.1, 1, 2), wall);
  for (let i = 0; i < 40; i += 1) {
    wall.setLinvel({ x: 0, y: 0, z: 3 }, true);
    stepPill({ ...pill, input: { ...idle, moveX: 1 }, cfg: DEFAULT_MOTOR, dt: BASE_DT, footOffset: 0.82 });
    w.step();
  }
  assert.ok(Math.abs(pill.body.translation().z) < 0.02, `no drag, z = ${pill.body.translation().z.toFixed(3)}`);
  assert.ok(pill.body.translation().x < 0.12, "and still blocked by it");

  // A wall closing in along its normal does push.
  const w2 = world();
  ground(w2);
  const p2 = makePill(w2, 0, 0.82 + 0.05, 0);
  const pusher = w2.createRigidBody(R.RigidBodyDesc.kinematicVelocityBased().setTranslation(0.6, 1, 0));
  w2.createCollider(R.ColliderDesc.cuboid(0.1, 1, 2), pusher);
  for (let i = 0; i < 60; i += 1) {
    pusher.setLinvel({ x: -1, y: 0, z: 0 }, true);
    stepPill({ ...p2, input: idle, cfg: DEFAULT_MOTOR, dt: BASE_DT, footOffset: 0.82 });
    w2.step();
  }
  const clearance = pusher.translation().x - 0.1 - (p2.body.translation().x + 0.34);
  assert.ok(p2.body.translation().x < -0.6 && clearance > -0.02, `pushed to x ${p2.body.translation().x.toFixed(2)}, clearance ${clearance.toFixed(3)}`);
});

// ───────────── Materials ─────────────

test("ice uses the Min rule and the bounce pad the Max rule", () => {
  for (const [rule, expectIce] of [[undefined, false], [R.CoefficientCombineRule.Min, true]] as const) {
    const w = world();
    const g = w.createRigidBody(R.RigidBodyDesc.fixed());
    const d = R.ColliderDesc.cuboid(20, 0.06, 20).setFriction(0.02);
    if (rule !== undefined) d.setFrictionCombineRule(rule);
    w.createCollider(d, g);
    const box = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 0.31, 0).setLinvel(4, 0, 0));
    w.createCollider(R.ColliderDesc.cuboid(0.25, 0.25, 0.25).setFriction(0.65), box);
    for (let i = 0; i < 60; i += 1) w.step();
    const slid = box.translation().x;
    assert.equal(slid > 3.5, expectIce, `rule ${rule}: slid ${slid.toFixed(2)} m`);
  }
  const w = world();
  const g = w.createRigidBody(R.RigidBodyDesc.fixed());
  w.createCollider(R.ColliderDesc.cuboid(5, 0.08, 5).setRestitution(0.96).setRestitutionCombineRule(R.CoefficientCombineRule.Max), g);
  const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 3, 0));
  w.createCollider(R.ColliderDesc.ball(0.3).setRestitution(0.34), b);
  let peak = 0;
  let up = false;
  let prev = 0;
  for (let i = 0; i < 180; i += 1) {
    w.step();
    const vy = b.linvel().y;
    if (prev < 0 && vy > 0) up = true;
    if (up) peak = Math.max(peak, b.translation().y);
    prev = vy;
  }
  const drop = 3 - 0.38;
  assert.ok(peak - 0.38 > 0.85 * drop, `rebound ${(peak - 0.38).toFixed(2)} of ${drop.toFixed(2)} m`);
});

test("CCD lane: the uncapped shot tunnels, the CCD shot stops", () => {
  for (const ccd of [true, false]) {
    const w = world();
    const wall = w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(CCD_LANE.wallX, CCD_LANE.y, 15.4));
    w.createCollider(R.ColliderDesc.cuboid(CCD_LANE.wallHalf, 0.85, 1.15), wall);
    const s = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(CCD_LANE.startX, CCD_LANE.y, 15.4).setCcdEnabled(ccd).setGravityScale(0.2));
    w.createCollider(R.ColliderDesc.ball(CCD_LANE.shotRadius).setMass(1.1).setRestitution(0.45), s);
    w.step();
    s.setLinvel({ x: CCD_LANE.speed, y: 0, z: 0 }, true);
    for (let i = 0; i < 30; i += 1) w.step();
    assert.equal(s.translation().x > CCD_LANE.wallX, !ccd, `ccd=${ccd} x=${s.translation().x.toFixed(2)}`);
  }
});

// ───────────── Mechanics ─────────────

test("incline: blocks below tan θ slide at g(sin θ − μ cos θ), above it they hold", () => {
  const th = (30 * Math.PI) / 180;
  for (const mu of [0.3, 0.5, 0.7]) {
    const w = world();
    const ramp = w.createRigidBody(R.RigidBodyDesc.fixed().setRotation(quatX(th)));
    w.createCollider(R.ColliderDesc.cuboid(3, 0.15, 30).setFriction(1), ramp);
    const n = { x: 0, y: Math.cos(th), z: Math.sin(th) };
    const h = 0.22;
    const box = w.createRigidBody(R.RigidBodyDesc.dynamic().setRotation(quatX(th)).setTranslation(n.x * (0.15 + h), n.y * (0.15 + h), n.z * (0.15 + h)));
    w.createCollider(R.ColliderDesc.cuboid(h, h, h).setDensity(800).setFriction(mu).setFrictionCombineRule(R.CoefficientCombineRule.Min), box);
    for (let i = 0; i < 20; i += 1) w.step();
    const p0 = box.translation();
    for (let i = 0; i < 60; i += 1) w.step();
    const p1 = box.translation();
    const down = { x: 0, y: -Math.sin(th), z: Math.cos(th) };
    const v = ((p1.x - p0.x) * down.x + (p1.y - p0.y) * down.y + (p1.z - p0.z) * down.z) / 1;
    const a = slidingAcceleration(G, th, mu);
    if (a === 0) assert.ok(Math.abs(v) < 0.02, `μ ${mu} holds, moved ${v.toFixed(3)}`);
    else {
      // Distance over 1 s after a 20-step start: s = v₀ t + ½ a t², with v₀ = a·20dt.
      const t0 = 20 * BASE_DT;
      const expect = a * t0 + 0.5 * a;
      assert.ok(Math.abs(v - expect) / expect < 0.06, `μ ${mu}: moved ${v.toFixed(3)} m, expected ${expect.toFixed(3)}`);
    }
  }
});

function racer(w: World, kind: RollerKind, th: number, x: number) {
  const r = 0.3;
  const m = 2;
  const hh = 0.12;
  const k = INERTIA_FACTOR[kind];
  const wheel = kind === "solidCylinder" || kind === "hoop";
  const n = { x: 0, y: Math.cos(th), z: Math.sin(th) };
  const lift = 0.16 + r + 0.01;
  let rot = quatX(th);
  if (wheel) {
    // Cylinder axis along X: rotate +90° about Z, then tilt with the slope.
    const qz = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    const a = rot;
    rot = {
      w: a.w * qz.w - a.x * qz.x - a.y * qz.y - a.z * qz.z,
      x: a.w * qz.x + a.x * qz.w + a.y * qz.z - a.z * qz.y,
      y: a.w * qz.y - a.x * qz.z + a.y * qz.w + a.z * qz.x,
      z: a.w * qz.z + a.x * qz.y - a.y * qz.x + a.z * qz.w,
    };
  }
  const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setRotation(rot).setTranslation(x, n.y * lift, n.z * lift).setCanSleep(false));
  let inertia: { x: number; y: number; z: number };
  if (kind === "solidCylinder") inertia = { x: (m * (3 * r * r + 4 * hh * hh)) / 12, y: k * m * r * r, z: (m * (3 * r * r + 4 * hh * hh)) / 12 };
  else if (kind === "hoop") inertia = { x: 0.5 * m * r * r + (m * 4 * hh * hh) / 12, y: m * r * r, z: 0.5 * m * r * r + (m * 4 * hh * hh) / 12 };
  else if (kind === "block") inertia = { x: 0.1, y: 0.1, z: 0.1 };
  else inertia = { x: k * m * r * r, y: k * m * r * r, z: k * m * r * r };
  const shape = kind === "block" ? R.ColliderDesc.cuboid(r, r, r).setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min) : wheel ? R.ColliderDesc.cylinder(hh, r).setFriction(1) : R.ColliderDesc.ball(r).setFriction(1);
  shape.setMassProperties(m, { x: 0, y: 0, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 });
  w.createCollider(shape, b);
  return b;
}

test("rolling race: finish times match a = g sin θ / (1 + k), and the order follows k", () => {
  const th = (12 * Math.PI) / 180;
  const kinds: RollerKind[] = ["block", "solidSphere", "solidCylinder", "hollowSphere", "hoop"];
  const w = world();
  const ramp = w.createRigidBody(R.RigidBodyDesc.fixed().setRotation(quatX(th)));
  w.createCollider(R.ColliderDesc.cuboid(10, 0.16, 30).setFriction(1), ramp);
  const bodies = kinds.map((k, i) => racer(w, k, th, (i - 2) * 1.5));
  const starts = bodies.map((b) => ({ ...b.translation() }));
  const down = { x: 0, y: -Math.sin(th), z: Math.cos(th) };
  const d = 5;
  const done: (number | null)[] = kinds.map(() => null);
  for (let i = 1; i <= 600 && done.some((x) => x === null); i += 1) {
    w.step();
    bodies.forEach((b, j) => {
      if (done[j] !== null) return;
      const p = b.translation();
      const s = (p.x - starts[j]!.x) * down.x + (p.y - starts[j]!.y) * down.y + (p.z - starts[j]!.z) * down.z;
      if (s >= d) done[j] = i * BASE_DT;
    });
  }
  kinds.forEach((k, j) => {
    const pred = timeFromRest(d, rollingAcceleration(G, th, INERTIA_FACTOR[k]));
    assert.ok(done[j] !== null && Math.abs(done[j]! - pred) / pred < 0.04, `${k}: ${done[j]?.toFixed(3)} s vs ${pred.toFixed(3)} s`);
  });
  const order = [...kinds].sort((a, b) => done[kinds.indexOf(a)]! - done[kinds.indexOf(b)]!);
  assert.deepEqual(order, kinds);
});

test("pendulum on a revolute joint keeps the exact period", () => {
  const L = 1.4;
  const amp = (16 * Math.PI) / 180;
  const w = world();
  const hook = w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, 4, 0));
  const bob = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 4 - L * Math.cos(amp), L * Math.sin(amp)).setCanSleep(false));
  w.createCollider(R.ColliderDesc.ball(0.12).setMassProperties(1, { x: 0, y: 0, z: 0 }, { x: 1e-4, y: 1e-4, z: 1e-4 }, { x: 0, y: 0, z: 0, w: 1 }), bob);
  w.createImpulseJoint(R.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: L * Math.cos(amp), z: -L * Math.sin(amp) }, { x: 1, y: 0, z: 0 }), hook, bob, true);
  const crossings: number[] = [];
  let prev = bob.translation().z;
  for (let i = 1; i <= 60 * 12; i += 1) {
    w.step();
    const z = bob.translation().z;
    if (prev > 0 && z <= 0) crossings.push(i * BASE_DT - (z / (z - prev)) * BASE_DT);
    prev = z;
  }
  const periods = crossings.slice(1).map((t, i) => t - crossings[i]!);
  const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
  const pred = pendulumPeriodExact(L, G, amp);
  assert.ok(Math.abs(mean - pred) / pred < 0.01, `period ${mean.toFixed(4)} s vs ${pred.toFixed(4)} s`);
});

test("collision track: momentum is conserved and outcomes match collide1D", () => {
  for (const [mA, mB, e] of [[2, 2, 1], [6, 2, 1], [2, 2, 0], [1, 5, 1]] as const) {
    const w = world();
    const mk = (x: number, m: number, v: number) => {
      const b = w.createRigidBody(
        R.RigidBodyDesc.dynamic().setTranslation(x, 1, 0).setLinvel(v, 0, 0).setGravityScale(0).enabledTranslations(true, false, false).lockRotations().setCcdEnabled(true),
      );
      w.createCollider(
        R.ColliderDesc.cuboid(0.3, 0.25, 0.3)
          .setMass(m)
          .setFriction(0)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min)
          .setRestitution(e)
          .setRestitutionCombineRule(e >= 1 ? R.CoefficientCombineRule.Max : R.CoefficientCombineRule.Min),
        b,
      );
      return b;
    };
    const a = mk(-3, mA, 4);
    const b = mk(0.6, mB, 0);
    for (let i = 0; i < 90; i += 1) w.step();
    const [pa, pb] = collide1D(mA, 4, mB, 0, e);
    const va = a.linvel().x;
    const vb = b.linvel().x;
    const p = mA * va + mB * vb;
    assert.ok(Math.abs(p - mA * 4) < 0.02 * mA * 4, `momentum ${p.toFixed(3)} vs ${mA * 4}`);
    assert.ok(Math.abs(va - pa) < 0.12 && Math.abs(vb - pb) < 0.12, `m ${mA}/${mB} e ${e}: got ${va.toFixed(2)}, ${vb.toFixed(2)}; expected ${pa.toFixed(2)}, ${pb.toFixed(2)}`);
  }
});

// ───────────── Forces ─────────────

test("launcher: Rapier's flight matches physics-core's prediction step for step, with and without drag", () => {
  for (const drag of [false, true]) {
    const w = world();
    ground(w, 0.8);
    w.numSolverIterations = SOLVER_ITERATIONS;
    const r = 0.18;
    const m = 1.2;
    const area = Math.PI * r * r;
    const rho = 1.225 * 18;
    const p0 = { x: 0, y: 1.2, z: 0 };
    const v0 = { x: 0, y: 13 * Math.sin(0.7), z: -13 * Math.cos(0.7) };
    const k = (0.5 * rho * 0.47 * area) / m;
    const pred = simulateTrajectory(p0, v0, {
      g: { x: 0, y: -G, z: 0 },
      dt: BASE_DT,
      floorY: r,
      substeps: SOLVER_ITERATIONS,
      extra: drag ? (_x, v) => { const s = Math.hypot(v.x, v.y, v.z); return { x: -k * s * v.x, y: -k * s * v.y, z: -k * s * v.z }; } : undefined,
    });
    const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p0.x, p0.y, p0.z).setLinvel(v0.x, v0.y, v0.z).setCcdEnabled(true));
    w.createCollider(R.ColliderDesc.ball(r).setMass(m), b);
    let worst = 0;
    // Compare every in-flight sample (the last predicted point is the interpolated touchdown).
    for (let i = 1; i < pred.points.length - 1; i += 1) {
      if (drag) {
        const v = b.linvel();
        const s = Math.hypot(v.x, v.y, v.z);
        b.applyImpulse({ x: -k * s * v.x * m * BASE_DT, y: -k * s * v.y * m * BASE_DT, z: -k * s * v.z * m * BASE_DT }, true);
      }
      w.step();
      const t = b.translation();
      const p = pred.points[i]!;
      worst = Math.max(worst, Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z));
    }
    assert.ok(worst < 1e-3, `drag=${drag}: worst in-flight error ${(worst * 1000).toFixed(3)} mm`);
  }
});

function ballIn(w: World, x: number, y: number, z: number, radius: number, density: number) {
  const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCanSleep(false));
  w.createCollider(R.ColliderDesc.ball(radius).setDensity(density), b);
  return b;
}

test("fan: a beach ball hovers where wind speed equals its terminal velocity; steel drops", () => {
  const w = world();
  ground(w);
  const [fx, , fz] = FAN.position;
  const beach = ballIn(w, fx, 2, fz, 0.42, 8);
  const steel = ballIn(w, fx + 0.3, 3, fz, 0.22, 7850);
  const ys: number[] = [];
  for (let i = 0; i < 60 * 10; i += 1) {
    fanSystem(w, BASE_DT);
    w.step();
    if (i > 60 * 6) ys.push(beach.translation().y);
  }
  const mass = 8 * (4 / 3) * Math.PI * 0.42 ** 3;
  const vt = Math.sqrt((2 * mass * G) / (FAN.airDensity * 0.47 * Math.PI * 0.42 ** 2));
  const hover = FAN.height * (1 - vt / FAN.speed);
  const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
  assert.ok(Math.abs(mean - hover) < 0.35, `hovers at ${mean.toFixed(2)} m, predicted ${hover.toFixed(2)} m`);
  assert.ok(steel.translation().y < 0.3, "steel sits on the fan");
});

test("pool: bodies float with ρ/ρ_water of their volume under; steel sinks", () => {
  const w = world();
  ground(w);
  const [cx, , cz] = POOL.center;
  const pineSize = 0.34;
  const pine = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(cx - 1, 2, cz).setCanSleep(false));
  w.createCollider(R.ColliderDesc.cuboid(pineSize, pineSize, pineSize).setDensity(500), pine);
  const beach = ballIn(w, cx + 1, 2, cz, 0.38, 20);
  const iceBall = ballIn(w, cx, 2, cz + 1.2, 0.3, 917);
  const steel = ballIn(w, cx, 2, cz - 1.2, 0.22, 7850);
  for (let i = 0; i < 60 * 12; i += 1) {
    poolSystem(w, BASE_DT, G);
    w.step();
  }
  const boxFrac = (POOL.surfaceY - (pine.translation().y - pineSize)) / (2 * pineSize);
  assert.ok(Math.abs(boxFrac - 0.5) < 0.05, `pine ${(boxFrac * 100).toFixed(0)}% under`);
  const sphereFrac = (b: RigidBody, r: number) => {
    const depth = POOL.surfaceY - b.translation().y;
    const h = Math.min(2 * r, Math.max(0, r + depth));
    return (Math.PI * h * h * (3 * r - h)) / 3 / ((4 / 3) * Math.PI * r ** 3);
  };
  assert.ok(Math.abs(sphereFrac(beach, 0.38) - 0.02) < 0.03, `beach ball ${(sphereFrac(beach, 0.38) * 100).toFixed(1)}%`);
  assert.ok(Math.abs(sphereFrac(iceBall, 0.3) - 0.917) < 0.05, `ice ${(sphereFrac(iceBall, 0.3) * 100).toFixed(1)}%`);
  assert.ok(steel.translation().y < 0.3, "steel on the bottom");
});

test("pool: cell buoyancy rights a tilted plank and floats it flat at half depth", () => {
  const w = world();
  ground(w);
  const [cx, , cz] = POOL.center;
  const h = { x: 0.9, y: 0.08, z: 0.3 };
  const tilt = (35 * Math.PI) / 180;
  const plank = w.createRigidBody(
    R.RigidBodyDesc.dynamic().setTranslation(cx, POOL.surfaceY + 0.3, cz).setRotation({ x: 0, y: 0, z: Math.sin(tilt / 2), w: Math.cos(tilt / 2) }).setCanSleep(false),
  );
  w.createCollider(R.ColliderDesc.cuboid(h.x, h.y, h.z).setDensity(500), plank);
  for (let i = 0; i < 60 * 10; i += 1) {
    poolSystem(w, BASE_DT, G);
    w.step();
  }
  const q = plank.rotation();
  // Local up after rotation: y component of the rotated (0,1,0).
  const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
  const roll = (Math.acos(Math.min(1, Math.abs(upY))) * 180) / Math.PI;
  assert.ok(roll < 4, `plank settles flat, tilt ${roll.toFixed(1)}°`);
  const under = (POOL.surfaceY - (plank.translation().y - h.y)) / (2 * h.y);
  assert.ok(Math.abs(under - 0.5) < 0.08, `half submerged, ${(under * 100).toFixed(0)}%`);
});

test("gravity well: a moon launched at the softened orbit speed keeps its radius", () => {
  const w = world();
  const r = 2.4;
  const v = softenedOrbitSpeed(WELL.gm, r, WELL.softening);
  const c = WELL_CENTER;
  const moon = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(c.x + r, c.y, c.z).setLinvel(0, 0, v).setGravityScale(0).setCanSleep(false));
  w.createCollider(R.ColliderDesc.ball(0.2).setDensity(500), moon);
  let worst = 0;
  for (let i = 0; i < 60 * 8; i += 1) {
    wellSystem(w, BASE_DT);
    w.step();
    const p = moon.translation();
    worst = Math.max(worst, Math.abs(Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - r));
  }
  assert.ok(worst / r < 0.03, `radius drift ${((worst / r) * 100).toFixed(2)}%`);
});

test("conveyor: a crate reaches belt speed", () => {
  const w = world();
  ground(w);
  const [cx, cy, cz] = CONVEYOR.center;
  const belt = w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(cx, cy, cz));
  w.createCollider(R.ColliderDesc.cuboid(CONVEYOR.halfX, CONVEYOR.halfY, CONVEYOR.halfZ).setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min), belt);
  const crate = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(cx - CONVEYOR.halfX + 0.6, cy + CONVEYOR.halfY + 0.29, cz).setCanSleep(false));
  w.createCollider(R.ColliderDesc.cuboid(0.28, 0.28, 0.28).setDensity(500).setFriction(0.7), crate);
  for (let i = 0; i < 60; i += 1) {
    conveyorSystem(w, BASE_DT);
    w.step();
  }
  assert.ok(Math.abs(crate.linvel().x - CONVEYOR.speed) < 0.25, `crate ${crate.linvel().x.toFixed(2)} m/s`);
});
