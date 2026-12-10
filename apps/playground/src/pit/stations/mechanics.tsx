import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BallCollider,
  CuboidCollider,
  CylinderCollider,
  RigidBody,
  useAfterPhysicsStep,
  useRevoluteJoint,
} from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { CoefficientCombineRule } from "@dimforge/rapier3d-compat";
import { BoxGeometry, BufferAttribute, BufferGeometry, Euler, LineBasicMaterial, LineSegments, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import {
  blockSlides,
  collide1D,
  pendulumPeriod,
  pendulumWaveLengths,
  rollingAcceleration,
  slidingAcceleration,
  timeFromRest,
} from "@rollpit/physics-core";
import { DOMINOES, GAME_GRAVITY, INCLINE, inertiaFactor, PENDULUMS, RACE, TRACK, TURNSTILE, dominoLayout, type RacerSpec } from "../../lab/config";
import { lab } from "../../lab/store";
import { fmt, useStation } from "../../lab/useStation";
import { disposeObject, useDisposable } from "../../lab/useDisposable";
import { Anchor, InstancedLooks, useSlots } from "../../lab/instanced";
import { Buggy } from "./vehicle";

const deg = (d: number) => (d * Math.PI) / 180;

/** World position of a point given in a slab's local frame (rotation about X by `angle`). */
function onSlope(center: [number, number, number], angle: number, local: [number, number, number]): [number, number, number] {
  const v = new Vector3(...local).applyEuler(new Euler(angle, 0, 0));
  return [center[0] + v.x, center[1] + v.y, center[2] + v.z];
}

// ───────────── Incline friction test ─────────────

function Incline() {
  const [epoch, setEpoch] = useState(0);
  const th = deg(INCLINE.angleDeg);
  const center: [number, number, number] = [INCLINE.position[0], INCLINE.halfLength * Math.sin(th) + 0.02, INCLINE.position[2]];
  const blocks = useRef<(RapierRigidBody | null)[]>([]);
  const starts = useRef<Vector3[]>([]);
  const downhill = new Vector3(0, -Math.sin(th), Math.cos(th));

  useStation({
    id: "incline",
    scene: "mechanics",
    title: "Friction incline",
    where: [center[0], 1, center[2]],
    reach: 5.5,
    blurb: `A ${INCLINE.angleDeg}° slope, tan θ = ${fmt(Math.tan(th))}. A block holds while its friction coefficient is above tan θ and slides when it is below. Gravity cancels out of that test, so it holds on the Moon too.`,
    formula: ["slides when tan θ > μ", "a = g (sin θ − μ cos θ)", "angle of repose = atan μ"],
    controls: [{ kind: "button", label: "Reset blocks", run: () => setEpoch((n) => n + 1) }],
    readout: () =>
      INCLINE.blocks.map((spec, i) => {
        const b = blocks.current[i];
        const s0 = starts.current[i];
        const slides = blockSlides(th, spec.mu);
        const a = slidingAcceleration(lab.gravity, th, spec.mu);
        const moved = b && s0 ? new Vector3(b.translation().x, b.translation().y, b.translation().z).sub(s0).dot(downhill) : 0;
        return `μ ${spec.mu}: ${slides ? `slides, a = ${fmt(a, 1)} m/s²` : "holds"} · moved ${fmt(moved, 2)} m`;
      }),
  });

  return (
    <>
      <RigidBody type="fixed" position={center} rotation={[th, 0, 0]} colliders={false} friction={1}>
        <CuboidCollider args={[INCLINE.halfWidth, INCLINE.thick, INCLINE.halfLength]} friction={1} />
        <mesh receiveShadow castShadow>
          <boxGeometry args={[INCLINE.halfWidth * 2, INCLINE.thick * 2, INCLINE.halfLength * 2]} />
          <meshStandardMaterial color="#3a4250" roughness={0.85} metalness={0.1} />
        </mesh>
      </RigidBody>
      {INCLINE.blocks.map((spec, i) => {
        const x = (i - 1) * 1.3;
        const p = onSlope(center, th, [x, INCLINE.thick + INCLINE.blockHalf + 0.005, -INCLINE.halfLength + 0.8]);
        starts.current[i] = new Vector3(...p);
        return (
          <RigidBody
            key={`${epoch}-${i}`}
            ref={(b) => {
              blocks.current[i] = b;
            }}
            position={p}
            rotation={[th, 0, 0]}
            colliders={false}
            canSleep={false}
          >
            {/* Min rule makes the contact use the block's μ exactly; the ramp is μ 1. */}
            <CuboidCollider
              args={[INCLINE.blockHalf, INCLINE.blockHalf, INCLINE.blockHalf]}
              density={800}
              friction={spec.mu}
              restitution={0}
              frictionCombineRule={CoefficientCombineRule.Min}
            />
            <mesh castShadow>
              <boxGeometry args={[INCLINE.blockHalf * 2, INCLINE.blockHalf * 2, INCLINE.blockHalf * 2]} />
              <meshStandardMaterial color={spec.color} roughness={0.6} />
            </mesh>
          </RigidBody>
        );
      })}
    </>
  );
}

// ───────────── Rolling race ─────────────

function racerInertia(spec: RacerSpec, m: number, r: number, hh: number) {
  const k = inertiaFactor(spec.kind);
  if (spec.kind === "solidCylinder") return { x: (m * (3 * r * r + 4 * hh * hh)) / 12, y: k * m * r * r, z: (m * (3 * r * r + 4 * hh * hh)) / 12 };
  if (spec.kind === "hoop") return { x: 0.5 * m * r * r + (m * 4 * hh * hh) / 12, y: k * m * r * r, z: 0.5 * m * r * r + (m * 4 * hh * hh) / 12 };
  if (spec.kind === "block") return { x: (m * 8 * r * r) / 12, y: (m * 8 * r * r) / 12, z: (m * 8 * r * r) / 12 };
  return { x: k * m * r * r, y: k * m * r * r, z: k * m * r * r };
}

function Racer({
  spec,
  position,
  rotation,
  bodyRef,
  dynamic,
}: {
  spec: RacerSpec;
  position: [number, number, number];
  rotation: [number, number, number];
  bodyRef: (b: RapierRigidBody | null) => void;
  /** Held in place at the gate until the race starts. */
  dynamic: boolean;
}) {
  const r = RACE.radius;
  const hh = 0.12;
  const mp = { mass: RACE.mass, centerOfMass: { x: 0, y: 0, z: 0 }, principalAngularInertia: racerInertia(spec, RACE.mass, r, hh), angularInertiaLocalFrame: { x: 0, y: 0, z: 0, w: 1 } };
  const isWheel = spec.kind === "solidCylinder" || spec.kind === "hoop";
  const isBlock = spec.kind === "block";
  return (
    <RigidBody ref={bodyRef} type={dynamic ? "dynamic" : "fixed"} position={position} rotation={rotation} colliders={false} canSleep={false} linearDamping={0} angularDamping={0}>
      {isBlock ? (
        <CuboidCollider args={[r, r, r]} massProperties={mp} friction={0} restitution={0} frictionCombineRule={CoefficientCombineRule.Min} />
      ) : isWheel ? (
        <CylinderCollider args={[hh, r]} massProperties={mp} friction={1} restitution={0} />
      ) : (
        <BallCollider args={[r]} massProperties={mp} friction={1} restitution={0} />
      )}
      <mesh castShadow>
        {isBlock ? (
          <boxGeometry args={[r * 2, r * 2, r * 2]} />
        ) : isWheel ? (
          spec.kind === "hoop" ? <torusGeometry args={[r * 0.9, 0.06, 10, 28]} /> : <cylinderGeometry args={[r, r, hh * 2, 24]} />
        ) : (
          <sphereGeometry args={[r, 22, 16]} />
        )}
        <meshStandardMaterial color={spec.color} roughness={0.45} metalness={spec.kind === "hollowSphere" ? 0.1 : 0.3} wireframe={spec.kind === "hollowSphere"} />
      </mesh>
      {spec.kind === "hoop" ? (
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[r * 0.9, 0.06, 10, 28]} />
          <meshStandardMaterial color={spec.color} roughness={0.4} metalness={0.5} />
        </mesh>
      ) : null}
    </RigidBody>
  );
}

