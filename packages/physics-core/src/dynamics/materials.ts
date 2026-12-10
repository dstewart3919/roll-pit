/**
 * Surface materials and how a contact combines two of them.
 *
 * The rule matters. Rapier, PhysX and Unity default to averaging, so an ice
 * sheet (μ 0.02) under a rubber ball (μ 0.95) acts like μ 0.49, not ice.
 * Give special surfaces their own rule: `min` for slippery, `max` for bouncy.
 * When the two colliders disagree, the higher-priority rule wins
 * (average < min < multiply < max), the same as Rapier.
 */
export type CombineRule = "average" | "min" | "multiply" | "max";

const PRIORITY: Record<CombineRule, number> = { average: 0, min: 1, multiply: 2, max: 3 };

export function combine(a: number, ruleA: CombineRule, b: number, ruleB: CombineRule): number {
  const rule = PRIORITY[ruleA] >= PRIORITY[ruleB] ? ruleA : ruleB;
  switch (rule) {
    case "min":
      return Math.min(a, b);
    case "max":
      return Math.max(a, b);
    case "multiply":
      return a * b;
    default:
      return (a + b) / 2;
  }
}

export type Material = {
  friction: number;
  restitution: number;
  frictionRule: CombineRule;
  restitutionRule: CombineRule;
  /** kg/m³, for mass from volume. */
  density: number;
};

export const MATERIALS = {
  concrete: { friction: 0.9, restitution: 0.15, frictionRule: "average", restitutionRule: "average", density: 2400 },
  wood: { friction: 0.6, restitution: 0.3, frictionRule: "average", restitutionRule: "average", density: 700 },
  steel: { friction: 0.5, restitution: 0.4, frictionRule: "average", restitutionRule: "average", density: 7850 },
  rubber: { friction: 1.0, restitution: 0.8, frictionRule: "average", restitutionRule: "average", density: 1100 },
  ice: { friction: 0.02, restitution: 0.05, frictionRule: "min", restitutionRule: "average", density: 917 },
  bouncePad: { friction: 0.6, restitution: 0.96, frictionRule: "average", restitutionRule: "max", density: 1100 },
  foam: { friction: 0.8, restitution: 0.02, frictionRule: "average", restitutionRule: "min", density: 30 },
} as const satisfies Record<string, Material>;

export type MaterialName = keyof typeof MATERIALS;

export const contactFriction = (a: Material, b: Material): number => combine(a.friction, a.frictionRule, b.friction, b.frictionRule);
export const contactRestitution = (a: Material, b: Material): number =>
  combine(a.restitution, a.restitutionRule, b.restitution, b.restitutionRule);

/** Mass from density and volume. */
export const massOf = (density: number, volume: number): number => density * volume;
export const sphereVolume = (r: number): number => (4 / 3) * Math.PI * r ** 3;
export const boxVolume = (hx: number, hy: number, hz: number): number => 8 * hx * hy * hz;
export const cylinderVolume = (r: number, halfHeight: number): number => Math.PI * r * r * 2 * halfHeight;
