import type { Solver } from "../collision2d/types.ts";
import type { V } from "../math/vec2.ts";
import { sampleLength, type Settings } from "./constants.ts";
import { forecast, phaseOf, type Forecast } from "./engine.ts";
import type { Sim } from "./scenes.ts";

export type Verdict = "tunnels" | "hits" | "misses";

export type Readout = {
  phase: "idle" | "running" | "paused";
  solver: Solver;
  discrete: Verdict;
  continuous: Verdict;
  t: number | null;
  n: V | null;
  feature: string;
  dots: { k: string; v: number }[];
  liveTunneled: boolean;
  sample: number;
};

function verdictOf(cast: Forecast): Verdict {
  if (cast.tunneled) return "tunnels";
  if (cast.first?.kind === "hit") return "hits";
  return "misses";
}

export function buildReadout(sim: Sim, settings: Settings): Readout {
  const phase = phaseOf(sim);
  const sample = sampleLength(settings);
  if (phase !== "idle") {
    const ev = sim.last ?? sim.first;
    const active: Verdict = sim.tunneled ? "tunnels" : ev?.kind === "hit" ? "hits" : "misses";
    return {
      phase,
      solver: settings.solver,
      discrete: settings.solver === "discrete" ? active : "misses",
      continuous: settings.solver === "continuous" ? active : "misses",
      t: ev && Number.isFinite(ev.t) ? ev.t : null,
      n: ev ? ev.n : null,
      feature: ev?.feature ?? "",
      dots: ev?.dots?.length ? ev.dots : sim.dots,
      liveTunneled: sim.tunneled,
      sample,
    };
  }
  const discrete = forecast(sim, settings, "discrete");
  const continuous = forecast(sim, settings, "continuous");
  const focus = continuous.first ?? discrete.first;
  return {
    phase,
    solver: settings.solver,
    discrete: verdictOf(discrete),
    continuous: verdictOf(continuous),
    t: continuous.first && Number.isFinite(continuous.first.t) ? continuous.first.t : null,
    n: focus?.n ?? null,
    feature: focus?.feature ?? "",
    dots: focus?.dots ?? [],
    liveTunneled: false,
    sample,
  };
}

export function forecasts(sim: Sim, settings: Settings) {
  return {
    discrete: forecast(sim, settings, "discrete"),
    continuous: forecast(sim, settings, "continuous"),
  };
}