function RampRace() {
  const [heat, setHeat] = useState(0);
  const th = deg(RACE.angleDeg);
  const half = RACE.length / 2;
  const width = RACE.laneWidth * RACE.racers.length;
  const top = RACE.top;
  const center: [number, number, number] = [top[0], half * Math.sin(th) + 0.02, top[2] + half * Math.cos(th)];
  const bodies = useRef<(RapierRigidBody | null)[]>([]);
  const clock = useRef(0);
  const finish = useRef<(number | null)[]>([]);
  const startPos = useRef<Vector3[]>([]);
  const downhill = useMemo(() => new Vector3(0, -Math.sin(th), Math.cos(th)), [th]);

  useAfterPhysicsStep((w) => {
    if (heat === 0) return;
    clock.current += w.timestep;
    RACE.racers.forEach((_, i) => {
      const b = bodies.current[i];
      const s0 = startPos.current[i];
      if (!b || !s0 || finish.current[i] != null) return;
      const t = b.translation();
      const s = new Vector3(t.x, t.y, t.z).sub(s0).dot(downhill);
      if (s >= RACE.finish) finish.current[i] = clock.current;
    });
  });

  const race = () => {
    clock.current = 0;
    finish.current = RACE.racers.map(() => null);
    setHeat((n) => n + 1);
  };

  useStation({
    id: "race",
    scene: "mechanics",
    title: "Rolling race",
    where: [top[0], 1, top[2] + 6],
    reach: 6,
    blurb:
      "Same mass, same radius, same slope. Anything that rolls has to spend some of its energy spinning, and the more of its mass sits far from the axis, the slower it goes. Mass and radius cancel out of the result. Only the shape factor k = I/mR² matters.",
    formula: ["a = g sin θ / (1 + k)", "k: block 0, sphere 2/5, disc 1/2, shell 2/3, hoop 1", "t = √(2 d / a)"],
    controls: [{ kind: "button", label: heat ? "Race again" : "Start race", run: race }],
    readout: () =>
      RACE.racers.map((spec, i) => {
        const a = rollingAcceleration(lab.gravity, th, inertiaFactor(spec.kind));
        const pred = timeFromRest(RACE.finish, a);
        const got = finish.current[i];
        return `${spec.label}: ${got != null ? `${fmt(got)} s` : heat ? "…" : "—"} · predicted ${fmt(pred)} s`;
      }),
  });

  const racerAt = (i: number) => {
    const x = (i - (RACE.racers.length - 1) / 2) * RACE.laneWidth;
    return onSlope(center, th, [x, 0.16 + RACE.radius + 0.01, -half + 0.6]);
  };

  return (
    <>
      <RigidBody type="fixed" position={center} rotation={[th, 0, 0]} colliders={false} friction={1}>
        <CuboidCollider args={[width / 2, 0.16, half]} friction={1} />
        <mesh receiveShadow castShadow>
          <boxGeometry args={[width, 0.32, RACE.length]} />
          <meshStandardMaterial color="#3a4250" roughness={0.85} metalness={0.1} />
        </mesh>
        {RACE.racers.slice(1).map((_, i) => {
          // Dividers sit halfway between lane centres.
          const x = (i + 1 - RACE.racers.length / 2) * RACE.laneWidth;
          return (
            <group key={i}>
              <CuboidCollider args={[0.03, 0.1, half]} position={[x, 0.26, 0]} friction={0.1} />
              <mesh position={[x, 0.26, 0]}>
                <boxGeometry args={[0.06, 0.2, RACE.length]} />
                <meshStandardMaterial color="#6e7582" />
              </mesh>
            </group>
          );
        })}
        <mesh position={[0, 0.165, -half + 0.6 + RACE.finish]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[width, 0.12]} />
          <meshBasicMaterial color="#e4a15a" />
        </mesh>
      </RigidBody>
      <RigidBody type="fixed" position={[top[0], 0.35, top[2] + RACE.length * Math.cos(th) + 3]} colliders={false}>
        <CuboidCollider args={[width / 2 + 0.3, 0.35, 0.15]} restitution={0} friction={0.8} />
        <mesh castShadow receiveShadow>
          <boxGeometry args={[width + 0.6, 0.7, 0.3]} />
          <meshStandardMaterial color="#1a1f28" roughness={0.8} />
        </mesh>
      </RigidBody>
      {RACE.racers.map((spec, i) => {
        const p = racerAt(i);
        startPos.current[i] = new Vector3(...p);
        const wheel = spec.kind === "solidCylinder" || spec.kind === "hoop";
        const rot: [number, number, number] = wheel ? [th, 0, Math.PI / 2] : [th, 0, 0];
        return <Racer key={`${heat}-${i}`} spec={spec} position={p} rotation={rot} dynamic={heat > 0} bodyRef={(b) => (bodies.current[i] = b)} />;
      })}
    </>
  );
}

