import { describe, expect, it } from 'vitest';
import smartCombatDiceRaw from '../game/smartCombatDice.ts?raw';
import onBoardDuelDockRaw from '../game/scenes/OnBoardDuelDock.tsx?raw';
import pixelDiceRollerRaw from '../components/PixelDiceRoller.tsx?raw';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { createInitialGameState } from '../engine/gameLogic';
import { createMeleePreview, createShootingPreview } from '../engine/combat';
import {
  evaluateMeleeDecisionStep,
  evaluateShootingDecisionStep,
  isSideHumanControlled,
} from '../game/smartCombatDice';
import type {
  GameMode,
  GameState,
  MeleeDuelState,
  RosterVariantId,
  ShootingResolutionState,
  TargetingPreview,
  TeamSide,
} from '../types/game';

function buildState(opts?: {
  mode?: GameMode;
  onlineRole?: TeamSide;
  playerRosterId?: RosterVariantId;
  enemyRosterId?: RosterVariantId;
  playerCp?: number;
  enemyCp?: number;
}): GameState {
  const playerRoster = ALL_ROSTERS.find(
    (r) => r.id === (opts?.playerRosterId ?? 'aod_intercession')
  )!;
  const enemyRoster = ALL_ROSTERS.find(
    (r) => r.id === (opts?.enemyRosterId ?? 'ork_kommandos')
  )!;
  const volkus = KILLZONES.find((k) => k.id === 'volkus')!;
  const base = createInitialGameState({
    mode: opts?.mode ?? 'pve',
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster,
    enemyRoster,
    killzone: volkus,
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
  });

  return {
    ...base,
    onlineRole: opts?.onlineRole,
    phase: 'firefight',
    player: {
      ...base.player,
      cp: opts?.playerCp ?? 2,
      freeRerollAvailable: false,
      activePloys: [],
    },
    enemy: {
      ...base.enemy,
      cp: opts?.enemyCp ?? 2,
      freeRerollAvailable: false,
      activePloys: [],
    },
  };
}

function makeDefaultTargeting(): TargetingPreview {
  return {
    valid: true,
    distanceInches: 6,
    inCover: false,
    coverType: 'none',
    obscured: false,
    vantageBonus: false,
    vantageBreaksConceal: false,
    coachTip: '',
  };
}

function makeShootingSeq(
  state: GameState,
  attackerSide: TeamSide = 'player',
  overrides: Partial<ShootingResolutionState> = {}
): ShootingResolutionState {
  const attacker = state.operatives.find(
    (o) =>
      o.side === attackerSide &&
      o.template.weapons.some((w) => w.type === 'ranged')
  )!;
  const defender = state.operatives.find((o) => o.side !== attackerSide)!;
  const weapon = attacker.template.weapons.find((w) => w.type === 'ranged')!;
  const atkTeam = attacker.side === 'player' ? state.player : state.enemy;
  const defTeam = defender.side === 'player' ? state.player : state.enemy;

  const baseSeq = createShootingPreview(
    attacker,
    defender,
    weapon,
    makeDefaultTargeting(),
    1,
    atkTeam,
    defTeam,
    state.operatives,
    state.zoneTokens
  );

  return {
    ...baseSeq,
    ...overrides,
  };
}

function makeMeleeDuel(
  state: GameState,
  attackerSide: TeamSide = 'player',
  overrides: Partial<MeleeDuelState> = {}
): MeleeDuelState {
  const attacker = state.operatives.find((o) => o.side === attackerSide)!;
  const defender = state.operatives.find((o) => o.side !== attackerSide)!;
  const weapon =
    attacker.template.weapons.find((w) => w.type === 'melee') ??
    attacker.template.weapons[0];
  const atkTeam = attacker.side === 'player' ? state.player : state.enemy;
  const defTeam = defender.side === 'player' ? state.player : state.enemy;

  const baseDuel = createMeleePreview(
    attacker,
    defender,
    weapon,
    atkTeam,
    defTeam,
    state.operatives,
    state.zoneTokens
  );

  return {
    ...baseDuel,
    ...overrides,
  };
}

