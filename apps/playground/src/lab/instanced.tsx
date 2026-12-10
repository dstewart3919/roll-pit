import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Object3D } from "three";

/**
 * Instanced rendering for many physics bodies.
 *
 * Each body keeps its own RigidBody and collider but draws nothing itself. It holds an empty
 * anchor object, and one InstancedMesh per look draws every body in a single call (plus one for
 * shadows). Forty balls drop from about eighty draw calls to eight. Instancing saves rendering,
 * not simulation: the bodies cost the same in the solver.
 *
 * Usage:
 *   const slots = useSlots();
 *   <RigidBody ...><BallCollider .../><Anchor slots={slots} id={id} look={tint} scale={r} /></RigidBody>
 *   <InstancedLooks slots={slots} looks={[{ geometry, material }, ...]} capacity={48} />
 */
export type Slot = { anchor: Object3D; look: number; scale: number; color?: Color };
export type Slots = { current: Map<string, Slot> };

export function useSlots(): Slots {
  return useRef(new Map<string, Slot>());
}

export function Anchor({ slots, id, look, scale = 1, color }: { slots: Slots; id: string; look: number; scale?: number; color?: string }) {
  const c = useMemo(() => (color ? new Color(color) : undefined), [color]);
  return (
    <object3D
      ref={(o: Object3D | null) => {
        if (o) slots.current.set(id, { anchor: o, look, scale, color: c });
        else slots.current.delete(id);
      }}
    />
  );
}

const _m = new Matrix4();
const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();

export function InstancedLooks({
  slots,
  looks,
  capacity,
  castShadow = true,
  receiveShadow = true,
}: {
  slots: Slots;
  looks: { geometry: BufferGeometry; material: Material }[];
  capacity: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const meshes = useMemo(
    () =>
      looks.map(({ geometry, material }) => {
        const m = new InstancedMesh(geometry, material, capacity);
        m.count = 0;
        // Instances move anywhere in the arena; the geometry's own bounds are meaningless for culling.
        m.frustumCulled = false;
        m.castShadow = castShadow;
        m.receiveShadow = receiveShadow;
        return m;
      }),
    [looks, capacity, castShadow, receiveShadow],
  );
  useEffect(
    () => () => {
      for (const m of meshes) m.dispose();
    },
    [meshes],
  );

  const counts = useRef<number[]>([]);
  useFrame(() => {
    const n = counts.current;
    n.length = meshes.length;
    n.fill(0);
    for (const slot of slots.current.values()) {
      const mesh = meshes[slot.look];
      const body = slot.anchor.parent;
      if (!mesh || !body) continue;
      const i = n[slot.look]!;
      if (i >= capacity) continue;
      // The RigidBody group is a direct child of the scene, so its local transform is its world
      // transform, already interpolated for this frame.
      _p.copy(body.position);
      _q.copy(body.quaternion);
      _s.setScalar(slot.scale);
      mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
      if (slot.color) mesh.setColorAt(i, slot.color);
      n[slot.look] = i + 1;
    }
    meshes.forEach((m, k) => {
      m.count = n[k] ?? 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  });

  return (
    <>
      {meshes.map((m, k) => (
        <primitive key={k} object={m} />
      ))}
    </>
  );
}
