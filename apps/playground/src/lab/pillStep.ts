import {
  QueryFilterFlags,
  RigidBodyType,
  type Collider,
  type KinematicCharacterController,
  type RigidBody,
  type World,
} from "@dimforge/rapier3d-compat";
import {
  motorPostStep,
  motorPreStep,
  type MotorConfig,
  type MotorContact,
  type MotorInput,
  type MotorState,
  type V3,
} from "@rollpit/physics-core";

/**
 * One fixed step of the pill: physics-core's motor wrapped around Rapier's
 * KinematicCharacterController. This is the whole Rapier-specific part of the
 * character. Porting the pill to another backend means rewriting only this
 * function.
 *
 * Moving platforms. Rapier's controller has its own platform handling: inside
 * its slide loop it adds the velocity of any kinematic body within the
 * prediction distance, walls included, and only while the character is
 * moving. In practice the same platform sometimes carries the character and
 * sometimes lets it slide off, depending on a few centimetres of start height,
 * and a spinning edge drags the character sideways even without touching it.
 *
 * So the step works in the floor's frame instead:
 *   1. Hide kinematic velocities from Rapier for the duration of the queries.
 *   2. Move-and-slide the character's own motion, as if the floor were still.
 *   3. Move the floor's displacement (carry) as a second query that ignores
 *      the floor but still stops at walls.
 *   4. The motor pushes the character out of the way of moving walls.
 * Moving kinematic obstacles must be velocity-based for this to work, because
 * Rapier ignores `setLinvel` on position-based bodies. The pill itself is
 * position-based.
 */
export type PillStepOptions = {
  world: World;
  body: RigidBody;
  collider: Collider;
  controller: KinematicCharacterController;
  motor: MotorState;
  input: MotorInput;
  cfg: MotorConfig;
  dt: number;
  /** Capsule half height + radius: center to feet. */
  footOffset: number;
  oneWayTop?: Map<number, number>;
  /** Static colliders whose surface moves (conveyors). */
  surfaceVelocity?: Map<number, V3>;
};

export type PillStepResult = {
  next: V3;
  moved: V3;
  desired: V3;
  contacts: MotorContact[];
  /** Raw collisions, for gameplay hooks (the gold ring's shove). */
  hits: { body: RigidBody | null; witness: V3 }[];
};

type Saved = { body: RigidBody; lin: V3; ang: V3; com: V3 };

/** Which collider and body the pill stood on last step, so the carry move can ignore them. */
const lastFloor = new WeakMap<MotorState, { collider: number; body: number | null; point: V3 }>();

function pointVelocity(s: Saved, p: V3): V3 {
  const rx = p.x - s.com.x;
  const ry = p.y - s.com.y;
  const rz = p.z - s.com.z;
  return {
    x: s.lin.x + s.ang.y * rz - s.ang.z * ry,
    y: s.lin.y + s.ang.z * rx - s.ang.x * rz,
    z: s.lin.z + s.ang.x * ry - s.ang.y * rx,
  };
}

