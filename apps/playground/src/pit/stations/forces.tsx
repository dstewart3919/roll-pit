import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { BallCollider, CuboidCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { CoefficientCombineRule } from "@dimforge/rapier3d-compat";
import { CanvasTexture, DoubleSide, RepeatWrapping, SRGBColorSpace, type Mesh, type Texture } from "three";
import { boxSubmergedVolume, softenedOrbitSpeed, sphereSubmergedVolume, terminalVelocity } from "@rollpit/physics-core";
import { CONVEYOR, FAN, FAN_BALLS, FLOATERS, POOL, WELL } from "../../lab/config";
import { lab, useLab } from "../../lab/store";
import { BELT_VELOCITY, WELL_CENTER, conveyorSystem, fanSystem, poolSystem, wellSystem } from "../../lab/systems";
import { fmt, useStation } from "../../lab/useStation";
import { surfaceVelocity } from "../oneway";
import { Launcher } from "./launcher";

// ───────────── Updraft fan ─────────────

/** Height where the wind speed equals the ball's terminal velocity, so drag holds up its weight. */
export function fanHoverHeight(mass: number, area: number, cd: number, g: number) {
  if (g <= 0) return Infinity;
  const vt = terminalVelocity(mass, g, FAN.airDensity, cd, area);
  return vt >= FAN.speed ? -1 : FAN.height * (1 - vt / FAN.speed);
}

function FanColumn() {
  const gizmos = useLab((s) => s.gizmos);
  const balls = useRef<(RapierRigidBody | null)[]>([]);
  const blade = useRef<Mesh>(null);
  const [fx, , fz] = FAN.position;

  useBeforePhysicsStep((world) => fanSystem(world, world.timestep));

  useFrame((_, d) => {
    if (blade.current && !lab.paused) blade.current.rotation.y += d * 18 * lab.timeScale;
  });

  useStation({
    id: "fan",
    scene: "forces",
    title: "Updraft fan",
    where: [fx, 1, fz],
    reach: 5,
    blurb:
      "Wind is drag on the velocity relative to the air. A ball hovers where the wind speed matches its terminal velocity, so light, wide balls ride high and dense ones drop straight through.",
    formula: ["F = −½ ρ C_d A |v − w| (v − w)", "v_t = √(2 m g / ρ C_d A)", "hover where w(y) = v_t"],
    readout: () =>
      FAN_BALLS.map((spec, i) => {
        const b = balls.current[i];
        const m = spec.density * (4 / 3) * Math.PI * spec.radius ** 3;
        const hover = fanHoverHeight(m, Math.PI * spec.radius ** 2, 0.47, lab.gravity);
        const y = b ? b.translation().y : NaN;
        const pred = hover === Infinity ? "floats away" : hover < 0 ? "sinks" : `${fmt(hover, 1)} m`;
        return `${spec.label}: y ${fmt(y, 1)} m · predicted ${pred}`;
      }),
  });

  return (
    <>
      <RigidBody type="fixed" position={[fx, 0.08, fz]} colliders={false}>
        <CuboidCollider args={[FAN.radius + 0.25, 0.08, FAN.radius + 0.25]} friction={0.8} />
        <mesh receiveShadow>
          <cylinderGeometry args={[FAN.radius + 0.25, FAN.radius + 0.35, 0.16, 32]} />
          <meshStandardMaterial color="#1a1f28" roughness={0.6} metalness={0.4} />
        </mesh>
      </RigidBody>
      <mesh ref={blade} position={[fx, 0.18, fz]}>
        <boxGeometry args={[FAN.radius * 1.8, 0.03, 0.22]} />
        <meshStandardMaterial color="#e4a15a" metalness={0.5} roughness={0.35} />
      </mesh>
      {gizmos ? (
        <mesh position={[fx, FAN.height / 2, fz]}>
          <cylinderGeometry args={[FAN.radius, FAN.radius, FAN.height, 32, 1, true]} />
          <meshBasicMaterial color="#9eb0c4" transparent opacity={0.07} side={DoubleSide} depthWrite={false} />
        </mesh>
      ) : null}
      {FAN_BALLS.map((spec, i) => (
        <RigidBody
          key={spec.id}
          ref={(b) => {
            balls.current[i] = b;
          }}
          position={[fx + (i - 1.5) * 0.35, 2 + i * 1.2, fz + (i % 2 ? 0.3 : -0.3)]}
          colliders={false}
          canSleep={false}
          linearDamping={0}
          angularDamping={0.3}
        >
          <BallCollider args={[spec.radius]} density={spec.density} restitution={0.4} friction={0.6} />
          <mesh castShadow>
            <sphereGeometry args={[spec.radius, 20, 14]} />
            <meshStandardMaterial color={spec.color} roughness={0.5} metalness={spec.density > 5000 ? 0.7 : 0.05} />
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}

// ───────────── Buoyancy pool ─────────────

function Pool() {
  const [cx, , cz] = POOL.center;
  const bodies = useRef<(RapierRigidBody | null)[]>([]);
  useBeforePhysicsStep((world) => poolSystem(world, world.timestep, lab.gravity));

  useStation({
    id: "pool",
    scene: "forces",
    title: "Buoyancy pool",
    where: [cx, 1, cz],
    reach: 6,
    blurb:
      "Archimedes: the water pushes up with the weight of the water a body displaces. Anything less dense than water floats with that fraction of itself under. Gravity cancels out, so the waterline does not change on the Moon. Boxes are split into 27 cells, each pushed up where it sits, so the plank dropped at a tilt rights itself.",
    formula: ["F_b = ρ_w V_sub g", "floats when ρ < ρ_w", "submerged fraction = ρ / ρ_w", "torque = Σ rᵢ × F_b,i (per cell)"],
    readout: () =>
      FLOATERS.map((spec, i) => {
        const b = bodies.current[i];
        if (!b) return spec.label;
        const p = b.translation();
        const depth = POOL.surfaceY - p.y;
        const s = spec.size;
        const h = spec.half ?? [s, s, s];
        const sub = spec.shape === "sphere" ? sphereSubmergedVolume(s, depth) / ((4 / 3) * Math.PI * s ** 3) : boxSubmergedVolume(h[0], h[1], h[2], depth) / (8 * h[0] * h[1] * h[2]);
        const pred = Math.min(1, spec.density / POOL.density);
        const q = b.rotation();
        const tilt = (Math.acos(Math.min(1, Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)))) * 180) / Math.PI;
        const extra = spec.half ? ` · tilt ${Math.round(tilt)}°` : "";
        return `${spec.label}: ${Math.round(sub * 100)}% under · predicted ${pred >= 1 ? "sinks" : `${Math.round(pred * 100)}%`}${extra}`;
      }),
  });

  const wallT = 0.2;
  const walls: { p: [number, number, number]; a: [number, number, number] }[] = [
    { p: [cx, POOL.wallH / 2, cz - POOL.halfZ - wallT], a: [POOL.halfX + wallT * 2, POOL.wallH / 2, wallT] },
    { p: [cx, POOL.wallH / 2, cz + POOL.halfZ + wallT], a: [POOL.halfX + wallT * 2, POOL.wallH / 2, wallT] },
    { p: [cx - POOL.halfX - wallT, POOL.wallH / 2, cz], a: [wallT, POOL.wallH / 2, POOL.halfZ] },
    { p: [cx + POOL.halfX + wallT, POOL.wallH / 2, cz], a: [wallT, POOL.wallH / 2, POOL.halfZ] },
  ];

  return (
    <>
      {walls.map((w, i) => (
        <RigidBody key={i} type="fixed" position={w.p} colliders={false} friction={0.8}>
          <CuboidCollider args={w.a} />
          <mesh castShadow receiveShadow>
            <boxGeometry args={[w.a[0] * 2, w.a[1] * 2, w.a[2] * 2]} />
            <meshStandardMaterial color="#2c3340" roughness={0.8} metalness={0.15} />
          </mesh>
        </RigidBody>
      ))}
      <mesh position={[cx, POOL.surfaceY / 2, cz]} renderOrder={2}>
        <boxGeometry args={[POOL.halfX * 2, POOL.surfaceY, POOL.halfZ * 2]} />
        <meshStandardMaterial color="#3d7fa6" transparent opacity={0.38} roughness={0.08} metalness={0.1} depthWrite={false} />
      </mesh>
      {FLOATERS.map((spec, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const p: [number, number, number] = [cx - 1.8 + col * 1.8, POOL.surfaceY + 1.2 + i * 0.25, cz - 1.6 + row * 1.6];
        const half: [number, number, number] = spec.half ?? [spec.size, spec.size, spec.size];
        return (
          <RigidBody
            key={spec.id}
            ref={(b) => {
              bodies.current[i] = b;
            }}
            position={p}
            rotation={spec.half ? [0, 0.3, 0.6] : [0.2 * i, 0.4 * i, 0]}
            colliders={false}
            canSleep={false}
            ccd
          >
            {spec.shape === "box" ? (
              <CuboidCollider args={half} density={spec.density} friction={0.6} restitution={0.05} />
            ) : (
              <BallCollider args={[spec.size]} density={spec.density} friction={0.6} restitution={0.2} />
            )}
            <mesh castShadow>
              {spec.shape === "box" ? <boxGeometry args={[half[0] * 2, half[1] * 2, half[2] * 2]} /> : <sphereGeometry args={[spec.size, 20, 14]} />}
              <meshStandardMaterial color={spec.color} roughness={0.6} metalness={spec.density > 5000 ? 0.7 : 0.02} transparent={spec.id === "ice"} opacity={spec.id === "ice" ? 0.85 : 1} />
            </mesh>
          </RigidBody>
        );
      })}
    </>
  );
}

// ───────────── Gravity well ─────────────

function GravityWell() {
  const center = WELL_CENTER;
  const gizmos = useLab((s) => s.gizmos);
  const moons = useRef<(RapierRigidBody | null)[]>([]);
  const core = useRef<Mesh>(null);

  // Moons start on circular orbits in a tilted plane. Speed comes from physics-core's softened orbit formula.
  const starts = useMemo(
    () =>
      WELL.moons.map((m) => {
        const tilt = 0.45;
        const px = Math.cos(m.phase) * m.r;
        const pz = Math.sin(m.phase) * m.r;
        const pos: [number, number, number] = [center.x + px, center.y + pz * Math.sin(tilt), center.z + pz * Math.cos(tilt)];
        const v = softenedOrbitSpeed(WELL.gm, m.r, WELL.softening);
        const tx = -Math.sin(m.phase);
        const tz = Math.cos(m.phase);
        const vel: [number, number, number] = [tx * v, tz * v * Math.sin(tilt), tz * v * Math.cos(tilt)];
        return { pos, vel };
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useBeforePhysicsStep((world) => wellSystem(world, world.timestep));

  useFrame((_, d) => {
    if (core.current) core.current.rotation.y += d * 0.6;
  });

  useStation({
    id: "well",
    scene: "forces",
    title: "Gravity well",
    where: [center.x, 1, center.z],
    reach: 6.5,
    blurb:
      "A point attractor with inverse-square pull. The moons ignore world gravity and start at exactly circular-orbit speed, so they hold their radius. Throw something through the well and watch its path bend.",
    formula: ["F = G M m r̂ / (r² + ε²)", "v_circ = √(G M r² / (r² + ε²)^{3/2})"],
    readout: () =>
      WELL.moons.map((m, i) => {
        const b = moons.current[i];
        if (!b) return "";
        const p = b.translation();
        const r = Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z);
        return `Moon ${i + 1}: r ${fmt(r)} m · started ${fmt(m.r)} m`;
      }),
  });

  return (
    <>
      <mesh ref={core} position={WELL.center}>
        <icosahedronGeometry args={[0.45, 1]} />
        <meshStandardMaterial color="#e4a15a" emissive="#e4a15a" emissiveIntensity={0.9} flatShading />
      </mesh>
      <pointLight position={WELL.center} intensity={18} distance={9} color="#e4a15a" />
      {gizmos ? (
        <mesh position={WELL.center}>
          <sphereGeometry args={[WELL.reach, 24, 16]} />
          <meshBasicMaterial color="#e4a15a" wireframe transparent opacity={0.05} />
        </mesh>
      ) : null}
      {WELL.moons.map((m, i) => (
        <RigidBody
          key={i}
          ref={(b) => {
            moons.current[i] = b;
          }}
          position={starts[i]!.pos}
          linearVelocity={starts[i]!.vel}
          gravityScale={0}
          colliders={false}
          canSleep={false}
          linearDamping={0}
          angularDamping={0}
          ccd
        >
          <BallCollider args={[m.radius]} density={500} restitution={0.6} />
          <mesh castShadow>
            <sphereGeometry args={[m.radius, 16, 12]} />
            <meshStandardMaterial color={m.color} roughness={0.4} metalness={0.2} />
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}

// ───────────── Conveyor ─────────────

function beltTexture(): Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1a1f28";
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = "#e4a15a";
  for (let x = 0; x < 256; x += 32) {
    g.beginPath();
    g.moveTo(x + 6, 14);
    g.lineTo(x + 22, 32);
    g.lineTo(x + 6, 50);
    g.lineTo(x + 12, 50);
    g.lineTo(x + 28, 32);
    g.lineTo(x + 12, 14);
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.repeat.set(CONVEYOR.halfX / 1.2, 1);
  return t;
}

function Conveyor() {
  const body = useRef<RapierRigidBody>(null);
  const tex = useMemo(beltTexture, []);
  const crates = useRef<(RapierRigidBody | null)[]>([]);
  const [cx, cy, cz] = CONVEYOR.center;
  const top = cy + CONVEYOR.halfY;

  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(() => {
    const b = body.current;
    if (!b || b.numColliders() < 1) return;
    const h = b.collider(0).handle;
    surfaceVelocity.set(h, BELT_VELOCITY);
    return () => {
      surfaceVelocity.delete(h);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useBeforePhysicsStep((world) => conveyorSystem(world, world.timestep));

  // Recycle crates that ride off the end back to the start, so the belt keeps demonstrating.
  useAfterPhysicsStep(() => {
    crates.current.forEach((b, i) => {
      if (!b) return;
      const p = b.translation();
      if (p.x > cx + CONVEYOR.halfX + 0.4 || p.y < top - 0.05) {
        b.setTranslation({ x: cx - CONVEYOR.halfX + 0.5 + i * 0.05, y: top + 0.9 + i * 0.7, z: cz }, true);
        b.setLinvel({ x: 0, y: 0, z: 0 }, true);
        b.setAngvel({ x: 0, y: 0, z: 0 }, true);
        b.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      }
    });
  });

  useFrame((_, d) => {
    if (!lab.paused) tex.offset.x -= ((d * lab.timeScale * CONVEYOR.speed) / (CONVEYOR.halfX * 2)) * tex.repeat.x;
  });

  useStation({
    id: "conveyor",
    scene: "forces",
    title: "Conveyor belt",
    where: [cx, 1, cz],
    reach: 5,
    blurb:
      "The belt does not move. Its surface has a velocity, and friction drags whatever sits on it toward that speed, capped at what μg can deliver. The pill rides it through the same surface-velocity path the motor uses for moving platforms.",
    formula: ["a = clamp(k (v_belt − v), μ g)", "carry = surface velocity at the contact"],
    readout: () => [
      `Belt ${fmt(CONVEYOR.speed, 1)} m/s`,
      ...crates.current.map((b, i) => (b ? `Crate ${i + 1}: ${fmt(Math.hypot(b.linvel().x, b.linvel().z), 2)} m/s` : "")),
    ],
  });

  return (
    <>
      <RigidBody ref={body} type="fixed" position={CONVEYOR.center} colliders={false}>
        {/* The belt is static, so contact friction would fight the drive. Friction is zero and conveyorForce supplies the grip, capped at μg. */}
        <CuboidCollider args={[CONVEYOR.halfX, CONVEYOR.halfY, CONVEYOR.halfZ]} friction={0} frictionCombineRule={CoefficientCombineRule.Min} />
        <mesh receiveShadow>
          <boxGeometry args={[CONVEYOR.halfX * 2, CONVEYOR.halfY * 2, CONVEYOR.halfZ * 2]} />
          <meshStandardMaterial color="#2c3340" roughness={0.7} metalness={0.3} />
        </mesh>
        <mesh position={[0, CONVEYOR.halfY + 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[CONVEYOR.halfX * 2, CONVEYOR.halfZ * 2]} />
          <meshStandardMaterial map={tex} roughness={0.8} />
        </mesh>
      </RigidBody>
      {[0, 1, 2].map((i) => (
        <RigidBody
          key={i}
          ref={(b) => {
            crates.current[i] = b;
          }}
          position={[cx - CONVEYOR.halfX + 0.6 + i * 1.3, top + 0.3, cz]}
          colliders={false}
          canSleep={false}
        >
          <CuboidCollider args={[0.28, 0.28, 0.28]} density={500} friction={0.7} restitution={0.05} />
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.56, 0.56, 0.56]} />
            <meshStandardMaterial color="#c4a574" roughness={0.75} />
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}

export function ForcesScene() {
  return (
    <>
      <FanColumn />
      <Pool />
      <GravityWell />
      <Conveyor />
      <Launcher />
    </>
  );
}
