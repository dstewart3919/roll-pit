import type { Mode, Solver } from "../collision2d/types.ts";

export const WORLD_W = 400;
export const WORLD_H = 225;
export const STEP = 1 / 60;
export const SKIN = 0.45;

export type Settings = {
  solver: Solver;
  speed: number;
  restitution: number;
  substeps: number;
  gravity: number;
  playback: number;
  shape: number;
};

export const PRESET: Record<Mode, { speed: number; shape: number }> = {
  radius: { speed: 7800, shape: 18 },
  aabb: { speed: 4800, shape: 8 },
  oobb: { speed: 8400, shape: 0.4 },
  plane: { speed: 5400, shape: 0 },
  mesh: { speed: 7200, shape: 8 },
};

export const DEFAULT_SETTINGS: Settings = {
  solver: "discrete",
  speed: PRESET.radius.speed,
  restitution: 0.45,
  substeps: 1,
  gravity: 0,
  playback: 0.22,
  shape: PRESET.radius.shape,
};

export function sampleLength(settings: Settings): number {
  const steps = Math.max(1, Math.round(settings.substeps));
  return settings.speed / 60 / steps;
}
