import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, SphereGeometry, type Texture } from "three";
import { BallCollider, CuboidCollider, RigidBody, useAfterPhysicsStep, useRapier } from "@react-three/rapier";
import { rollingAngularVelocity } from "@rollpit/physics-core";
import { readout } from "./input";
import { DrivenRect, HingeTorus, Pyramid, Tetra, TorusBody, TumbleRect } from "./props";
import { Gallery } from "./gallery";
import { lab } from "../lab/store";
import { ARENA } from "../lab/config";
import { Anchor, InstancedLooks, useSlots } from "../lab/instanced";
import { useDisposable } from "../lab/useDisposable";

type BallSpec = {
  id: string;
  position: [number, number, number];
  radius: number;
  tint: number;
  linvel: [number, number, number];
  angvel: [number, number, number];
};

export const TINTS = ["#e4a15a", "#efe8da", "#c47845", "#8d5a3c"];

const CUBES: BallSpec[] = [
  { id: "c0", position: [0.2, 0.85, 6.45], radius: 0.72, tint: 0, linvel: [0, 0, 0], angvel: [0.2, 0.5, 0.15] },
  { id: "c1", position: [-3.5, 1.5, 4.1], radius: 0.86, tint: 1, linvel: [0.7, 0, 0.35], angvel: [1.4, 0.3, 0.8] },
  { id: "c2", position: [3.7, 2.1, 2.2], radius: 0.58, tint: 0, linvel: [-0.5, 0, 0.4], angvel: [0.4, 1.6, 0.3] },
  { id: "c3", position: [-1.5, 4.5, -8.4], radius: 0.64, tint: 1, linvel: [0.3, 0, 0.9], angvel: [2.2, 0.2, 0.5] },
  { id: "c4", position: [2.1, 5.1, -6.2], radius: 0.5, tint: 0, linvel: [-0.4, 0, 1.1], angvel: [1.1, 1.8, 0.4] },
  { id: "c5", position: [-6.4, 1.2, -1.6], radius: 1.05, tint: 1, linvel: [0.2, 0, 0], angvel: [0.5, 0.2, 0.8] },
];

let serial = 100;

function buildBalls(): BallSpec[] {
  const balls: BallSpec[] = [];
  let n = 0;
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const radius = 0.3 + ((row + col) % 4) * 0.035;
      balls.push({
        id: `ramp-${n}`,
        position: [-2.35 + col * 1.55, 4.6, -9.15 + row * 0.28],
        radius,
        tint: n % 4,
        linvel: [(col - 1.5) * 0.25, 0, 0.55],
        angvel: [6.5, 0.3, (col - 1.5) * 0.4],
      });
      n += 1;
    }
  }
  for (let k = 0; k < 7; k += 1) {
    const a = (k / 7) * Math.PI * 2;
    const lift = k % 2 === 0 ? 0.36 : 1.2;
    const v = { x: -Math.cos(a) * 2.6, y: 0, z: -Math.sin(a) * 2.6 };
    // Rolling spin from ω = (up × v) / r. The old x component had the wrong sign, so half of each ball's spin skidded.
    const w = rollingAngularVelocity(v, 0.34);
    balls.push({
      id: `pit-${k}`,
      position: [4.7 + Math.cos(a) * 1.4, lift, 7.15 + Math.sin(a) * 1.4],
      radius: 0.34,
      tint: (k + 1) % 4,
      linvel: [v.x, 0.15, v.z],
      angvel: [w.x, 0.8, w.z],
    });
  }
  balls.push({
    id: "hero",
    position: [-7.4, 0.55, 6.35],
    radius: 0.55,
    tint: 0,
    linvel: [4.3, 0, 0.12],
    angvel: [0.35, 0, -7.8],
  });
  return balls;
}

function looseBall(): BallSpec {
  serial += 1;
  const radius = 0.28 + (serial % 5) * 0.045;
  return {
    id: `drop-${serial}`,
    position: [-2.2 + (serial % 7) * 0.7, 6.1 + (serial % 3) * 0.4, -10.2],
    radius,
    tint: serial % 4,
    linvel: [((serial % 5) - 2) * 0.35, -0.4, 1.4],
    angvel: [5 + (serial % 3), 0.6, 1.2],
  };
}

