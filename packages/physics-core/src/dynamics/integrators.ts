import { add3, addScaled3, scale3, type V3 } from "../math/vec3.ts";

/**
 * Point-mass state. The integrators below are engine-agnostic reference
 * implementations: use them for prediction (trajectory previews, AI aiming),
 * for custom particles that do not need a rigid-body solver, and as the
 * ground truth in tests.
 */
export type Particle = { x: V3; v: V3 };
export type Accel = (x: V3, v: V3, t: number) => V3;

/** x += v dt, then v += a dt. First-order and gains energy on oscillators. Here for comparison only. */
export function explicitEuler(s: Particle, a: Accel, t: number, dt: number): Particle {
  const acc = a(s.x, s.v, t);
  return { x: addScaled3(s.x, s.v, dt), v: addScaled3(s.v, acc, dt) };
}

/**
 * v += a dt, then x += v dt. What Rapier, Box2D, PhysX and most game engines
 * use. Symplectic: energy stays bounded on oscillators instead of drifting.
 */
export function semiImplicitEuler(s: Particle, a: Accel, t: number, dt: number): Particle {
  const v = addScaled3(s.v, a(s.x, s.v, t), dt);
  return { x: addScaled3(s.x, v, dt), v };
}

/**
 * Velocity Verlet. Second order, symplectic, exact for constant acceleration.
 * Velocity-dependent forces (drag) use the half-step velocity estimate.
 */
export function velocityVerlet(s: Particle, a: Accel, t: number, dt: number): Particle {
  const a0 = a(s.x, s.v, t);
  const x = add3(addScaled3(s.x, s.v, dt), scale3(a0, 0.5 * dt * dt));
  const vHalf = addScaled3(s.v, a0, 0.5 * dt);
  const a1 = a(x, vHalf, t + dt);
  return { x, v: addScaled3(vHalf, a1, 0.5 * dt) };
}

/** Classic fourth-order Runge–Kutta. Most accurate per step, four force evaluations. Not symplectic. */
export function rk4(s: Particle, a: Accel, t: number, dt: number): Particle {
  const k1x = s.v;
  const k1v = a(s.x, s.v, t);
  const x2 = addScaled3(s.x, k1x, dt / 2);
  const v2 = addScaled3(s.v, k1v, dt / 2);
  const k2x = v2;
  const k2v = a(x2, v2, t + dt / 2);
  const x3 = addScaled3(s.x, k2x, dt / 2);
  const v3 = addScaled3(s.v, k2v, dt / 2);
  const k3x = v3;
  const k3v = a(x3, v3, t + dt / 2);
  const x4 = addScaled3(s.x, k3x, dt);
  const v4 = addScaled3(s.v, k3v, dt);
  const k4x = v4;
  const k4v = a(x4, v4, t + dt);
  const sum = (p: V3, q: V3, r: V3, w: V3) => ({
    x: (p.x + 2 * q.x + 2 * r.x + w.x) / 6,
    y: (p.y + 2 * q.y + 2 * r.y + w.y) / 6,
    z: (p.z + 2 * q.z + 2 * r.z + w.z) / 6,
  });
  return {
    x: addScaled3(s.x, sum(k1x, k2x, k3x, k4x), dt),
    v: addScaled3(s.v, sum(k1v, k2v, k3v, k4v), dt),
  };
}

export type Integrator = typeof semiImplicitEuler;
export const INTEGRATORS = { explicitEuler, semiImplicitEuler, velocityVerlet, rk4 } as const;
export type IntegratorName = keyof typeof INTEGRATORS;

/**
 * Fixed-timestep accumulator (Gaffer, "Fix Your Timestep"). Feed it real frame
 * time scaled by the time scale. It returns how many fixed steps to run and the
 * interpolation alpha for rendering. `maxSteps` stops the spiral of death.
 */
export class FixedStepper {
  acc = 0;
  readonly step: number;
  readonly maxSteps: number;
  constructor(step = 1 / 60, maxSteps = 5) {
    this.step = step;
    this.maxSteps = maxSteps;
  }
  advance(frameDt: number, timeScale = 1): { steps: number; alpha: number } {
    this.acc += Math.max(0, Math.min(frameDt, 0.25)) * Math.max(0, timeScale);
    let steps = 0;
    while (this.acc >= this.step && steps < this.maxSteps) {
      this.acc -= this.step;
      steps += 1;
    }
    if (steps === this.maxSteps && this.acc > this.step) this.acc = this.acc % this.step;
    return { steps, alpha: this.acc / this.step };
  }
  reset() {
    this.acc = 0;
  }
}