// ───────────── Pendulum wave ─────────────

function Bob({ anchor, length, index, bodyRef }: { anchor: [number, number, number]; length: number; index: number; bodyRef: (b: RapierRigidBody | null) => void }) {
  const hook = useRef<RapierRigidBody>(null);
  const bob = useRef<RapierRigidBody>(null);
  const a = deg(PENDULUMS.amplitudeDeg);
  const pos: [number, number, number] = [anchor[0], anchor[1] - length * Math.cos(a), anchor[2] + length * Math.sin(a)];
  useRevoluteJoint(hook as RefObject<RapierRigidBody>, bob as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, length * Math.cos(a), -length * Math.sin(a)],
    [1, 0, 0],
  ]);
  const r = PENDULUMS.bobRadius;
  // A point-mass bob: tiny inertia, so it behaves as the simple pendulum the length formula assumes.
  const mp = { mass: PENDULUMS.bobMass, centerOfMass: { x: 0, y: 0, z: 0 }, principalAngularInertia: { x: 1e-4, y: 1e-4, z: 1e-4 }, angularInertiaLocalFrame: { x: 0, y: 0, z: 0, w: 1 } };
  return (
    <>
      <RigidBody ref={hook} type="fixed" position={anchor} colliders={false} />
      <RigidBody
        ref={(b) => {
          (bob as { current: RapierRigidBody | null }).current = b;
          bodyRef(b);
        }}
        position={pos}
        colliders={false}
        canSleep={false}
        linearDamping={0}
        angularDamping={0}
      >
        <BallCollider args={[r]} massProperties={mp} restitution={0.1} />
        <mesh castShadow>
          <sphereGeometry args={[r, 16, 12]} />
          <meshStandardMaterial color={index % 2 ? "#e4a15a" : "#efe8da"} roughness={0.35} metalness={0.4} />
        </mesh>
      </RigidBody>
    </>
  );
}

