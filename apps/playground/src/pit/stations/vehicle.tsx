import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import type { DynamicRayCastVehicleController } from "@dimforge/rapier3d-compat";
import type { Group } from "three";
import { BUGGY, buggySag } from "../../lab/config";
import { lab, setLab, useLab } from "../../lab/store";
import { isAlive } from "../../lab/safe";
import { createBuggy, driveBuggy } from "../../lab/vehicle";
import { fmt, useStation } from "../../lab/useStation";
import { follow, held, teleport, touch } from "../input";

/** Toggle driving. Leaving parks the pill beside the buggy. */
export const buggyState = { x: BUGGY.start[0], y: BUGGY.start[1], z: BUGGY.start[2], yaw: 0, speed: 0, contacts: 0, sag: 0 };
export function toggleDrive() {
  if (lab.driving) {
    // Step out on the driver's side, facing the same way as the buggy.
    const sx = Math.cos(buggyState.yaw);
    const sz = -Math.sin(buggyState.yaw);
    teleport.to = { x: buggyState.x + sx * 2.2, y: buggyState.y + 0.5, z: buggyState.z + sz * 2.2, yaw: buggyState.yaw };
    follow.active = false;
    setLab({ driving: false });
  } else {
    setLab({ driving: true });
  }
}

const ignorePill = (c: { parent: () => { userData?: unknown } | null }) => c.parent()?.userData !== "pill";

/**
 * Ray-cast buggy (Rapier's DynamicRayCastVehicleController). Four suspension rays, all-wheel
 * drive, front steering. Its readout checks the suspension sag against g / (4 k) and the
 * launch acceleration against F / m.
 */
