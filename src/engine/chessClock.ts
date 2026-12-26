import type { GameState, MatchClockConfig } from '../types/game';
import { advanceTurnAfterActivation } from './gameLogic';

export type ClockPresetId = 'standard' | 'extended' | 'unlimited';
export type ChessClockPhase = 'unlimited' | 'step' | 'reserve' | 'blitz';
export type ChessClockEvent = 'none' | 'burn_reserve' | 'enter_blitz' | 'blitz_timeout';

export interface ChessClockTickState {
  stepLeft: number;
  reserveLeft: number;
  phase: ChessClockPhase;
}

export interface ChessClockTickResult {
  next: ChessClockTickState;
  event: ChessClockEvent;
}

export const CHESS_CLOCK_PRESETS: Record<ClockPresetId, MatchClockConfig> = {
  standard: {
    enabled: true,
    stepSeconds: 60,
    reserveSeconds: 180,
    blitzSeconds: 10,
  },
  extended: {
    enabled: true,
    stepSeconds: 90,
    reserveSeconds: 300,
    blitzSeconds: 10,
  },
  unlimited: {
    enabled: false,
    stepSeconds: 0,
    reserveSeconds: 0,
    blitzSeconds: 10,
  },
};

function clampNonNegInt(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

export function isClockActiveForConfig(config: MatchClockConfig | undefined): boolean {
  if (!config) return false;
  return Boolean(config.enabled) && Number.isFinite(config.stepSeconds) && config.stepSeconds > 0;
}

/**
 * Builds the starting per-turn clock state for a newly selected/handed-over operative.
 * When reserve bank > 0, begins in Stage 1 (step time); once reserve === 0, every turn
 * starts directly in Stage 3 (mandatory 10s Blitz / Byo-yomi countdown).
 */
export function createTurnClockState(
  config: MatchClockConfig,
  reserveSeconds: number
): ChessClockTickState {
  const cleanReserve = clampNonNegInt(reserveSeconds, 0);
  if (!isClockActiveForConfig(config)) {
    return {
      stepLeft: 0,
      reserveLeft: cleanReserve,
      phase: 'unlimited',
    };
  }
  const stepSec = Math.max(1, clampNonNegInt(config.stepSeconds, 60));
  const blitzSec = Math.max(1, clampNonNegInt(config.blitzSeconds, 10));
  if (cleanReserve > 0) {
    return {
      stepLeft: stepSec,
      reserveLeft: cleanReserve,
      phase: 'step',
    };
  }
  return {
    stepLeft: blitzSec,
    reserveLeft: 0,
    phase: 'blitz',
  };
}

/**
 * Advances the 3-Stage Competitive Chess/Go Clock by exactly 1 second:
 *   Stage 1 (Step):    stepLeft > 1 -> stepLeft - 1; stepLeft === 1 && reserve > 0 -> spillover to Stage 2 (stepLeft = 0)
 *   Stage 2 (Reserve): stepLeft === 0 && reserve > 1 -> burn_reserve (reserve - 1);
 *                      stepLeft === 0 && reserve === 1 -> enter_blitz (reserve = 0, stepLeft = blitzSeconds)
 *   Stage 3 (Blitz):   reserve === 0 && stepLeft > 1 -> stepLeft - 1;
 *                      reserve === 0 && stepLeft <= 1 -> blitz_timeout (auto-pass & reset to blitzSeconds)
 *
 * When the unlimited preset (enabled === false or stepSeconds <= 0) is active, returns a pure no-op.
 */
export function advanceChessClockOneSecond(
  state: ChessClockTickState,
  config: MatchClockConfig
): ChessClockTickResult {
  if (!isClockActiveForConfig(config)) {
    return {
      next: {
        stepLeft: 0,
        reserveLeft: clampNonNegInt(state.reserveLeft, 0),
        phase: 'unlimited',
      },
      event: 'none',
    };
  }

  const blitzSec = Math.max(1, clampNonNegInt(config.blitzSeconds, 10));
  const curStep = clampNonNegInt(state.stepLeft, 0);
  const curReserve = clampNonNegInt(state.reserveLeft, 0);

  // Stage 1 (or Stage 3 Blitz): countdown active step/blitz seconds
  if (curStep > 1) {
    const nextStep = curStep - 1;
    return {
      next: {
        stepLeft: nextStep,
        reserveLeft: curReserve,
        phase: curReserve > 0 ? 'step' : 'blitz',
      },
      event: 'none',
    };
  }

  // Case A: Step clock hit 0 while Reserve > 0 -> smooth spillover into Reserve Bank
  if (curStep === 1 && curReserve > 0) {
    return {
      next: {
        stepLeft: 0,
        reserveLeft: curReserve,
        phase: 'reserve',
      },
      event: 'none',
    };
  }

  // Case B: Burning Reserve Time
  if (curReserve > 1) {
    return {
      next: {
        stepLeft: 0,
        reserveLeft: curReserve - 1,
        phase: 'reserve',
      },
      event: 'burn_reserve',
    };
  }

  // Case C: Reserve exhausted -> enter mandatory 10s Blitz countdown
  if (curReserve === 1) {
    return {
      next: {
        stepLeft: blitzSec,
        reserveLeft: 0,
        phase: 'blitz',
      },
      event: 'enter_blitz',
    };
  }

  // Case D: Reserve is 0 and Blitz hit 0 -> timeout & auto-pass current operative
  return {
    next: {
      stepLeft: blitzSec,
      reserveLeft: 0,
      phase: 'blitz',
    },
    event: 'blitz_timeout',
  };
}

/**
 * Applies a chess-clock event (`burn_reserve`, `enter_blitz`, `blitz_timeout`) to GameState.
 */
export function applyClockEventToGameState(
  prev: GameState,
  action: Exclude<ChessClockEvent, 'none'>,
  fallbackReserveSec = 180,
  fallbackBlitzSec = 10
): GameState {
  if (
    prev.screen !== 'battle' ||
    prev.phase !== 'firefight' ||
    !prev.selectedOperativeId ||
    (prev.mode === 'pve' && prev.activeTurnSide !== 'player')
  ) {
    return prev;
  }

  if (prev.clockConfig && !isClockActiveForConfig(prev.clockConfig)) {
    return prev;
  }

  const resDefault = prev.clockConfig?.reserveSeconds ?? fallbackReserveSec;
  const blitzDefault = prev.clockConfig?.blitzSeconds ?? fallbackBlitzSec;
  const isEnemy = prev.activeTurnSide === 'enemy';
  const curReserve = isEnemy
    ? prev.enemyReserveSeconds ?? resDefault
    : prev.playerReserveSeconds ?? resDefault;

  if (action === 'burn_reserve') {
    if (curReserve <= 1) return prev;
    const nextRes = curReserve - 1;
    return isEnemy
      ? { ...prev, enemyReserveSeconds: nextRes }
      : { ...prev, playerReserveSeconds: nextRes };
  }

  if (action === 'enter_blitz') {
    return {
      ...prev,
      playerReserveSeconds: isEnemy ? prev.playerReserveSeconds : 0,
      enemyReserveSeconds: isEnemy ? 0 : prev.enemyReserveSeconds,
      battleLog: [
        ...prev.battleLog,
        `⚡ ${isEnemy ? '红方' : '蓝方'}备用时间已耗尽！正式进入每步 ${blitzDefault} 秒快棋读秒阶段！`,
      ].slice(-40),
    };
  }

  const next = advanceTurnAfterActivation(
    prev,
    prev.selectedOperativeId,
    prev.isCounteractWindow
  );
  return {
    ...next,
    battleLog: [
      ...next.battleLog,
      `⏰ ${blitzDefault}秒快棋读秒超时，当前特工自动待命轮换下一手！`,
    ].slice(-40),
  };
}

/**
 * Restores an Undo (`↩️ 悔棋`) snapshot cleanly while clearing any active move/action
 * selection & preview state (BUG-W10-01) so stale green move rings disappear immediately.
 */
export function restoreUndoSnapshot(
  restored: GameState,
  currentStateVersion?: number
): GameState {
  return {
    ...restored,
    stateVersion: (currentStateVersion ?? restored.stateVersion) + 1,
    actionMode: 'idle',
    selectedUniqueActionId: null,
    shootingModal: null,
    meleeModal: null,
    pendingShootingQueue: [],
    aiBanner: null,
    lastMoveTrace: null,
    battleLog: [
      ...restored.battleLog,
      '↩️ 发动【悔棋】撤回上一手落子，重新推演战术！',
    ].slice(-40),
  };
}
