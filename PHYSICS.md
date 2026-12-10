# Roll Pit Physics Lab: what is simulated, and how we know it is right

Three 3D scenes and a 2D narrowphase workbench. Every station on the scenes prints live numbers next to physics-core's closed-form prediction, and the same setups run headless against the shipped Rapier build in `apps/playground/test/stations.test.ts`.

Units are SI throughout. Default gravity is 18 m/s² (game feel). The Earth, Moon and Zero presets change it live.

## Scenes

### Pit (the original Roll Pit)

The pill starts at the near end (+Z). The gold ring is ahead, the wedge ramp is on the left, and the back lot is past the ramp.

| Example | What it shows |
|---|---|
| Floor, walls, tilted slab | Static cuboids, oriented box you can walk |
| Balls, big balls, cubes | Dynamic spheres and boxes with CCD, rolling friction, restitution |
| Fixed, rolling and tossed tori | Compound ball colliders arranged as a ring |
| Gold ring | Translation locked, free rotation. A shove adds torque, then it eases back to its idle spin |
| Flat and upright spinners | Kinematic oriented boxes. They push the pill out of the way and do not drag it |
| Planks, pyramids, tetrahedron, cylinder, cone | Oriented boxes, convex hulls, primitives |
| Wedge ramp, mound | Trimesh. The ramp's underside is a ceiling |
| Thread, rope, chain, cloth | Rope joint, spherical joints, revolute joints, rope-joint grid |
| Spring pair, wall spring, seesaw | Spring joint, prismatic + spring, revolute with limits |
| Moving platform | Kinematic slab. The pill rides it with no drift |
| Ice sheet | μ 0.02 with the **Min** combine rule, so balls and crates slide too |
| Bounce pad | e 0.96 with the **Max** combine rule |
| One-way ledge | Contact filter: solid only from above, for the pill and for balls |
| Sensor pad | Overlap only. Lights for the pill alone |
| CCD lane | Two 42 m/s shots at a 4 cm wall. The CCD one stops, the other tunnels |

### Forces

| Station | Physics | Prediction vs engine (live readout) |
|---|---|---|
| Updraft fan | Quadratic drag on velocity relative to the air. Hover height where wind speed = terminal velocity | Beach ball hovers at 3.4 m, predicted 3.3 m. Steel sinks |
| Buoyancy pool | Archimedes. Exact spherical cap for balls, 27-cell sample-point buoyancy (with torque) for boxes, fluid drag | Pine 50% under (pred. 50%), balsa 16% (16%), ice 91% (92%), beach ball 2% (2%). The plank dropped at a tilt floats flat (0°) at 55% (pred. 55%) |
| Gravity well | Softened inverse-square attractor. Moons launched at circular-orbit speed | Orbit radius held within 3% over 8 s |
| Conveyor | Surface velocity. Friction drags bodies toward belt speed, capped at μg. The pill rides it | Crates reach 3.00 m/s. The pill rides at belt speed |
| Launcher | Ballistics with optional quadratic drag. Prediction uses Rapier's own integrator and substep count | Worst in-flight error 0.1 mm (drag off), 0.01 mm (drag on) |

### Mechanics

| Station | Physics | Prediction vs engine |
|---|---|---|
| Friction incline (30°) | Slides when tan θ > μ. a = g(sin θ − μ cos θ) | μ 0.3 and 0.5 slide at the predicted acceleration (within 6%). μ 0.7 holds |
| Rolling race (12°) | a = g sin θ / (1 + k), k = I/mR² | Ice block 2.02 s (pred. 2.00), sphere 2.38 (2.37), disc 2.47 (2.45), shell 2.60 (2.58), hoop 2.83 (2.83) |
| Pendulum wave | T = 2π√(L/g). Lengths cut so pendulum i makes N + i swings per cycle | Revolute-joint period within 1% of the exact (AGM) period |
| Collision track | Momentum conservation, coefficient of restitution | Equal-mass elastic swap: 0.00 / 4.00 m/s measured vs 0.00 / 4.00 predicted, KE kept 100% |
| Domino arc | Chain reaction (stored potential energy) | All 26 fall |
| Motor turnstile | Revolute joint, velocity motor, torque vs load | Holds 1.19 of 1.20 rad/s unloaded |
| Ray-cast buggy | Rapier's DynamicRayCastVehicleController (Bullet-style ray + spring-damper wheels), all-wheel drive, a jump ramp. Press V or Drive | Sag within 35% of g/(4k), launch acceleration within 0.6–1.2× of F/m, brakes to a stop (headless tests) |

