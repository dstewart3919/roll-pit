# Roll Pit · Physics Lab

A physics playground built from the original Roll Pit. You walk a pill through three scenes (the original **Pit**, **Forces** and **Mechanics**, which has a drivable ray-cast buggy) and a 2D contact workbench. Every station shows the engine's live numbers beside a closed-form prediction.

The physics math lives in **`@rollpit/physics-core`**: a zero-dependency TypeScript package with no renderer and no physics backend, written to drop into a larger engine.

```
packages/physics-core/   engine-agnostic math (zero deps, runs in browser, Node, workers)
  src/math/              vec2, vec3
  src/collision2d/       circle, AABB, OBB, convex polygon, plane, triangle mesh, ray casts
  src/sim2d/             discrete vs continuous 2D sim (Contact workbench)
  src/dynamics/          integrators, forces, contact impulses, projectiles, oscillators, rolling, materials
  src/character/         backend-agnostic kinematic character motor
  test/                  38 unit tests against analytic physics
  bench/                 force-evaluation micro-benchmark

apps/playground/         Vite + React + react-three-fiber + Rapier
  src/lab/               the seam between core and Rapier
    config.ts            station layout and tuning (plain data)
    systems.ts           force-field systems: fan, pool, well, conveyor (no React, broad-phase queries)
    pillStep.ts          the character's whole Rapier adapter
    vehicle.ts           the buggy's Rapier adapter
    bodies.ts            body facts, true-mass impulses, region queries
    safe.ts, guard.tsx   body liveness, crash recovery, adaptive quality
    instanced.tsx        instanced rendering for many bodies
    store.ts, tools.tsx  lab state, time control, grab, blast, spawn
  src/pit/               scenes, props, HUD
  src/contact/           2D workbench UI
  test/                  21 headless Rapier integration tests (incl. crash regressions, buggy)
  bench/                 force-field systems benchmark
```

## Run

```bash
npm install
npm run dev        # http://localhost:8080
npm test           # 38 core + 21 Rapier integration tests
npm run bench      # force evaluation and force-field system timings
npm run typecheck
npm run build      # static site in apps/playground/dist (relative paths, host anywhere)
```

Node 22 or newer runs the TypeScript tests directly (`node --test`), with no build step.

A GitHub Pages workflow is included (`.github/workflows/pages.yml`). Push to `main` and the site deploys to `https://<user>.github.io/roll-pit/`.

## Controls

Desktop: click to look · WASD move · Space jump · Shift run · click or E grab, click again to throw · right-click drops · wheel changes reach · Q spawn · B blast · V drive the buggy (Mechanics) · P pause · . step · G cycle gravity · C colliders · R reset · 1–3 scenes.

Touch: stick, Run, Jump (Brake while driving), Grab and Throw buttons. Drag to look. The sliders icon opens lab controls and station jumps.

## Engine notes (for the super engine)

- **physics-core never imports a backend.** Forces return newtons, the motor returns displacements, and predictions use plain vectors. Rapier appears only in `apps/playground/src/lab/{bodies,systems,pillStep}.ts`. Porting to Jolt, PhysX, Havok or a custom solver means rewriting those three files.
- **Systems are functions of `(world, dt)`.** They map directly onto ECS pre-solve systems.
- **Config is data.** The scenes and the headless tests read the same `config.ts`, so a tuning change is tested before it ships.
- **The character motor is backend-independent.** `motorPreStep` → backend move-and-slide → `motorPostStep`. Slopes, ice, bounce pads, ceilings, moving platforms and moving walls are covered by unit tests in core and by integration tests against Rapier.

[PHYSICS.md](./PHYSICS.md) has the full catalog, the audit of the original code, and the engine facts found while building.
