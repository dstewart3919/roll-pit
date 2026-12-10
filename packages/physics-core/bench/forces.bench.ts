/** Pure vs allocation-free force evaluation: one wind + drag + attractor per body, 200 bodies × 6000 steps. */
import { attractorForce, attractorForceInto, quadraticDrag, quadraticDragInto, windForce, windForceInto, type V3 } from "../src/index.ts";

const N = 200;
const STEPS = 6000;
const pos: V3[] = Array.from({ length: N }, (_, i) => ({ x: Math.sin(i), y: 1 + (i % 7), z: Math.cos(i) }));
const vel: V3[] = Array.from({ length: N }, (_, i) => ({ x: (i % 5) - 2, y: 0.5, z: (i % 3) - 1 }));
const wind = { x: 0, y: 12, z: 0 };
const c = { x: 0, y: 4, z: 0 };
let sink = 0;

function pure() {
  for (let s = 0; s < STEPS; s += 1)
    for (let i = 0; i < N; i += 1) {
      const a = windForce(vel[i]!, wind, 4.9, 0.47, 0.3);
      const b = quadraticDrag(vel[i]!, 1000, 0.6, 0.1);
      const d = attractorForce(pos[i]!, 2, c, 120, 0.6);
      sink += a.y + b.x + d.z;
    }
}
const t1 = { x: 0, y: 0, z: 0 };
const t2 = { x: 0, y: 0, z: 0 };
const t3 = { x: 0, y: 0, z: 0 };
function into() {
  for (let s = 0; s < STEPS; s += 1)
    for (let i = 0; i < N; i += 1) {
      windForceInto(t1, vel[i]!, wind, 4.9, 0.47, 0.3);
      quadraticDragInto(t2, vel[i]!, 1000, 0.6, 0.1);
      attractorForceInto(t3, pos[i]!, 2, c, 120, 0.6);
      sink += t1.y + t2.x + t3.z;
    }
}
function time(fn: () => void) {
  fn();
  const best: number[] = [];
  for (let r = 0; r < 5; r += 1) {
    const t0 = performance.now();
    fn();
    best.push(performance.now() - t0);
  }
  return Math.min(...best);
}
const heap0 = process.memoryUsage().heapUsed;
const a = time(pure);
const b = time(into);
console.log(`pure (allocating): ${a.toFixed(1)} ms   into (allocation-free): ${b.toFixed(1)} ms   speed-up ${(a / b).toFixed(2)}×   (${N * STEPS * 3} force evaluations, sink ${sink > 0 ? "+" : "-"})`);
void heap0;
