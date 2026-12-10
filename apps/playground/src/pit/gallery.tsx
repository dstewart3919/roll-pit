import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, type Texture } from "three";
import { ActiveCollisionTypes, ActiveHooks, CoefficientCombineRule, ShapeType, SolverFlags } from "@dimforge/rapier3d-compat";
import { rollingAngularVelocity } from "@rollpit/physics-core";
import {
  BallCollider,
  ConeCollider,
  CuboidCollider,
  CylinderCollider,
  RigidBody,
  TrimeshCollider,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
  useFilterContactPair,
  usePrismaticJoint,
  useRapier,
  useRevoluteJoint,
  useSpringJoint,
} from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { readout } from "./input";
import { CCD_LANE } from "../lab/config";
import { oneWayTop } from "./oneway";
import { Hangers } from "./hangers";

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
  // Roll without slipping: ω = (up × v) / r. The old +v/r spun it backward, so it skidded at 2v.
  const w = rollingAngularVelocity({ x: speed, y: 0, z: 0 }, radius);
  useKick(ref, [speed, 0, 0], [w.x, w.y, w.z]);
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
  useEffect(() => () => mesh.geo.dispose(), [mesh]);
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
  useEffect(() => () => data.geo.dispose(), [data]);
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
        onIntersectionEnter={({ other }) => {
          if (other.rigidBody?.userData === "pill") setHot((n) => n + 1);
        }}
        onIntersectionExit={({ other }) => {
          if (other.rigidBody?.userData === "pill") setHot((n) => Math.max(0, n - 1));
        }}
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
      <BallCollider args={[CCD_LANE.shotRadius]} mass={1.1} friction={0.2} restitution={0.45} />
      <mesh castShadow>
        <sphereGeometry args={[CCD_LANE.shotRadius, 16, 12]} />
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
      <RigidBody type="fixed" position={[CCD_LANE.wallX, CCD_LANE.y, 15.4]} colliders={false} friction={0.2} restitution={0.4}>
        <CuboidCollider args={[CCD_LANE.wallHalf, 0.85, 1.15]} />
        <mesh>
          <boxGeometry args={[0.04, 1.7, 2.3]} />
          <meshStandardMaterial color="#9eb0c4" transparent opacity={0.45} roughness={0.2} metalness={0.4} />
        </mesh>
      </RigidBody>
      {/* Start x is chosen so the raw shot's 0.7 m steps straddle the wall. From 8.4 one sample landed inside it, so the "no CCD" shot sometimes hit. */}
      <Shot key={`ccd-${shot}`} position={[CCD_LANE.startX, CCD_LANE.y, CCD_LANE.zCcd]} velocity={[CCD_LANE.speed, 0, 0]} ccd color="#efe8da" />
      <Shot key={`raw-${shot}`} position={[CCD_LANE.startX, CCD_LANE.y, CCD_LANE.zRaw]} velocity={[CCD_LANE.speed, 0, 0]} color="#8d5a3c" />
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
function RidePlatform() {
  const body = useRef<RapierRigidBody>(null);
  const phase = useRef(0);
  const origin = { x: -16.2, y: 0.28, z: -4.6 };
  useBeforePhysicsStep((world) => {
    const api = body.current;
    const dt = world.timestep;
    if (!api || dt <= 0) return;
    phase.current += 0.65 * dt;
    // Velocity that lands exactly on the target this step, so there is no drift.
    const t = api.translation();
    const z = origin.z + Math.sin(phase.current) * 1.6;
    readout.platformZ = t.z;
    api.setLinvel({ x: (origin.x - t.x) / dt, y: (origin.y - t.y) / dt, z: (z - t.z) / dt }, true);
  });
  return (
    <RigidBody ref={body} type="kinematicVelocity" position={[origin.x, origin.y, origin.z]} colliders={false} friction={0.95}>
      <CuboidCollider args={[0.95, 0.1, 0.7]} friction={0.95} restitution={0.02} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[1.9, 0.2, 1.4]} />
        <meshStandardMaterial color="#9eb0c4" roughness={0.38} metalness={0.42} />
      </mesh>
      <mesh position={[0, 0.11, 0]}>
        <boxGeometry args={[1.9, 0.02, 0.18]} />
        <meshStandardMaterial color="#e4a15a" roughness={0.4} metalness={0.2} />
      </mesh>
    </RigidBody>
  );
}

