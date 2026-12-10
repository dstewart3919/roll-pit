/**
 * Station layout and tuning. Plain data with no React or Rapier imports, so
 * the headless tests in /test build the same setups the scenes render.
 */
import { INERTIA_FACTOR, type RollerKind } from "@rollpit/physics-core";

export const BASE_DT = 1 / 60;
/** Rapier's TGS solver substeps each step this many times. Predictions must use the same count to match. */
export const SOLVER_ITERATIONS = 6;
export const GAME_GRAVITY = 18;

export const GRAVITY_PRESETS = [
  { id: "game", label: "Game", g: 18 },
  { id: "earth", label: "Earth", g: 9.81 },
  { id: "moon", label: "Moon", g: 1.62 },
  { id: "zero", label: "Zero", g: 0 },
] as const;

export const ARENA = { half: 20, wallH: 1.2, thick: 0.45 } as const;
export const SPAWN: [number, number, number] = [0, 1.15, 12];

/** CCD lane. Start position chosen so the uncapped shot's 0.7 m steps land on both sides of the wall and never inside it. */
export const CCD_LANE = {
  wallX: 12.6,
  wallHalf: 0.02,
  shotRadius: 0.22,
  speed: 42,
  startX: 8.05,
  y: 1.35,
  zCcd: 14.85,
  zRaw: 15.95,
} as const;

// ───────────── Forces scene ─────────────

export const FAN = {
  position: [-11, 0, -1] as [number, number, number],
  radius: 1.7,
  height: 7.5,
  /** Updraft speed at the fan face, m/s. It falls off linearly to zero at the top. */
  speed: 15,
  /** Air density, scaled up from 1.225 so the effect reads at toy scale. */
  airDensity: 1.225 * 4,
} as const;

/** Balloon-to-bowling-ball range: same column, different mass-to-area ratio. */
export const FAN_BALLS = [
  { id: "beach", radius: 0.42, density: 8, color: "#efe8da", label: "Beach ball" },
  { id: "foam", radius: 0.3, density: 30, color: "#e4a15a", label: "Foam ball" },
  { id: "rubber", radius: 0.26, density: 1100, color: "#c47845", label: "Rubber ball" },
  { id: "steel", radius: 0.22, density: 7850, color: "#8e97a3", label: "Steel ball" },
] as const;

export const POOL = {
  center: [10, 0, -1] as [number, number, number],
  halfX: 3.2,
  halfZ: 3.2,
  wallH: 1.35,
  surfaceY: 1.05,
  density: 1000,
  linearDamping: 1.6,
  dragCd: 0.6,
} as const;

export type FloaterSpec = {
  id: string;
  shape: "box" | "sphere";
  size: number;
  /** Box half extents when it is not a cube. */
  half?: [number, number, number];
  density: number;
  color: string;
  label: string;
};

export const FLOATERS: FloaterSpec[] = [
  { id: "balsa", shape: "box", size: 0.34, density: 160, color: "#d9c59a", label: "Balsa 160" },
  { id: "pine", shape: "box", size: 0.34, density: 500, color: "#c4a574", label: "Pine 500" },
  { id: "ice", shape: "box", size: 0.3, density: 917, color: "#d5eef8", label: "Ice 917" },
  { id: "oak", shape: "box", size: 0.3, density: 1200, color: "#7a5236", label: "Oak 1200" },
  { id: "beachball", shape: "sphere", size: 0.38, density: 20, color: "#efe8da", label: "Beach ball 20" },
  { id: "steel", shape: "sphere", size: 0.22, density: 7850, color: "#8e97a3", label: "Steel 7850" },
  // Dropped at a tilt: cell buoyancy rights it and floats it flat.
  { id: "plank", shape: "box", size: 0.08, half: [0.85, 0.08, 0.3], density: 550, color: "#b08a5a", label: "Plank 550" },
];

export const WELL = {
  center: [0, 4.2, -9] as [number, number, number],
  /** G·M in m³/s². */
  gm: 120,
  reach: 7,
  softening: 0.6,
  moons: [
    { r: 1.6, color: "#efe8da", radius: 0.16, phase: 0 },
    { r: 2.4, color: "#e4a15a", radius: 0.2, phase: 2.1 },
    { r: 3.3, color: "#c47845", radius: 0.24, phase: 4.2 },
  ],
} as const;

export const CONVEYOR = {
  center: [-1, 0.15, -2] as [number, number, number],
  halfX: 4.5,
  halfZ: 0.85,
  halfY: 0.15,
  speed: 3,
  grip: 8,
  /** Stand-in for μ·g, the most the belt can accelerate a body. */
  maxAccel: 9,
} as const;

export const LAUNCHER = {
  position: [-7, 0.6, 14] as [number, number, number],
  /** Aim yaw in radians. 0 fires toward −Z. */
  yaw: -0.15,
  defaultAngle: 40,
  defaultSpeed: 13,
  shellRadius: 0.18,
  shellMass: 1.2,
  dragCd: 0.47,
  /** Exaggerated air density for the drag toggle. */
  dragRho: 1.225 * 18,
} as const;

// ───────────── Mechanics scene ─────────────

export const INCLINE = {
  position: [-12, 0, -3] as [number, number, number],
  angleDeg: 30,
  halfLength: 3.2,
  halfWidth: 2.2,
  thick: 0.15,
  blocks: [
    { mu: 0.3, color: "#e4a15a" },
    { mu: 0.5, color: "#c47845" },
    { mu: 0.7, color: "#8e97a3" },
  ],
  blockHalf: 0.22,
} as const;