function PendulumWave() {
  const [epoch, setEpoch] = useState(0);
  const lengths = useMemo(() => pendulumWaveLengths(PENDULUMS.count, PENDULUMS.cycle, PENDULUMS.baseSwings, GAME_GRAVITY), []);
  const [bx, by, bz] = PENDULUMS.barCenter;
  const width = (PENDULUMS.count - 1) * PENDULUMS.spacing;
  const bobs = useRef<(RapierRigidBody | null)[]>([]);
  const clock = useRef(0);
  const anchors = lengths.map((_, i): [number, number, number] => [bx - width / 2 + i * PENDULUMS.spacing, by, bz]);
  const geo = useDisposable(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(PENDULUMS.count * 6), 3));
    return g;
  });
  const strings = useMemo(() => {
    const l = new LineSegments(geo, new LineBasicMaterial({ color: "#9aa1ad" }));
    l.frustumCulled = false;
    return l;
  }, [geo]);
  useEffect(() => () => disposeObject(strings), [strings]);

  useAfterPhysicsStep((w) => {
    clock.current += w.timestep;
  });

  useFrame(() => {
    const arr = geo.attributes.position!.array as Float32Array;
    anchors.forEach((a, i) => {
      const t = bobs.current[i]?.translation();
      if (!t) return;
      arr.set([a[0], a[1], a[2], t.x, t.y, t.z], i * 6);
    });
    geo.attributes.position!.needsUpdate = true;
  });

  useStation({
    id: "pendulums",
    scene: "mechanics",
    title: "Pendulum wave",
    where: [bx, 1, bz + 2],
    reach: 5.5,
    blurb: `Each pendulum makes one more swing than its neighbour in the same window, so the row drifts through snakes and scatter and comes back into line. Lengths are cut for game gravity (${GAME_GRAVITY}). Change gravity and the cycle stretches or shrinks by √(${GAME_GRAVITY}/g).`,
    formula: ["T = 2π √(L / g)", "L_i = g (Γ / 2π (N + i))²", "realigns every Γ"],
    controls: [{ kind: "button", label: "Release again", run: () => { clock.current = 0; setEpoch((n) => n + 1); } }],
    readout: () => {
      const g = lab.gravity;
      const cycle = g > 0 ? PENDULUMS.cycle * Math.sqrt(GAME_GRAVITY / g) : Infinity;
      return [
        `Realigns every ${fmt(cycle, 1)} s · now ${fmt(clock.current % cycle, 1)} s`,
        `Longest ${fmt(lengths[0]!)} m, T ${fmt(g > 0 ? pendulumPeriod(lengths[0]!, g) : Infinity)} s`,
        `Shortest ${fmt(lengths[lengths.length - 1]!)} m, T ${fmt(g > 0 ? pendulumPeriod(lengths[lengths.length - 1]!, g) : Infinity)} s`,
      ];
    },
  });

  return (
    <>
      <mesh position={[bx, by, bz]} castShadow>
        <boxGeometry args={[width + 0.6, 0.12, 0.12]} />
        <meshStandardMaterial color="#8e97a3" metalness={0.5} roughness={0.35} />
      </mesh>
      {[-1, 1].map((s) => (
        <RigidBody key={s} type="fixed" position={[bx + s * (width / 2 + 0.3), by / 2, bz]} colliders={false}>
          <CuboidCollider args={[0.06, by / 2, 0.06]} />
          <mesh castShadow>
            <boxGeometry args={[0.12, by, 0.12]} />
            <meshStandardMaterial color="#5c6370" roughness={0.6} />
          </mesh>
        </RigidBody>
      ))}
      <primitive object={strings} />
      {lengths.map((L, i) => (
        <Bob key={`${epoch}-${i}`} anchor={anchors[i]!} length={L} index={i} bodyRef={(b) => (bobs.current[i] = b)} />
      ))}
    </>
  );
}