### Lab tools (every scene)

Pause, single step, ¼× and ½× slow motion, gravity presets, grab (critically damped spring at the grab point), throw, blast (radial impulse with falloff), spawn (real densities: wood, rubber, steel, beach ball), collider debug view, force-field gizmos, station jumps, and driving the buggy (V).

### 2D Contact workbench

`#contact`. Discrete vs continuous narrowphase on circle, AABB, OBB, plane and triangle mesh, with live dot products and time of impact.

## Audit of the original code

Each finding was reproduced headlessly against `@dimforge/rapier3d-compat` 0.19.2, the version the app ships, before it was changed.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| 1 | **Moving platform carry was unreliable.** The pill relied on Rapier's built-in platform handling, which only engages for kinematic colliders inside its prediction distance during the slide loop | On the pit's platform, a 6 cm difference in start height decided between riding perfectly and slipping 0.6 m. With the motor's carry added naively, Rapier sometimes carried as well and the pill drifted 1.4 m in 5 s | Step in the floor's frame: hide kinematic velocities during queries, slide as if the floor were still, apply carry as a separate wall-aware move. Drift under 3 cm across 8 configurations, ±7 mm in the browser |
| 2 | **Spinning edges could drag the pill.** Rapier also injects the tangential motion of nearby kinematic walls, sometimes without reporting a contact. The original code subtracted that motion correctly, but only for reported contacts | A wall sliding past at 3 m/s carried the pill 2.95 m | Moving walls push only along their normal (`kinematicDisplacement`). Drag is now under 2 cm, and the push is verified |
| 3 | **Ice was only ice for the pill.** Rapier averages friction, so μ 0.02 ice under a μ 0.65 crate acted as μ 0.33 | Crate slid 1.3 m instead of about 4 m | Ice collider uses the `Min` rule. Crate slides 3.8 m |
| 4 | **The bounce pad was soft for balls.** Restitution 0.96 averaged with 0.34 | Rebound 1.13 of 2.62 m | Pad uses the `Max` rule. Rebound 2.49 m |
| 5 | **The rolling cylinder was spun backwards** (ω = +v/r) | Contact point slipping at 2.6 m/s on the first step | `rollingAngularVelocity` (ω = up × v / r). Slip 0.000. The pit-ring balls had the x spin reversed too |
| 6 | **The CCD lane was fragile.** One raw sample landed exactly on the wall's centre plane | Tunnelling depended on which way the solver resolved a dead-centre overlap | Start moved so samples straddle the wall. Covered by a test |
| 7 | The sensor pad lit for any body, not only the pill | — | Filter on the pill tag |
| 8 | Spinners and the platform advanced by a fixed `/60` regardless of the real step | Wrong under slow motion | Velocity-driven from the world timestep |
| 9 | `vite.config.ts` called `readdirSync` without importing it | The surrounding `try/catch` swallowed the ReferenceError, so the dev-time migration bootstrap silently never ran. Harmless here, because the app has no database | Moot: the playground is now a plain Vite workspace without the Grok sandbox's TanStack Start, auth, PGlite and platform scripts, none of which the physics used |
| 10 | 2D continuous solver dropped the remainder of the step after each impact | Every bounce lost (1 − t) of a step | Remainder loop (up to 4 impacts per step) |
| 11 | 2D OBB overlap reported the box centre as the contact point | — | Deepest corner along the normal (edge midpoint on a face contact) |

Checked and found correct, unchanged apart from moving it into physics-core with tests: the swept-circle quadratic, the slab AABB test, swept SAT, plane signed distance, mesh barycentrics, the pill's slope limit, floor test, ceiling clip and bounce-landing rule, convex hull vertex sets against their meshes, torus compound layout, rope, chain and cloth bond lengths, prismatic spring limits, the seesaw, and the one-way filter.

### Engine facts found while building (worth knowing before the super engine)