function Seesaw() {
  const fulcrum = useRef<RapierRigidBody>(null);
  const plank = useRef<RapierRigidBody>(null);
  const pivot: [number, number, number] = [-11.5, 0.78, -4.6];
  useRevoluteJoint(fulcrum as RefObject<RapierRigidBody>, plank as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 1],
    [-0.38, 0.38],
  ]);
  return (
    <>
      <RigidBody ref={fulcrum} type="fixed" position={pivot} colliders={false}>
        <mesh position={[0, -0.38, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.08, 0.48, 0.76, 4]} />
          <meshStandardMaterial color="#5c4636" roughness={0.78} metalness={0.08} />
        </mesh>
      </RigidBody>
      <RigidBody
        ref={plank}
        position={pivot}
        colliders={false}
        ccd
        canSleep={false}
        friction={0.86}
        restitution={0.02}
        linearDamping={0.15}
        angularDamping={0.45}
      >
        <CuboidCollider args={[1.35, 0.07, 0.32]} mass={8} friction={0.9} restitution={0.02} />
        <mesh castShadow receiveShadow>
          <boxGeometry args={[2.7, 0.14, 0.64]} />
          <meshStandardMaterial color="#c4a574" roughness={0.72} metalness={0.06} />
        </mesh>
      </RigidBody>
    </>
  );
}

function IceSheet() {
  return (
    <RigidBody type="fixed" position={[-7.5, 0.07, -4.4]} colliders={false} friction={0.02} restitution={0.02}>
      {/* Min rule: Rapier averages by default, which made the ice act like rubber (μ ≈ 0.48) for balls and crates. */}
      <CuboidCollider args={[1.15, 0.06, 1.15]} friction={0.02} restitution={0.02} frictionCombineRule={CoefficientCombineRule.Min} />
      <mesh receiveShadow>
        <boxGeometry args={[2.3, 0.12, 2.3]} />
        <meshStandardMaterial color="#d5eef8" roughness={0.06} metalness={0.18} transparent opacity={0.88} />
      </mesh>
    </RigidBody>
  );
}

function BouncePad() {
  return (
    <RigidBody type="fixed" position={[-7.5, 0.1, -7.15]} colliders={false} friction={0.65} restitution={0.96}>
      {/* Max rule: with averaging, a ball (e 0.34) only got e 0.65 from the pad. */}
      <CuboidCollider args={[0.85, 0.08, 0.85]} friction={0.65} restitution={0.96} restitutionCombineRule={CoefficientCombineRule.Max} />
      <mesh receiveShadow>
        <boxGeometry args={[1.7, 0.16, 1.7]} />
        <meshStandardMaterial color="#e4a15a" emissive="#e4a15a" emissiveIntensity={0.45} roughness={0.4} metalness={0.12} />
      </mesh>
    </RigidBody>
  );
}

const ONE_WAY_AT: [number, number, number] = [-11.5, 1.22, -8.2];

function OneWay() {
  const body = useRef<RapierRigidBody>(null);
  const halfY = 0.05;
  useEffect(() => {
    const rb = body.current;
    if (!rb || rb.numColliders() < 1) return;
    const col = rb.collider(0);
    col.setActiveHooks(ActiveHooks.FILTER_CONTACT_PAIRS);
    const top = ONE_WAY_AT[1] + halfY;
    oneWayTop.set(col.handle, top);
    return () => {
      oneWayTop.delete(col.handle);
    };
  }, []);
  return (
    <RigidBody ref={body} type="fixed" position={ONE_WAY_AT} colliders={false} friction={0.9}>
      <CuboidCollider args={[0.9, halfY, 0.7]} friction={0.9} restitution={0.04} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[1.8, halfY * 2, 1.4]} />
        <meshStandardMaterial color="#c5ccd4" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, -0.04, 0]}>
        <boxGeometry args={[1.8, 0.02, 1.4]} />
        <meshStandardMaterial color="#3a4250" roughness={0.8} metalness={0.1} />
      </mesh>
    </RigidBody>
  );
}

function lowestPoint(collider: { translation: () => { y: number }; shapeType: () => ShapeType; halfExtents: () => { y: number }; halfHeight: () => number; radius: () => number }) {
  const y = collider.translation().y;
  const kind = collider.shapeType();
  if (kind === ShapeType.Cuboid || kind === ShapeType.RoundCuboid) return y - collider.halfExtents().y;
  if (kind === ShapeType.Capsule) return y - collider.halfHeight() - collider.radius();
  if (kind === ShapeType.Ball || kind === ShapeType.Cylinder || kind === ShapeType.Cone || kind === ShapeType.RoundCylinder || kind === ShapeType.RoundCone) {
    return y - collider.radius();
  }
  return y;
}

function BackLot() {
  const { world } = useRapier();
  useFilterContactPair((c1, c2) => {
    const top = oneWayTop.get(c1) ?? oneWayTop.get(c2);
    if (top === undefined) return null;
    const other = world.getCollider(oneWayTop.has(c1) ? c2 : c1);
    if (!other) return null;
    return lowestPoint(other) >= top - 0.08 ? SolverFlags.COMPUTE_IMPULSE : SolverFlags.EMPTY;
  });
  return (
    <>
      <RidePlatform />
      <Seesaw />
      <IceSheet />
      <BouncePad />
      <OneWay />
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
      <BackLot />
      <Mound />
      <TripPad />
      <CcdLane />
      <Hangers />
      <SpringPair />
      <WallSpring />
    </>
  );
}