// ───────────── Collision track ─────────────

function CollisionTrack() {
  const [run, setRun] = useState(0);
  const [mode, setMode] = useState(0);
  const m = TRACK.modes[mode]!;
  const a = useRef<RapierRigidBody>(null);
  const b = useRef<RapierRigidBody>(null);
  const [cx, cy, cz] = TRACK.center;
  const h = TRACK.cartHalf;

  const [pa, pb] = collide1D(m.mA, TRACK.speed, m.mB, 0, m.e);
  // Capture velocities a few steps after the carts first touch, before end-stop bounces muddy them.
  const after = useRef<{ va: number; vb: number } | null>(null);
  const settle = useRef(0);
  useAfterPhysicsStep(() => {
    if (run === 0 || after.current) return;
    const vb = b.current?.linvel().x ?? 0;
    if (Math.abs(vb) < 0.05 && settle.current === 0) return;
    settle.current += 1;
    if (settle.current >= 4) after.current = { va: a.current?.linvel().x ?? 0, vb };
  });

  useStation({
    id: "track",
    scene: "mechanics",
    title: "Collision track",
    where: [cx, 1, cz],
    reach: 5.5,
    blurb:
      "Frictionless carts locked to one axis. Momentum is conserved in every collision. Kinetic energy is conserved only when it is elastic. Equal masses swap velocities, and a perfectly inelastic pair leaves at the shared speed.",
    formula: ["m₁v₁ + m₂v₂ = m₁v₁′ + m₂v₂′", "v₂′ − v₁′ = e (v₁ − v₂)"],
    controls: [
      { kind: "button", label: "Launch", run: () => { after.current = null; settle.current = 0; setRun((n) => n + 1); } },
      { kind: "button", label: "Next setup", run: () => { after.current = null; settle.current = 0; setMode((n) => (n + 1) % TRACK.modes.length); setRun(0); } },
    ],
    readout: () => {
      const got = after.current;
      const lines = [`${m.label} · m ${m.mA} kg → ${m.mB} kg, e ${m.e}`, `Predicted after: ${fmt(pa)} · ${fmt(pb)} m/s`];
      if (got) {
        lines.push(`Measured after: ${fmt(got.va)} · ${fmt(got.vb)} m/s`);
        const ke0 = 0.5 * m.mA * TRACK.speed ** 2;
        const ke1 = 0.5 * m.mA * got.va ** 2 + 0.5 * m.mB * got.vb ** 2;
        lines.push(`Momentum ${fmt(m.mA * got.va + m.mB * got.vb)} of ${fmt(m.mA * TRACK.speed)} kg·m/s · KE kept ${fmt((ke1 / ke0) * 100, 0)}%`);
      } else lines.push(run ? "Rolling…" : "Press Launch");
      return lines;
    },
  });

  const restRule = m.e >= 1 ? CoefficientCombineRule.Max : CoefficientCombineRule.Min;
  const cart = (ref: RefObject<RapierRigidBody | null>, x: number, mass: number, vel: number, color: string) => (
    <RigidBody
      ref={ref as RefObject<RapierRigidBody>}
      key={`${mode}-${run}-${color}`}
      position={[x, cy, cz]}
      linearVelocity={[vel, 0, 0]}
      enabledTranslations={[true, false, false]}
      enabledRotations={[false, false, false]}
      gravityScale={0}
      colliders={false}
      canSleep={false}
      linearDamping={0}
      ccd
    >
      <CuboidCollider args={h} mass={mass} friction={0} restitution={m.e} frictionCombineRule={CoefficientCombineRule.Min} restitutionCombineRule={restRule} />
      <mesh castShadow>
        <boxGeometry args={[h[0] * 2, h[1] * 2, h[2] * 2]} />
        <meshStandardMaterial color={color} roughness={0.4} metalness={0.3} />
      </mesh>
    </RigidBody>
  );

  return (
    <>
      <mesh position={[cx, cy - h[1] - 0.06, cz]} receiveShadow>
        <boxGeometry args={[TRACK.halfLength * 2 + 0.6, 0.08, 0.5]} />
        <meshStandardMaterial color="#2c3340" roughness={0.6} metalness={0.3} />
      </mesh>
      {[-1, 1].map((s) => (
        <RigidBody key={s} type="fixed" position={[cx + s * (TRACK.halfLength + 0.2), cy, cz]} colliders={false}>
          <CuboidCollider args={[0.1, h[1] + 0.1, h[2] + 0.1]} restitution={0} friction={0} />
          <mesh>
            <boxGeometry args={[0.2, h[1] * 2 + 0.2, h[2] * 2 + 0.2]} />
            <meshStandardMaterial color="#1a1f28" />
          </mesh>
        </RigidBody>
      ))}
      {cart(a, cx - TRACK.halfLength + 0.7, m.mA, run > 0 ? TRACK.speed : 0, "#e4a15a")}
      {cart(b, cx + 0.6, m.mB, 0, "#8e97a3")}
    </>
  );
}