export type RacerSpec = { kind: RollerKind; label: string; color: string };
export const RACE = {
  /** Top of the ramp. Lanes run toward +Z, downhill. */
  top: [-1.5, 0, -14] as [number, number, number],
  angleDeg: 12,
  length: 9,
  laneWidth: 1.1,
  radius: 0.3,
  mass: 2,
  racers: [
    { kind: "block", label: "Ice block", color: "#d5eef8" },
    { kind: "solidSphere", label: "Solid sphere", color: "#e4a15a" },
    { kind: "solidCylinder", label: "Solid disc", color: "#c47845" },
    { kind: "hollowSphere", label: "Hollow sphere", color: "#efe8da" },
    { kind: "hoop", label: "Hoop", color: "#8e97a3" },
  ] as RacerSpec[],
  /** Distance along the slope from release to the finish line. */
  finish: 7.5,
} as const;
export const inertiaFactor = (k: RollerKind) => INERTIA_FACTOR[k];

export const PENDULUMS = {
  barCenter: [9, 4.2, -9] as [number, number, number],
  count: 12,
  /** Γ: the whole row realigns every this many seconds. */
  cycle: 36,
  baseSwings: 16,
  spacing: 0.42,
  bobRadius: 0.12,
  bobMass: 1,
  amplitudeDeg: 16,
} as const;

export const TRACK = {
  center: [9, 0.55, 4] as [number, number, number],
  halfLength: 4,
  cartHalf: [0.3, 0.25, 0.3] as [number, number, number],
  speed: 4,
  modes: [
    { id: "elastic-equal", label: "Elastic, equal mass", mA: 2, mB: 2, e: 1 },
    { id: "elastic-heavy", label: "Elastic, heavy into light", mA: 6, mB: 2, e: 1 },
    { id: "inelastic", label: "Perfectly inelastic", mA: 2, mB: 2, e: 0 },
    { id: "elastic-light", label: "Elastic, light into heavy", mA: 1, mB: 5, e: 1 },
  ],
} as const;

export const DOMINOES = {
  count: 26,
  half: [0.25, 0.5, 0.06] as [number, number, number],
  spacing: 0.62,
  center: [-4, 0, 6] as [number, number, number],
  radius: 4.2,
  sweep: Math.PI * 0.95,
  density: 700,
} as const;

export const TURNSTILE = {
  position: [-12, 0, 7] as [number, number, number],
  armHalf: [1.8, 0.35, 0.08] as [number, number, number],
  /** rad/s */
  speed: 1.2,
  /** Motor gain. Higher holds speed against more load. */
  factor: 60,
} as const;

/** Points on the domino arc, with yaw facing along the curve. */
export function dominoLayout() {
  const out: { position: [number, number, number]; yaw: number }[] = [];
  const { count, center, radius, sweep, half } = DOMINOES;
  for (let i = 0; i < count; i += 1) {
    const a = -sweep / 2 + (i / (count - 1)) * sweep;
    const x = center[0] + Math.sin(a) * radius;
    const z = center[2] - Math.cos(a) * radius + radius;
    // Local +Z (the thin axis) follows the arc tangent (cos a, sin a), so each tile falls into the next.
    out.push({ position: [x, half[1], z], yaw: Math.PI / 2 - a });
  }
  return out;
}

// ───────────── Vehicle (Mechanics scene) ─────────────

/**
 * Ray-cast buggy. Rapier's DynamicRayCastVehicleController is a port of Bullet's raycast vehicle:
 * each wheel is a ray plus a spring-damper, and tyre grip is an impulse at the contact. Suspension
 * stiffness is per unit chassis mass (Bullet convention), so static sag is g / (wheels × k).
 */
export const BUGGY = {
  start: [16.5, 1.1, 12] as [number, number, number],
  /** Local +X is forward. Yaw +90° points it down −Z, into the arena. */
  yaw: Math.PI / 2,
  half: [1.05, 0.2, 0.62] as [number, number, number],
  mass: 320,
  wheelRadius: 0.34,
  restLength: 0.32,
  maxTravel: 0.28,
  /** Per unit mass, 1/s². Sag = g / (4 k): 9 cm at game gravity. */
  stiffness: 50,
  /** Bullet's guidance: 0.3 and 0.5 of 2√k for compression and rebound damping. */
  compression: 0.3 * 2 * Math.sqrt(50),
  relaxation: 0.5 * 2 * Math.sqrt(50),
  frictionSlip: 2.2,
  sideFrictionStiffness: 1,
  maxSuspensionForce: 1e5,
  wheels: [
    [0.72, -0.05, 0.66],
    [0.72, -0.05, -0.66],
    [-0.72, -0.05, 0.66],
    [-0.72, -0.05, -0.66],
  ] as [number, number, number][],
  /** Newtons per wheel, all four driven. */
  engineForce: 700,
  brake: 25,
  maxSteer: 0.55,
  /** Rises toward −Z, straight down the buggy's lane. */
  ramp: { position: [16.5, 0.75, -1] as [number, number, number], half: [1.6, 0.12, 2.6] as [number, number, number], pitch: 0.3 },
} as const;

/** Static suspension sag under the buggy's own weight: x = g / (n k). */
export const buggySag = (g: number) => g / (BUGGY.wheels.length * BUGGY.stiffness);
