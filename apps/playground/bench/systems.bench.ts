/**
 * Cost of the force-field systems per physics step, headless against real Rapier.
 * N dynamic balls are scattered over the arena (a few inside each field), then each system runs 600 times.
 * Usage: node bench/systems.bench.ts [N]
 */
import RAPIER from "@dimforge/rapier3d-compat";
import { BASE_DT } from "../src/lab/config.ts";
import { clearBodyCache } from "../src/lab/bodies.ts";
import * as systems from "../src/lab/systems.ts";

await RAPIER.init();
const N = Number(process.argv[2] ?? 400);
const w = new RAPIER.World({ x: 0, y: -18, z: 0 });
w.timestep = BASE_DT;
clearBodyCache();
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < N; i += 1) {
  const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(rnd() * 38 - 19, 0.5 + rnd() * 6, rnd() * 38 - 19));
  w.createCollider(i % 2 ? RAPIER.ColliderDesc.ball(0.25) : RAPIER.ColliderDesc.cuboid(0.2, 0.2, 0.2), b);
}
w.step();
const run = (name: string, fn: () => void) => {
  for (let i = 0; i < 60; i += 1) fn();
  const t0 = performance.now();
  for (let i = 0; i < 600; i += 1) fn();
  const ms = (performance.now() - t0) / 600;
  console.log(`${name.padEnd(10)} ${(ms * 1000).toFixed(1).padStart(8)} µs/step`);
  return ms;
};
let total = 0;
total += run("fan", () => systems.fanSystem(w, BASE_DT));
total += run("pool", () => systems.poolSystem(w, BASE_DT, 18));
total += run("well", () => systems.wellSystem(w, BASE_DT));
total += run("conveyor", () => systems.conveyorSystem(w, BASE_DT));
console.log(`all fields ${(total * 1000).toFixed(1).padStart(8)} µs/step with ${N} bodies (frame budget at 60 Hz: 16 667 µs)`);