// ───────────── Dominoes ─────────────

function Dominoes() {
  const [epoch, setEpoch] = useState(0);
  const layout = useMemo(dominoLayout, []);
  const tiles = useRef<(RapierRigidBody | null)[]>([]);
  // All 26 tiles in one instanced draw call, coloured per instance.
  const slots = useSlots();
  const tileGeo = useDisposable(() => new BoxGeometry(DOMINOES.half[0] * 2, DOMINOES.half[1] * 2, DOMINOES.half[2] * 2));
  const tileMat = useDisposable(() => new MeshStandardMaterial({ roughness: 0.5 }));
  const looks = useMemo(() => [{ geometry: tileGeo, material: tileMat }], [tileGeo, tileMat]);
  const h = DOMINOES.half;
  const fallen = () =>
    tiles.current.filter((b) => {
      if (!b) return false;
      const q = b.rotation();
      const up = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w));
      return up.y < 0.7;
    }).length;

  const push = () => {
    const first = tiles.current[0];
    const spec = layout[0];
    if (!first || !spec) return;
    const dir = { x: Math.sin(spec.yaw), z: Math.cos(spec.yaw) };
    const m = first.mass();
    const p = first.translation();
    first.applyImpulseAtPoint({ x: dir.x * m * 1.2, y: 0, z: dir.z * m * 1.2 }, { x: p.x, y: p.y + h[1] * 0.8, z: p.z }, true);
  };

  useStation({
    id: "dominoes",
    scene: "mechanics",
    title: "Domino arc",
    where: [DOMINOES.center[0], 1, DOMINOES.center[2] + 2],
    reach: 6,
    blurb:
      "Each tile stores a little potential energy standing up and releases more than it took to tip it. That is why a chain can knock over tiles bigger than the push that started it. Spacing under the tile height keeps the wave going.",
    formula: ["ΔU = m g Δh_cm", "spacing < height"],
    controls: [
      { kind: "button", label: "Push first", run: push },
      { kind: "button", label: "Stand up", run: () => setEpoch((n) => n + 1) },
    ],
    readout: () => [`Fallen ${fallen()} of ${DOMINOES.count}`],
  });

  return (
    <>
      {layout.map((d, i) => (
        <RigidBody
          key={`${epoch}-${i}`}
          ref={(b) => {
            tiles.current[i] = b;
          }}
          position={d.position}
          rotation={[0, d.yaw, 0]}
          colliders={false}
        >
          <CuboidCollider args={h} density={DOMINOES.density} friction={0.5} restitution={0.02} />
          <Anchor slots={slots} id={`d${i}`} look={0} color={i === 0 ? "#e4a15a" : i % 2 ? "#efe8da" : "#c5ccd4"} />
        </RigidBody>
      ))}
      <InstancedLooks slots={slots} looks={looks} capacity={DOMINOES.count} />
    </>
  );
}

