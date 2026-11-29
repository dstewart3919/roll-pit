import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Euler, Quaternion, Vector3 } from "three";
import { BallCollider, ConvexHullCollider, CuboidCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { readout } from "./input";

const AXIS = {
  x: new Vector3(1, 0, 0),
  y: new Vector3(0, 1, 0),
  z: new Vector3(0, 0, 1),
};

function useKick(
  ref: { current: RapierRigidBody | null },
  linvel?: [number, number, number],
  angvel?: [number, number, number],
) {
  const booted = useRef(false);
  useAfterPhysicsStep(() => {
    if (booted.current) return;
    const api = ref.current;
    if (!api) return;
    booted.current = true;
    if (linvel) api.setLinvel({ x: linvel[0], y: linvel[1], z: linvel[2] }, true);
    if (angvel) api.setAngvel({ x: angvel[0], y: angvel[1], z: angvel[2] }, true);
  });
}

function RingColliders({
  radius,
  tube,
  count,
  massEach,
  friction = 0.72,
}: {
  radius: number;
  tube: number;
  count: number;
  massEach: number;
  friction?: number;
}) {
  const nodes: ReactNode[] = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    nodes.push(
      <BallCollider
        key={i}
        args={[tube * 0.92]}
        position={[Math.cos(a) * radius, Math.sin(a) * radius, 0]}
        mass={massEach}
        friction={friction}
        restitution={0.05}
      />,
    );
  }
  return nodes;
}

function RingNubs({ radius, tube }: { radius: number; tube: number }) {
  return (
    <>
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * radius, Math.sin(a) * radius, 0]} castShadow>
            <boxGeometry args={[tube * 1.2, tube * 0.4, tube * 1.35]} />
            <meshStandardMaterial color="#efe8da" roughness={0.4} metalness={0.12} />
          </mesh>
        );
      })}
    </>
  );
}

export function TorusBody({
  position,
  rotation,
  radius,
  tube,
  dynamic,
  angvel,
  linvel,
  color = "#c47845",
  mass = 28,
  track,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  radius: number;
  tube: number;
  dynamic?: boolean;
  angvel?: [number, number, number];
  linvel?: [number, number, number];
  color?: string;
  mass?: number;
  track?: "wheel" | "donut";
}) {
  const count = 20;
  const ref = useRef<RapierRigidBody>(null);
  useKick(ref, dynamic ? linvel : undefined, dynamic ? angvel : undefined);
  useAfterPhysicsStep(() => {
    const api = ref.current;
    if (!track || !api) return;
    const t = api.translation();
    if (track === "wheel") {
      readout.wheelZ = t.z;
      readout.wheelY = t.y;
      readout.wheelSpin = api.angvel().y;
    } else {
      readout.donutX = t.x;
      readout.donutZ = t.z;
    }
  });
  return (
    <RigidBody
      ref={ref}
      type={dynamic ? "dynamic" : "fixed"}
      position={position}
      rotation={rotation ?? [0, 0, 0]}
      colliders={false}
      ccd={!!dynamic}
      canSleep={!dynamic}
      linearDamping={dynamic ? 0.07 : 0}
      angularDamping={dynamic ? 0.03 : 0}
    >
      <RingColliders radius={radius} tube={tube} count={count} massEach={mass / count} />
      <mesh castShadow receiveShadow>
        <torusGeometry args={[radius, tube, 14, 36]} />
        <meshStandardMaterial color={color} metalness={0.7} roughness={0.34} />
      </mesh>
      <RingNubs radius={radius} tube={tube} />
    </RigidBody>
  );
}

export function HingeTorus({
  position,
  radius,
  tube,
  angvel,
  color = "#e4a15a",
  mass = 9,
}: {
  position: [number, number, number];
  radius: number;
  tube: number;
  angvel: [number, number, number];
  color?: string;
  mass?: number;
}) {
  const wheel = useRef<RapierRigidBody>(null);
  const quat = useRef(new Quaternion());
  const upright = useRef(new Quaternion());
  const euler = useRef(new Euler());
  useKick(wheel, undefined, angvel);
  useEffect(() => {
    if (wheel.current) wheel.current.userData = "hinge";
  }, []);
  useBeforePhysicsStep(() => {
    const api = wheel.current;
    if (!api) return;
    const hit = readout.steps - readout.hingeTouch < 36;
    const w = api.angvel();
    readout.wheelSpin = w.y;
    readout.wheelTilt = Math.hypot(w.x, w.z);
    const t = api.translation();
    readout.wheelZ = t.z;
    readout.wheelY = t.y;
    if (hit || readout.steps < 20) return;
    const k = 0.08;
    api.setAngvel(
      {
        x: w.x + (angvel[0] - w.x) * k,
        y: w.y + (angvel[1] - w.y) * k,
        z: w.z + (angvel[2] - w.z) * k,
      },
      true,
    );
    const r = api.rotation();
    quat.current.set(r.x, r.y, r.z, r.w);
    euler.current.setFromQuaternion(quat.current, "YXZ");
    euler.current.x = 0;
    euler.current.z = 0;
    upright.current.setFromEuler(euler.current);
    quat.current.slerp(upright.current, 0.08);
    const q = quat.current;
    api.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
  });
  const count = 18;
  return (
    <RigidBody
      ref={wheel}
      type="dynamic"
      position={position}
      colliders={false}
      canSleep={false}
      linearDamping={0.05}
      angularDamping={0.015}
      enabledTranslations={[false, false, false]}
    >
      <RingColliders radius={radius} tube={tube} count={count} massEach={mass / count} friction={0.9} />
      <mesh castShadow receiveShadow>
        <torusGeometry args={[radius, tube, 16, 40]} />
        <meshStandardMaterial color={color} metalness={0.72} roughness={0.3} />
      </mesh>
      <RingNubs radius={radius} tube={tube} />
    </RigidBody>
  );
}

