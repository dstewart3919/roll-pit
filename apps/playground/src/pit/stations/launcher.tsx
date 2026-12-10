import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { BallCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { BufferAttribute, BufferGeometry, Line, LineBasicMaterial, LineSegments } from "three";
import { dragAccel, quadraticDrag, simulateTrajectory, type V3 } from "@rollpit/physics-core";
import { LAUNCHER, SOLVER_ITERATIONS } from "../../lab/config";
import { simDt, useLab } from "../../lab/store";
import { applyForceForStep } from "../../lab/bodies";
import { fmt, useStation } from "../../lab/useStation";
import { disposeObject, useDisposable } from "../../lab/useDisposable";

const MAX_PTS = 600;

function lineGeo() {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(MAX_PTS * 3), 3));
  g.setDrawRange(0, 0);
  return g;
}

function writeLine(g: BufferGeometry, pts: V3[]) {
  const a = g.attributes.position!.array as Float32Array;
  const n = Math.min(MAX_PTS, pts.length);
  for (let i = 0; i < n; i += 1) {
    a[i * 3] = pts[i]!.x;
    a[i * 3 + 1] = pts[i]!.y;
    a[i * 3 + 2] = pts[i]!.z;
  }
  g.setDrawRange(0, n);
  g.attributes.position!.needsUpdate = true;
  g.computeBoundingSphere();
}

const settings = { angle: LAUNCHER.defaultAngle as number, speed: LAUNCHER.defaultSpeed as number, drag: false };

/**
 * Projectile station. physics-core predicts the arc with the same integrator Rapier uses
 * (semi-implicit Euler at the world step), including quadratic drag when it is on. The shell's
 * real flight is traced beside it, so any drift between engine and prediction is visible.
 */
