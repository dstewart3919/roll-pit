# @rollpit/physics-core

Engine-agnostic physics math. Zero dependencies, no DOM, no renderer, no physics backend. Plain TypeScript that Node 22+ runs directly.

```ts
import { simulateTrajectory, dragAccel, fluidForceOnSphere, motorPreStep, motorPostStep } from "@rollpit/physics-core";
```

| Module | What it gives you |
|---|---|
| `math/vec2`, `math/vec3` | Structural `{x,y}` / `{x,y,z}` vectors. Rapier, three.js and engine vectors pass straight in. vec3 also has out-parameter variants (`add3To`, `rotate3To`, …) |
| `collision2d` | Overlap and swept tests: circle, AABB, OBB (SAT), convex polygon (SAT), plane, triangle mesh. Ray casts vs circle, AABB, segment, plane and polygon |
| `sim2d` | The Contact workbench: discrete vs continuous stepping with time-of-impact remainder |
| `dynamics/integrators` | Explicit and semi-implicit Euler, velocity Verlet, RK4, fixed-step accumulator |
| `dynamics/forces` | Gravity, linear and quadratic drag, wind, terminal velocity, buoyancy (sphere, box, and sample-point cells with torque), point attractor, damped springs, frequency-tuned hold spring, radial impulse, conveyor. Every per-body model has an allocation-free `…Into(out, …)` form for hot loops |
| `dynamics/contact` | Impulse resolution with restitution and Coulomb friction, 1D collisions, momentum, energy |
| `dynamics/projectile` | Closed-form ballistics, launch angles to hit a target, velocity to hit in time t, numeric trajectories with drag and engine-matching substeps |
| `dynamics/oscillators` | Pendulum periods (small-angle and exact), pendulum-wave lengths, spring period, damping ratio, closed-form damped spring |
| `dynamics/rolling` | Moments of inertia, rolling acceleration, friction to roll, incline sliding, rolling spin from velocity |
| `dynamics/materials` | Friction and restitution combine rules (Rapier priority), material presets |
| `character/motor` | Kinematic character motor: input, gravity, jump, slopes, ice, bounce pads, ceilings, moving platforms and moving walls. Plug in any move-and-slide |

Tests: `npm test` (38 tests). Benchmark: `npm run bench` (allocation-free forms are about 2.6× faster than the allocating ones). Each one checks a function against an analytic result: energy drift by integrator, terminal velocity, orbit stability, Archimedes, momentum and restitution, exact pendulum period, rolling-race order, and Rapier's substep bias.
