import { useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Texture,
} from "three";
import {
  BallCollider,
  CuboidCollider,
  RigidBody,
  useAfterPhysicsStep,
  useRevoluteJoint,
  useRopeJoint,
  useSphericalJoint,
} from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { useDisposable } from "../lab/useDisposable";

const q = new Quaternion();
const v = new Vector3();

type BodyRef = { current: RapierRigidBody | null };

function useKick(ref: BodyRef, linvel?: [number, number, number]) {
  const booted = useRef(false);
  useAfterPhysicsStep(() => {
    if (booted.current) return;
    const api = ref.current;
    if (!api) return;
    booted.current = true;
    if (linvel) api.setLinvel({ x: linvel[0], y: linvel[1], z: linvel[2] }, true);
  });
}

function paint(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  draw(ctx, w, h);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function writeQuad(geo: BufferGeometry, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, camX: number, camY: number, camZ: number) {
  let dx = bx - ax;
  let dy = by - ay;
  let dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;
  let vx = camX - (ax + bx) * 0.5;
  let vy = camY - (ay + by) * 0.5;
  let vz = camZ - (az + bz) * 0.5;
  let sx = dy * vz - dz * vy;
  let sy = dz * vx - dx * vz;
  let sz = dx * vy - dy * vx;
  let sl = Math.hypot(sx, sy, sz);
  if (sl < 1e-4) {
    sx = dy;
    sy = -dx;
    sz = 0;
    sl = Math.hypot(sx, sy, sz) || 1;
  }
  const s = (width * 0.5) / sl;
  vx = sx * s;
  vy = sy * s;
  vz = sz * s;
  const p = geo.attributes.position!.array as Float32Array;
  p[0] = ax - vx;
  p[1] = ay - vy;
  p[2] = az - vz;
  p[3] = ax + vx;
  p[4] = ay + vy;
  p[5] = az + vz;
  p[6] = bx + vx;
  p[7] = by + vy;
  p[8] = bz + vz;
  p[9] = bx - vx;
  p[10] = by - vy;
  p[11] = bz - vz;
  geo.attributes.position!.needsUpdate = true;
}

function quadGeo() {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(12), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  return geo;
}

function SpanVisual({
  a,
  b,
  width,
  color,
  map,
}: {
  a: BodyRef;
  b: BodyRef;
  width: number;
  color: string;
  map?: Texture;
}) {
  const geo = useDisposable(quadGeo);
  useFrame((state) => {
    const pa = a.current?.translation();
    const pb = b.current?.translation();
    if (!pa || !pb) return;
    const cam = state.camera.position;
    writeQuad(geo, pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, width, cam.x, cam.y, cam.z);
  });
  return (
    <mesh geometry={geo} frustumCulled={false}>
      <meshStandardMaterial color={color} map={map} side={DoubleSide} roughness={map ? 0.42 : 0.7} metalness={map ? 0.62 : 0.08} />
    </mesh>
  );
}

function LinkVisual({
  body,
  halfH,
  width,
  color,
  map,
}: {
  body: BodyRef;
  halfH: number;
  width: number;
  color: string;
  map?: Texture;
}) {
  const geo = useDisposable(quadGeo);
  useFrame((state) => {
    const api = body.current;
    if (!api) return;
    const t = api.translation();
    const r = api.rotation();
    q.set(r.x, r.y, r.z, r.w);
    v.set(0, halfH, 0).applyQuaternion(q);
    const cam = state.camera.position;
    writeQuad(geo, t.x + v.x, t.y + v.y, t.z + v.z, t.x - v.x, t.y - v.y, t.z - v.z, width, cam.x, cam.y, cam.z);
  });
  return (
    <mesh geometry={geo} frustumCulled={false}>
      <meshStandardMaterial color={color} map={map} side={DoubleSide} roughness={map ? 0.4 : 0.72} metalness={map ? 0.7 : 0.12} />
    </mesh>
  );
}

function Hook({ body, position }: { body: BodyRef; position: [number, number, number] }) {
  return (
    <RigidBody ref={body} type="fixed" position={position} colliders={false}>
      <mesh>
        <boxGeometry args={[0.16, 0.16, 0.16]} />
        <meshStandardMaterial color="#8e97a3" roughness={0.4} metalness={0.35} />
      </mesh>
    </RigidBody>
  );
}

function Thread() {
  const hook = useRef<RapierRigidBody>(null);
  const orb = useRef<RapierRigidBody>(null);
  const length = 1.75;
  useRopeJoint(hook as RefObject<RapierRigidBody>, orb as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0.32, 0],
    length,
  ]);
  useKick(orb, [1.6, 0, 0.35]);
  return (
    <>
      <Hook body={hook} position={[-2.05, 4.55, 9.35]} />
      <RigidBody ref={orb} position={[-1.45, 3.05, 9.35]} colliders={false} ccd canSleep={false} linearDamping={0.06} angularDamping={0.2}>
        <BallCollider args={[0.32]} mass={3.2} friction={0.45} restitution={0.05} />
        <mesh castShadow>
          <sphereGeometry args={[0.32, 18, 14]} />
          <meshStandardMaterial color="#efe8da" roughness={0.32} metalness={0.22} />
        </mesh>
      </RigidBody>
      <SpanVisual a={hook} b={orb} width={0.14} color="#efe8da" />
    </>
  );
}

