import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apexHeight,
  attractorForce,
  boxSubmergedVolume,
  buoyancyForce,
  circularOrbitSpeed,
  collide1D,
  combine,
  contactFriction,
  contactPointVelocity,
  contactRestitution,
  criticalDamping,
  dampedSpringPosition,
  dragAccel,
  elastic1D,
  explicitEuler,
  FixedStepper,
  holdForce,
  kineticEnergy,
  launchAngles,
  levelRange,
  MATERIALS,
  minFrictionToRoll,
  pendulumPeriod,
  pendulumPeriodExact,
  pendulumWaveLengths,
  positionAt,
  quadraticDrag,
  radialImpulse,
  resolveContact,
  rk4,
  rollingAcceleration,
  rollingAngularVelocity,
  semiImplicitEuler,
  simulateTrajectory,
  slidingAcceleration,
  sphereSubmergedVolume,
  springDamperForce,
  springPeriod,
  terminalVelocity,
  timeToHeight,
  totalMomentum,
  velocityToHitInTime,
  velocityVerlet,
  windForce,
  INERTIA_FACTOR,
  blockSlides,
  len3,
  type Accel,
  type Particle,
} from "../src/index.ts";

const close = (a: number, b: number, eps: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg ?? ""} expected ${b}, got ${a} (±${eps})`);

const G = { x: 0, y: -9.81, z: 0 };

test("verlet is exact for constant gravity; euler variants are first order", () => {
  const s0: Particle = { x: { x: 0, y: 0, z: 0 }, v: { x: 3, y: 12, z: 0 } };
  const a: Accel = () => G;
  const dt = 1 / 60;
  let ve = s0;
  let se = s0;
  for (let i = 0; i < 60; i += 1) {
    ve = velocityVerlet(ve, a, i * dt, dt);
    se = semiImplicitEuler(se, a, i * dt, dt);
  }
  const exact = positionAt(s0.x, s0.v, G, 1);
  close(ve.x.y, exact.y, 1e-9, "verlet y");
  close(ve.x.x, exact.x, 1e-9, "verlet x");
  // Semi-implicit Euler overshoots gravity by ½ g dt per second of flight.
  close(se.x.y, exact.y - 0.5 * 9.81 * dt, 1e-9, "semi-implicit bias");
});

test("oscillator energy: explicit euler grows, symplectic stays bounded, rk4 is accurate", () => {
  const k = 40;
  const m = 1;
  const a: Accel = (x) => ({ x: (-k / m) * x.x, y: 0, z: 0 });
  const energy = (s: Particle) => 0.5 * m * s.v.x ** 2 + 0.5 * k * s.x.x ** 2;
  const s0: Particle = { x: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } };
  const E0 = energy(s0);
  const dt = 1 / 60;
  const run = (step: typeof explicitEuler) => {
    let s = s0;
    let maxDev = 0;
    for (let i = 0; i < 600; i += 1) {
      s = step(s, a, i * dt, dt);
      maxDev = Math.max(maxDev, Math.abs(energy(s) - E0) / E0);
    }
    return { s, maxDev };
  };
  const ee = run(explicitEuler);
  const si = run(semiImplicitEuler);
  const vv = run(velocityVerlet);
  const r4 = run(rk4);
  assert.ok(ee.maxDev > 1, `explicit euler should blow up, drift ${ee.maxDev}`);
  assert.ok(si.maxDev < 0.1, `semi-implicit bounded, drift ${si.maxDev}`);
  assert.ok(vv.maxDev < 0.01, `verlet bounded, drift ${vv.maxDev}`);
  assert.ok(r4.maxDev < 1e-4, `rk4 accurate, drift ${r4.maxDev}`);
  // RK4 phase matches the analytic cos(ω t) after 10 s.
  close(r4.s.x.x, Math.cos(Math.sqrt(k / m) * 10), 1e-4, "rk4 phase");
});

test("fixed stepper accumulates, scales time, and caps catch-up", () => {
  const fs = new FixedStepper(1 / 60, 5);
  assert.equal(fs.advance(1 / 60).steps, 1);
  assert.equal(fs.advance(1 / 60, 0.5).steps, 0);
  assert.equal(fs.advance(1 / 60, 0.5).steps, 1);
  assert.equal(fs.advance(0.25).steps, 5);
  assert.ok(fs.acc < 1 / 60);
});

test("projectile closed forms agree with each other and with simulation", () => {
  const v = 20;
  const ang = Math.PI / 4;
  close(levelRange(v, ang, 9.81), (v * v) / 9.81, 1e-9);
  const vy = v * Math.sin(ang);
  close(apexHeight(vy, 9.81), (vy * vy) / (2 * 9.81), 1e-12);
  const t = timeToHeight(0, vy, 9.81, 0)!;
  close(t, (2 * vy) / 9.81, 1e-9);
  const angles = launchAngles(v, 30, 2, 9.81)!;
  for (const th of angles) {
    const vx = v * Math.cos(th);
    const tt = 30 / vx;
    const y = v * Math.sin(th) * tt - 0.5 * 9.81 * tt * tt;
    close(y, 2, 1e-6, "launch angle reaches target height");
  }
  assert.equal(launchAngles(5, 100, 0, 9.81), null);
  const from = { x: 1, y: 2, z: 3 };
  const to = { x: 9, y: -1, z: 7 };
  const v0 = velocityToHitInTime(from, to, G, 1.3);
  const p = positionAt(from, v0, G, 1.3);
  close(p.x, to.x, 1e-9);
  close(p.y, to.y, 1e-9);
  close(p.z, to.z, 1e-9);
});

test("substepped prediction matches the closed-form substep bias (Rapier's TGS integration)", () => {
  // Semi-implicit Euler over k substeps lands g·dt²·n/(2k) below the exact parabola after n steps.
  const dt = 1 / 60;
  const n = 60;
  for (const k of [1, 4, 6]) {
    const r = simulateTrajectory({ x: 0, y: 100, z: 0 }, { x: 0, y: 0, z: 0 }, { g: G, dt, maxTime: n * dt - 1e-9, substeps: k });
    const y = r.points[n]!.y;
    const exact = 100 - 0.5 * 9.81 * (n * dt) ** 2;
    close(exact - y, (9.81 * dt * dt * n) / (2 * k), 1e-9, `k=${k}`);
  }
});

test("drag: falls short of vacuum range and approaches terminal velocity", () => {
  const m = 0.45;
  const r = 0.11;
  const area = Math.PI * r * r;
  const vac = simulateTrajectory({ x: 0, y: 0, z: 0 }, { x: 18, y: 18, z: 0 }, { g: G, floorY: -0.001, integrator: rk4 });
  const air = simulateTrajectory({ x: 0, y: 0, z: 0 }, { x: 18, y: 18, z: 0 }, { g: G, floorY: -0.001, extra: dragAccel(1.225, 0.47, area, m), integrator: rk4 });
  const last = (r: { points: { x: number }[] }) => r.points[r.points.length - 1]!.x;
  assert.ok(last(air) < last(vac) * 0.9, "air drag shortens range");
  const vt = terminalVelocity(m, 9.81, 1.225, 0.47, area);
  const fall = simulateTrajectory({ x: 0, y: 1000, z: 0 }, { x: 0, y: 0, z: 0 }, { g: G, maxTime: 30, dt: 1 / 120, extra: dragAccel(1.225, 0.47, area, m), integrator: rk4 });
  const n = fall.points.length;
  const vy = (fall.points[n - 1]!.y - fall.points[n - 2]!.y) * 120;
  close(-vy, vt, vt * 0.01, "terminal velocity");
  // Weight balances drag exactly at v_t.
  close(len3(quadraticDrag({ x: 0, y: -vt, z: 0 }, 1.225, 0.47, area)), m * 9.81, 1e-9);
});

test("wind is relative velocity: riding with it feels nothing", () => {
  const wind = { x: 5, y: 0, z: 0 };
  assert.equal(len3(windForce(wind, wind, 1.2, 1, 1)), 0);
  assert.ok(windForce({ x: 0, y: 0, z: 0 }, wind, 1.2, 1, 1).x > 0);
});

test("buoyancy follows Archimedes", () => {
  const r = 0.5;
  const full = (4 / 3) * Math.PI * r ** 3;
  close(sphereSubmergedVolume(r, 10), full, 1e-12, "fully under");
  close(sphereSubmergedVolume(r, -10), 0, 1e-12, "fully above");
  close(sphereSubmergedVolume(r, 0), full / 2, 1e-12, "half");
  close(boxSubmergedVolume(1, 1, 1, 0), 4, 1e-12, "box half");
  const f = buoyancyForce(full, 1000, G);
  close(f.y, 1000 * full * 9.81, 1e-6);
  // A body at half water density floats half submerged.
  const mass = 500 * full;
  let lo = -r;
  let hi = r;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (sphereSubmergedVolume(r, mid) * 1000 > mass) hi = mid;
    else lo = mid;
  }
  close(lo, 0, 1e-6, "floats at the equator");
});

test("attractor gives circular orbits at v = sqrt(GM/r)", () => {
  const gm = 50;
  const r = 4;
  const accel: Accel = (x) => attractorForce(x, 1, { x: 0, y: 0, z: 0 }, gm, 0);
  let s: Particle = { x: { x: r, y: 0, z: 0 }, v: { x: 0, y: 0, z: circularOrbitSpeed(gm, r) } };
  for (let i = 0; i < 2000; i += 1) s = rk4(s, accel, 0, 1 / 240);
  close(len3(s.x), r, 1e-3, "orbit radius held");
});

test("spring-damper: Hooke's law and damping along the axis only", () => {
  const f = springDamperForce({ x: 2, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 10, 0, 1);
  close(f.x, -10, 1e-12);
  const side = springDamperForce({ x: 1, y: 0, z: 0 }, { x: 0, y: 3, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0, 5, 1);
  close(len3(side), 0, 1e-12, "swing is not damped");
  // Critically damped hold settles without overshoot.
  const mass = 3;
  let s: Particle = { x: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } };
  let minX = 1;
  for (let i = 0; i < 240; i += 1) {
    s = rk4(s, (x, v) => {
      const h = holdForce(x, v, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, mass, 3, 1);
      return { x: h.x / mass, y: h.y / mass, z: h.z / mass };
    }, 0, 1 / 120);
    minX = Math.min(minX, s.x.x);
  }
  assert.ok(minX > -1e-6, `no overshoot, min ${minX}`);
  assert.ok(Math.abs(s.x.x) < 1e-3, "settled");
});

test("explosion falloff and cutoff", () => {
  const c = { x: 0, y: 0, z: 0 };
  const near = radialImpulse({ x: 1, y: 0, z: 0 }, c, 100, 5, "linear");
  const far = radialImpulse({ x: 4, y: 0, z: 0 }, c, 100, 5, "linear");
  const out = radialImpulse({ x: 6, y: 0, z: 0 }, c, 100, 5, "linear");
  close(near.x, 80, 1e-9);
  close(far.x, 20, 1e-9);
  assert.equal(len3(out), 0);
  const lifted = radialImpulse({ x: 1, y: 0, z: 0 }, c, 100, 5, "none", 1);
  assert.ok(lifted.y > 0 && Math.abs(len3(lifted) - 100) < 1e-9);
});

test("contact impulses conserve momentum, respect restitution, and clamp friction", () => {
  const a = { mass: 2, v: { x: 3, y: 0, z: 0 } };
  const b = { mass: 5, v: { x: -1, y: 0, z: 0 } };
  const n = { x: 1, y: 0, z: 0 };
  for (const e of [0, 0.5, 1]) {
    const r = resolveContact(a, b, n, e, 0);
    const p0 = totalMomentum([a, b]);
    const p1 = totalMomentum([{ mass: 2, v: r.va }, { mass: 5, v: r.vb }]);
    close(p1.x, p0.x, 1e-12, `momentum e=${e}`);
    close(r.vb.x - r.va.x, e * (a.v.x - b.v.x), 1e-12, `separation speed e=${e}`);
    const [v1, v2] = collide1D(2, 3, 5, -1, e);
    close(r.va.x, v1, 1e-12);
    close(r.vb.x, v2, 1e-12);
  }
  const el = resolveContact(a, b, n, 1, 0);
  close(kineticEnergy(2, el.va) + kineticEnergy(5, el.vb), kineticEnergy(2, a.v) + kineticEnergy(5, b.v), 1e-9, "elastic keeps KE");
  const [s1, s2] = elastic1D(1, 4, 1, 0);
  assert.deepEqual([s1, s2], [0, 4]);
  // Glancing hit on a wall: friction can stop sliding but never reverse it.
  const wall = { mass: Infinity, v: { x: 0, y: 0, z: 0 } };
  const ball = { mass: 1, v: { x: -2, y: 0, z: 5 } };
  const hit = resolveContact(ball, wall, { x: -1, y: 0, z: 0 }, 0, 0.3);
  close(hit.jt, 0.3 * hit.jn, 1e-12, "kinetic friction capped at μ jn");
  assert.ok(hit.va.z > 0 && hit.va.z < 5);
  const grippy = resolveContact(ball, wall, { x: -1, y: 0, z: 0 }, 0, 10);
  close(grippy.va.z, 0, 1e-12, "static friction stops but does not reverse");
});

test("pendulums and springs", () => {
  close(pendulumPeriod(1, 9.81), 2.00607, 1e-4);
  close(pendulumPeriodExact(1, 9.81, 1e-6), pendulumPeriod(1, 9.81), 1e-9);
  // 90° amplitude is ~18% slower (known value 1.18034).
  close(pendulumPeriodExact(1, 9.81, Math.PI / 2) / pendulumPeriod(1, 9.81), 1.18034, 1e-4);
  const L = pendulumWaveLengths(12, 60, 51, 9.81);
  for (let i = 0; i < L.length; i += 1) close(60 / pendulumPeriod(L[i]!, 9.81), 51 + i, 1e-9);
  close(springPeriod(100, 4), 2 * Math.PI * 0.2, 1e-12);
  close(criticalDamping(100, 4), 40, 1e-12);
  // Numeric spring matches closed form.
  const k = 50;
  const m = 2;
  const c = 4;
  let s: Particle = { x: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } };
  for (let i = 0; i < 240; i += 1) s = rk4(s, (x, v) => ({ x: (-k * x.x - c * v.x) / m, y: 0, z: 0 }), 0, 1 / 120);
  close(s.x.x, dampedSpringPosition(1, k, m, c, 2), 1e-6);
});

test("rolling race order and friction thresholds", () => {
  const th = (12 * Math.PI) / 180;
  const order = (Object.keys(INERTIA_FACTOR) as (keyof typeof INERTIA_FACTOR)[])
    .map((k) => ({ k, a: rollingAcceleration(9.81, th, INERTIA_FACTOR[k]) }))
    .sort((p, q) => q.a - p.a)
    .map((p) => p.k);
  assert.deepEqual(order, ["block", "solidSphere", "solidCylinder", "hollowSphere", "hoop"]);
  close(rollingAcceleration(9.81, th, 0.4), (5 / 7) * 9.81 * Math.sin(th), 1e-12);
  close(minFrictionToRoll(th, 1), Math.tan(th) / 2, 1e-12);
  assert.equal(blockSlides((30 * Math.PI) / 180, 0.5), true);
  assert.equal(blockSlides((20 * Math.PI) / 180, 0.5), false);
  assert.equal(slidingAcceleration(9.81, 0.1, 0.9), 0);
  // ω from rollingAngularVelocity gives zero contact-point slip.
  for (const v of [{ x: 1.6, y: 0, z: 0 }, { x: 0, y: 0, z: -2 }, { x: 3, y: 0, z: 4 }]) {
    const w = rollingAngularVelocity(v, 0.46);
    close(len3(contactPointVelocity(v, w, 0.46)), 0, 1e-12);
  }
});

test("material combine rules mirror Rapier priority", () => {
  close(combine(0.02, "min", 0.95, "average"), 0.02, 0);
  close(combine(0.96, "max", 0.34, "average"), 0.96, 0);
  close(combine(0.4, "average", 0.6, "average"), 0.5, 1e-12);
  close(combine(0.5, "multiply", 0.5, "min"), 0.25, 1e-12);
  close(contactFriction(MATERIALS.ice, MATERIALS.rubber), 0.02, 0);
  close(contactRestitution(MATERIALS.bouncePad, MATERIALS.wood), 0.96, 0);
});
