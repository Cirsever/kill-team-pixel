import { describe, expect, it } from 'vitest';
import {
  CHESS_CLOCK_PRESETS,
  advanceChessClockOneSecond,
  applyClockEventToGameState,
  createTurnClockState,
  isClockActiveForConfig,
  restoreUndoSnapshot,
  type ChessClockTickState,
} from '../engine/chessClock';
import {
  commitStrategyPhaseToFirefight,
  confirmDeploymentPhase,
  confirmInitiativeChoice,
  createInitialGameState,
} from '../engine/gameLogic';
import {
  createDefaultCommanderAccount,
  settleActivityRewards,
} from '../data/commanderProgression';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import type { ActiveActionMode, GameState } from '../types/game';

function createFirefightBattleState(overrides?: {
  mode?: 'pve' | 'pvp';
  clockPreset?: 'standard' | 'extended' | 'unlimited';
}): GameState {
  const mode = overrides?.mode ?? 'pvp';
  const preset = CHESS_CLOCK_PRESETS[overrides?.clockPreset ?? 'standard'];
  const playerRoster =
    ALL_ROSTERS.find((r) => r.id === 'aod_intercession') ?? ALL_ROSTERS[0];
  const enemyRoster =
    ALL_ROSTERS.find((r) => r.id === 'ork_kommandos') ?? ALL_ROSTERS[1];
  let st = createInitialGameState({
    mode,
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster,
    enemyRoster,
    killzone: KILLZONES[0],
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[1] ?? TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
    clockConfig: preset,
  });
  st = confirmDeploymentPhase(st);
  if (st.phase === 'deployment') {
    st = confirmDeploymentPhase(st);
  }
  if (!st.strategyInfo.decided) {
    st = confirmInitiativeChoice(st, 'player');
  }
  st = commitStrategyPhaseToFirefight(st);
  return st;
}