function RopeSeg({
  prev,
  self,
  prevAnchor,
  position,
  halfH,
  halfW,
  mass,
}: {
  prev: BodyRef;
  self: BodyRef;
  prevAnchor: [number, number, number];
  position: [number, number, number];
  halfH: number;
  halfW: number;
  mass: number;
}) {
  useSphericalJoint(prev as RefObject<RapierRigidBody>, self as RefObject<RapierRigidBody>, [prevAnchor, [0, halfH, 0]]);
  return (
    <RigidBody ref={self} position={position} colliders={false} canSleep={false} linearDamping={0.18} angularDamping={0.45} ccd>
      <CuboidCollider args={[halfW * 0.8, halfH * 0.82, 0.025]} mass={mass} friction={0.7} restitution={0.02} />
    </RigidBody>
  );
}

function RopeBob({
  prev,
  self,
  prevAnchor,
  position,
  radius,
  mass,
  kick,
}: {
  prev: BodyRef;
  self: BodyRef;
  prevAnchor: [number, number, number];
  position: [number, number, number];
  radius: number;
  mass: number;
  kick: [number, number, number];
}) {
  useSphericalJoint(prev as RefObject<RapierRigidBody>, self as RefObject<RapierRigidBody>, [prevAnchor, [0, radius, 0]]);
  useKick(self, kick);
  return (
    <RigidBody ref={self} position={position} colliders={false} ccd canSleep={false} linearDamping={0.08} angularDamping={0.2}>
      <BallCollider args={[radius]} mass={mass} friction={0.5} restitution={0.04} />
      <mesh castShadow>
        <sphereGeometry args={[radius, 18, 14]} />
        <meshStandardMaterial color="#c4895a" roughness={0.45} metalness={0.16} />
      </mesh>
    </RigidBody>
  );
}

function SegmentRope() {
  const n = 10;
  const halfH = 0.085;
  const halfW = 0.09;
  const y0 = 4.55;
  const x = 0.05;
  const z = 9.35;
  const refs = useRef<BodyRef[]>([]);
  if (refs.current.length === 0) {
    refs.current = Array.from({ length: n + 2 }, () => ({ current: null }));
  }
  const bodies = refs.current;
  const ropeMap = useDisposable(
    () =>
      paint((ctx, w, h) => {
        ctx.fillStyle = "#5c3b28";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#c4895a";
        ctx.lineWidth = 3;
        for (let i = -h; i < w + h; i += 7) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + 18, h);
          ctx.stroke();
        }
        ctx.strokeStyle = "#8d5a3c";
        for (let i = -h; i < w + h; i += 7) {
          ctx.beginPath();
          ctx.moveTo(i, h);
          ctx.lineTo(i + 18, 0);
          ctx.stroke();
        }
      }, 64, 128),
    [],
  );
  return (
    <>
      <Hook body={bodies[0]!} position={[x, y0, z]} />
      {Array.from({ length: n }, (_, i) => {
        const cy = y0 - halfH - i * halfH * 2;
        return (
          <RopeSeg
            key={i}
            prev={bodies[i]!}
            self={bodies[i + 1]!}
            prevAnchor={i === 0 ? [0, 0, 0] : [0, -halfH, 0]}
            position={[x, cy, z]}
            halfH={halfH}
            halfW={halfW}
            mass={0.28}
          />
        );
      })}
      {Array.from({ length: n }, (_, i) => (
        <LinkVisual key={`v${i}`} body={bodies[i + 1]!} halfH={halfH} width={halfW * 2} color="#c4895a" map={ropeMap} />
      ))}
      <RopeBob
        prev={bodies[n]!}
        self={bodies[n + 1]!}
        prevAnchor={[0, -halfH, 0]}
        position={[x, y0 - n * halfH * 2 - 0.3, z]}
        radius={0.3}
        mass={4}
        kick={[1.1, 0, 0.25]}
      />
    </>
  );
}

