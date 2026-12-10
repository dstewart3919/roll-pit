import { PILL_HALF, PILL_RADIUS } from "./tune";

export const held = new Set<string>();

export const touch = {
  moveX: 0,
  moveY: 0,
  jump: false,
  sprint: false,
};

/** Camera target override, used while driving: the camera chases this point and heading instead of the pill. */
export const follow = { active: false, x: 0, y: 0, z: 0, yaw: 0 };

/** Set to move the pill on the next physics step (station jumps, respawn). */
export const teleport: { to: { x: number; y: number; z: number; yaw?: number } | null } = { to: null };

export const look = {
  yaw: 0,
  pitch: 0.42,
};

export const readout = {
  speed: 0,
  grounded: false,
  spin: 0,
  balls: 0,
  ready: false,
  steps: 0,
  x: 0,
  y: 0,
  z: PILL_HALF + PILL_RADIUS,
  wheelZ: 8.15,
  wheelY: 1.55,
  wheelSpin: 0,
  wheelTilt: 0,
  hingeTouch: 0,
  donutX: -3.15,
  donutZ: 8.7,
  sensor: 0,
  spring: 2.57,
  platformZ: -4.6,
};

export type ControlsProbe = {
  teleport: (x: number, z: number, yaw?: number) => void;
  getYaw: () => number;
  getSpeed: () => number;
  getPosition: () => { x: number; y: number; z: number };
  setKeys: (codes: string[]) => void;
  spinning: () => number;
  ready: () => boolean;
  getWheelZ: () => number;
  getWheelSpin: () => number;
  getWheelTilt: () => number;
  getSpring: () => number;
  getDonut: () => { x: number; z: number };
  getPlatformZ: () => number;
};

declare global {
  interface Window {
    __controlsTest?: ControlsProbe;
    __rollpit?: ControlsProbe;
  }
}

export function addLook(dx: number, dy: number, sensitivity: number) {
  look.yaw -= dx * sensitivity;
  const next = look.pitch + dy * sensitivity;
  look.pitch = Math.min(1.15, Math.max(0.12, next));
}

export function resetLook() {
  look.yaw = 0;
  look.pitch = 0.42;
}

export function setProbeKeys(codes: string[]) {
  held.clear();
  for (const code of codes) held.add(code);
}

export function clearInput() {
  held.clear();
  touch.moveX = 0;
  touch.moveY = 0;
  touch.jump = false;
  touch.sprint = false;
}

export function bindInput() {
  const down = (event: KeyboardEvent) => {
    held.add(event.code);
    if (event.code === "Space" || event.code.startsWith("Arrow")) event.preventDefault();
  };
  const up = (event: KeyboardEvent) => {
    held.delete(event.code);
  };
  const blur = () => {
    clearInput();
  };
  const vis = () => {
    if (document.hidden) blur();
  };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  document.addEventListener("visibilitychange", vis);
  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", blur);
    document.removeEventListener("visibilitychange", vis);
  };
}

export function installProbe() {
  const api: ControlsProbe = {
    teleport: (x, z, yaw) => {
      teleport.to = { x, y: 1.3, z, yaw };
    },
    getYaw: () => look.yaw,
    getSpeed: () => readout.speed,
    getPosition: () => ({ x: readout.x, y: readout.y, z: readout.z }),
    setKeys: setProbeKeys,
    spinning: () => readout.spin,
    ready: () => readout.ready,
    getWheelZ: () => readout.wheelZ,
    getWheelSpin: () => readout.wheelSpin,
    getWheelTilt: () => readout.wheelTilt,
    getSpring: () => readout.spring,
    getDonut: () => ({ x: readout.donutX, z: readout.donutZ }),
    getPlatformZ: () => readout.platformZ,
  };
  window.__controlsTest = api;
  window.__rollpit = api;
  return () => {
    if (window.__controlsTest === api) delete window.__controlsTest;
    if (window.__rollpit === api) delete window.__rollpit;
  };
}