describe('3-Stage Competitive Chess/Go Clock (Step -> Reserve -> 10s Byo-Yomi)', () => {
  it('1. counts down step time (60s -> 0s) without touching reserve bank', () => {
    const cfg = CHESS_CLOCK_PRESETS.standard;
    expect(isClockActiveForConfig(cfg)).toBe(true);

    let clock: ChessClockTickState = createTurnClockState(cfg, cfg.reserveSeconds);
    expect(clock).toEqual({ stepLeft: 60, reserveLeft: 180, phase: 'step' });

    // First 59 ticks stay in Stage 1 (step) with reserve untouched
    for (let i = 1; i <= 59; i += 1) {
      const res = advanceChessClockOneSecond(clock, cfg);
      expect(res.event).toBe('none');
      expect(res.next.phase).toBe('step');
      expect(res.next.stepLeft).toBe(60 - i);
      expect(res.next.reserveLeft).toBe(180);
      clock = res.next;
    }

    // 60th tick hits 0s and spills smoothly into Stage 2 (reserve) without deducting reserve yet
    const spillover = advanceChessClockOneSecond(clock, cfg);
    expect(spillover.event).toBe('none');
    expect(spillover.next).toEqual({
      stepLeft: 0,
      reserveLeft: 180,
      phase: 'reserve',
    });
  });

  it('2. spills smoothly into reserve bank (step=0 -> reserve ticks down) without entering Byo-yomi prematurely', () => {
    const cfg = CHESS_CLOCK_PRESETS.standard;
    let clock: ChessClockTickState = { stepLeft: 0, reserveLeft: 180, phase: 'reserve' };
    let battle = createFirefightBattleState({ mode: 'pvp', clockPreset: 'standard' });
    const isEnemyActive = battle.activeTurnSide === 'enemy';

    // Burn 179 seconds of reserve (180 -> 1): stays strictly in Stage 2 ('reserve')
    for (let i = 1; i <= 179; i += 1) {
      const res = advanceChessClockOneSecond(clock, cfg);
      expect(res.event).toBe('burn_reserve');
      expect(res.next.phase).toBe('reserve');
      expect(res.next.stepLeft).toBe(0);
      expect(res.next.reserveLeft).toBe(180 - i);
      clock = res.next;

      battle = applyClockEventToGameState(battle, 'burn_reserve', cfg.reserveSeconds, cfg.blitzSeconds);
      const updatedReserve = isEnemyActive
        ? battle.enemyReserveSeconds
        : battle.playerReserveSeconds;
      expect(updatedReserve).toBe(180 - i);
    }

    // At 1s reserve left, still NOT in Byo-yomi yet
    expect(clock.phase).toBe('reserve');
    expect(clock.reserveLeft).toBe(1);
    expect(battle.battleLog.some((l) => l.includes('快棋读秒'))).toBe(false);
  });

  it('3. exhausts reserve into mandatory 10s Blitz (快棋读秒), resets to 10s on handover while reserve stays 0, and triggers timeout at 0', () => {
    const cfg = CHESS_CLOCK_PRESETS.standard;
    let battle = createFirefightBattleState({ mode: 'pvp', clockPreset: 'standard' });
    const activeSide = battle.activeTurnSide;
    const initialOpId = battle.selectedOperativeId;
    expect(initialOpId).toBeTruthy();

    // Put active side at last 1 second of reserve
    battle =
      activeSide === 'enemy'
        ? { ...battle, enemyReserveSeconds: 1 }
        : { ...battle, playerReserveSeconds: 1 };

    let clock: ChessClockTickState = { stepLeft: 0, reserveLeft: 1, phase: 'reserve' };

    // Final reserve second -> transitions into mandatory 10s Blitz!
    const enterBlitz = advanceChessClockOneSecond(clock, cfg);
    expect(enterBlitz.event).toBe('enter_blitz');
    expect(enterBlitz.next).toEqual({
      stepLeft: 10,
      reserveLeft: 0,
      phase: 'blitz',
    });
    clock = enterBlitz.next;

    battle = applyClockEventToGameState(battle, 'enter_blitz', cfg.reserveSeconds, cfg.blitzSeconds);
    expect(
      activeSide === 'enemy' ? battle.enemyReserveSeconds : battle.playerReserveSeconds
    ).toBe(0);
    expect(battle.battleLog[battle.battleLog.length - 1]).toContain('10 秒快棋读秒');

    // Simulate 4 ticks down during Blitz (10 -> 6), then a turn handover with reserve still 0
    for (let i = 1; i <= 4; i += 1) {
      const tick = advanceChessClockOneSecond(clock, cfg);
      expect(tick.event).toBe('none');
      expect(tick.next.phase).toBe('blitz');
      expect(tick.next.stepLeft).toBe(10 - i);
      expect(tick.next.reserveLeft).toBe(0);
      clock = tick.next;
    }

    // On action/turn handover while reserve === 0, clock MUST reset to 10s Blitz (never 60s!)
    clock = createTurnClockState(cfg, 0);
    expect(clock).toEqual({ stepLeft: 10, reserveLeft: 0, phase: 'blitz' });

    // Count down all 10s of Blitz: ticks 1..9 count 9..1, tick 10 fires blitz_timeout!
    for (let i = 1; i <= 9; i += 1) {
      const tick = advanceChessClockOneSecond(clock, cfg);
      expect(tick.event).toBe('none');
      expect(tick.next.stepLeft).toBe(10 - i);
      expect(tick.next.reserveLeft).toBe(0);
      expect(tick.next.phase).toBe('blitz');
      clock = tick.next;
    }

    const timeout = advanceChessClockOneSecond(clock, cfg);
    expect(timeout.event).toBe('blitz_timeout');
    expect(timeout.next).toEqual({ stepLeft: 10, reserveLeft: 0, phase: 'blitz' });

    // Applying blitz_timeout to GameState auto-passes the timed-out operative and hands over turn
    const afterTimeout = applyClockEventToGameState(
      battle,
      'blitz_timeout',
      cfg.reserveSeconds,
      cfg.blitzSeconds
    );
    const timedOutOp = afterTimeout.operatives.find((o) => o.uid === initialOpId);
    expect(timedOutOp?.activatedThisTurn).toBe(true);
    expect(afterTimeout.selectedOperativeId).not.toBe(initialOpId);
    expect(afterTimeout.battleLog[afterTimeout.battleLog.length - 1]).toContain(
      '10秒快棋读秒超时'
    );
  });

  it('4. ♾️ 休闲无限时 (unlimited preset) never ticks down, emits events, or times out', () => {
    const unlimited = CHESS_CLOCK_PRESETS.unlimited;
    expect(isClockActiveForConfig(unlimited)).toBe(false);

    let clock: ChessClockTickState = createTurnClockState(unlimited, 0);
    expect(clock).toEqual({ stepLeft: 0, reserveLeft: 0, phase: 'unlimited' });

    for (let i = 0; i < 500; i += 1) {
      const res = advanceChessClockOneSecond(clock, unlimited);
      expect(res.event).toBe('none');
      expect(res.next.phase).toBe('unlimited');
      expect(res.next.stepLeft).toBe(0);
      expect(res.next.reserveLeft).toBe(0);
      clock = res.next;
    }

    // Even if applyClockEventToGameState is called on an unlimited match, it is a strict no-op
    const battle = createFirefightBattleState({ mode: 'pvp', clockPreset: 'unlimited' });
    expect(applyClockEventToGameState(battle, 'burn_reserve')).toBe(battle);
    expect(applyClockEventToGameState(battle, 'enter_blitz')).toBe(battle);
    expect(applyClockEventToGameState(battle, 'blitz_timeout')).toBe(battle);
  });
});