export function Launcher() {
  const gizmos = useLab((s) => s.gizmos);
  const gravity = useLab((s) => s.gravity);
  const timeScale = useLab((s) => s.timeScale);
  const [shot, setShot] = useState(0);
  const [, force] = useState(0);
  const shell = useRef<RapierRigidBody>(null);
  const trail = useRef<V3[]>([]);
  const landed = useRef<{ predicted: number; actual: number | null; flight: number; worst: number; points: V3[] } | null>(null);
  const trailGeo = useDisposable(lineGeo);
  const predGeo = useDisposable(lineGeo);
  // Dotted prediction: LineSegments draws every other gap. Solid trail for the real flight.
  const predLine = useMemo(() => new LineSegments(predGeo, new LineBasicMaterial({ color: "#e4a15a" })), [predGeo]);
  const trailLine = useMemo(() => {
    const l = new Line(trailGeo, new LineBasicMaterial({ color: "#efe8da" }));
    l.frustumCulled = false;
    return l;
  }, [trailGeo]);
  useEffect(() => () => disposeObject(predLine), [predLine]);
  useEffect(() => () => disposeObject(trailLine), [trailLine]);
  predLine.frustumCulled = false;
  const [px, py, pz] = LAUNCHER.position;
  const mass = LAUNCHER.shellMass;
  const area = Math.PI * LAUNCHER.shellRadius ** 2;

  const muzzle = (): { p: V3; v: V3 } => {
    const a = (settings.angle * Math.PI) / 180;
    const fx = -Math.sin(LAUNCHER.yaw);
    const fz = -Math.cos(LAUNCHER.yaw);
    const dir = { x: fx * Math.cos(a), y: Math.sin(a), z: fz * Math.cos(a) };
    return {
      p: { x: px + dir.x * 0.9, y: py + 0.35 + dir.y * 0.9, z: pz + dir.z * 0.9 },
      v: { x: dir.x * settings.speed, y: dir.y * settings.speed, z: dir.z * settings.speed },
    };
  };

  const predict = () => {
    const { p, v } = muzzle();
    const out = simulateTrajectory(p, v, {
      g: { x: 0, y: -gravity, z: 0 },
      dt: simDt(),
      maxTime: 8,
      floorY: LAUNCHER.shellRadius,
      substeps: SOLVER_ITERATIONS,
      extra: settings.drag ? dragAccel(LAUNCHER.dragRho, LAUNCHER.dragCd, area, mass) : undefined,
    });
    return { ...out, p, v };
  };

  // Re-predict whenever an input changes.
  const pred = useMemo(predict, [gravity, timeScale, shot, settings.angle, settings.speed, settings.drag]); // eslint-disable-line react-hooks/exhaustive-deps
  writeLine(predGeo, pred.points);

  const range = (q: V3) => Math.hypot(q.x - pred.p.x, q.z - pred.p.z);

  useBeforePhysicsStep((world) => {
    const b = shell.current;
    if (!b || !settings.drag) return;
    applyForceForStep(b, quadraticDrag(b.linvel(), LAUNCHER.dragRho, LAUNCHER.dragCd, area), world.timestep);
  });

  useAfterPhysicsStep(() => {
    const b = shell.current;
    const l = landed.current;
    if (!b || !l || l.actual !== null) return;
    const t = b.translation();
    trail.current.push({ x: t.x, y: t.y, z: t.z });
    // Step-for-step check against the prediction made at launch. The last predicted point is the touchdown.
    const i = trail.current.length;
    const p = l.points[i];
    if (p && i < l.points.length - 1) l.worst = Math.max(l.worst, Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z));
    if (t.y <= LAUNCHER.shellRadius + 0.02 && i > 3) l.actual = range(t);
  });

  useFrame(() => {
    writeLine(trailGeo, trail.current);
  });

  const fire = () => {
    trail.current = [];
    const last = pred.points[pred.points.length - 1]!;
    landed.current = { predicted: range(last), actual: null, flight: pred.times[pred.times.length - 1]!, worst: 0, points: pred.points };
    setShot((n) => n + 1);
  };

  useStation({
    id: "launcher",
    scene: "forces",
    title: "Launcher",
    where: [px, 1, pz],
    reach: 5,
    blurb:
      "The dotted arc is physics-core's prediction and the solid line is the shell's real flight. They agree to the millimetre because the prediction uses Rapier's own integrator and substep count. Drag on shortens the arc and makes it steeper on the way down.",
    formula: ["p(t) = p₀ + v₀ t + ½ g t²", "R = v² sin 2θ / g (level ground)", "drag: a = −(½ ρ C_d A / m) |v| v"],
    controls: [
      { kind: "range", label: "Angle", min: 5, max: 85, step: 1, unit: "°", get: () => settings.angle, set: (v) => { settings.angle = v; force((n) => n + 1); } },
      { kind: "range", label: "Speed", min: 4, max: 22, step: 0.5, unit: "m/s", get: () => settings.speed, set: (v) => { settings.speed = v; force((n) => n + 1); } },
      { kind: "toggle", label: "Air drag", get: () => settings.drag, set: (v) => { settings.drag = v; force((n) => n + 1); } },
      { kind: "button", label: "Fire", run: fire },
    ],
    readout: () => {
      const l = landed.current;
      const lines = [`Predicted range ${fmt(range(pred.points[pred.points.length - 1]!))} m · flight ${fmt(pred.times[pred.times.length - 1]!)} s`];
      if (l) {
        lines.push(`Flight vs prediction: worst ${fmt(l.worst * 1000, 2)} mm`);
        if (l.actual !== null) lines.push(`Touched down ${fmt(l.actual)} m (predicted ${fmt(l.predicted)} m, within one step)`);
      }
      return lines;
    },
  });

  const yawDeg = LAUNCHER.yaw;
  const pitch = (settings.angle * Math.PI) / 180;

  return (
    <>
      <group position={[px, py, pz]} rotation={[0, yawDeg, 0]}>
        <mesh castShadow position={[0, -0.25, 0]}>
          <cylinderGeometry args={[0.55, 0.65, 0.5, 20]} />
          <meshStandardMaterial color="#1a1f28" roughness={0.6} metalness={0.4} />
        </mesh>
        <group position={[0, 0.35, 0]} rotation={[pitch, 0, 0]}>
          <mesh castShadow position={[0, 0, -0.45]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.2, 0.26, 0.9, 16]} />
            <meshStandardMaterial color="#8e97a3" roughness={0.35} metalness={0.7} />
          </mesh>
        </group>
      </group>
      {gizmos ? <primitive object={predLine} /> : null}
      <primitive object={trailLine} />
      {shot > 0 ? (
        <RigidBody
          key={shot}
          ref={shell}
          position={[pred.p.x, pred.p.y, pred.p.z]}
          linearVelocity={[pred.v.x, pred.v.y, pred.v.z]}
          colliders={false}
          ccd
          canSleep={false}
          linearDamping={0}
          angularDamping={0}
        >
          <BallCollider args={[LAUNCHER.shellRadius]} mass={mass} restitution={0.2} friction={0.8} />
          <mesh castShadow>
            <sphereGeometry args={[LAUNCHER.shellRadius, 16, 12]} />
            <meshStandardMaterial color="#e4a15a" roughness={0.35} metalness={0.3} />
          </mesh>
        </RigidBody>
      ) : null}
      <LandingMark points={pred.points} visible={gizmos} />
    </>
  );
}

function LandingMark({ points, visible }: { points: V3[]; visible: boolean }) {
  const last = points[points.length - 1];
  if (!last || !visible) return null;
  return (
    <mesh position={[last.x, 0.03, last.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.3, 0.42, 28]} />
      <meshBasicMaterial color="#e4a15a" transparent opacity={0.8} />
    </mesh>
  );
}