export function stepPill(o: PillStepOptions): PillStepResult {
  const { world, body, collider, controller, motor, cfg, dt } = o;

  // Hide moving kinematic bodies' velocity from Rapier's built-in platform logic.
  const saved = new Map<number, Saved>();
  world.forEachRigidBody((b) => {
    if (b.handle === body.handle || b.bodyType() !== RigidBodyType.KinematicVelocityBased) return;
    const lin = b.linvel();
    const ang = b.angvel();
    if (lin.x === 0 && lin.y === 0 && lin.z === 0 && ang.x === 0 && ang.y === 0 && ang.z === 0) return;
    const c = b.translation();
    saved.set(b.handle, { body: b, lin: { x: lin.x, y: lin.y, z: lin.z }, ang: { x: ang.x, y: ang.y, z: ang.z }, com: { x: c.x, y: c.y, z: c.z } });
    b.setLinvel({ x: 0, y: 0, z: 0 }, false);
    b.setAngvel({ x: 0, y: 0, z: 0 }, false);
  });

  // Refresh carry with the floor's velocity for this step, so riding a changing platform has no one-step lag.
  const floor = lastFloor.get(motor);
  const riding = floor?.body != null ? saved.get(floor.body) : undefined;
  if (riding && floor && motor.grounded) motor.carry = pointVelocity(riding, floor.point);

  const { desired, carry, snap } = motorPreStep(motor, o.input, cfg, dt);
  if (snap) {
    controller.enableSnapToGround(0.2);
    controller.enableAutostep(0.28, 0.18, false);
  } else {
    controller.disableSnapToGround();
    controller.disableAutostep();
  }

  const t = body.translation();
  const feet = t.y - o.footOffset;
  const oneWay = o.oneWayTop;
  const passable = (other: Collider) => {
    const top = oneWay?.get(other.handle);
    return top === undefined || feet >= top - 0.1;
  };
  let carried = { x: 0, y: 0, z: 0 };
  let mv: V3;
  let n = 0;
  const raw: ReturnType<KinematicCharacterController["computedCollision"]>[] = [];
  try {
    // Carry first, ignoring the floor we ride, so a platform cannot drag the pill through a wall.
    if (floor && (carry.x !== 0 || carry.y !== 0 || carry.z !== 0)) {
      controller.computeColliderMovement(collider, carry, QueryFilterFlags.EXCLUDE_SENSORS, undefined, (other) => {
        if (other.handle === floor.collider) return false;
        if (floor.body !== null && other.parent()?.handle === floor.body) return false;
        return passable(other);
      });
      const c = controller.computedMovement();
      carried = { x: c.x, y: c.y, z: c.z };
    }
    controller.computeColliderMovement(collider, desired, QueryFilterFlags.EXCLUDE_SENSORS, undefined, passable);
    const m = controller.computedMovement();
    mv = { x: m.x, y: m.y, z: m.z };
    n = controller.numComputedCollisions();
    for (let i = 0; i < n; i += 1) raw.push(controller.computedCollision(i));
  } finally {
    for (const s of saved.values()) {
      s.body.setLinvel(s.lin, false);
      s.body.setAngvel(s.ang, false);
    }
  }

  const contacts: MotorContact[] = [];
  const hits: PillStepResult["hits"] = [];
  const floorNy = Math.cos(cfg.maxSlope);
  let bestFloor: { collider: number; body: number | null; ny: number; point: V3 } | null = null;
  for (const hit of raw) {
    if (!hit || !hit.collider) continue;
    const other = hit.collider.parent();
    const belt = o.surfaceVelocity?.get(hit.collider.handle);
    const mover = other ? saved.get(other.handle) : undefined;
    const surface = belt ?? (mover ? pointVelocity(mover, hit.witness2) : undefined);
    contacts.push({
      normal: { x: hit.normal1.x, y: hit.normal1.y, z: hit.normal1.z },
      // A conveyor's physical friction is modelled by its force system, so it reports full grip to the motor.
      friction: belt ? 1 : hit.collider.friction(),
      restitution: hit.collider.restitution(),
      surfaceVelocity: surface,
    });
    hits.push({ body: other, witness: { x: hit.witness1.x, y: hit.witness1.y, z: hit.witness1.z } });
    if (surface && hit.normal1.y >= floorNy && (!bestFloor || hit.normal1.y > bestFloor.ny)) {
      bestFloor = { collider: hit.collider.handle, body: other?.handle ?? null, ny: hit.normal1.y, point: { x: hit.witness2.x, y: hit.witness2.y, z: hit.witness2.z } };
    }
  }
  if (bestFloor) lastFloor.set(motor, bestFloor);
  else lastFloor.delete(motor);

  const moved = motorPostStep(motor, contacts, desired, mv, cfg, dt);
  const next = { x: t.x + moved.x + carried.x, y: t.y + moved.y + carried.y, z: t.z + moved.z + carried.z };
  body.setNextKinematicTranslation(next);
  return { next, moved, desired, contacts, hits };
}
