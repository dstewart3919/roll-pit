import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { BallCollider, CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { QueryFilterFlags, type Ray, type RigidBody as RapierBody } from "@dimforge/rapier3d-compat";
import { BufferAttribute, BufferGeometry, Quaternion, Vector3, type Mesh } from "three";
import { holdForceInto, radialImpulse, rollingAngularVelocity, type V3 } from "@rollpit/physics-core";
import { lab, setLab, simDt } from "./store";
import { applyImpulseTrue, bodyMass, forEachDynamic } from "./bodies";
import { isAlive } from "./safe";
import { readout } from "../pit/input";

// ───────────── Commands from the HUD ─────────────

export type ToolCommand = "grab" | "drop" | "throw" | "blast" | "spawn" | "farther" | "nearer";

/**
 * Pending requests, one counter per command. Each tool takes its own counters every frame and
 * clears them, whether or not the request could be served. A grab that misses or a throw with
 * nothing held is dropped instead of firing seconds later.
 */
const pending: Record<ToolCommand, number> = { grab: 0, drop: 0, throw: 0, blast: 0, spawn: 0, farther: 0, nearer: 0 };
export const sendTool = (c: ToolCommand) => {
  pending[c] += 1;
};
function take(c: ToolCommand): number {
  const n = pending[c];
  pending[c] = 0;
  return n;
}

// ───────────── Time ─────────────

/**
 * Steps the world when the lab takes over the clock: paused, single-stepping, or slow motion.
 * At 1× and running, Physics steps itself so it keeps render interpolation.
 */
export function TimeDriver() {
  const { step } = useRapier();
  const nonce = useRef(lab.stepNonce);
  useFrame((_, delta) => {
    if (lab.stepNonce !== nonce.current) {
      nonce.current = lab.stepNonce;
      step(simDt());
      return;
    }
    if (lab.paused || lab.timeScale === 1) return;
    step(Math.min(delta, 0.1) * lab.timeScale);
  });
  return null;
}

/** Sleeping bodies ignore a gravity change until something wakes them. */
export function GravityWaker({ g }: { g: number }) {
  const { world } = useRapier();
  useEffect(() => {
    world.forEachRigidBody((b) => {
      if (b.isDynamic()) b.wakeUp();
    });
  }, [g, world]);
  return null;
}

// ───────────── Camera ray shared by the tools ─────────────

const camPos = new Vector3();
const camDir = new Vector3(0, 0, -1);
const _v = new Vector3();
const _q = new Quaternion();

function useCameraRay() {
  useFrame((state) => {
    camPos.copy(state.camera.position);
    state.camera.getWorldDirection(camDir);
  });
}

function aimRay(r: Ray) {
  r.origin = { x: camPos.x, y: camPos.y, z: camPos.z };
  r.dir = { x: camDir.x, y: camDir.y, z: camDir.z };
  return r;
}

// ───────────── Grab ─────────────

type Held = { body: RapierBody; local: Vector3; dist: number; damping: number };

/**
 * Grab what is under the crosshair and carry it on a critically damped spring
 * (physics-core `holdForceInto`), applied at the grab point so the object hangs and swings naturally.
 */
export function GrabTool() {
  const { world, rapier } = useRapier();
  const ray = useRef<Ray | null>(null);
  const held = useRef<Held | null>(null);
  const line = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(6), 3));
    return g;
  }, []);
  const tip = useRef<Mesh>(null);
  const [showing, setShowing] = useState(false);
  const force = useRef<V3>({ x: 0, y: 0, z: 0 });
  useCameraRay();

  /** Let go. Damping is restored only if the body is still in this world. */
  const release = () => {
    const h = held.current;
    held.current = null;
    if (h && isAlive(world, h.body)) h.body.setAngularDamping(h.damping);
    if (lab.grabbing) setLab({ grabbing: false });
    setShowing(false);
  };

  useEffect(
    () => () => {
      // Unmount: the world may already be freed. Drop the reference without touching the body.
      held.current = null;
      line.dispose();
      if (lab.grabbing) setLab({ grabbing: false });
    },
    [line],
  );

  useFrame(() => {
    // A body can disappear while held (spawn cap, launcher refire, station reset).
    if (held.current && !isAlive(world, held.current.body)) {
      held.current = null;
      setLab({ grabbing: false });
      setShowing(false);
    }

    if (take("drop")) release();
    if (take("throw")) {
      const h = held.current;
      if (h) {
        const m = bodyMass(h.body);
        applyImpulseTrue(h.body, { x: camDir.x * m * 16, y: camDir.y * m * 16 + m * 2, z: camDir.z * m * 16 });
        release();
      }
    }
    const reach = take("farther") - take("nearer");
    if (reach && held.current) held.current.dist = Math.min(12, Math.max(1.6, held.current.dist + reach * 0.6));
    if (take("grab")) {
      if (held.current) release();
      else {
        if (!ray.current) ray.current = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
        const flags = QueryFilterFlags.EXCLUDE_FIXED | QueryFilterFlags.EXCLUDE_KINEMATIC | QueryFilterFlags.EXCLUDE_SENSORS;
        const hit = world.castRay(aimRay(ray.current), 30, true, flags);
        const body = hit?.collider.parent();
        if (hit && body && body.isDynamic()) {
          const t = body.translation();
          const q = body.rotation();
          _q.set(q.x, q.y, q.z, q.w).invert();
          const toi = hit.timeOfImpact;
          const local = new Vector3(camPos.x + camDir.x * toi - t.x, camPos.y + camDir.y * toi - t.y, camPos.z + camDir.z * toi - t.z).applyQuaternion(_q);
          held.current = { body, local, dist: Math.min(9, Math.max(2.2, toi)), damping: body.angularDamping() };
          body.setAngularDamping(Math.max(2, held.current.damping));
          body.wakeUp();
          setLab({ grabbing: true });
          setShowing(true);
        }
      }
    }

    const h = held.current;
    if (!h) return;
    const arr = line.attributes.position!.array as Float32Array;
    const p = grabPoint(h);
    arr[0] = p.x;
    arr[1] = p.y;
    arr[2] = p.z;
    arr[3] = camPos.x + camDir.x * h.dist;
    arr[4] = camPos.y + camDir.y * h.dist;
    arr[5] = camPos.z + camDir.z * h.dist;
    line.attributes.position!.needsUpdate = true;
    tip.current?.position.set(arr[3], arr[4], arr[5]);
  });

  useBeforePhysicsStep((w) => {
    const h = held.current;
    if (!h || !isAlive(w, h.body)) return;
    const dt = w.timestep;
    const p = grabPoint(h);
    const target = { x: camPos.x + camDir.x * h.dist, y: camPos.y + camDir.y * h.dist, z: camPos.z + camDir.z * h.dist };
    const v = h.body.velocityAtPoint(p);
    const m = bodyMass(h.body);
    // Cancel weight so the spring is not sagging, then a 4 Hz critically damped pull.
    const f = holdForceInto(force.current, p, v, target, ZERO, m, 4, 1, m * 90);
    f.y += m * lab.gravity;
    h.body.applyImpulseAtPoint({ x: f.x * dt, y: f.y * dt, z: f.z * dt }, p, true);
  });

  return showing ? (
    <>
      <lineSegments geometry={line} frustumCulled={false}>
        <lineBasicMaterial color="#e4a15a" />
      </lineSegments>
      <mesh ref={tip}>
        <sphereGeometry args={[0.06, 10, 8]} />
        <meshBasicMaterial color="#e4a15a" />
      </mesh>
    </>
  ) : null;
}