describe('smartCombatDice pure TS architecture & control ownership', () => {
  it('stays 100% pure TypeScript with zero DOM, React, storage, platform, or cosmetics references', () => {
    expect(smartCombatDiceRaw).not.toMatch(
      /\b(?:window|document|navigator|localStorage|sessionStorage|cosmetics)\b/
    );
    expect(smartCombatDiceRaw).not.toMatch(/from\s+['"]react['"]/);
    expect(smartCombatDiceRaw).not.toMatch(/from\s+['"][^'"]*platform/);
  });

  it('correctly resolves human control across pve, pvp, and online_pvp modes', () => {
    const pve = buildState({ mode: 'pve' });
    expect(isSideHumanControlled(pve, 'player')).toBe(true);
    expect(isSideHumanControlled(pve, 'enemy')).toBe(false);

    const pvp = buildState({ mode: 'pvp' });
    expect(isSideHumanControlled(pvp, 'player')).toBe(true);
    expect(isSideHumanControlled(pvp, 'enemy')).toBe(true);

    const onlineHost = buildState({ mode: 'online_pvp', onlineRole: 'player' });
    expect(isSideHumanControlled(onlineHost, 'player')).toBe(true);
    expect(isSideHumanControlled(onlineHost, 'enemy')).toBe(false);

    const onlineGuest = buildState({ mode: 'online_pvp', onlineRole: 'enemy' });
    expect(isSideHumanControlled(onlineGuest, 'player')).toBe(false);
    expect(isSideHumanControlled(onlineGuest, 'enemy')).toBe(true);
  });
});

describe('evaluateShootingDecisionStep', () => {
  it('auto-locks from confirm_target and auto-rolls from roll_attack for standard operatives', () => {
    const state = buildState({ mode: 'pve', playerCp: 2 });
    const previewSeq = makeShootingSeq(state, 'player', {
      stage: 'confirm_target',
    });
    expect(evaluateShootingDecisionStep(state, previewSeq)).toEqual({
      action: 'auto_confirm_lock',
      delayMs: 80,
    });

    const rollAtkSeq = makeShootingSeq(state, 'player', {
      stage: 'roll_attack',
    });
    expect(evaluateShootingDecisionStep(state, rollAtkSeq)).toEqual({
      action: 'auto_roll_attack',
      delayMs: 120,
    });
  });

  it('pauses at roll_attack only when a human Ork Nobz attacker can flip Conceal->Engage / gain Riled', () => {
    const base = buildState({
      mode: 'pve',
      playerRosterId: 'ork_nobz_mob',
      playerCp: 0,
    });
    const nobOp = base.operatives.find(
      (o) =>
        o.side === 'player' &&
        o.template.sprite.startsWith('nob_') &&
        !o.template.templateId.includes('grot')
    )!;
    const state: GameState = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.uid === nobOp.uid ? { ...o, order: 'conceal', riledTokens: 0 } : o
      ),
    };
    const enemyOp = state.operatives.find((o) => o.side === 'enemy')!;
    const weapon = nobOp.template.weapons.find((w) => w.type === 'ranged')!;
    const seq = createShootingPreview(
      state.operatives.find((o) => o.uid === nobOp.uid)!,
      enemyOp,
      weapon,
      makeDefaultTargeting(),
      1,
      state.player,
      state.enemy,
      state.operatives,
      state.zoneTokens
    );

    const step = evaluateShootingDecisionStep(state, {
      ...seq,
      stage: 'roll_attack',
    });
    expect(step.action).toBe('pause_for_attacker');
    expect(step.delayMs).toBe(0);
  });

  it('pauses after attack roll when human attacker has 1 CP and rolled a fail die', () => {
    const state = buildState({ mode: 'pve', playerCp: 1 });
    const seq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: false,
      attackDice: [
        { id: 'd1', value: 5, status: 'normal' },
        { id: 'd2', value: 2, status: 'fail' },
      ],
    });

    const step = evaluateShootingDecisionStep(state, seq);
    expect(step.action).toBe('pause_for_attacker');
    expect(step.delayMs).toBe(0);
    expect(step.pauseReason).toBe('可重投或发动计谋');
  });

  it('auto-advances to defense roll when all attack dice hit (0 fails) and no uncast attack outcome ploy applies', () => {
    const state = buildState({ mode: 'pve', playerCp: 3 });
    const seq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: false,
      attackDice: [
        { id: 'd1', value: 6, status: 'crit' },
        { id: 'd2', value: 4, status: 'normal' },
      ],
    });

    const step = evaluateShootingDecisionStep(state, seq);
    expect(step).toEqual({
      action: 'auto_roll_defense',
      delayMs: 360,
    });
  });

  it('auto-advances to defense roll when human attacker rolled a fail die but has 0 CP and no free reroll', () => {
    const state = buildState({ mode: 'pve', playerCp: 0 });
    const seq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: false,
      attackDice: [
        { id: 'd1', value: 1, status: 'fail' },
        { id: 'd2', value: 4, status: 'normal' },
      ],
    });

    expect(evaluateShootingDecisionStep(state, seq)).toEqual({
      action: 'auto_roll_defense',
      delayMs: 360,
    });
  });

  it('NEVER auto-skips at roll_defense after human attack Command Reroll, Lucky Grot, or holdForManualConfirm', () => {
    const state = buildState({ mode: 'pve', playerCp: 0 });
    const rerolledSeq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: true,
      attackDice: [
        { id: 'd1', value: 6, status: 'crit', rerolled: true },
        { id: 'd2', value: 5, status: 'normal' },
      ],
    });

    expect(evaluateShootingDecisionStep(state, rerolledSeq)).toEqual({
      action: 'pause_for_attacker',
      delayMs: 0,
      pauseReason: '重投结果待确认',
    });

    const luckyGrotSeq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: false,
      luckyGrotUsedAtk: true,
      attackDice: [
        { id: 'd1', value: 6, status: 'crit' },
        { id: 'd2', value: 5, status: 'normal' },
      ],
    });
    expect(evaluateShootingDecisionStep(state, luckyGrotSeq)).toEqual({
      action: 'pause_for_attacker',
      delayMs: 0,
      pauseReason: '重投结果待确认',
    });

    const manualHoldSeq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: false,
      attackDice: [
        { id: 'd1', value: 5, status: 'normal' },
        { id: 'd2', value: 4, status: 'normal' },
      ],
    });
    expect(
      evaluateShootingDecisionStep(state, manualHoldSeq, {
        holdForManualConfirm: true,
      })
    ).toEqual({
      action: 'pause_for_attacker',
      delayMs: 0,
      pauseReason: '重投结果待确认',
    });

    // AI attacker with rerolled die in PvE still auto-advances when human defender has 0 CP / no reaction
    const aiRerolledSeq = makeShootingSeq(state, 'enemy', {
      stage: 'roll_defense',
      attackerRerolled: true,
      attackDice: [
        { id: 'd1', value: 5, status: 'normal', rerolled: true },
        { id: 'd2', value: 2, status: 'fail' },
      ],
    });
    expect(evaluateShootingDecisionStep(state, aiRerolledSeq)).toEqual({
      action: 'auto_roll_defense',
      delayMs: 360,
    });
  });

  it('pauses for Tau human attacker when Focused Fire can boost crit damage on a marked enemy', () => {
    const base = buildState({
      mode: 'pve',
      playerRosterId: 'tau_pathfinders',
      playerCp: 1,
    });
    const enemyOp = base.operatives.find((o) => o.side === 'enemy')!;
    const state: GameState = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.uid === enemyOp.uid ? { ...o, markerlights: 2 } : o
      ),
    };
    const seq = makeShootingSeq(state, 'player', {
      stage: 'roll_defense',
      attackerRerolled: false,
      attackDice: [
        { id: 'd1', value: 6, status: 'crit' },
        { id: 'd2', value: 4, status: 'normal' },
      ],
    });

    const step = evaluateShootingDecisionStep(state, seq);
    expect(step.action).toBe('pause_for_attacker');
    expect(step.delayMs).toBe(0);
  });

  it('auto-applies damage at settled when defender is AI in PvE', () => {
    const state = buildState({ mode: 'pve', playerCp: 2, enemyCp: 3 });
    const seq = makeShootingSeq(state, 'player', {
      stage: 'settled',
      defenderRerolled: false,
      totalDamage: 6,
      drSavedDamage: 0,
      finalNormalHits: 2,
      finalCritHits: 0,
      defenseDice: [
        { id: 'df1', value: 1, status: 'fail' },
        { id: 'df2', value: 2, status: 'fail' },
      ],
    });

    expect(evaluateShootingDecisionStep(state, seq)).toEqual({
      action: 'auto_apply_damage',
      delayMs: 520,
    });
  });

  it('auto-applies damage at settled when human defender has 0 CP and no Riled/mitigation reaction', () => {
    const state = buildState({ mode: 'pve', playerCp: 0, enemyCp: 2 });
    const seq = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: false,
      totalDamage: 4,
      drSavedDamage: 0,
      finalNormalHits: 1,
      finalCritHits: 0,
      defenseDice: [
        { id: 'df1', value: 1, status: 'fail' },
        { id: 'df2', value: 5, status: 'normal' },
      ],
    });

    expect(evaluateShootingDecisionStep(state, seq)).toEqual({
      action: 'auto_apply_damage',
      delayMs: 520,
    });
  });

  it('pauses at settled when human defender has 1 CP, took damage, and rolled a failed save', () => {
    const state = buildState({ mode: 'pve', playerCp: 1, enemyCp: 2 });
    const seq = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: false,
      totalDamage: 4,
      drSavedDamage: 0,
      finalNormalHits: 1,
      finalCritHits: 0,
      defenseDice: [
        { id: 'df1', value: 1, status: 'fail' },
        { id: 'df2', value: 5, status: 'normal' },
      ],
    });

    const step = evaluateShootingDecisionStep(state, seq);
    expect(step.action).toBe('pause_for_defender');
    expect(step.delayMs).toBe(0);
    expect(step.pauseReason).toBe('可重投防骰或减伤');
  });

  it('auto-applies damage at settled when human defender took 0 net damage even with CP left', () => {
    const state = buildState({ mode: 'pve', playerCp: 2, enemyCp: 2 });
    const seq = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: false,
      totalDamage: 0,
      drSavedDamage: 0,
      finalNormalHits: 0,
      finalCritHits: 0,
      defenseDice: [
        { id: 'df1', value: 1, status: 'fail' },
        { id: 'df2', value: 5, status: 'normal' },
      ],
    });

    expect(evaluateShootingDecisionStep(state, seq)).toEqual({
      action: 'auto_apply_damage',
      delayMs: 520,
    });
  });

  it('pauses at settled when human Ork Nobz defender can spend Riled to ignore 1D6 normal damage', () => {
    const base = buildState({
      mode: 'pve',
      playerRosterId: 'ork_nobz_mob',
      playerCp: 0,
    });
    const nobDef = base.operatives.find(
      (o) =>
        o.side === 'player' &&
        o.template.sprite.startsWith('nob_') &&
        !o.template.templateId.includes('grot')
    )!;
    const state: GameState = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.uid === nobDef.uid ? { ...o, order: 'engage', riledTokens: 1 } : o
      ),
    };
    const enemyAtk = state.operatives.find(
      (o) =>
        o.side === 'enemy' && o.template.weapons.some((w) => w.type === 'ranged')
    )!;
    const weapon = enemyAtk.template.weapons.find((w) => w.type === 'ranged')!;
    const baseSeq = createShootingPreview(
      enemyAtk,
      state.operatives.find((o) => o.uid === nobDef.uid)!,
      weapon,
      makeDefaultTargeting(),
      1,
      state.enemy,
      state.player,
      state.operatives,
      state.zoneTokens
    );

    const step = evaluateShootingDecisionStep(state, {
      ...baseSeq,
      stage: 'settled',
      totalDamage: 4,
      drSavedDamage: 0,
      finalNormalHits: 1,
      finalCritHits: 0,
      riledAvailableAtStart: true,
      riledSpentInAction: false,
      riledGainedInAction: false,
      riledEligibleNormalDamage: 4,
      defenseDice: [{ id: 'df1', value: 5, status: 'normal' }],
    });

    expect(step.action).toBe('pause_for_defender');
    expect(step.delayMs).toBe(0);
  });

  it('NEVER auto-skips at settled after human defense reroll, Lucky Grot, Riled 1D6, or holdForManualConfirm (even at 0 damage / 0 CP)', () => {
    const state = buildState({ mode: 'pve', playerCp: 0, enemyCp: 2 });

    const defRerolledZeroDmg = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: true,
      totalDamage: 0,
      drSavedDamage: 0,
      finalNormalHits: 0,
      finalCritHits: 0,
      defenseDice: [
        { id: 'df1', value: 6, status: 'crit', rerolled: true },
        { id: 'df2', value: 5, status: 'normal' },
      ],
    });
    expect(evaluateShootingDecisionStep(state, defRerolledZeroDmg)).toEqual({
      action: 'pause_for_defender',
      delayMs: 0,
      pauseReason: '重投/减伤结果待确认',
    });

    const defLuckyGrot = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: false,
      luckyGrotUsedDef: true,
      totalDamage: 3,
      drSavedDamage: 0,
      defenseDice: [{ id: 'df1', value: 5, status: 'normal' }],
    });
    expect(evaluateShootingDecisionStep(state, defLuckyGrot)).toEqual({
      action: 'pause_for_defender',
      delayMs: 0,
      pauseReason: '重投/减伤结果待确认',
    });

    const defRiledSpent = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: false,
      riledSpentInAction: true,
      riledIgnoreRoll: 4,
      riledIgnoredDamage: 4,
      totalDamage: 4,
      drSavedDamage: 0,
      defenseDice: [{ id: 'df1', value: 2, status: 'fail' }],
    });
    expect(evaluateShootingDecisionStep(state, defRiledSpent)).toEqual({
      action: 'pause_for_defender',
      delayMs: 0,
      pauseReason: '重投/减伤结果待确认',
    });

    const defManualHold = makeShootingSeq(state, 'enemy', {
      stage: 'settled',
      defenderRerolled: false,
      totalDamage: 0,
      drSavedDamage: 0,
      defenseDice: [{ id: 'df1', value: 5, status: 'normal' }],
    });
    expect(
      evaluateShootingDecisionStep(state, defManualHold, {
        holdForManualConfirm: true,
      })
    ).toEqual({
      action: 'pause_for_defender',
      delayMs: 0,
      pauseReason: '重投/减伤结果待确认',
    });

    // Human attacker firing on AI defender with holdForManualConfirm at settled also pauses
    const atkManualHold = makeShootingSeq(state, 'player', {
      stage: 'settled',
      defenderRerolled: false,
      totalDamage: 4,
      drSavedDamage: 0,
      defenseDice: [{ id: 'df1', value: 1, status: 'fail' }],
    });
    expect(
      evaluateShootingDecisionStep(state, atkManualHold, {
        holdForManualConfirm: true,
      })
    ).toEqual({
      action: 'pause_for_attacker',
      delayMs: 0,
      pauseReason: '重投结果待确认',
    });

    // AI defender with defenderRerolled in PvE still auto-applies damage cleanly
    const aiDefRerolled = makeShootingSeq(state, 'player', {
      stage: 'settled',
      defenderRerolled: true,
      totalDamage: 4,
      drSavedDamage: 0,
      defenseDice: [{ id: 'df1', value: 2, status: 'fail', rerolled: true }],
    });
    expect(evaluateShootingDecisionStep(state, aiDefRerolled)).toEqual({
      action: 'auto_apply_damage',
      delayMs: 520,
    });
  });
});

