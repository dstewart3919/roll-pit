import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, type Texture } from "three";
import { ActiveCollisionTypes } from "@dimforge/rapier3d-compat";
import {
  BallCollider,
  ConeCollider,
  CuboidCollider,
  CylinderCollider,
  RigidBody,
  TrimeshCollider,
  useAfterPhysicsStep,
  usePrismaticJoint,
  useSpringJoint,
} from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { readout } from "./input";

const BIG_R = 0.55 * 3;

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

function BigBall({
  position,
  map,
  linvel,
  angvel,
}: {
  position: [number, number, number];
  map: Texture;
  linvel: [number, number, number];
  angvel: [number, number, number];
}) {
  const ref = useRef<RapierRigidBody>(null);
  useKick(ref, linvel, angvel);
  return (
    <RigidBody ref={ref} position={position} colliders={false} ccd canSleep={false} linearDamping={0.08} angularDamping={0.04}>
      <BallCollider args={[BIG_R]} mass={34} friction={0.86} restitution={0.22} />
      <mesh castShadow receiveShadow>
        <sphereGeometry args={[BIG_R, 28, 20]} />
        <meshStandardMaterial map={map} roughness={0.4} metalness={0.08} />
      </mesh>
    </RigidBody>
  );
}

function RollingCylinder() {
  const ref = useRef<RapierRigidBody>(null);
  const radius = 0.46;
  const speed = 1.6;
  useKick(ref, [speed, 0, 0], [0, 0, speed / radius]);
  return (
    <RigidBody ref={ref} position={[-9.4, radius, 12.4]} rotation={[Math.PI / 2, 0, 0]} colliders={false} ccd linearDamping={0.04} angularDamping={0.02}>
      <CylinderCollider args={[0.85, radius]} mass={11} friction={0.95} restitution={0.04} />
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius, 1.7, 20]} />
        <meshStandardMaterial color="#c5ccd4" roughness={0.42} metalness={0.32} />
      </mesh>
    </RigidBody>
  );
}

function LooseCone() {
  const ref = useRef<RapierRigidBody>(null);
  const radius = 0.62;
  const half = 0.72;
  useKick(ref, [0.3, 0, 0.1], [0.5, 1.4, 0.25]);
  return (
    <RigidBody ref={ref} position={[-12.2, half, 7.6]} colliders={false} ccd angularDamping={0.08} linearDamping={0.1}>
      <ConeCollider args={[half, radius]} mass={9} friction={0.7} restitution={0.08} />
      <mesh castShadow receiveShadow>
        <coneGeometry args={[radius, half * 2, 18]} />
        <meshStandardMaterial color="#c47845" roughness={0.62} metalness={0.12} flatShading />
      </mesh>
    </RigidBody>
  );
}

function wedgeData() {
  const vertices = new Float32Array([
    -1.6, 0, 2.1, 1.6, 0, 2.1, 1.6, 0, -2.1, -1.6, 0, -2.1, -1.6, 1.35, -2.1, 1.6, 1.35, -2.1,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, 3, 4, 5, 3, 5, 2, 0, 1, 5, 0, 5, 4, 0, 4, 3, 1, 2, 5,
  ]);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(vertices, 3));
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return { vertices, indices, geo };
}

function MeshRamp() {
  const mesh = useMemo(wedgeData, []);
  return (
    <RigidBody type="fixed" position={[-13.2, 0, 1.4]} colliders={false} friction={0.95}>
      <TrimeshCollider args={[mesh.vertices, mesh.indices]} />
      <mesh geometry={mesh.geo} castShadow receiveShadow>
        <meshStandardMaterial color="#3a4250" roughness={0.78} metalness={0.16} />
      </mesh>
    </RigidBody>
  );
}