export function stripeTexture(hex: string): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no 2d context");
  g.fillStyle = hex;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "rgba(255,248,236,0.9)";
  g.fillRect(0, 108, 256, 26);
  g.fillStyle = "rgba(22,16,12,0.55)";
  g.beginPath();
  g.arc(128, 64, 22, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(128, 192, 16, 0, Math.PI * 2);
  g.fill();
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function floorTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no 2d context");
  g.fillStyle = "#232830";
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = "#3c4553";
  g.lineWidth = 3;
  for (let i = 0; i <= 512; i += 64) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 512);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(512, i);
    g.stroke();
  }
  g.strokeStyle = "#4a3424";
  g.lineWidth = 6;
  g.strokeRect(2, 2, 508, 508);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = 8;
  return tex;
}

export function disposeTex(textures: Texture[]) {
  for (const tex of textures) tex.dispose();
}

export function SpinMeter() {
  const { world } = useRapier();
  useAfterPhysicsStep(() => {
    let max = 0;
    world.forEachRigidBody((body) => {
      const w = body.angvel();
      const m = Math.hypot(w.x, w.y, w.z);
      if (m > max) max = m;
    });
    readout.spin = max;
  });
  return null;
}

function Wall({
  position,
  args,
}: {
  position: [number, number, number];
  args: [number, number, number];
}) {
  return (
    <RigidBody type="fixed" position={position} colliders={false} friction={0.85} restitution={0.28}>
      <CuboidCollider args={args} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[args[0] * 2, args[1] * 2, args[2] * 2]} />
        <meshStandardMaterial color="#141820" roughness={0.9} metalness={0.18} />
      </mesh>
    </RigidBody>
  );
}

/** Floor, walls and lights shared by every scene. */
export function Arena() {
  const floor = useMemo(floorTexture, []);
  useEffect(() => () => floor.dispose(), [floor]);
  const arena = ARENA.half;
  const wallH = ARENA.wallH;
  const thick = ARENA.thick;
  return (
    <>
      <hemisphereLight args={["#d7e0ec", "#3a2c22", 0.72]} />
      <ambientLight intensity={0.18} color="#c5ceda" />
      <directionalLight
        castShadow
        position={[14, 22, 8]}
        intensity={3.1}
        color="#fff3e2"
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={2}
        shadow-camera-far={64}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={24}
        shadow-camera-bottom={-24}
        shadow-bias={-0.0006}
      />
      <pointLight position={[0, 6.5, -5]} intensity={46} distance={28} decay={2} color="#e4a15a" />
      <pointLight position={[5, 3.5, 9]} intensity={12} distance={20} decay={2} color="#9eb0c4" />

      <RigidBody type="fixed" position={[0, -0.5, 0]} colliders={false} friction={1} restitution={0.16}>
        <CuboidCollider args={[28, 0.5, 28]} />
      </RigidBody>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} receiveShadow>
        <planeGeometry args={[56, 56]} />
        <meshStandardMaterial map={floor} roughness={0.96} metalness={0.04} />
      </mesh>

      <Wall position={[0, wallH, -arena]} args={[arena + thick, wallH, thick]} />
      <Wall position={[0, wallH, arena]} args={[arena + thick, wallH, thick]} />
      <Wall position={[-arena, wallH, 0]} args={[thick, wallH, arena]} />
      <Wall position={[arena, wallH, 0]} args={[thick, wallH, arena]} />
    </>
  );
}