const ZERO: V3 = Object.freeze({ x: 0, y: 0, z: 0 }) as V3;

function grabPoint(h: Held) {
  const t = h.body.translation();
  const q = h.body.rotation();
  _q.set(q.x, q.y, q.z, q.w);
  _v.copy(h.local).applyQuaternion(_q);
  return { x: t.x + _v.x, y: t.y + _v.y, z: t.z + _v.z };
}

// ───────────── Blast ─────────────

const BLAST = { radius: 5.5, deltaV: 11, lift: 0.4 };

/** Radial impulse (physics-core `radialImpulse`), scaled by mass so every body gets the same Δv profile. */
export function BlastTool() {
  const { world, rapier } = useRapier();
  const ray = useRef<Ray | null>(null);
  const flash = useRef<Mesh>(null);
  const age = useRef(1);
  useFrame((_, delta) => {
    if (take("blast")) {
      if (!ray.current) ray.current = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
      const hit = world.castRay(aimRay(ray.current), 30, true, QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (c) => c.parent()?.userData !== "pill");
      const center = hit
        ? { x: camPos.x + camDir.x * hit.timeOfImpact, y: camPos.y + camDir.y * hit.timeOfImpact, z: camPos.z + camDir.z * hit.timeOfImpact }
        : { x: readout.x + camDir.x * 5, y: Math.max(0.5, readout.y), z: readout.z + camDir.z * 5 };
      forEachDynamic(world, (b) => {
        const imp = radialImpulse(b.translation(), center, BLAST.deltaV * bodyMass(b), BLAST.radius, "linear", BLAST.lift);
        if (imp.x !== 0 || imp.y !== 0 || imp.z !== 0) applyImpulseTrue(b, imp);
      });
      flash.current?.position.set(center.x, center.y, center.z);
      age.current = 0;
    }
    const m = flash.current;
    if (!m) return;
    age.current = Math.min(1, age.current + delta * 2.6);
    const a = age.current;
    m.visible = a < 1;
    m.scale.setScalar(0.3 + a * BLAST.radius);
    (m.material as { opacity: number }).opacity = 0.45 * (1 - a);
  });
  return (
    <mesh ref={flash} visible={false}>
      <sphereGeometry args={[1, 24, 16]} />
      <meshBasicMaterial color="#e4a15a" transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

// ───────────── Spawn ─────────────

type SpawnKind = "ball" | "crate" | "heavy" | "beach";
type Spawned = { id: number; kind: SpawnKind; position: [number, number, number]; linvel: [number, number, number]; angvel: [number, number, number] };

const SPAWN_KINDS: { kind: SpawnKind; radius: number; density: number; color: string; restitution: number; friction: number }[] = [
  { kind: "ball", radius: 0.32, density: 900, color: "#e4a15a", restitution: 0.45, friction: 0.8 },
  { kind: "crate", radius: 0.32, density: 600, color: "#c4a574", restitution: 0.1, friction: 0.7 },
  { kind: "heavy", radius: 0.3, density: 7850, color: "#8e97a3", restitution: 0.15, friction: 0.6 },
  { kind: "beach", radius: 0.45, density: 12, color: "#efe8da", restitution: 0.7, friction: 0.6 },
];
export const SPAWN_CAP = 24;

let spawnSerial = 0;

/** Drops a mixed bag of bodies in front of the camera, with real densities so they behave differently in the fan and pool. */
export function Spawner() {
  const [items, setItems] = useState<Spawned[]>([]);
  useFrame(() => {
    const n = Math.min(SPAWN_CAP, take("spawn"));
    if (!n) return;
    const added: Spawned[] = [];
    for (let i = 0; i < n; i += 1) {
      spawnSerial += 1;
      const kind = SPAWN_KINDS[spawnSerial % SPAWN_KINDS.length]!.kind;
      const p: [number, number, number] = [camPos.x + camDir.x * 5 + i * 0.3, Math.max(1.2, camPos.y + camDir.y * 5 + 1 + i * 0.4), camPos.z + camDir.z * 5];
      const v = { x: camDir.x * 2, y: 0, z: camDir.z * 2 };
      const w = rollingAngularVelocity(v, 0.32);
      added.push({ id: spawnSerial, kind, position: p, linvel: [v.x, 0, v.z], angvel: [w.x, w.y, w.z] });
    }
    setItems((prev) => [...prev, ...added].slice(-SPAWN_CAP));
  });
  return (
    <>
      {items.map((it) => {
        const spec = SPAWN_KINDS.find((k) => k.kind === it.kind)!;
        return (
          <RigidBody key={it.id} position={it.position} linearVelocity={it.linvel} angularVelocity={it.angvel} colliders={false} ccd linearDamping={0.02} angularDamping={0.05}>
            {it.kind === "crate" ? (
              <CuboidCollider args={[spec.radius, spec.radius, spec.radius]} density={spec.density} friction={spec.friction} restitution={spec.restitution} />
            ) : (
              <BallCollider args={[spec.radius]} density={spec.density} friction={spec.friction} restitution={spec.restitution} />
            )}
            <mesh castShadow receiveShadow>
              {it.kind === "crate" ? <boxGeometry args={[spec.radius * 2, spec.radius * 2, spec.radius * 2]} /> : <sphereGeometry args={[spec.radius, 20, 14]} />}
              <meshStandardMaterial color={spec.color} roughness={it.kind === "heavy" ? 0.3 : 0.55} metalness={it.kind === "heavy" ? 0.7 : 0.05} />
            </mesh>
          </RigidBody>
        );
      })}
    </>
  );
}

/** Clear pending commands, e.g. when a scene remounts. */
export function clearToolCommands() {
  for (const k of Object.keys(pending) as ToolCommand[]) pending[k] = 0;
}
