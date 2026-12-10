import { useSyncExternalStore } from "react";
import { BASE_DT, GAME_GRAVITY } from "./config";

/**
 * Lab state shared by the HUD (React) and the simulation (physics callbacks).
 * Physics code reads `lab` directly every step. React subscribes through `useLab`.
 */
export type SceneId = "pit" | "forces" | "mechanics";

export type LabState = {
  scene: SceneId;
  paused: boolean;
  timeScale: number;
  gravity: number;
  colliders: boolean;
  gizmos: boolean;
  /** Bumped to remount the current scene. */
  epoch: number;
  /** Bumped once per requested single step while paused. */
  stepNonce: number;
  grabbing: boolean;
  /** Short message shown briefly at the top of the screen. */
  notice: string | null;
  /** Set when the physics engine keeps failing; shows a reload panel. */
  fatal: string | null;
  /** Rendering quality, lowered automatically when frames run long. */
  quality: "high" | "low";
  /** The pill is parked and the controls drive the buggy. */
  driving: boolean;
};

export const lab: LabState = {
  scene: "pit",
  paused: false,
  timeScale: 1,
  gravity: GAME_GRAVITY,
  colliders: false,
  gizmos: true,
  epoch: 0,
  stepNonce: 0,
  grabbing: false,
  notice: null,
  fatal: null,
  quality: "high",
  driving: false,
};

const listeners = new Set<() => void>();
let version = 0;

export function setLab(patch: Partial<LabState>) {
  Object.assign(lab, patch);
  version += 1;
  for (const l of listeners) l();
}

export function useLab<T>(pick: (s: LabState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => pick(lab),
    () => pick(lab),
  );
}

export const labVersion = () => version;

/** Seconds of simulated time per fixed step at the current time scale. */
export const simDt = () => BASE_DT * lab.timeScale;

// ───────────── Station registry ─────────────
// Stations describe themselves to the HUD: what physics they show, live
// readouts, and their buttons and sliders. The HUD shows the nearest one.

export type StationControl =
  | { kind: "button"; label: string; run: () => void }
  | { kind: "range"; label: string; min: number; max: number; step: number; get: () => number; set: (v: number) => void; unit?: string }
  | { kind: "toggle"; label: string; get: () => boolean; set: (v: boolean) => void };

export type Station = {
  id: string;
  scene: SceneId;
  title: string;
  where: [number, number, number];
  /** Show the card within this many metres. */
  reach: number;
  blurb: string;
  formula?: string[];
  controls?: StationControl[];
  /** Live lines, polled by the HUD a few times a second. */
  readout?: () => string[];
};

export const stations = new Map<string, Station>();
export function registerStation(s: Station) {
  stations.set(s.id, s);
  return () => {
    if (stations.get(s.id) === s) stations.delete(s.id);
  };
}
