import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { QueryFilterFlags, type KinematicCharacterController, type Ray } from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3, type Mesh } from "three";
import { createMotorState, type MotorInput } from "@rollpit/physics-core";
import { stepPill } from "../lab/pillStep";
import { follow, held, look, readout, teleport, touch } from "./input";
import { oneWayTop, surfaceVelocity } from "./oneway";
import { PILL_HALF, PILL_MASS, PILL_MOTOR, PILL_RADIUS } from "./tune";
import { lab } from "../lab/store";
import { SPAWN } from "../lab/config";

const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _focus = new Vector3();
const _desired = new Vector3();
const _ray = new Vector3();
const rot = { x: 0, y: 0, z: 0, w: 1 };
const rayOrigin = { x: 0, y: 0, z: 0 };
const rayDir = { x: 0, y: 0, z: -1 };

const CAM_DIST = 5.4;
const SKIN = 0.05;
const NUDGE = 0.005;
/** Below this the pill is respawned. */
const KILL_Y = -12;

/** Pill gravity has a floor so zero-g does not strand the player in the sky. */
const pillGravity = () => Math.max(2, lab.gravity);

export function PillPlayer() {
  const bodyRef = useRef<RapierRigidBody>(null);
  const meshRef = useRef<Mesh>(null);
  const { world, rapier } = useRapier();
  const ctrl = useRef<KinematicCharacterController | null>(null);
  const ray = useRef<Ray | null>(null);
  const motor = useRef(createMotorState());
  const stepped = useRef(false);
  const cam = useRef(new Vector3(0, 4.2, 18));
  const camReady = useRef(false);

  useEffect(() => {
    const controller = world.createCharacterController(SKIN);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(0.28, 0.18, false);
    controller.enableSnapToGround(0.2);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(PILL_MASS);
    controller.setSlideEnabled(true);
    controller.setNormalNudgeFactor(NUDGE);
    controller.setMaxSlopeClimbAngle(PILL_MOTOR.maxSlope);
    controller.setMinSlopeSlideAngle((56 * Math.PI) / 180);
    ctrl.current = controller;
    // Tag the body so sensors and tools can tell the pill apart from props.
    if (bodyRef.current) bodyRef.current.userData = "pill";
    return () => {
      ctrl.current = null;
      readout.ready = false;
      world.removeCharacterController(controller);
    };
  }, [world]);

  useBeforePhysicsStep((w) => {
    const body = bodyRef.current;
    const controller = ctrl.current;
    if (!body || !controller || body.numColliders() < 1) return;
    const dt = w.timestep;
    if (dt <= 0) return;
    const collider = body.collider(0);
    const s = motor.current;
    PILL_MOTOR.gravity = pillGravity();

    const t = body.translation();
    if (teleport.to) {
      const to = teleport.to;
      teleport.to = null;
      body.setNextKinematicTranslation({ x: to.x, y: to.y, z: to.z });
      if (to.yaw !== undefined) look.yaw = to.yaw;
      motor.current = createMotorState();
      return;
    }
    if (t.y < KILL_Y) {
      body.setNextKinematicTranslation({ x: SPAWN[0], y: SPAWN[1], z: SPAWN[2] });
      motor.current = createMotorState();
      return;
    }

    let ix = touch.moveX;
    let iz = touch.moveY;
    if (held.has("KeyA") || held.has("ArrowLeft")) ix -= 1;
    if (held.has("KeyD") || held.has("ArrowRight")) ix += 1;
    if (held.has("KeyW") || held.has("ArrowUp")) iz += 1;
    if (held.has("KeyS") || held.has("ArrowDown")) iz -= 1;
    // While driving, the controls belong to the buggy and the pill stands parked.
    const parked = lab.driving;
    const input: MotorInput = {
      moveX: parked ? 0 : ix,
      moveZ: parked ? 0 : iz,
      yaw: look.yaw,
      sprint: !parked && (held.has("ShiftLeft") || held.has("ShiftRight") || touch.sprint),
      jump: !parked && (held.has("Space") || touch.jump),
    };

    const step = stepPill({
      world: w,
      body,
      collider,
      controller,
      motor: s,
      input,
      cfg: PILL_MOTOR,
      dt,
      footOffset: PILL_HALF + PILL_RADIUS,
      oneWayTop,
      surfaceVelocity,
    });
    const { desired, moved } = step;

    // Shove the gold ring: torque = r × displacement at each contact with it.
    let hinge: RapierRigidBody | null = null;
    let tx = 0;
    let ty = 0;
    let tz = 0;
    for (const h of step.hits) {
      if (!h.body || h.body.userData !== "hinge") continue;
      const com = h.body.translation();
      const rx = h.witness.x - com.x;
      const ry = h.witness.y - com.y;
      const rz = h.witness.z - com.z;
      tx += ry * desired.z - rz * desired.y;
      ty += rz * desired.x - rx * desired.z;
      tz += rx * desired.y - ry * desired.x;
      hinge = h.body as RapierRigidBody;
    }
    if (hinge && Math.hypot(desired.x, desired.z) > 1e-4) {
      readout.hingeTouch = readout.steps;
      const mag = Math.hypot(tx, ty, tz);
      const clip = mag > 0.045 ? 0.045 / mag : 1;
      hinge.applyTorqueImpulse({ x: tx * clip * 42, y: ty * clip * 42, z: tz * clip * 42 }, true);
    }
    const next = step.next;
    _q.setFromAxisAngle(_up, look.yaw);
    rot.x = _q.x;
    rot.y = _q.y;
    rot.z = _q.z;
    rot.w = _q.w;
    body.setNextKinematicRotation(rot);

    readout.speed = Math.hypot(moved.x, moved.z) / dt;
    readout.grounded = s.grounded;
    readout.steps += 1;
    readout.x = next.x;
    readout.y = next.y;
    readout.z = next.z;
    stepped.current = true;
  });

  useFrame((state, deltaTime) => {
    const dt = Math.min(0.05, Math.max(deltaTime, 0));
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.getWorldPosition(_focus);
    readout.x = _focus.x;
    readout.y = _focus.y;
    readout.z = _focus.z;
    if (stepped.current) readout.ready = true;
    if (follow.active) {
      // Chase camera: aim at the vehicle and swing the view round behind its heading.
      _focus.set(follow.x, follow.y, follow.z);
      let d = follow.yaw - look.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      look.yaw += d * (1 - Math.exp(-3 * dt));
    }

    const yaw = look.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const sp = Math.sin(look.pitch);
    const cp = Math.cos(look.pitch);
    _focus.y += 0.55;
    _desired.set(_focus.x - fx * CAM_DIST * cp, _focus.y + CAM_DIST * sp, _focus.z - fz * CAM_DIST * cp);

    const body = bodyRef.current;
    if (body) {
      if (!ray.current) ray.current = new rapier.Ray(rayOrigin, rayDir);
      _ray.copy(_desired).sub(_focus);
      const len = _ray.length();
      if (len > 0.05) {
        _ray.multiplyScalar(1 / len);
        rayOrigin.x = _focus.x;
        rayOrigin.y = _focus.y;
        rayOrigin.z = _focus.z;
        rayDir.x = _ray.x;
        rayDir.y = _ray.y;
        rayDir.z = _ray.z;
        // Only static geometry pulls the camera in. Balls and sensor volumes rolling past should not make it twitch.
        const flags = QueryFilterFlags.EXCLUDE_SENSORS | QueryFilterFlags.EXCLUDE_DYNAMIC;
        const hit = world.castRay(ray.current, len, true, flags, undefined, undefined, body);
        if (hit && hit.timeOfImpact < len) {
          const pull = Math.max(0.55, hit.timeOfImpact - 0.22);
          _desired.copy(_focus).addScaledVector(_ray, pull);
        }
      }
    }

    const k = camReady.current ? 1 - Math.exp(-8 * Math.max(dt, 1 / 120)) : 1;
    camReady.current = true;
    cam.current.lerp(_desired, k);
    state.camera.position.copy(cam.current);
    state.camera.lookAt(_focus);
  });

  return (
    <RigidBody
      ref={bodyRef}
      type="kinematicPosition"
      colliders={false}
      position={SPAWN}
      friction={0.05}
      restitution={0}
      enabledRotations={[false, true, false]}
    >
      <CapsuleCollider args={[PILL_HALF, PILL_RADIUS]} />
      <mesh ref={meshRef} castShadow>
        <capsuleGeometry args={[PILL_RADIUS, PILL_HALF * 2, 8, 20]} />
        <meshStandardMaterial color="#e7e2d6" roughness={0.4} metalness={0.08} />
      </mesh>
      <mesh scale={1.015}>
        <capsuleGeometry args={[PILL_RADIUS, PILL_HALF * 2, 6, 12]} />
        <meshBasicMaterial color="#e4a15a" wireframe transparent opacity={0.7} />
      </mesh>
      <mesh position={[0, 0.22, -(PILL_RADIUS + 0.02)]} castShadow>
        <sphereGeometry args={[0.11, 16, 12]} />
        <meshStandardMaterial color="#1c1612" roughness={0.35} metalness={0.45} />
      </mesh>
    </RigidBody>
  );
}
