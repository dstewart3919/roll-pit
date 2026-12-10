import { addScaled3, dot3, type V3 } from "../math/vec3.ts";

/**
 * Kinematic character motor, independent of any physics backend.
 *
 * The backend provides two things: a shape-cast "move and slide" (Rapier's
 * KinematicCharacterController, PhysX CCT, Jolt CharacterVirtual, or a custom
 * sweep), and the list of contacts it touched. The motor owns everything
 * else: input, gravity, jumping, slope rules, ice, bounce pads, ceilings, and
 * moving platforms.
 *
 * Per fixed step:
 *   const { desired, carry, snap } = motorPreStep(state, input, cfg, dt);
 *   backend.move(desired, { snapToGround: snap, autostep: snap });       // relative to the floor
 *   const moved = motorPostStep(state, backend.contacts, desired, backend.moved, cfg, dt);
 *   backend.moveIgnoringFloor(carry);                                      // ride the floor, walls still block
 *   backend.setNextPosition(position + moved + carriedMoved);
 *
 * Carry is a separate move on purpose. Asking a move-and-slide query to cross
 * a floor that is itself moving makes it jam: Rapier's controller returns zero
 * movement in about 1 step in 10. In the floor's frame the floor is still, and
 * the query behaves exactly as it does on static ground.
 */

export type MotorConfig = {
  walkSpeed: number;
  runSpeed: number;
  jumpSpeed: number;
  /** Magnitude, along −up. */
  gravity: number;
  terminalFall: number;
  /** Steepest walkable slope, in radians. */
  maxSlope: number;
  /** Downward speed held while grounded so the character hugs slopes and steps down. */
  groundStick: number;
  /** Surfaces with friction below this blend velocity (ice) instead of snapping to the stick. */
  iceGrip: number;
  /** How fast velocity catches the stick on low-friction ground, per second, at grip 0, plus scale × grip. */
  iceBase: number;
  iceScale: number;
  /** Air control response rate, per second. */
  airControl: number;
  /** Restitution at or above this makes a landing bounce. */
  bounceMinRestitution: number;
  bounceMinImpact: number;
  bounceMaxSpeed: number;
  bounceMaxRestitution: number;
  /** Keep a moving platform's velocity when you jump or walk off it. */
  inheritPlatformVelocity: boolean;
};

export const DEFAULT_MOTOR: MotorConfig = {
  walkSpeed: 6.4,
  runSpeed: 10,
  jumpSpeed: 7.3,
  gravity: 18,
  terminalFall: 22,
  maxSlope: (48 * Math.PI) / 180,
  groundStick: 3,
  iceGrip: 0.35,
  iceBase: 1.6,
  iceScale: 12,
  airControl: 1.2,
  bounceMinRestitution: 0.7,
  bounceMinImpact: 0.8,
  bounceMaxSpeed: 10.5,
  bounceMaxRestitution: 0.92,
  inheritPlatformVelocity: true,
};

export type MotorInput = {
  /** Strafe, −1 (left) … 1 (right). */
  moveX: number;
  /** Forward, −1 (back) … 1 (forward). */
  moveZ: number;
  /** Camera yaw in radians. Yaw 0 faces −Z. */
  yaw: number;
  sprint: boolean;
  jump: boolean;
};

export type MotorState = {
  vy: number;
  grounded: boolean;
  wasGrounded: boolean;
  /** Friction of the last floor touched. */
  grip: number;
  /** Horizontal velocity actually being applied (lags the stick on ice and in the air). */
  slide: { x: number; z: number };
  jumpLatch: boolean;
  /** Velocity of the floor under the character's feet, from the last step. */
  carry: V3;
  /** True on the step a jump fired, for audio and animation. */
  jumped: boolean;
  /** True on the step a bounce pad fired. */
  bounced: boolean;
};

export function createMotorState(): MotorState {
  return {
    vy: 0,
    grounded: false,
    wasGrounded: false,
    grip: 1,
    slide: { x: 0, z: 0 },
    jumpLatch: false,
    carry: { x: 0, y: 0, z: 0 },
    jumped: false,
    bounced: false,
  };
}

/** Camera-relative wish velocity on the ground plane. Diagonal input is normalized so it is not faster. */
export function wishVelocity(input: MotorInput, speed: number): { x: number; z: number } {
  let ix = input.moveX;
  let iz = input.moveZ;
  const mag = Math.hypot(ix, iz);
  if (mag > 1) {
    ix /= mag;
    iz /= mag;
  }
  const fx = -Math.sin(input.yaw);
  const fz = -Math.cos(input.yaw);
  const rx = Math.cos(input.yaw);
  const rz = -Math.sin(input.yaw);
  return { x: (fx * iz + rx * ix) * speed, z: (fz * iz + rz * ix) * speed };
}

/** Exponential approach factor for a rate (1/s) over dt. Frame-rate independent, unlike a plain lerp. */
export const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export function motorPreStep(
  s: MotorState,
  input: MotorInput,
  cfg: MotorConfig,
  dt: number,
): { desired: V3; carry: V3; snap: boolean } {
  s.jumped = false;
  s.bounced = false;
  const jumpEdge = input.jump && !s.jumpLatch;
  s.jumpLatch = input.jump;

  if (jumpEdge && s.grounded) {
    s.vy = cfg.jumpSpeed;
    s.jumped = true;
    if (cfg.inheritPlatformVelocity) leavePlatform(s);
    else s.carry = { x: 0, y: 0, z: 0 };
    // Airborne from this step on, so the platform momentum added to `slide` is not overwritten by ground grip below.
    s.grounded = false;
  } else if (!s.grounded) {
    s.vy = Math.max(-cfg.terminalFall, s.vy - cfg.gravity * dt);
  } else if (s.vy < 0) {
    s.vy = -cfg.groundStick;
  }

  const wish = wishVelocity(input, input.sprint ? cfg.runSpeed : cfg.walkSpeed);
  const grippy = s.grounded && s.grip >= cfg.iceGrip;
  if (grippy) {
    s.slide.x = wish.x;
    s.slide.z = wish.z;
  } else {
    const rate = s.grounded ? cfg.iceBase + s.grip * cfg.iceScale : cfg.airControl;
    const k = approach(rate, dt);
    s.slide.x += (wish.x - s.slide.x) * k;
    s.slide.z += (wish.z - s.slide.z) * k;
  }

  const desired = { x: s.slide.x * dt, y: s.vy * dt, z: s.slide.z * dt };
  const carry = s.grounded ? { x: s.carry.x * dt, y: s.carry.y * dt, z: s.carry.z * dt } : { x: 0, y: 0, z: 0 };
  return { desired, carry, snap: s.vy <= 0 };
}