export function DrivenRect({
  position,
  half,
  axis,
  speed,
  color = "#8e97a3",
}: {
  position: [number, number, number];
  half: [number, number, number];
  axis: "x" | "y" | "z";
  speed: number;
  color?: string;
}) {
  const body = useRef<RapierRigidBody>(null);
  const angle = useRef(0);
  const quat = useRef(new Quaternion());

  useBeforePhysicsStep(() => {
    const api = body.current;
    if (!api) return;
    angle.current += speed / 60;
    quat.current.setFromAxisAngle(AXIS[axis], angle.current);
    const q = quat.current;
    api.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    api.setNextKinematicTranslation({ x: position[0], y: position[1], z: position[2] });
  });

  return (
    <RigidBody ref={body} type="kinematicPosition" position={position} colliders={false}>
      <CuboidCollider args={half} friction={0.65} restitution={0.02} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[half[0] * 2, half[1] * 2, half[2] * 2]} />
        <meshStandardMaterial color={color} roughness={0.46} metalness={0.28} />
      </mesh>
      <mesh position={[half[0] * 0.72, 0, half[2] + 0.02]} castShadow>
        <boxGeometry args={[half[0] * 0.28, half[1] * 2.04, 0.06]} />
        <meshStandardMaterial color="#e4a15a" roughness={0.4} metalness={0.18} />
      </mesh>
    </RigidBody>
  );
}

export function TumbleRect({
  position,
  half,
  angvel,
  linvel,
  color = "#c5ccd4",
  mass = 14,
}: {
  position: [number, number, number];
  half: [number, number, number];
  angvel: [number, number, number];
  linvel?: [number, number, number];
  color?: string;
  mass?: number;
}) {
  const body = useRef<RapierRigidBody>(null);
  useKick(body, linvel, angvel);
  return (
    <RigidBody
      ref={body}
      position={position}
      colliders={false}
      ccd
      linearDamping={0.12}
      angularDamping={0.05}
      friction={0.62}
      restitution={0.08}
    >
      <CuboidCollider args={half} mass={mass} friction={0.7} restitution={0.08} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[half[0] * 2, half[1] * 2, half[2] * 2]} />
        <meshStandardMaterial color={color} roughness={0.48} metalness={0.2} />
      </mesh>
      <mesh position={[half[0] * 0.65, half[1] + 0.02, 0]} castShadow>
        <boxGeometry args={[half[0] * 0.35, 0.045, half[2] * 1.6]} />
        <meshStandardMaterial color="#e4a15a" roughness={0.42} metalness={0.16} />
      </mesh>
    </RigidBody>
  );
}

function pyramidHull(radius: number, height: number): Float32Array {
  const y0 = -height / 2;
  const y1 = height / 2;
  return new Float32Array([0, y1, 0, 0, y0, radius, radius, y0, 0, 0, y0, -radius, -radius, y0, 0]);
}

function tetraHull(radius: number): Float32Array {
  const s = radius / Math.sqrt(3);
  return new Float32Array([s, s, s, -s, -s, s, -s, s, -s, s, -s, -s]);
}

export function Pyramid({
  position,
  radius,
  height,
  rotation,
  angvel,
  color,
  mass = 18,
}: {
  position: [number, number, number];
  radius: number;
  height: number;
  rotation?: [number, number, number];
  angvel?: [number, number, number];
  color: string;
  mass?: number;
}) {
  const hull = useMemo(() => pyramidHull(radius, height), [radius, height]);
  const body = useRef<RapierRigidBody>(null);
  useKick(body, undefined, angvel);
  return (
    <RigidBody
      ref={body}
      position={position}
      rotation={rotation ?? [0, 0, 0]}
      colliders={false}
      ccd
      linearDamping={0.18}
      angularDamping={0.14}
      friction={0.88}
      restitution={0.04}
    >
      <ConvexHullCollider args={[hull]} mass={mass} friction={0.92} restitution={0.04} />
      <mesh castShadow receiveShadow>
        <coneGeometry args={[radius, height, 4]} />
        <meshStandardMaterial color={color} roughness={0.74} metalness={0.05} flatShading />
      </mesh>
    </RigidBody>
  );
}

export function Tetra({
  position,
  radius,
  rotation,
  angvel,
  color,
  mass = 12,
}: {
  position: [number, number, number];
  radius: number;
  rotation?: [number, number, number];
  angvel?: [number, number, number];
  color: string;
  mass?: number;
}) {
  const hull = useMemo(() => tetraHull(radius), [radius]);
  const body = useRef<RapierRigidBody>(null);
  useKick(body, undefined, angvel);
  return (
    <RigidBody
      ref={body}
      position={position}
      rotation={rotation ?? [0, 0, 0]}
      colliders={false}
      ccd
      linearDamping={0.14}
      angularDamping={0.1}
      friction={0.8}
      restitution={0.06}
    >
      <ConvexHullCollider args={[hull]} mass={mass} friction={0.84} restitution={0.06} />
      <mesh castShadow receiveShadow>
        <tetrahedronGeometry args={[radius, 0]} />
        <meshStandardMaterial color={color} roughness={0.55} metalness={0.16} flatShading />
      </mesh>
    </RigidBody>
  );
}