// ───────────── Motorized turnstile ─────────────

const turnstile = { speed: TURNSTILE.speed as number, on: true };

function Turnstile() {
  const post = useRef<RapierRigidBody>(null);
  const rotor = useRef<RapierRigidBody>(null);
  const [x, , z] = TURNSTILE.position;
  const a = TURNSTILE.armHalf;
  const joint = useRevoluteJoint(post as RefObject<RapierRigidBody>, rotor as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    [0, 1, 0],
  ]);
  const [, force] = useState(0);

  useAfterPhysicsStep(() => {
    const j = joint.current;
    if (!j) return;
    j.configureMotorVelocity(turnstile.on ? turnstile.speed : 0, turnstile.on ? TURNSTILE.factor : 0.5);
  });

  useStation({
    id: "turnstile",
    scene: "mechanics",
    title: "Motor turnstile",
    where: [x, 1, z],
    reach: 4.5,
    blurb:
      "A revolute joint with a velocity motor. The motor applies torque in proportion to the speed error, so a load slows it until the torque balances. Stand in the way and the pill stalls it, because a kinematic character counts as infinite mass.",
    formula: ["τ = k (ω_target − ω)", "P = τ ω"],
    controls: [
      { kind: "range", label: "Target ω", min: -3, max: 3, step: 0.1, unit: "rad/s", get: () => turnstile.speed, set: (v) => { turnstile.speed = v; force((n) => n + 1); } },
      { kind: "toggle", label: "Motor", get: () => turnstile.on, set: (v) => { turnstile.on = v; force((n) => n + 1); } },
    ],
    readout: () => [`Target ${fmt(turnstile.on ? turnstile.speed : 0)} rad/s · actual ${fmt(rotor.current?.angvel().y ?? 0)} rad/s`],
  });

  return (
    <>
      <RigidBody ref={post} type="fixed" position={[x, a[1] + 0.06, z]} colliders={false}>
        <mesh castShadow>
          <cylinderGeometry args={[0.12, 0.2, (a[1] + 0.06) * 2, 12]} />
          <meshStandardMaterial color="#5c6370" />
        </mesh>
      </RigidBody>
      <RigidBody ref={rotor} position={[x, a[1] + 0.06, z]} colliders={false} canSleep={false} angularDamping={0.2}>
        <CuboidCollider args={a} density={300} friction={0.6} />
        <CuboidCollider args={[a[2], a[1], a[0]]} density={300} friction={0.6} />
        <mesh castShadow>
          <boxGeometry args={[a[0] * 2, a[1] * 2, a[2] * 2]} />
          <meshStandardMaterial color="#e4a15a" roughness={0.45} metalness={0.25} />
        </mesh>
        <mesh castShadow>
          <boxGeometry args={[a[2] * 2, a[1] * 2, a[0] * 2]} />
          <meshStandardMaterial color="#c47845" roughness={0.45} metalness={0.25} />
        </mesh>
      </RigidBody>
      {[0, 1, 2, 3].map((i) => (
        <RigidBody key={i} position={[x + Math.cos(Math.PI / 4 + i * (Math.PI / 2)) * 1.2, 0.3, z + Math.sin(Math.PI / 4 + i * (Math.PI / 2)) * 1.2]} colliders={false}>
          <BallCollider args={[0.25]} density={400} friction={0.8} restitution={0.3} />
          <mesh castShadow>
            <sphereGeometry args={[0.25, 16, 12]} />
            <meshStandardMaterial color="#efe8da" roughness={0.5} />
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}

export function MechanicsScene() {
  return (
    <>
      <Incline />
      <RampRace />
      <PendulumWave />
      <CollisionTrack />
      <Dominoes />
      <Turnstile />
      <Buggy />
    </>
  );
}