describe('evaluateMeleeDecisionStep', () => {
  it('auto-advances through lock & dual roll, pauses cleanly at duel resolution, and auto-closes when finished', () => {
    const state = buildState({ mode: 'pve', playerCp: 2 });

    const preview = makeMeleeDuel(state, 'player', {
      stage: 'confirm_target',
      finished: false,
    });
    expect(evaluateMeleeDecisionStep(state, preview)).toEqual({
      action: 'auto_confirm_lock',
      delayMs: 80,
    });

    const rollAtk = makeMeleeDuel(state, 'player', {
      stage: 'roll_attacker',
      finished: false,
    });
    expect(evaluateMeleeDecisionStep(state, rollAtk)).toEqual({
      action: 'auto_roll_attacker',
      delayMs: 120,
    });

    const rollDef = makeMeleeDuel(state, 'player', {
      stage: 'roll_defender',
      finished: false,
    });
    expect(evaluateMeleeDecisionStep(state, rollDef)).toEqual({
      action: 'auto_roll_defender',
      delayMs: 180,
    });

    const resolve = makeMeleeDuel(state, 'player', {
      stage: 'duel',
      finished: false,
    });
    expect(evaluateMeleeDecisionStep(state, resolve)).toEqual({
      action: 'pause_for_resolution',
      delayMs: 0,
    });

    const finished = makeMeleeDuel(state, 'player', {
      stage: 'duel',
      finished: true,
    });
    expect(evaluateMeleeDecisionStep(state, finished)).toEqual({
      action: 'auto_close_finished',
      delayMs: 620,
    });
  });

  it('NEVER auto-skips melee roll_defender after human Lucky Grot or holdForManualConfirm, while AI still auto-advances', () => {
    const state = buildState({ mode: 'pve', playerCp: 0 });

    const humanLuckyGrot = makeMeleeDuel(state, 'player', {
      stage: 'roll_defender',
      finished: false,
      luckyGrotUsedAtk: true,
    });
    expect(evaluateMeleeDecisionStep(state, humanLuckyGrot)).toEqual({
      action: 'pause_for_resolution',
      delayMs: 0,
      pauseReason: '改骰结果待确认',
    });

    const humanManualHold = makeMeleeDuel(state, 'player', {
      stage: 'roll_defender',
      finished: false,
    });
    expect(
      evaluateMeleeDecisionStep(state, humanManualHold, {
        holdForManualConfirm: true,
      })
    ).toEqual({
      action: 'pause_for_resolution',
      delayMs: 0,
      pauseReason: '改骰结果待确认',
    });

    const aiLuckyGrot = makeMeleeDuel(state, 'enemy', {
      stage: 'roll_defender',
      finished: false,
      luckyGrotUsedAtk: true,
    });
    expect(evaluateMeleeDecisionStep(state, aiLuckyGrot)).toEqual({
      action: 'auto_roll_defender',
      delayMs: 180,
    });
  });
});

