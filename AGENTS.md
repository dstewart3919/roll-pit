# Working on Roll Pit Physics Lab

Rules that keep the physics correct and the core portable. Read PHYSICS.md for the reasons behind them.

1. **`packages/physics-core` stays engine-agnostic.** No imports from React, three.js, Rapier or the DOM. Use `.ts` extensions in relative imports so Node can run the files directly. Every new function gets a test against an analytic result.
2. **Rapier-specific code lives in `apps/playground/src/lab/`** (`bodies.ts`, `systems.ts`, `pillStep.ts`). Scenes call into it. Do not inline force math in components.
3. **Station numbers live in `src/lab/config.ts`.** Scenes and headless tests both read it. Add an integration test in `apps/playground/test/` for any new station.
4. **Apply per-step forces with `applyForceForStep` / `applyImpulseTrue`** and read mass with `bodyMass`. Rapier's `body.mass()` is stale until a body's first step.
5. **Moving kinematic obstacles must be `kinematicVelocity`.** The pill step hides their velocity from Rapier's built-in platform logic. That only works on velocity-based bodies.
6. **Special surfaces set a combine rule.** Use `Min` for slippery, `Max` for bouncy. Rapier averages by default.
7. **Predictions must use the world's step and `numSolverIterations`** (`SOLVER_ITERATIONS`) as substeps.
8. Use `world.timestep` inside physics callbacks, never a hard-coded 1/60. The time-scale control changes it.

Commands: `npm test`, `npm run typecheck`, `npm run build`, `npm run dev`.