describe('Casual 2P Hotseat & Unranked ELO Isolation', () => {
  it('5. keeps Ranked ELO strictly unchanged across Draw / Win / Loss in Casual 2P Hotseat and unranked matches', () => {
    const defaultAcc = createDefaultCommanderAccount({
      nickname: 'HotseatTester',
      nowMs: 1_700_000_000_000,
    });
    const baseAccount = {
      ...defaultAcc,
      stats: {
        ...defaultAcc.stats,
        elo: 1320,
        peakElo: 1350,
      },
    };

    const outcomes: Array<'draw' | 'win' | 'loss'> = ['draw', 'win', 'loss'];
    let profile = baseAccount;

    // Same-Screen 2P Hotseat (mode: 'pvp', isRankedMatch: false) across Draw / Win / Loss
    for (const outcome of outcomes) {
      const res = settleActivityRewards(profile, {
        kind: 'match',
        outcome,
        mode: 'pvp',
        isRankedMatch: false,
        playerVp: 6,
        enemyKills: 2,
        turningPoint: 4,
        nowMs: 1_700_000_100_000,
      });
      expect(res.eloDelta).toBe(0);
      expect(res.profile.stats.elo).toBe(1320);
      expect(res.profile.stats.peakElo).toBe(1350);
      profile = res.profile;
    }

    // Even if a Hotseat ('pvp') caller mistakenly omits or sets isRankedMatch: true, ELO stays frozen
    for (const outcome of outcomes) {
      const res = settleActivityRewards(profile, {
        kind: 'match',
        outcome,
        mode: 'pvp',
        isRankedMatch: true,
        playerVp: 5,
        enemyKills: 2,
        turningPoint: 4,
        nowMs: 1_700_000_200_000,
      });
      expect(res.eloDelta).toBe(0);
      expect(res.profile.stats.elo).toBe(1320);
      profile = res.profile;
    }

    // Casual Unranked PvE (mode: 'pve', isRankedMatch: false) across Draw / Win / Loss
    for (const outcome of outcomes) {
      const res = settleActivityRewards(profile, {
        kind: 'match',
        outcome,
        mode: 'pve',
        aiDifficulty: 'veteran',
        isRankedMatch: false,
        playerVp: 7,
        enemyKills: 3,
        turningPoint: 4,
        nowMs: 1_700_000_300_000,
      });
      expect(res.eloDelta).toBe(0);
      expect(res.profile.stats.elo).toBe(1320);
      profile = res.profile;
    }

    // Control check: Ranked PvE (mode: 'pve', isRankedMatch: true) DOES adjust ELO
    const rankedWin = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      playerVp: 8,
      enemyKills: 4,
      turningPoint: 4,
      nowMs: 1_700_000_400_000,
    });
    expect(rankedWin.eloDelta).toBeGreaterThan(0);
    expect(rankedWin.profile.stats.elo).toBeGreaterThan(1320);
  });
});

describe('BUG-W10-01 Undo (↩️ 悔棋) Stale Move-Ring & Action Mode Cleanup', () => {
  it('6. immediately clears actionMode, move traces, unique action selection, and modals on Undo while restoring operative position, AP, and unlocked Conceal order', () => {
    const base = createFirefightBattleState({ mode: 'pve', clockPreset: 'standard' });
    const actor = base.operatives.find((o) => o.uid === base.selectedOperativeId)!;
    expect(actor).toBeDefined();

    const activeModes: ActiveActionMode[] = ['move', 'dash', 'charge', 'shoot', 'throw_smoke', 'unique_action'];
    for (const dirtyMode of activeModes) {
      // Snapshot captured while player had active move/action ring open before committing
      const dirtySnapshot: GameState = {
        ...base,
        actionMode: dirtyMode,
        selectedUniqueActionId: dirtyMode === 'unique_action' ? 'some_unique_id' : null,
        aiBanner: 'stale banner',
        lastMoveTrace: {
          side: actor.side,
          opUid: actor.uid,
          opName: actor.template.shortName,
          fromX: actor.x,
          fromY: actor.y,
          toX: actor.x + 3,
          toY: actor.y - 2,
          fromFloor: 1,
          toFloor: 1,
          actionLabel: '机动移动',
          movedAt: 1_700_000_000_000,
        },
        operatives: base.operatives.map((o) =>
          o.uid === actor.uid
            ? {
                ...o,
                order: 'conceal',
                orderDeclaredThisActivation: false,
                ap: o.template.apl,
              }
            : o
        ),
      };

      const restored = restoreUndoSnapshot(dirtySnapshot, base.stateVersion + 5);

      // Stale move-ring / action selection & preview state cleared immediately
      expect(restored.actionMode).toBe('idle');
      expect(restored.selectedUniqueActionId).toBeNull();
      expect(restored.shootingModal).toBeNull();
      expect(restored.meleeModal).toBeNull();
      expect(restored.pendingShootingQueue).toEqual([]);
      expect(restored.aiBanner).toBeNull();
      expect(restored.lastMoveTrace).toBeNull();
      expect(restored.stateVersion).toBe(base.stateVersion + 6);

      // Operative coordinates, AP, and unlocked Conceal order cleanly restored
      const restoredOp = restored.operatives.find((o) => o.uid === actor.uid)!;
      expect(restoredOp.x).toBe(actor.x);
      expect(restoredOp.y).toBe(actor.y);
      expect(restoredOp.ap).toBe(actor.template.apl);
      expect(restoredOp.order).toBe('conceal');
      expect(restoredOp.orderDeclaredThisActivation).toBe(false);
      expect(restored.battleLog[restored.battleLog.length - 1]).toContain('悔棋');
    }
  });
});