/** The original Roll Pit: shapes, joints, materials, filters and tunneling. */
export function PitScene({ dropSignal, stripes }: { dropSignal: number; stripes: Texture[] }) {
  const [balls, setBalls] = useState<BallSpec[]>(buildBalls);
  // One instanced mesh per stripe colour draws every ball: 4 draw calls instead of one per ball.
  const ballSlots = useSlots();
  const ballGeo = useDisposable(() => new SphereGeometry(1, 24, 16));
  const ballMats = useMemo(() => stripes.map((map) => new MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.06 })), [stripes]);
  useEffect(() => () => ballMats.forEach((m) => m.dispose()), [ballMats]);
  const ballLooks = useMemo(() => ballMats.map((material) => ({ geometry: ballGeo, material })), [ballGeo, ballMats]);

  useEffect(() => {
    readout.balls = balls.length;
  }, [balls.length]);

  useEffect(() => {
    if (dropSignal === 0) return;
    setBalls((prev) => {
      const added = [0, 1, 2, 3, 4, 5, 6, 7].map(() => looseBall());
      const room = 46 - added.length;
      const kept = prev.length > room ? prev.slice(prev.length - room) : prev;
      return kept.concat(added);
    });
  }, [dropSignal]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (lab.paused) return;
      setBalls((prev) => {
        const nextBalls = prev.length >= 44 ? prev.slice(prev.length - 40) : prev;
        return nextBalls.concat(looseBall());
      });
    }, 1700);
    return () => window.clearInterval(id);
  }, []);

  return (
    <>
      <RigidBody
        type="fixed"
        position={[0, 2.05, -4]}
        rotation={[0.32, 0, 0]}
        colliders={false}
        friction={0.95}
        restitution={0.12}
      >
        <CuboidCollider args={[4, 0.16, 6]} />
        <mesh castShadow receiveShadow>
          <boxGeometry args={[8, 0.32, 12]} />
          <meshStandardMaterial color="#3a4250" roughness={0.82} metalness={0.12} />
        </mesh>
      </RigidBody>

      <TorusBody position={[0, 1.53, 2.15]} radius={1.25} tube={0.28} />

      <TorusBody
        dynamic
        position={[-3.15, 0.23, 8.7]}
        rotation={[Math.PI / 2, 0, 0]}
        radius={0.98}
        tube={0.24}
        angvel={[0, 5.2, 0]}
        color="#c47845"
        mass={24}
        track="donut"
      />
      <HingeTorus position={[0, 1.55, 8.15]} radius={1.05} tube={0.26} angvel={[0, 2.4, 0]} />
      <TorusBody
        dynamic
        position={[6.2, 1.55, -1.2]}
        rotation={[0.55, 0.35, 0.2]}
        radius={0.86}
        tube={0.2}
        angvel={[1.4, 3.6, 0.6]}
        color="#8d5a3c"
        mass={16}
      />

      <DrivenRect position={[-2.4, 0.32, 5.4]} half={[1.35, 0.12, 0.16]} axis="y" speed={1.85} color="#d5dbe3" />
      <DrivenRect position={[4.7, 0.99, 5.1]} half={[0.1, 0.95, 0.82]} axis="y" speed={-1.35} color="#9aa6b4" />
      <TumbleRect position={[-5.4, 0.2, 5.1]} half={[0.95, 0.11, 0.32]} angvel={[0.2, 2.4, 0.35]} mass={11} />
      <TumbleRect position={[0.6, 0.78, 0.4]} half={[0.16, 0.62, 0.22]} angvel={[2.8, 0.4, 1.1]} color="#9aa3ad" mass={9} />

      <Pyramid position={[4.9, 0.72, 10.2]} radius={0.78} height={1.42} color="#e4a15a" mass={22} />
      <Pyramid position={[6.55, 0.58, 8.15]} radius={0.62} height={1.14} rotation={[0, 0.4, 0]} angvel={[0.4, 1.6, 0.2]} color="#c47845" mass={14} />
      <Pyramid position={[-6.3, 0.86, 9.6]} radius={0.9} height={1.7} rotation={[0.04, 0.8, 0]} color="#8d5a3c" mass={26} />
      <Tetra position={[-4.6, 0.72, 6.4]} radius={0.72} angvel={[1.8, 0.6, 2.2]} color="#efe8da" mass={10} />

      {CUBES.map((cube) => (
        <RigidBody
          key={cube.id}
          position={cube.position}
          colliders={false}
          ccd
          friction={0.65}
          restitution={0.12}
          linearVelocity={cube.linvel}
          angularVelocity={cube.angvel}
          linearDamping={0.12}
          angularDamping={0.08}
        >
          <CuboidCollider args={[cube.radius / 2, cube.radius / 2, cube.radius / 2]} density={3.2} />
          <mesh castShadow receiveShadow scale={cube.radius}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={cube.tint === 0 ? "#c5ccd4" : "#8e97a3"}
              roughness={0.48}
              metalness={0.22}
            />
          </mesh>
        </RigidBody>
      ))}

      {balls.map((ball) => (
        <RigidBody
          key={ball.id}
          position={ball.position}
          colliders={false}
          ccd
          linearVelocity={ball.linvel}
          angularVelocity={ball.angvel}
          linearDamping={0.06}
          angularDamping={0.035}
          friction={0.92}
          restitution={0.34}
        >
          <BallCollider args={[ball.radius]} density={8} friction={0.95} restitution={0.34} />
          <Anchor slots={ballSlots} id={ball.id} look={ball.tint} scale={ball.radius} />
        </RigidBody>
      ))}
      <InstancedLooks slots={ballSlots} looks={ballLooks} capacity={48} />

      <Gallery stripes={stripes} />
    </>
  );
}
