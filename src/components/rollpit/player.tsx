import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { QueryFilterFlags, type KinematicCharacterController, type Ray } from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3, type Mesh } from "three";
import { held, look, readout, touch } from "./input";
import { oneWayTop } from "./oneway";
import { GRAVITY, JUMP_SPEED, PILL_HALF, PILL_RADIUS, RUN_SPEED, WALK_SPEED } from "./tune";

const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _focus = new Vector3();
const _desired = new Vector3();
const _ray = new Vector3();
const delta = { x: 0, y: 0, z: 0 };
const next = { x: 0, y: 0, z: 0 };
const rot = { x: 0, y: 0, z: 0, w: 1 };
const rayOrigin = { x: 0, y: 0, z: 0 };
const rayDir = { x: 0, y: 0, z: -1 };

const CAM_DIST = 5.4;
const SKIN = 0.05;
const NUDGE = 0.005;
const FLOOR_NY = Math.cos((48 * Math.PI) / 180);

export function PillPlayer() {
  const bodyRef = useRef<RapierRigidBody>(null);
  const meshRef = useRef<Mesh>(null);
  const { world, rapier } = useRapier();
  const ctrl = useRef<KinematicCharacterController | null>(null);
  const ray = useRef<Ray | null>(null);
  const vy = useRef(0);
  const grounded = useRef(false);
  const wasGrounded = useRef(false);
  const grip = useRef(1);
  const slide = useRef({ x: 0, z: 0 });
  const jumpLatch = useRef(false);
  const stepped = useRef(false);
  const cam = useRef(new Vector3(0, 4.2, 18));
  const camReady = useRef(false);

  useEffect(() => {
    const controller = world.createCharacterController(SKIN);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(0.28, 0.18, false);
    controller.enableSnapToGround(0.2);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(74);
    controller.setSlideEnabled(true);
    controller.setNormalNudgeFactor(NUDGE);
    controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((56 * Math.PI) / 180);
    ctrl.current = controller;
    return () => {
      ctrl.current = null;
      readout.ready = false;
      world.removeCharacterController(controller);
    };
  }, [world]);

  useBeforePhysicsStep(() => {
    const body = bodyRef.current;
    const controller = ctrl.current;
    if (!body || !controller || body.numColliders() < 1) return;
    const dt = 1 / 60;
    const collider = body.collider(0);

    let ix = touch.moveX;
    let iz = touch.moveY;
    if (held.has("KeyA") || held.has("ArrowLeft")) ix -= 1;
    if (held.has("KeyD") || held.has("ArrowRight")) ix += 1;
    if (held.has("KeyW") || held.has("ArrowUp")) iz += 1;
    if (held.has("KeyS") || held.has("ArrowDown")) iz -= 1;
    const mag = Math.hypot(ix, iz);
    if (mag > 1) {
      ix /= mag;
      iz /= mag;
    }

    const yaw = look.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const sprint = held.has("ShiftLeft") || held.has("ShiftRight") || touch.sprint;
    const speed = sprint ? RUN_SPEED : WALK_SPEED;

    const jumpDown = held.has("Space") || touch.jump;
    const jumpEdge = jumpDown && !jumpLatch.current;
    jumpLatch.current = jumpDown;
    if (jumpEdge && grounded.current) {
      vy.current = JUMP_SPEED;
    } else if (!grounded.current) {
      vy.current -= GRAVITY * dt;
      if (vy.current < -22) vy.current = -22;
    } else if (vy.current < 0) {
      vy.current = -3;
    }

    const wishX = (fx * iz + rx * ix) * speed;
    const wishZ = (fz * iz + rz * ix) * speed;
    const grippy = grounded.current && grip.current >= 0.35;
    if (grippy) {
      slide.current.x = wishX;
      slide.current.z = wishZ;
    } else {
      const rate = grounded.current ? 1.6 + grip.current * 12 : 1.2;
      const k = 1 - Math.exp(-rate * dt);
      slide.current.x += (wishX - slide.current.x) * k;
      slide.current.z += (wishZ - slide.current.z) * k;
    }

    if (vy.current > 0) {
      controller.disableSnapToGround();
      controller.disableAutostep();
    } else {
      controller.enableSnapToGround(0.2);
      controller.enableAutostep(0.28, 0.18, false);
    }

    const feet = body.translation().y - (PILL_HALF + PILL_RADIUS);
    delta.x = slide.current.x * dt;
    delta.y = vy.current * dt;
    delta.z = slide.current.z * dt;
    controller.computeColliderMovement(collider, delta, QueryFilterFlags.EXCLUDE_SENSORS, undefined, (other) => {
      const top = oneWayTop.get(other.handle);
      if (top === undefined) return true;
      return feet >= top - 0.1;
    });
    const mv = controller.computedMovement();
    let mx = mv.x;
    let my = mv.y;
    let mz = mv.z;

    let hinge: RapierRigidBody | null = null;
    let tx = 0;
    let ty = 0;
    let tz = 0;
    let floor = false;
    let ceiling = false;
    let groundFriction = 1;
    let groundRest = 0;
    let bestNy = FLOOR_NY;
    const incoming = vy.current;
    const carried = new Set<number>();
    const hits = controller.numComputedCollisions();
    for (let i = 0; i < hits; i += 1) {
      const hit = controller.computedCollision(i);
      if (!hit) continue;
      const nx = hit.normal1.x;
      const ny = hit.normal1.y;
      const nz = hit.normal1.z;
      if (ny >= FLOOR_NY) floor = true;
      if (ny < -0.05) ceiling = true;
      if (ny >= bestNy && hit.collider) {
        bestNy = ny;
        groundFriction = hit.collider.friction();
        groundRest = hit.collider.restitution();
      }

      const other = hit.collider?.parent() ?? null;
      if (other?.isKinematic() && ny < FLOOR_NY && !carried.has(other.handle)) {
        carried.add(other.handle);
        const p = hit.witness1;
        const v = other.velocityAtPoint({ x: p.x, y: p.y, z: p.z });
        const vn = v.x * nx + v.y * ny + v.z * nz;
        mx -= (v.x - nx * vn) * dt;
        my -= (v.y - ny * vn) * dt;
        mz -= (v.z - nz * vn) * dt;
      }
      if (!other || other.userData !== "hinge") continue;
      const com = other.translation();
      const rx = hit.witness1.x - com.x;
      const ry = hit.witness1.y - com.y;
      const rz = hit.witness1.z - com.z;
      tx += ry * delta.z - rz * delta.y;
      ty += rz * delta.x - rx * delta.z;
      tz += rx * delta.y - ry * delta.x;
      hinge = other;
    }
    grounded.current = floor;
    if (floor && groundRest > 0.7 && !wasGrounded.current && incoming < -0.8) {
      vy.current = Math.min(10.5, -incoming * Math.min(groundRest, 0.92));
      grounded.current = false;
    } else if (grounded.current && vy.current < 0) {
      vy.current = -3;
    }
    grip.current = floor ? groundFriction : grip.current;
    wasGrounded.current = grounded.current;

    if (ceiling) {
      if (vy.current > 0) vy.current = 0;
      const wx = delta.x;
      const wz = delta.z;
      const w2 = wx * wx + wz * wz;
      if (w2 < 1e-8) {
        mx = 0;
        mz = 0;
      } else {
        const along = (mx * wx + mz * wz) / w2;
        const scale = Math.min(1, Math.max(0, along));
        mx = wx * scale;
        mz = wz * scale;
      }
      if (my > 0) my = 0;
    }
    if (hinge && Math.hypot(delta.x, delta.z) > 1e-4) {
      readout.hingeTouch = readout.steps;
      const mag = Math.hypot(tx, ty, tz);
      const clip = mag > 0.045 ? 0.045 / mag : 1;
      hinge.applyTorqueImpulse({ x: tx * clip * 42, y: ty * clip * 42, z: tz * clip * 42 }, true);
    }

    const t = body.translation();
    next.x = t.x + mx;
    next.y = t.y + my;
    next.z = t.z + mz;
    body.setNextKinematicTranslation(next);
    _q.setFromAxisAngle(_up, yaw);
    rot.x = _q.x;
    rot.y = _q.y;
    rot.z = _q.z;
    rot.w = _q.w;
    body.setNextKinematicRotation(rot);

    readout.speed = dt > 1e-4 ? Math.hypot(mx, mz) / dt : 0;
    readout.grounded = grounded.current;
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
        const hit = world.castRay(ray.current, len, true, undefined, undefined, undefined, body);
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
      position={[0, 1.15, 12]}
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