function ChainSeg({
  prev,
  self,
  prevAnchor,
  position,
  halfH,
  halfW,
  mass,
  axis,
}: {
  prev: BodyRef;
  self: BodyRef;
  prevAnchor: [number, number, number];
  position: [number, number, number];
  halfH: number;
  halfW: number;
  mass: number;
  axis: [number, number, number];
}) {
  useRevoluteJoint(prev as RefObject<RapierRigidBody>, self as RefObject<RapierRigidBody>, [prevAnchor, [0, halfH, 0], axis]);
  return (
    <RigidBody
      ref={self}
      position={position}
      colliders={false}
      canSleep={false}
      linearDamping={0.12}
      angularDamping={0.18}
      additionalSolverIterations={8}
      ccd
    >
      <CuboidCollider args={[halfW * 0.92, halfH * 0.8, 0.035]} mass={mass} friction={0.55} restitution={0.04} />
    </RigidBody>
  );
}

function SegmentChain() {
  const n = 7;
  const halfH = 0.16;
  const halfW = 0.16;
  const y0 = 4.55;
  const x = 2.15;
  const z = 9.35;
  const refs = useRef<BodyRef[]>([]);
  if (refs.current.length === 0) {
    refs.current = Array.from({ length: n + 2 }, () => ({ current: null }));
  }
  const bodies = refs.current;
  const chainMap = useDisposable(
    () =>
      paint((ctx, w, h) => {
        ctx.fillStyle = "#1a1f28";
        ctx.fillRect(0, 0, w, h);
        ctx.lineJoin = "round";
        ctx.lineWidth = 9;
        ctx.strokeStyle = "#d5dbe3";
        ctx.strokeRect(12, 8, w - 24, h * 0.4);
        ctx.strokeStyle = "#8e97a3";
        ctx.strokeRect(12, h * 0.52, w - 24, h * 0.4);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#efe8da";
        ctx.strokeRect(16, 12, w - 32, h * 0.4 - 8);
      }, 64, 128),
    [],
  );
  return (
    <>
      <Hook body={bodies[0]!} position={[x, y0, z]} />
      {Array.from({ length: n }, (_, i) => {
        const cy = y0 - halfH - i * halfH * 2;
        const axis: [number, number, number] = i % 2 === 0 ? [1, 0, 0] : [0, 0, 1];
        return (
          <ChainSeg
            key={i}
            prev={bodies[i]!}
            self={bodies[i + 1]!}
            prevAnchor={i === 0 ? [0, 0, 0] : [0, -halfH, 0]}
            position={[x, cy, z]}
            halfH={halfH}
            halfW={halfW}
            mass={3.4}
            axis={axis}
          />
        );
      })}
      {Array.from({ length: n }, (_, i) => (
        <LinkVisual key={`c${i}`} body={bodies[i + 1]!} halfH={halfH} width={halfW * 2} color="#c5ccd4" map={chainMap} />
      ))}
      <RopeBob
        prev={bodies[n]!}
        self={bodies[n + 1]!}
        prevAnchor={[0, -halfH, 0]}
        position={[x, y0 - n * halfH * 2 - 0.36, z]}
        radius={0.36}
        mass={16}
        kick={[0.55, 0, -0.2]}
      />
    </>
  );
}

const CLOTH_COLS = 5;
const CLOTH_ROWS = 6;
const CLOTH_GAP = 0.36;

function ClothNode({
  body,
  position,
  fixed,
}: {
  body: BodyRef;
  position: [number, number, number];
  fixed?: boolean;
}) {
  return (
    <RigidBody
      ref={body}
      type={fixed ? "fixed" : "dynamic"}
      position={position}
      colliders={false}
      canSleep={false}
      linearDamping={0.42}
      angularDamping={0.8}
      additionalSolverIterations={4}
      ccd={!fixed}
    >
      {fixed ? null : <BallCollider args={[0.055]} mass={0.22} friction={0.7} restitution={0.01} />}
    </RigidBody>
  );
}