function moundData() {
  const n = 12;
  const verts = n + 1;
  const span = 7;
  const positions: number[] = [];
  const indices: number[] = [];
  const heightAt = (x: number, z: number) => {
    const u = x / n - 0.5;
    const v = z / n - 0.5;
    return Math.max(0, 1.15 * (1 - Math.hypot(u, v) * 2.05));
  };
  for (let z = 0; z < verts; z += 1) {
    for (let x = 0; x < verts; x += 1) {
      positions.push((x / n - 0.5) * span, heightAt(x, z), (z / n - 0.5) * span);
    }
  }
  for (let z = 0; z < n; z += 1) {
    for (let x = 0; x < n; x += 1) {
      const a = z * verts + x;
      const b = a + 1;
      const c = a + verts;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { vertices: new Float32Array(positions), indices: new Uint32Array(indices), geo };
}

function Mound() {
  const data = useMemo(moundData, []);
  return (
    <RigidBody type="fixed" position={[12.4, 0, -5.5]} colliders={false} friction={0.95}>
      <TrimeshCollider args={[data.vertices, data.indices]} />
      <mesh geometry={data.geo} receiveShadow>
        <meshStandardMaterial color="#2c3340" roughness={0.9} metalness={0.08} side={2} />
      </mesh>
    </RigidBody>
  );
}

function TripPad() {
  const [hot, setHot] = useState(0);
  useEffect(() => {
    readout.sensor = hot;
  }, [hot]);
  return (
    <RigidBody type="fixed" position={[0, 0.55, 9.7]} colliders={false}>
      <CuboidCollider
        args={[1.35, 0.55, 1.05]}
        sensor
        activeCollisionTypes={ActiveCollisionTypes.DEFAULT | ActiveCollisionTypes.KINEMATIC_FIXED}
        onIntersectionEnter={() => setHot((n) => n + 1)}
        onIntersectionExit={() => setHot((n) => Math.max(0, n - 1))}
      />
      <mesh position={[0, -0.5, 0]} receiveShadow>
        <boxGeometry args={[2.7, 0.06, 2.5]} />
        <meshStandardMaterial color={hot > 0 ? "#e4a15a" : "#243044"} roughness={0.55} metalness={0.2} emissive={hot > 0 ? "#e4a15a" : "#000000"} emissiveIntensity={hot > 0 ? 0.35 : 0} />
      </mesh>
    </RigidBody>
  );
}

function Shot({
  position,
  velocity,
  ccd,
  color,
}: {
  position: [number, number, number];
  velocity: [number, number, number];
  ccd?: boolean;
  color: string;
}) {
  const ref = useRef<RapierRigidBody>(null);
  useKick(ref, velocity);
  return (
    <RigidBody ref={ref} position={position} colliders={false} ccd={!!ccd} gravityScale={0.2} linearDamping={0} canSleep={false}>
      <BallCollider args={[0.22]} mass={1.1} friction={0.2} restitution={0.45} />
      <mesh castShadow>
        <sphereGeometry args={[0.22, 16, 12]} />
        <meshStandardMaterial color={color} roughness={0.35} metalness={0.15} emissive={ccd ? "#efe8da" : "#000000"} emissiveIntensity={ccd ? 0.2 : 0} />
      </mesh>
    </RigidBody>
  );
}

function CcdLane() {
  const [shot, setShot] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setShot((n) => n + 1), 2600);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      <RigidBody type="fixed" position={[12.6, 1.35, 15.4]} colliders={false} friction={0.2} restitution={0.4}>
        <CuboidCollider args={[0.02, 0.85, 1.15]} />
        <mesh>
          <boxGeometry args={[0.04, 1.7, 2.3]} />
          <meshStandardMaterial color="#9eb0c4" transparent opacity={0.45} roughness={0.2} metalness={0.4} />
        </mesh>
      </RigidBody>
      <Shot key={`ccd-${shot}`} position={[8.4, 1.35, 14.85]} velocity={[42, 0, 0]} ccd color="#efe8da" />
      <Shot key={`raw-${shot}`} position={[8.4, 1.35, 15.95]} velocity={[42, 0, 0]} color="#8d5a3c" />
    </>
  );
}

function WallSpring() {
  const mount = useRef<RapierRigidBody>(null);
  const pad = useRef<RapierRigidBody>(null);
  usePrismaticJoint(mount as RefObject<RapierRigidBody>, pad as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    [1, 0, 0],
    [-0.92, -0.18],
  ]);
  useSpringJoint(mount as RefObject<RapierRigidBody>, pad as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    0.78,
    420,
    16,
  ]);
  useAfterPhysicsStep(() => {
    const p = pad.current?.translation();
    if (p) readout.spring = p.x;
  });
  return (
    <>
      <RigidBody ref={mount} type="fixed" position={[3.35, 1.15, 12]} colliders={false}>
        <CuboidCollider args={[0.18, 1.05, 0.85]} />
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.36, 2.1, 1.7]} />
          <meshStandardMaterial color="#1a1f28" roughness={0.84} metalness={0.2} />
        </mesh>
      </RigidBody>
      <RigidBody ref={pad} position={[2.57, 1.15, 12]} colliders={false} linearDamping={0.4} gravityScale={0} canSleep={false}>
        <CuboidCollider args={[0.12, 0.62, 0.62]} mass={6} friction={0.55} restitution={0.02} />
        <mesh castShadow>
          <boxGeometry args={[0.22, 1.24, 1.24]} />
          <meshStandardMaterial color="#e4a15a" roughness={0.38} metalness={0.28} />
        </mesh>
      </RigidBody>
      <Coil mount={mount} pad={pad} />
    </>
  );
}

