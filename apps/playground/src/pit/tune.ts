import { DEFAULT_MOTOR, type MotorConfig } from "@rollpit/physics-core";

export const PILL_RADIUS = 0.34;
export const PILL_HALF = 0.48;

export const PILL_WIDTH = PILL_RADIUS * 2;
export const PILL_HEIGHT = PILL_HALF * 2 + PILL_RADIUS * 2;

/** The pill's motor. Gravity is overwritten each step from the lab setting. */
export const PILL_MOTOR: MotorConfig = { ...DEFAULT_MOTOR };
export const PILL_MASS = 74;