- **Rapier updates mass lazily.** `body.mass()` is stale until the body's first step (a 1.2 kg shell reads 0.024 kg). Any impulse sized from the true mass is wrong on frame one, and the first drag kick fired a shell backwards at 36 m/s. The adapter (`apps/playground/src/lab/bodies.ts`) sums collider masses and rescales.
- **Rapier's TGS solver substeps by `numSolverIterations`.** A one-step semi-implicit prediction drifts by g·dt²·n·(1 − 1/k)/2. `simulateTrajectory({ substeps })` matches it to 0.1 mm.
- **Rapier ignores `setLinvel` on position-based kinematic bodies.** Moving kinematic obstacles must be velocity-based for the character step to hide their motion.
- **Combine rules are per contact pair.** Priority runs average < min < multiply < max. physics-core's `combine()` mirrors it.

## Stability and performance pass

### The Forces-tab crash

The crash came from Rapier's WASM, not from the force maths. **Any call on a body that has been removed traps ("unreachable"), and after that every call into that world fails with "recursive use of an object detected".** The physics freezes, and because the render loop throws on every frame, the canvas freezes with it. Two everyday paths reached it, both now regression tests:

| Path | What happened |
|---|---|
| Grab something, then switch scene (or Reset) | The grab tool restored the body's damping during unmount, on a freed world. React unmounted the whole app: blank screen |
| Grab the launcher shell and Fire again, or grab a spawned item and keep spawning past the cap | The held body was removed, and the grab tool touched it: world poisoned, pill frozen, 122 errors |

A second trap made the obvious fix wrong: **`world.bodies.contains(handle)` is `true` for a stale handle once Rapier reuses the slot**, and `getRigidBody` returns the new body. Liveness is now an identity check (`isAlive(world, body)`: `world.getRigidBody(body.handle) === body`). On top of that:
- The tool command queue is consumed every frame. A missed grab or a throw with nothing held no longer fires seconds later.
- `WorldGuard` makes freeing a poisoned world harmless.
- `CrashGuard` rebuilds the scene with a fresh world if a poison error ever appears, and gives up with a reload panel after three errors in 20 s.
- `SceneBoundary` catches React errors around the canvas.

### GPU memory leak

Hand-built geometries, line materials and canvas textures were never disposed, because React Three Fiber only disposes what it creates from JSX. Each Pit → Forces → Mechanics cycle leaked about 24 geometries and 2 textures. After 30 switches there were 362 live geometries instead of 122, and 30 textures instead of 10. On a phone that ends in a lost WebGL context. `useDisposable` fixes it: geometries hold at 53 and textures at 6 after 30 switches, and the JS heap after GC is flat (15.4 → 17.6 MB over 90 switches).

### Measured gains

| Change | Before | After |
|---|---|---|
| Force fields query Rapier's broad-phase for bodies inside their box, instead of scanning all bodies (`forEachDynamicInBox`) | 449.5 µs/step at 400 bodies, 1 610 µs at 1 500 | 101–115 µs at 400, 293 µs at 1 500 (4–5.5×) |
| Allocation-free `…Into(out, …)` force functions and scratch vectors (gl-matrix style) | 42–47 ms per 3.6 M force evaluations | 16.5–17.4 ms (2.6–2.7×), and no per-step garbage |
| Box buoyancy summed in JS and applied as one impulse and one torque, instead of 27 engine calls | — | 27 cells for the price of 2 engine calls |
| Pit balls and dominoes drawn by instanced meshes (`InstancedLooks`); bodies keep their own colliders | Pit 115 draw calls, Mechanics 68 | Pit 90, Mechanics 46 |
| Adaptive resolution (`QualityGovernor`) | Fixed DPR up to 1.5 | Drops to DPR 1 if frames average under 40 fps |

Run them yourself with `npm run bench`.

### Engine facts added by this pass

- Removed-body access poisons a Rapier world permanently. Freeing a poisoned world also throws.
- `contains()` and `getRigidBody()` match by slot index, not generation.
- React Three Fiber keeps its loop alive after an exception, but every throwing frame skips the draw, so a poisoned world looks like a frozen screen.
- The vehicle controller's rolling direction follows the axle: with suspension −Y, axle +Z drives along local +X, and positive steer turns left.

## Deliberately out of scope

Volumetric fluids and soft bodies (the pool is a buoyancy force model, not a fluid sim), heightfields (the mound is a trimesh), and ragdolls. These are good next stations.