/** Hand the platform's velocity to the character as momentum. Call when it leaves the floor. */
function leavePlatform(s: MotorState) {
  s.slide.x += s.carry.x;
  s.slide.z += s.carry.z;
  if (s.carry.y > 0) s.vy += s.carry.y;
  s.carry = { x: 0, y: 0, z: 0 };
}

export type MotorContact = {
  /** Unit normal pointing from the obstacle toward the character. */
  normal: V3;
  friction: number;
  restitution: number;
  /** Velocity of the obstacle's surface at the contact point. Set it for kinematic or moving bodies. */
  surfaceVelocity?: V3;
};

export type ContactSummary = {
  floor: boolean;
  ceiling: boolean;
  friction: number;
  restitution: number;
  /** Surface velocity of the flattest floor contact. */
  floorVelocity: V3 | null;
};

/** Sort contacts into floor and ceiling. Only an upward face within the slope limit counts as floor. */
export function summarizeContacts(contacts: MotorContact[], maxSlope: number, up: V3 = { x: 0, y: 1, z: 0 }): ContactSummary {
  const floorNy = Math.cos(maxSlope);
  let floor = false;
  let ceiling = false;
  let friction = 1;
  let restitution = 0;
  let floorVelocity: V3 | null = null;
  let best = floorNy;
  for (const c of contacts) {
    const ny = dot3(c.normal, up);
    if (ny >= floorNy) floor = true;
    if (ny < -0.05) ceiling = true;
    if (ny >= best) {
      best = ny;
      friction = c.friction;
      restitution = c.restitution;
      floorVelocity = c.surfaceVelocity ?? null;
    }
  }
  return { floor, ceiling, friction, restitution, floorVelocity };
}

/**
 * Displacement a moving obstacle adds this step. A floor carries the character
 * fully. A wall or edge only pushes along its normal and never drags sideways.
 */
export function kinematicDisplacement(c: MotorContact, isFloor: boolean, dt: number): V3 {
  const v = c.surfaceVelocity;
  if (!v) return { x: 0, y: 0, z: 0 };
  if (isFloor) return { x: v.x * dt, y: v.y * dt, z: v.z * dt };
  const push = dot3(v, c.normal);
  return push > 0 ? { x: c.normal.x * push * dt, y: c.normal.y * push * dt, z: c.normal.z * push * dt } : { x: 0, y: 0, z: 0 };
}

/**
 * Apply contact rules after the backend's move-and-slide.
 * Returns the corrected displacement to commit this step.
 */
export function motorPostStep(
  s: MotorState,
  contacts: MotorContact[],
  desired: V3,
  moved: V3,
  cfg: MotorConfig,
  dt: number,
  up: V3 = { x: 0, y: 1, z: 0 },
): V3 {
  const sum = summarizeContacts(contacts, cfg.maxSlope, up);
  const incoming = s.vy;
  const floorNy = Math.cos(cfg.maxSlope);
  let out = { ...moved };

  // Moving walls push. Floors carry through `carry`, applied by the backend as its own move next step.
  for (const c of contacts) {
    if (!c.surfaceVelocity) continue;
    if (dot3(c.normal, up) >= floorNy) continue;
    out = addScaled3(out, kinematicDisplacement(c, false, dt), 1);
  }

  const wasOnFloor = s.grounded;
  s.grounded = sum.floor;
  if (sum.floor && sum.restitution >= cfg.bounceMinRestitution && !s.wasGrounded && incoming < -cfg.bounceMinImpact) {
    s.vy = Math.min(cfg.bounceMaxSpeed, -incoming * Math.min(sum.restitution, cfg.bounceMaxRestitution));
    s.grounded = false;
    s.bounced = true;
  } else if (s.grounded && s.vy < 0) {
    s.vy = -cfg.groundStick;
  }
  if (sum.floor) s.grip = sum.friction;

  if (s.grounded) {
    s.carry = sum.floorVelocity ? { ...sum.floorVelocity } : { x: 0, y: 0, z: 0 };
  } else if (wasOnFloor && !s.jumped && cfg.inheritPlatformVelocity) {
    leavePlatform(s);
  } else {
    s.carry = { x: 0, y: 0, z: 0 };
  }
  s.wasGrounded = s.grounded;

  if (sum.ceiling) {
    if (s.vy > 0) s.vy = 0;
    // Keep only horizontal progress along the intended direction so the character does not skate the underside.
    const w2 = desired.x * desired.x + desired.z * desired.z;
    if (w2 < 1e-12) {
      out.x = 0;
      out.z = 0;
    } else {
      const along = Math.min(1, Math.max(0, (out.x * desired.x + out.z * desired.z) / w2));
      out.x = desired.x * along;
      out.z = desired.z * along;
    }
    if (out.y > 0) out.y = 0;
  }
  return out;
}