export function Buggy() {
  const { world } = useRapier();
  const chassis = useRef<RapierRigidBody>(null);
  const ctrl = useRef<DynamicRayCastVehicleController | null>(null);
  const wheels = useRef<(Group | null)[]>([]);
  const spins = useRef<(Group | null)[]>([]);
  const upsideDown = useRef(0);
  const driving = useLab((s) => s.driving);
  const [hx, hy, hz] = BUGGY.half;

  useEffect(
    () => () => {
      const v = ctrl.current;
      ctrl.current = null;
      follow.active = false;
      if (lab.driving) setLab({ driving: false });
      // The world may already be freed on a scene switch; removing is best-effort.
      if (v) {
        try {
          world.removeVehicleController(v);
        } catch {
          /* world gone */
        }
      }
    },
    [world],
  );

  useBeforePhysicsStep((w) => {
    const b = chassis.current;
    if (!isAlive(w, b)) return;
    if (!ctrl.current) ctrl.current = createBuggy(w, b);
    const driving = lab.driving;
    let throttle = 0; // eslint-disable-line prefer-const
    let steer = 0;
    if (driving) {
      if (held.has("KeyW") || held.has("ArrowUp")) throttle += 1;
      if (held.has("KeyS") || held.has("ArrowDown")) throttle -= 1;
      if (held.has("KeyA") || held.has("ArrowLeft")) steer += 1;
      if (held.has("KeyD") || held.has("ArrowRight")) steer -= 1;
      throttle += touch.moveY;
      steer -= touch.moveX;
    }
    // Parked: hand brake on, so it does not roll away.
    const brake = !driving || held.has("Space") || touch.jump;
    driveBuggy(ctrl.current, { throttle, steer, brake }, w.timestep, ignorePill as never);
  });

  useAfterPhysicsStep((w) => {
    const b = chassis.current;
    const v = ctrl.current;
    if (!isAlive(w, b) || !v) return;
    const t = b.translation();
    const q = b.rotation();
    // Heading of local +X, as a camera yaw (yaw 0 looks down −Z).
    const fx = 1 - 2 * (q.y * q.y + q.z * q.z);
    const fz = 2 * (q.x * q.z - q.w * q.y);
    buggyState.x = t.x;
    buggyState.y = t.y;
    buggyState.z = t.z;
    buggyState.yaw = Math.atan2(-fx, -fz);
    buggyState.speed = v.currentVehicleSpeed();
    let n = 0;
    let sag = 0;
    for (let i = 0; i < v.numWheels(); i += 1) {
      if (v.wheelIsInContact(i)) n += 1;
      sag += BUGGY.restLength - (v.wheelSuspensionLength(i) ?? BUGGY.restLength);
    }
    buggyState.contacts = n;
    buggyState.sag = sag / v.numWheels();
    if (lab.driving) {
      follow.active = true;
      follow.x = t.x;
      follow.y = t.y + 0.3;
      follow.z = t.z;
      follow.yaw = buggyState.yaw;
    }
    // Self-righting: flipped for two seconds, or off the world, puts it back at the start.
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
    upsideDown.current = upY < 0.2 ? upsideDown.current + w.timestep : 0;
    if (upsideDown.current > 2 || t.y < -5) {
      upsideDown.current = 0;
      const s = Math.sin(BUGGY.yaw / 2);
      const c = Math.cos(BUGGY.yaw / 2);
      b.setTranslation({ x: BUGGY.start[0], y: BUGGY.start[1], z: BUGGY.start[2] }, true);
      b.setRotation({ x: 0, y: s, z: 0, w: c }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  });

  useFrame(() => {
    const v = ctrl.current;
    if (!v) return;
    for (let i = 0; i < BUGGY.wheels.length; i += 1) {
      const g = wheels.current[i];
      const s = spins.current[i];
      if (!g || !s) continue;
      const [x, y, z] = BUGGY.wheels[i]!;
      g.position.set(x, y - (v.wheelSuspensionLength(i) ?? BUGGY.restLength), z);
      g.rotation.y = v.wheelSteering(i) ?? 0;
      // Rolling forward along +X spins the wheel about −Z.
      s.rotation.z = -(v.wheelRotation(i) ?? 0);
    }
  });

  useStation({
    id: "buggy",
    scene: "mechanics",
    title: "Ray-cast buggy",
    where: BUGGY.start,
    reach: 6,
    blurb:
      "Each wheel is a ray and a spring-damper, not a rolling body: the industry-standard raycast vehicle from Bullet, ported in Rapier. Suspension stiffness is per unit of chassis mass, so the car sags the same amount whatever it weighs. Drive with WASD or the stick, brake with Space or Jump, and try the ramp.",
    formula: ["sag = g / (4 k)", "a = Σ F_engine / m", "tyre grip ≤ friction slip × load"],
    controls: [{ kind: "button", label: driving ? "Get out (V)" : "Drive (V)", run: toggleDrive }],
    readout: () => [
      `${fmt(Math.abs(buggyState.speed), 1)} m/s · ${fmt(Math.abs(buggyState.speed) * 3.6, 0)} km/h · wheels down ${buggyState.contacts}/4`,
      `Suspension sag ${fmt(buggyState.sag * 100, 1)} cm · predicted at rest ${fmt(buggySag(lab.gravity) * 100, 1)} cm`,
      `Launch accel F/m = ${fmt((BUGGY.engineForce * 4) / BUGGY.mass, 1)} m/s²`,
    ],
  });

  const r = BUGGY.wheelRadius;
  const ramp = BUGGY.ramp;
  return (
    <>
      <RigidBody type="fixed" position={ramp.position} rotation={[ramp.pitch, 0, 0]} colliders={false} friction={1}>
        <CuboidCollider args={ramp.half} friction={1} />
        <mesh castShadow receiveShadow>
          <boxGeometry args={[ramp.half[0] * 2, ramp.half[1] * 2, ramp.half[2] * 2]} />
          <meshStandardMaterial color="#3a4250" roughness={0.8} metalness={0.15} />
        </mesh>
      </RigidBody>
      <RigidBody ref={chassis} position={BUGGY.start} rotation={[0, BUGGY.yaw, 0]} colliders={false} canSleep={false} ccd>
        <CuboidCollider args={BUGGY.half} mass={BUGGY.mass} friction={0.5} restitution={0.05} />
        <mesh castShadow receiveShadow>
          <boxGeometry args={[hx * 2, hy * 2, hz * 2]} />
          <meshStandardMaterial color="#e4a15a" roughness={0.45} metalness={0.25} />
        </mesh>
        <mesh position={[-0.15, hy + 0.18, 0]} castShadow>
          <boxGeometry args={[hx * 0.9, 0.36, hz * 1.6]} />
          <meshStandardMaterial color="#1a1f28" roughness={0.3} metalness={0.5} transparent opacity={0.85} />
        </mesh>
        {BUGGY.wheels.map((_, i) => (
          <group
            key={i}
            ref={(g) => {
              wheels.current[i] = g;
            }}
          >
            <group
              ref={(g) => {
                spins.current[i] = g;
              }}
            >
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[r, r, 0.26, 18]} />
                <meshStandardMaterial color="#1c1612" roughness={0.9} />
              </mesh>
              <mesh position={[0, 0, i % 2 ? -0.14 : 0.14]}>
                <boxGeometry args={[r * 1.2, 0.08, 0.02]} />
                <meshStandardMaterial color="#8e97a3" metalness={0.6} roughness={0.3} />
              </mesh>
            </group>
          </group>
        ))}
      </RigidBody>
    </>
  );
}
