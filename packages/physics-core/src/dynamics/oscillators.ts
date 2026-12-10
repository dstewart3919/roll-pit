/**
 * Oscillation: pendulums and springs. These are the formulas behind tuning
 * suspension, swinging props, camera springs, and the pendulum wave demo.
 */

const TAU = Math.PI * 2;

/** Small-angle pendulum period: T = 2π √(L / g). */
export const pendulumPeriod = (length: number, g: number): number => TAU * Math.sqrt(length / Math.abs(g));

/** Arithmetic–geometric mean. */
export function agm(a: number, b: number): number {
  let x = a;
  let y = b;
  for (let i = 0; i < 32 && Math.abs(x - y) > 1e-15 * x; i += 1) {
    const nx = (x + y) / 2;
    y = Math.sqrt(x * y);
    x = nx;
  }
  return x;
}

/** Exact period for any amplitude θ₀ < π: T = 2π √(L/g) / AGM(1, cos(θ₀/2)). Wide swings are slower. */
export function pendulumPeriodExact(length: number, g: number, amplitude: number): number {
  return pendulumPeriod(length, g) / agm(1, Math.cos(Math.abs(amplitude) / 2));
}

/** Length that gives a chosen period: L = g (T / 2π)². */
export const pendulumLengthForPeriod = (period: number, g: number): number => Math.abs(g) * (period / TAU) ** 2;

/**
 * Pendulum wave: pendulum i completes (N + i) swings in Γ seconds, so the row
 * drifts through patterns and realigns every Γ seconds.
 * L_i = g (Γ / (2π (N + i)))².
 */
export function pendulumWaveLengths(count: number, cycle: number, baseSwings: number, g: number): number[] {
  return Array.from({ length: count }, (_, i) => pendulumLengthForPeriod(cycle / (baseSwings + i), g));
}

/** Physical pendulum (rigid body swinging about a pivot): T = 2π √(I / (m g d)). */
export const physicalPendulumPeriod = (inertiaAboutPivot: number, mass: number, g: number, pivotToCom: number): number =>
  TAU * Math.sqrt(inertiaAboutPivot / (mass * Math.abs(g) * pivotToCom));

/** Mass on a spring: ω₀ = √(k/m), T = 2π √(m/k). */
export const springAngularFrequency = (k: number, m: number): number => Math.sqrt(k / m);
export const springPeriod = (k: number, m: number): number => TAU * Math.sqrt(m / k);

/** c_crit = 2 √(k m). Below it the spring rings, above it the spring creeps back. */
export const criticalDamping = (k: number, m: number): number => 2 * Math.sqrt(k * m);

/** ζ = c / c_crit. Under 1 rings, 1 is critical, over 1 is overdamped. */
export const dampingRatio = (c: number, k: number, m: number): number => c / criticalDamping(k, m);

/** Ringing frequency of an underdamped spring: ω_d = ω₀ √(1 − ζ²). Zero when not underdamped. */
export function dampedAngularFrequency(k: number, m: number, c: number): number {
  const z = dampingRatio(c, k, m);
  return z >= 1 ? 0 : springAngularFrequency(k, m) * Math.sqrt(1 - z * z);
}

/** Static stretch under gravity: x = m g / k. */
export const springSag = (m: number, g: number, k: number): number => (m * Math.abs(g)) / k;

/** Spring stiffness and damping from a frequency (Hz) and damping ratio. The tuning style most engines expose. */
export function springFromFrequency(mass: number, hz: number, zeta: number): { k: number; c: number } {
  const w = TAU * hz;
  return { k: mass * w * w, c: 2 * mass * zeta * w };
}

/**
 * Closed-form solution of an underdamped spring released from x₀ at rest.
 * x(t) = x₀ e^{−ζω₀t} (cos ω_d t + (ζω₀/ω_d) sin ω_d t). Use it to check numeric springs.
 */
export function dampedSpringPosition(x0: number, k: number, m: number, c: number, t: number): number {
  const w0 = springAngularFrequency(k, m);
  const z = dampingRatio(c, k, m);
  if (z >= 1) {
    // Critically damped closed form; also a fine stand-in for overdamped previews.
    return x0 * (1 + w0 * t) * Math.exp(-w0 * t);
  }
  const wd = w0 * Math.sqrt(1 - z * z);
  return x0 * Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
}
