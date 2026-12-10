import { addScaled3, len3, scale3, type V3 } from "../math/vec3.ts";
import { semiImplicitEuler, type Accel, type Integrator } from "./integrators.ts";

/**
 * Ballistics. Closed forms assume constant gravity and no drag. `simulateTrajectory`
 * handles drag and other forces numerically.
 */

/** p(t) = p₀ + v₀ t + ½ g t². */
export function positionAt(p0: V3, v0: V3, g: V3, t: number): V3 {
  return addScaled3(addScaled3(p0, v0, t), g, 0.5 * t * t);
}

export const velocityAt = (v0: V3, g: V3, t: number): V3 => addScaled3(v0, g, t);

/** Time to reach the top of the arc (gravity along −Y). Zero if already falling. */
export const timeToApex = (vy: number, g: number): number => Math.max(0, vy / Math.abs(g));

/** Highest point above launch height: h = v_y² / 2g. */
export const apexHeight = (vy: number, g: number): number => (vy > 0 ? (vy * vy) / (2 * Math.abs(g)) : 0);

/**
 * Time until the projectile comes down to `y = targetY` (gravity along −Y).
 * Returns the later root, i.e. landing on the way down. `null` if it never gets there.
 */
export function timeToHeight(y0: number, vy: number, g: number, targetY: number): number | null {
  const a = -0.5 * Math.abs(g);
  const b = vy;
  const c = y0 - targetY;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t1 = (-b + s) / (2 * a);
  const t2 = (-b - s) / (2 * a);
  const t = Math.max(t1, t2);
  return t >= 0 ? t : null;
}

/** Range on level ground: R = v² sin 2θ / g. Peaks at 45°. */
export const levelRange = (speed: number, angle: number, g: number): number => (speed * speed * Math.sin(2 * angle)) / Math.abs(g);

/**
 * Launch angles (radians above horizontal) that hit a target at horizontal distance `dx` and height `dy`
 * with a fixed launch speed. Returns `[low, high]` arcs, or `null` if the target is out of range.
 * tan θ = (v² ± √(v⁴ − g (g dx² + 2 dy v²))) / (g dx)
 */
export function launchAngles(speed: number, dx: number, dy: number, g: number): [number, number] | null {
  const G = Math.abs(g);
  const v2 = speed * speed;
  const disc = v2 * v2 - G * (G * dx * dx + 2 * dy * v2);
  if (disc < 0 || dx <= 0) return null;
  const s = Math.sqrt(disc);
  return [Math.atan2(v2 - s, G * dx), Math.atan2(v2 + s, G * dx)];
}

/**
 * Initial velocity that carries `from` to `to` in exactly `t` seconds under gravity `g`:
 * v₀ = (Δp − ½ g t²) / t. Useful for "throw to this spot" mechanics where flight time is a design choice.
 */
export function velocityToHitInTime(from: V3, to: V3, g: V3, t: number): V3 {
  return {
    x: (to.x - from.x - 0.5 * g.x * t * t) / t,
    y: (to.y - from.y - 0.5 * g.y * t * t) / t,
    z: (to.z - from.z - 0.5 * g.z * t * t) / t,
  };
}

export type TrajectoryOptions = {
  g: V3;
  dt?: number;
  maxTime?: number;
  /** Stop when y drops below this. */
  floorY?: number;
  /** Extra acceleration (drag, wind, attractors) on top of gravity. */
  extra?: Accel;
  integrator?: Integrator;
  /**
   * Integrate each step as this many substeps. Set it to the engine's substep count to
   * match it exactly. Rapier's TGS solver substeps by `numSolverIterations` (default 4),
   * so a one-step prediction drifts by g·dt²·n·(1 − 1/k)/2 after n steps.
   */
  substeps?: number;
};

/**
 * Sample a flight path numerically. Returns positions and the time of each sample.
 * With `floorY`, the last sample is the exact crossing (interpolated within the step), so it is
 * the landing point a continuous collision test would report.
 */
export function simulateTrajectory(p0: V3, v0: V3, opts: TrajectoryOptions): { points: V3[]; times: number[]; landed: boolean } {
  const dt = opts.dt ?? 1 / 60;
  const sub = Math.max(1, Math.round(opts.substeps ?? 1));
  const maxT = opts.maxTime ?? 6;
  const step = opts.integrator ?? semiImplicitEuler;
  const extra = opts.extra;
  const g = opts.g;
  const accel: Accel = extra
    ? (x, v, t) => {
        const e = extra(x, v, t);
        return { x: g.x + e.x, y: g.y + e.y, z: g.z + e.z };
      }
    : () => g;
  let s = { x: { ...p0 }, v: { ...v0 } };
  const points: V3[] = [{ ...p0 }];
  const times = [0];
  let t = 0;
  while (t < maxT) {
    const prev = s.x;
    if (sub === 1) {
      s = step(s, accel, t, dt);
    } else {
      // Engine-matching mode: extra forces land once per step as an impulse (how gameplay code applies them),
      // then gravity is integrated over the substeps.
      if (extra) {
        const e = extra(s.x, s.v, t);
        s = { x: s.x, v: { x: s.v.x + e.x * dt, y: s.v.y + e.y * dt, z: s.v.z + e.z * dt } };
      }
      for (let k = 0; k < sub; k += 1) s = step(s, () => g, t + (k * dt) / sub, dt / sub);
    }
    t += dt;
    if (opts.floorY !== undefined && s.x.y < opts.floorY) {
      const f = (prev.y - opts.floorY) / (prev.y - s.x.y);
      points.push({ x: prev.x + (s.x.x - prev.x) * f, y: opts.floorY, z: prev.z + (s.x.z - prev.z) * f });
      times.push(t - dt + dt * f);
      return { points, times, landed: true };
    }
    points.push(s.x);
    times.push(t);
  }
  return { points, times, landed: false };
}

/** Acceleration from quadratic drag for a body of mass m: a = −(½ ρ C_d A / m) |v| v. */
export function dragAccel(rho: number, cd: number, area: number, mass: number): Accel {
  const k = (0.5 * rho * cd * area) / mass;
  return (_x, v) => scale3(v, -k * len3(v));
}