function ClothRope({ a, b, length }: { a: BodyRef; b: BodyRef; length: number }) {
  useRopeJoint(a as RefObject<RapierRigidBody>, b as RefObject<RapierRigidBody>, [
    [0, 0, 0],
    [0, 0, 0],
    length,
  ]);
  return null;
}

function ClothSheet() {
  const x0 = -4.3;
  const y0 = 3.4;
  const z0 = 11.15;
  const count = CLOTH_COLS * CLOTH_ROWS;
  const refs = useRef<BodyRef[]>([]);
  if (refs.current.length === 0) refs.current = Array.from({ length: count }, () => ({ current: null }));
  const bodies = refs.current;
  const bonds = useMemo(() => {
    const list: { a: number; b: number; length: number }[] = [];
    const at = (c: number, r: number) => r * CLOTH_COLS + c;
    for (let r = 0; r < CLOTH_ROWS; r += 1) {
      for (let c = 0; c < CLOTH_COLS; c += 1) {
        if (c + 1 < CLOTH_COLS) list.push({ a: at(c, r), b: at(c + 1, r), length: CLOTH_GAP });
        if (r + 1 < CLOTH_ROWS) list.push({ a: at(c, r), b: at(c, r + 1), length: Math.hypot(CLOTH_GAP, 0.22) });
        if (c + 1 < CLOTH_COLS && r + 1 < CLOTH_ROWS) {
          list.push({ a: at(c, r), b: at(c + 1, r + 1), length: Math.hypot(CLOTH_GAP, CLOTH_GAP, 0.22) });
        }
      }
    }
    return list;
  }, []);
  const geo = useDisposable(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let r = 0; r < CLOTH_ROWS - 1; r += 1) {
      for (let c = 0; c < CLOTH_COLS - 1; c += 1) {
        const i = r * CLOTH_COLS + c;
        idx.push(i, i + CLOTH_COLS, i + 1, i + 1, i + CLOTH_COLS, i + CLOTH_COLS + 1);
      }
    }
    g.setIndex(idx);
    return g;
  }, [count]);
  const kicked = useRef(false);
  useAfterPhysicsStep(() => {
    const mid = bodies[CLOTH_COLS * (CLOTH_ROWS - 1) + 2]?.current;
    if (!mid) return;
    if (!kicked.current) {
      kicked.current = true;
      mid.setLinvel({ x: 0.4, y: 0, z: -0.8 }, true);
    }
  });
  useFrame(() => {
    const arr = geo.attributes.position!.array as Float32Array;
    for (let i = 0; i < count; i += 1) {
      const t = bodies[i]?.current?.translation();
      if (!t) return;
      arr[i * 3] = t.x;
      arr[i * 3 + 1] = t.y;
      arr[i * 3 + 2] = t.z;
    }
    geo.attributes.position!.needsUpdate = true;
    geo.computeVertexNormals();
  });
  return (
    <>
      <mesh position={[x0 + ((CLOTH_COLS - 1) * CLOTH_GAP) / 2, y0, z0]}>
        <boxGeometry args={[CLOTH_COLS * CLOTH_GAP, 0.06, 0.06]} />
        <meshStandardMaterial color="#8e97a3" roughness={0.4} metalness={0.3} />
      </mesh>
      {bodies.map((body, i) => {
        const c = i % CLOTH_COLS;
        const r = Math.floor(i / CLOTH_COLS);
        return <ClothNode key={i} body={body!} position={[x0 + c * CLOTH_GAP, y0 - r * CLOTH_GAP, z0 + r * 0.22]} fixed={r === 0} />;
      })}
      {bonds.map((bond) => (
        <ClothRope key={`${bond.a}-${bond.b}`} a={bodies[bond.a]!} b={bodies[bond.b]!} length={bond.length} />
      ))}
      <mesh geometry={geo} frustumCulled={false} castShadow>
        <meshStandardMaterial color="#efe8da" side={DoubleSide} roughness={0.72} metalness={0.04} emissive="#c5ccd4" emissiveIntensity={0.18} />
      </mesh>
    </>
  );
}

export function Hangers() {
  return (
    <>
      <Thread />
      <SegmentRope />
      <SegmentChain />
      <ClothSheet />
    </>
  );
}