function Coil({
  mount,
  pad,
}: {
  mount: { current: RapierRigidBody | null };
  pad: { current: RapierRigidBody | null };
}) {
  const mesh = useRef<import("three").Mesh>(null);
  useFrame(() => {
    const a = mount.current?.translation();
    const b = pad.current?.translation();
    const rod = mesh.current;
    if (!a || !b || !rod) return;
    const dx = Math.abs(b.x - a.x);
    rod.position.set((a.x + b.x) / 2, a.y, a.z);
    rod.scale.y = Math.max(0.2, dx / 0.48);
  });
  return (
    <mesh ref={mesh} rotation={[0, 0, Math.PI / 2]} position={[2.96, 1.15, 12]}>
      <cylinderGeometry args={[0.1, 0.1, 0.48, 8]} />
      <meshStandardMaterial color="#d5dbe3" roughness={0.35} metalness={0.45} />
    </mesh>
  );
}

function SpringPair() {
  const a = useRef<RapierRigidBody>(null);
  const b = useRef<RapierRigidBody>(null);
  useSpringJoint(a as RefObject<RapierRigidBody>, b as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    1.7,
    55,
    3.5,
  ]);
  return (
    <>
      <RigidBody ref={a} position={[-8.2, 0.42, 13.6]} colliders={false} ccd linearDamping={0.2} angularDamping={0.2}>
        <BallCollider args={[0.38]} mass={5} friction={0.7} restitution={0.1} />
        <mesh castShadow>
          <sphereGeometry args={[0.38, 16, 12]} />
          <meshStandardMaterial color="#efe8da" roughness={0.35} metalness={0.18} />
        </mesh>
      </RigidBody>
      <RigidBody ref={b} position={[-6.5, 0.42, 13.6]} colliders={false} ccd linearDamping={0.2} angularDamping={0.2}>
        <BallCollider args={[0.38]} mass={5} friction={0.7} restitution={0.1} />
        <mesh castShadow>
          <sphereGeometry args={[0.38, 16, 12]} />
          <meshStandardMaterial color="#c47845" roughness={0.4} metalness={0.16} />
        </mesh>
      </RigidBody>
    </>
  );
}
function SpringOrb() {
  const anchor = useRef<RapierRigidBody>(null);
  const orb = useRef<RapierRigidBody>(null);
  useSpringJoint(anchor as RefObject<RapierRigidBody>, orb as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    1.45,
    90,
    5,
  ]);
  return (
    <>
      <RigidBody ref={anchor} type="fixed" position={[4.5, 4.3, 11.2]} colliders={false}>
        <mesh>
          <boxGeometry args={[0.28, 0.28, 0.28]} />
          <meshStandardMaterial color="#8e97a3" roughness={0.4} metalness={0.3} />
        </mesh>
      </RigidBody>
      <RigidBody ref={orb} position={[4.5, 2.55, 11.2]} colliders={false} ccd linearDamping={0.15} angularDamping={0.2}>
        <BallCollider args={[0.34]} mass={3.5} friction={0.55} restitution={0.12} />
        <mesh castShadow>
          <sphereGeometry args={[0.34, 18, 14]} />
          <meshStandardMaterial color="#efe8da" roughness={0.32} metalness={0.22} />
        </mesh>
      </RigidBody>
    </>
  );
}

const BIGS: { position: [number, number, number]; tint: number; linvel: [number, number, number]; angvel: [number, number, number] }[] = [
  { position: [-6.6, BIG_R + 0.06, 14.8], tint: 0, linvel: [0.35, 0, -0.25], angvel: [0.35, 0.15, 0.5] },
  { position: [6.4, BIG_R + 0.06, 15.4], tint: 1, linvel: [-0.4, 0, -0.15], angvel: [-0.4, 0.2, 0.35] },
  { position: [-1.8, 5.4, 2.2], tint: 2, linvel: [0.15, 0, 0.2], angvel: [0.8, 0.15, 0.4] },
];

export function Gallery({ stripes }: { stripes: Texture[] }) {
  return (
    <>
      {BIGS.map((ball) => (
        <BigBall key={ball.position.join(",")} position={ball.position} map={stripes[ball.tint] ?? stripes[0]!} linvel={ball.linvel} angvel={ball.angvel} />
      ))}
      <RollingCylinder />
      <LooseCone />
      <MeshRamp />
      <Mound />
      <TripPad />
      <CcdLane />
      <SpringOrb />
      <SpringPair />
      <WallSpring />
    </>
  );
}