describe('OnBoardDuelDock smart-dice, reroll confirmation & embedded split-screen wiring', () => {
  it('exposes embedded inline pane z-index fix, reroll confirmation banner, globalThis timers, and rule-card pause safeguard', () => {
    expect(onBoardDuelDockRaw).toContain('embedded?: boolean');
    expect(onBoardDuelDockRaw).toContain('.onboard-duel-dock.is-embedded');
    expect(onBoardDuelDockRaw).toMatch(
      /\.onboard-duel-dock\.is-embedded[\s\S]{0,260}z-index:\s*2;/
    );
    expect(onBoardDuelDockRaw).toContain('evaluateShootingDecisionStep');
    expect(onBoardDuelDockRaw).toContain('evaluateMeleeDecisionStep');
    expect(onBoardDuelDockRaw).toContain('holdForManualConfirm');
    expect(onBoardDuelDockRaw).toContain('isDieRerolling');
    expect(onBoardDuelDockRaw).toContain('duel-reroll-result-banner');
    expect(onBoardDuelDockRaw).toContain('.px-d6-cube.is-rerolled-result');
    expect(onBoardDuelDockRaw).toContain('确认重投结果');
    expect(onBoardDuelDockRaw).toContain('重投翻滚中...');
    expect(onBoardDuelDockRaw).toContain('globalThis.setTimeout');
    expect(onBoardDuelDockRaw).toContain('globalThis.clearTimeout');
    expect(onBoardDuelDockRaw).not.toMatch(/\bwindow\.(?:setTimeout|clearTimeout)\b/);
    expect(onBoardDuelDockRaw).toContain('isReadingRuleCard');
    expect(onBoardDuelDockRaw).toContain('智能快决');
    expect(onBoardDuelDockRaw).toContain('手动分步');
  });

  it('wires PixelDiceRoller reroll tumble callbacks, is-rerolled-result visuals, and WX-11 globalThis timers', () => {
    expect(pixelDiceRollerRaw).toContain('onRerollAnimationStateChange');
    expect(pixelDiceRollerRaw).toContain('is-rerolled-result');
    expect(pixelDiceRollerRaw).toContain('globalThis.setTimeout');
    expect(pixelDiceRollerRaw).toContain('globalThis.clearTimeout');
    expect(pixelDiceRollerRaw).toContain('globalThis.setInterval');
    expect(pixelDiceRollerRaw).toContain('globalThis.clearInterval');
    expect(pixelDiceRollerRaw).not.toMatch(/\bwindow\.(?:setTimeout|clearTimeout|setInterval|clearInterval)\b/);
    expect(pixelDiceRollerRaw).toContain('重投💥');
    expect(pixelDiceRollerRaw).toContain('重投✓');
    expect(pixelDiceRollerRaw).toContain('重投✗');
  });
});
