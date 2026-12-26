/**
 * Pure TypeScript 2D Spring-Damped Game Camera.
 *
 * Logical Killzone board coordinates: 22" wide x 30" tall, center at (11, 15).
 * Zero DOM, React, platform, or cosmetics dependencies — portable across Web Canvas
 * and native WeChat Mini-Game runtimes.
 */

export const BOARD_WORLD_WIDTH = 22;
export const BOARD_WORLD_HEIGHT = 30;
export const BOARD_CENTER_X = 11;
export const BOARD_CENTER_Y = 15;

export const MAX_SHAKE_INCHES = 0.45;
export const TRAUMA_DECAY_PER_SEC = 2.4;
export const MAX_HIT_STOP_SEC = 0.12;
export const DUEL_DOCK_Y_SHIFT_INCHES = 2.4;

export interface DuelSpotlightState {
  active: boolean;
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  alpha: number;
}

export interface Camera2DState {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
  trauma: number;
  shakeOffsetX: number;
  shakeOffsetY: number;
  shakePhase: number;
  hitStopRemainingSec: number;
  duelSpotlight: DuelSpotlightState;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function computeShakeOffsets(trauma: number, phase: number): { x: number; y: number } {
  if (trauma <= 0) {
    return { x: 0, y: 0 };
  }
  const intensity = trauma * trauma;
  return {
    x: Math.sin(phase * 37) * intensity * MAX_SHAKE_INCHES,
    y: Math.cos(phase * 29) * intensity * MAX_SHAKE_INCHES,
  };
}

export function createInitialCamera2D(): Camera2DState {
  return {
    x: BOARD_CENTER_X,
    y: BOARD_CENTER_Y,
    zoom: 1,
    targetX: BOARD_CENTER_X,
    targetY: BOARD_CENTER_Y,
    targetZoom: 1,
    trauma: 0,
    shakeOffsetX: 0,
    shakeOffsetY: 0,
    shakePhase: 0,
    hitStopRemainingSec: 0,
    duelSpotlight: {
      active: false,
      ax: BOARD_CENTER_X,
      ay: BOARD_CENTER_Y,
      dx: BOARD_CENTER_X,
      dy: BOARD_CENTER_Y,
      alpha: 0,
    },
  };
}

export function focusCameraOnPoint(
  cam: Camera2DState,
  worldX: number,
  worldY: number,
  zoom?: number
): Camera2DState {
  return {
    ...cam,
    targetX: clamp(worldX, 4, 18),
    targetY: clamp(worldY, 5, 25),
    targetZoom: zoom !== undefined ? clamp(zoom, 0.9, 2.0) : cam.targetZoom,
    duelSpotlight: {
      ...cam.duelSpotlight,
      active: false,
    },
  };
}

export function focusCameraOnDuel(
  cam: Camera2DState,
  ax: number,
  ay: number,
  dx: number,
  dy: number
): Camera2DState {
  const mx = (ax + dx) * 0.5;
  const my = (ay + dy) * 0.5;
  const dist = Math.hypot(dx - ax, dy - ay);
  const targetZoom = clamp(20 / Math.max(11, dist + 7), 1.16, 1.52);

  return {
    ...cam,
    targetX: clamp(mx, 4, 18),
    targetY: clamp(my + DUEL_DOCK_Y_SHIFT_INCHES, 6, 26),
    targetZoom,
    duelSpotlight: {
      active: true,
      ax,
      ay,
      dx,
      dy,
      alpha: cam.duelSpotlight.alpha,
    },
  };
}

export function resetCameraToBoard(cam: Camera2DState): Camera2DState {
  return {
    ...cam,
    targetX: BOARD_CENTER_X,
    targetY: BOARD_CENTER_Y,
    targetZoom: 1,
    duelSpotlight: {
      ...cam.duelSpotlight,
      active: false,
    },
  };
}

export function addCameraTrauma(
  cam: Camera2DState,
  amount: number,
  hitStopSec = 0
): Camera2DState {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const safeHitStop = Number.isFinite(hitStopSec) ? Math.max(0, hitStopSec) : 0;
  const nextTrauma = clamp(cam.trauma + safeAmount, 0, 1);
  const nextHitStop = clamp(
    Math.max(cam.hitStopRemainingSec, safeHitStop),
    0,
    MAX_HIT_STOP_SEC
  );
  // Advance shake phase by a deterministic peak-impact offset (0.12 -> |sin(4.44)|~0.96, |cos(3.48)|~0.94)
  const nextPhase = safeAmount > 0 ? cam.shakePhase + 0.12 : cam.shakePhase;
  const shake = computeShakeOffsets(nextTrauma, nextPhase);

  return {
    ...cam,
    trauma: nextTrauma,
    shakePhase: nextPhase,
    shakeOffsetX: shake.x,
    shakeOffsetY: shake.y,
    hitStopRemainingSec: nextHitStop,
  };
}

export function stepCamera2D(cam: Camera2DState, dtSec: number): Camera2DState {
  const dt = clamp(dtSec, 0, 0.1);
  if (dt <= 0) return cam;

  let remainingDt = dt;
  let nextHitStop = cam.hitStopRemainingSec;

  if (nextHitStop > 0) {
    if (remainingDt <= nextHitStop) {
      // Freeze camera motion & peak shake while hit-stop holds the impact frame
      return {
        ...cam,
        hitStopRemainingSec: Math.max(0, nextHitStop - remainingDt),
      };
    }
    remainingDt -= nextHitStop;
    nextHitStop = 0;
  }

  const springFactor = 1 - Math.exp(-9 * remainingDt);
  const nextX = cam.x + (cam.targetX - cam.x) * springFactor;
  const nextY = cam.y + (cam.targetY - cam.y) * springFactor;
  const nextZoom = cam.zoom + (cam.targetZoom - cam.zoom) * springFactor;

  const nextTrauma = Math.max(0, cam.trauma - TRAUMA_DECAY_PER_SEC * remainingDt);
  const nextPhase = nextTrauma > 0 ? cam.shakePhase + remainingDt : 0;
  const shake = computeShakeOffsets(nextTrauma, nextPhase);

  const spotlightTarget = cam.duelSpotlight.active ? 1 : 0;
  const spotlightStep = 1 - Math.exp(-10 * remainingDt);
  const rawAlpha =
    cam.duelSpotlight.alpha + (spotlightTarget - cam.duelSpotlight.alpha) * spotlightStep;
  const nextAlpha =
    Math.abs(rawAlpha - spotlightTarget) < 0.002 ? spotlightTarget : clamp(rawAlpha, 0, 1);

  return {
    ...cam,
    x: nextX,
    y: nextY,
    zoom: nextZoom,
    trauma: nextTrauma,
    shakePhase: nextPhase,
    shakeOffsetX: shake.x,
    shakeOffsetY: shake.y,
    hitStopRemainingSec: nextHitStop,
    duelSpotlight: {
      ...cam.duelSpotlight,
      alpha: nextAlpha,
    },
  };
}

export function getCameraEffectivePose(cam: Camera2DState): {
  x: number;
  y: number;
  zoom: number;
} {
  return {
    x: cam.x + cam.shakeOffsetX,
    y: cam.y + cam.shakeOffsetY,
    zoom: cam.zoom,
  };
}
