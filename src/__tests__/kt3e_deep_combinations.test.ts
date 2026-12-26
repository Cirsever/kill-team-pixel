import { describe, expect, it } from 'vitest';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import {
  applyLuckyGrotToMelee,
  applyLuckyGrotToShooting,
  applyPostDefenseMitigation,
  computeDefenseParams,
  createMeleePreview,
  createShootingPreview,
  resolveMeleeStep,
  rollWeaponAttackPool,
} from '../engine/combat';
import {
  advanceTurnAfterActivation,
  applyDamageToOperative,
  canOperativeIgnoreHeavyMoveLimit,
  canPerformActionInCounteract,
  checkTriggersAfterMoveOrDoor,
  collectBlastOrTorrentSecondaryTargets,
  createInitialGameState,
  enterGuardOverwatch,
  executeSingleAiActivation,
  getEligibleCounteractOperatives,
  performObjectiveMissionAction,
  recordOperativeTurnAction,
  resolveBlastOrTorrentSecondariesImmediate,
  scoreEndOfTurningPointAndAdvance,
  toggleHatchwayDoor,
} from '../engine/gameLogic';
import {
  computeFreeMovePreview,
  evaluateShootingTarget,
} from '../engine/geometry';
import type {
  GameState,
  KillzoneId,
  OperativeInstance,
  RosterVariantId,
  WeaponProfile,
} from '../types/game';

function withFixedRandom<T>(values: number[], fn: () => T): T {
  const orig = Math.random;
  let idx = 0;
  Math.random = () => {
    const val = values[idx % values.length];
    idx += 1;
    return val;
  };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

function buildState(
  playerId: RosterVariantId = 'aod_intercession',
  enemyId: RosterVariantId = 'ork_kommandos',
  killzoneId: KillzoneId = 'volkus'
): GameState {
  const playerRoster = ALL_ROSTERS.find((r) => r.id === playerId)!;
  const enemyRoster = ALL_ROSTERS.find((r) => r.id === enemyId)!;
  const killzone = KILLZONES.find((k) => k.id === killzoneId)!;
  return createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster,
    enemyRoster,
    killzone,
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
  });
}

describe('KT3E & Armageddon Deep Multi-Rule Combinations (Wave 6)', () => {
  // ==================== FAMILY 1: HEAVY + MOBILITY PLOYS + COUNTERACT ====================

  it('1. enforces Heavy, Heavy (Dash only), and Heavy (Reposition only) movement-before-shoot matrix', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const baseShooter: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 10,
      y: 20,
      elevation: 1,
      order: 'engage',
    };
    const target: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 10,
      y: 12,
      elevation: 1,
      order: 'engage',
    };
    const baseRanged = baseShooter.template.weapons.find((w) => w.type === 'ranged')!;
    const strictHeavy: WeaponProfile = { ...baseRanged, id: 'w_heavy', rules: ['heavy'], range: undefined };
    const heavyDash: WeaponProfile = { ...baseRanged, id: 'w_hdash', rules: ['heavy_dash'], range: undefined };
    const heavyRepo: WeaponProfile = { ...baseRanged, id: 'w_hrepo', rules: ['heavy_reposition'], range: undefined };

    const afterMove = { ...baseShooter, hasMovedThisActivation: true };
    const afterDash = { ...baseShooter, hasDashedThisActivation: true };
    const afterCharge = { ...baseShooter, hasChargedThisTurn: true };

    // Strict Heavy: blocked after Move, Dash, or Charge
    expect(evaluateShootingTarget(afterMove, target, strictHeavy, openKz, [afterMove, target], []).valid).toBe(false);
    expect(evaluateShootingTarget(afterDash, target, strictHeavy, openKz, [afterDash, target], []).valid).toBe(false);
    expect(evaluateShootingTarget(afterCharge, target, strictHeavy, openKz, [afterCharge, target], []).valid).toBe(false);

    // Heavy (Dash only): allows Dash, blocks Move & Charge
    expect(evaluateShootingTarget(afterDash, target, heavyDash, openKz, [afterDash, target], []).valid).toBe(true);
    expect(evaluateShootingTarget(afterMove, target, heavyDash, openKz, [afterMove, target], []).valid).toBe(false);
    expect(evaluateShootingTarget(afterCharge, target, heavyDash, openKz, [afterCharge, target], []).valid).toBe(false);

    // Heavy (Reposition only): allows Move, blocks Dash & Charge
    expect(evaluateShootingTarget(afterMove, target, heavyRepo, openKz, [afterMove, target], []).valid).toBe(true);
    expect(evaluateShootingTarget(afterDash, target, heavyRepo, openKz, [afterDash, target], []).valid).toBe(false);
    expect(evaluateShootingTarget(afterCharge, target, heavyRepo, openKz, [afterCharge, target], []).valid).toBe(false);
  });

  it('2. blocks forbidden moves in computeFreeMovePreview after shooting Heavy / Heavy (Dash) / Heavy (Reposition)', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const baseOp: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 11,
      y: 22,
      elevation: 1,
      order: 'engage',
    };
    const enemyNear: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 11,
      y: 17,
      elevation: 1,
      order: 'engage',
    };

    // Shot strict Heavy -> blocks Move, Dash, and Charge
    const shotStrict: OperativeInstance = {
      ...baseOp,
      hasShotHeavyThisActivation: true,
      heavyShotRuleThisActivation: 'heavy',
    };
    expect(computeFreeMovePreview(shotStrict, 11, 19.5, 'move', openKz, [shotStrict, enemyNear], []).valid).toBe(false);
    expect(computeFreeMovePreview(shotStrict, 11, 20.0, 'dash', openKz, [shotStrict, enemyNear], []).valid).toBe(false);
    expect(computeFreeMovePreview(shotStrict, 11, 18.2, 'charge', openKz, [shotStrict, enemyNear], []).valid).toBe(false);

    // Shot Heavy (Dash only) -> blocks Move & Charge, ALLOWS Dash!
    const shotHeavyDash: OperativeInstance = {
      ...baseOp,
      hasShotHeavyThisActivation: true,
      heavyShotRuleThisActivation: 'heavy_dash',
    };
    expect(computeFreeMovePreview(shotHeavyDash, 11, 19.5, 'move', openKz, [shotHeavyDash, enemyNear], []).valid).toBe(false);
    expect(computeFreeMovePreview(shotHeavyDash, 11, 18.2, 'charge', openKz, [shotHeavyDash, enemyNear], []).valid).toBe(false);
    expect(computeFreeMovePreview(shotHeavyDash, 11, 20.0, 'dash', openKz, [shotHeavyDash, enemyNear], []).valid).toBe(true);

    // Shot Heavy (Reposition only) -> allows Move, blocks Dash & Charge!
    const shotHeavyRepo: OperativeInstance = {
      ...baseOp,
      hasShotHeavyThisActivation: true,
      heavyShotRuleThisActivation: 'heavy_reposition',
    };
    expect(computeFreeMovePreview(shotHeavyRepo, 11, 19.5, 'move', openKz, [shotHeavyRepo, enemyNear], []).valid).toBe(true);
    expect(computeFreeMovePreview(shotHeavyRepo, 11, 20.0, 'dash', openKz, [shotHeavyRepo, enemyNear], []).valid).toBe(false);
    expect(computeFreeMovePreview(shotHeavyRepo, 11, 18.2, 'charge', openKz, [shotHeavyRepo, enemyNear], []).valid).toBe(false);

    // ignoreHeavyMoveLimit override unlocks Move even after strict Heavy
    expect(
      computeFreeMovePreview(shotStrict, 11, 19.5, 'move', openKz, [shotStrict, enemyNear], [], 0, [], 1, false, true).valid
    ).toBe(true);
  });

  it("3. recognizes Tau Mont'ka ploy and LotD Burning Vanguard passive to bypass Heavy movement restrictions", () => {
    const tauState = buildState('tau_pathfinders', 'aod_intercession', 'volkus');
    const railOp = tauState.operatives.find((o) => o.side === 'player')!;
    expect(canOperativeIgnoreHeavyMoveLimit(railOp, tauState.player)).toBe(false);

    const montkaTeam = { ...tauState.player, activePloys: ['ploy_montka'] };
    expect(canOperativeIgnoreHeavyMoveLimit(railOp, montkaTeam)).toBe(true);
    const montkaAliasTeam = { ...tauState.player, activePloys: ['ploy_tau_montka'] };
    expect(canOperativeIgnoreHeavyMoveLimit(railOp, montkaAliasTeam)).toBe(true);

    const lotdState = buildState('lotd_spectral', 'aod_intercession', 'armageddon');
    const incinerator = lotdState.operatives.find(
      (o) => o.side === 'player' && o.template.sprite === 'lotd_incinerator'
    )!;
    const flamer = incinerator.template.weapons.find((w) => w.id === 'lotd_heavy_flamer')!;
    expect(flamer.rules).toContain('heavy_reposition');
    expect(flamer.rules).toContain('torrent_2');
    // Passive lotd_burning_vanguard is on template.passives, NOT activePloys!
    expect(lotdState.player.activePloys).toEqual([]);
    expect(canOperativeIgnoreHeavyMoveLimit(incinerator, lotdState.player)).toBe(true);
  });

  it('4. enforces Heavy movement restriction during Counteract if operative moved earlier in the same Turning Point', () => {
    const state = buildState('tau_pathfinders', 'aod_intercession', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const sniperBase = state.operatives.find((o) => o.side === 'player')!;
    const target: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 11,
      y: 12,
      elevation: 1,
      order: 'engage',
    };
    const heavyDashWep: WeaponProfile = {
      ...sniperBase.template.weapons.find((w) => w.type === 'ranged')!,
      rules: ['heavy_dash'],
      range: undefined,
    };

    // Operative repositioned earlier in TP1, then entered Counteract window (hasMovedThisActivation was reset to false!)
    const counteractingMovedOp: OperativeInstance = {
      ...sniperBase,
      x: 11,
      y: 20,
      elevation: 1,
      order: 'engage',
      activatedThisTurn: true,
      isCounteracting: true,
      hasMovedThisActivation: false,
      actionsPerformedThisTurn: ['move'],
    };

    // Without Mont'ka, Heavy (Dash only) is STILL blocked during Counteract because operative moved earlier this TP!
    const blocked = evaluateShootingTarget(
      counteractingMovedOp,
      target,
      heavyDashWep,
      openKz,
      [counteractingMovedOp, target],
      []
    );
    expect(blocked.valid).toBe(false);

    // With Mont'ka override, Heavy Counteract shot is allowed
    const allowedWithMontka = evaluateShootingTarget(
      counteractingMovedOp,
      target,
      heavyDashWep,
      openKz,
      [counteractingMovedOp, target],
      [],
      { ignoreHeavyMoveLimit: true }
    );
    expect(allowedWithMontka.valid).toBe(true);
  });

  // ==================== FAMILY 2: MELEE & DAMAGE PIPELINE ORDERING ====================

  it('5. Brutal rejects Normal parries without consuming the die, while allowing Crit parries', () => {
    const state = buildState('ork_nobz_mob', 'aod_intercession', 'armageddon');
    const brutalNob = state.operatives.find(
      (o) => o.side === 'player' && o.template.weapons.some((w) => w.rules.includes('brutal'))
    )!;
    const brutalWeapon = brutalNob.template.weapons.find((w) => w.rules.includes('brutal'))!;
    const defender = state.operatives.find((o) => o.side === 'enemy')!;

    const baseDuel = createMeleePreview(
      brutalNob,
      defender,
      brutalWeapon,
      state.player,
      state.enemy,
      [brutalNob, defender],
      []
    );
    const duel = {
      ...baseDuel,
      stage: 'duel' as const,
      activeTurn: 'defender' as const,
      attackerPool: [
        { id: 'a_crit', value: 6, status: 'crit' as const },
        { id: 'a_norm', value: 4, status: 'normal' as const },
      ],
      defenderPool: [
        { id: 'd_norm', value: 4, status: 'normal' as const },
        { id: 'd_crit', value: 6, status: 'crit' as const },
      ],
    };

    // Normal parry against Brutal must be rejected cleanly without destroying defender's die or swapping turn!
    const afterIllegalParry = resolveMeleeStep(
      duel,
      'd_norm',
      'parry',
      brutalNob,
      defender,
      state.player,
      state.enemy
    );
    expect(afterIllegalParry.defenderPool.map((d) => d.id)).toEqual(['d_norm', 'd_crit']);
    expect(afterIllegalParry.attackerPool.length).toBe(2);
    expect(afterIllegalParry.activeTurn).toBe('defender');

    // Crit parry against Brutal IS allowed and removes attacker's Crit die!
    const afterCritParry = resolveMeleeStep(
      afterIllegalParry,
      'd_crit',
      'parry',
      brutalNob,
      defender,
      state.player,
      state.enemy
    );
    expect(afterCritParry.defenderPool.map((d) => d.id)).toEqual(['d_norm']);
    expect(afterCritParry.attackerPool.map((d) => d.id)).toEqual(['a_norm']);
    expect(afterCritParry.activeTurn).toBe('attacker');
  });

  it('6. chains Severe -> Rending -> Punishing deterministically on non-obscured attacks and triggers Shock once on first Crit', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const atk = { ...state.operatives.find((o) => o.side === 'player')!, x: 10, y: 15, order: 'engage' as const };
    const def = { ...state.operatives.find((o) => o.side === 'enemy')!, x: 10, y: 14, order: 'engage' as const };
    const comboWeapon: WeaponProfile = {
      id: 'w_combo_melee',
      name: '组合测试链锯剑',
      nameEn: 'Combo Blade',
      type: 'melee',
      attacks: 4,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 5,
      rules: ['severe', 'rending', 'punishing', 'shock'],
    };

    // Roll [4, 4, 4, 2] -> 3 Normals, 1 Fail, 0 Crits.
    // Severe turns 1st Normal -> Crit; Rending turns 2nd Normal -> Crit; Punishing turns Fail -> Normal!
    const rolled = withFixedRandom([0.55, 0.55, 0.55, 0.2], () =>
      rollWeaponAttackPool(atk, def, comboWeapon, state.player, state.enemy, [atk, def], [])
    );
    expect(rolled.dice.filter((d) => d.status === 'crit').length).toBe(2);
    expect(rolled.dice.filter((d) => d.status === 'normal').length).toBe(2);
    expect(rolled.punishingRetainedCount).toBe(1);

    // Shock discards 1 opponent Normal die on 1st Crit strike only
    const duel = {
      ...createMeleePreview(atk, def, comboWeapon, state.player, state.enemy, [atk, def], []),
      stage: 'duel' as const,
      activeTurn: 'attacker' as const,
      attackerPool: [
        { id: 'c1', value: 6, status: 'crit' as const },
        { id: 'c2', value: 6, status: 'crit' as const },
      ],
      defenderPool: [
        { id: 'dn1', value: 4, status: 'normal' as const },
        { id: 'dn2', value: 4, status: 'normal' as const },
      ],
    };
    const s1 = resolveMeleeStep(duel, 'c1', 'strike', atk, def, state.player, state.enemy);
    expect(s1.shockUsedByAtk).toBe(true);
    expect(s1.defenderPool.length).toBe(1);
    const s2 = resolveMeleeStep({ ...s1, activeTurn: 'attacker' }, 'c2', 'strike', atk, def, state.player, state.enemy);
    expect(s2.defenderPool.length).toBe(1);
  });

  it('7. manages Ork Nobz Riled gain, +1D3 strike, 1D6 melee damage ignore, and clean consumption even on 0 net damage', () => {
    let state = buildState('ork_nobz_mob', 'aod_intercession', 'armageddon');
    const nob = state.operatives.find((o) => o.template.templateId === 'nob_killa_boss')!;
    const marine = state.operatives.find((o) => o.side === 'enemy')!;

    // Taking non-lethal damage grants Riled token
    const hurt = applyDamageToOperative(state, nob.uid, 2, marine.uid);
    state = hurt.nextState;
    expect(state.operatives.find((o) => o.uid === nob.uid)!.riledTokens).toBe(1);

    // Engage Nob uses Riled 1D6 in melee to negate 100% of a 3-dmg normal strike -> 0 net damage taken, spentRiled = true
    const engagedNob: OperativeInstance = {
      ...state.operatives.find((o) => o.uid === nob.uid)!,
      order: 'engage',
    };
    const meleePreview = createMeleePreview(
      marine,
      engagedNob,
      marine.template.weapons.find((w) => w.type === 'melee')!,
      state.enemy,
      state.player,
      [marine, engagedNob],
      []
    );
    const duel = {
      ...meleePreview,
      stage: 'duel' as const,
      activeTurn: 'attacker' as const,
      defenderRiledIgnoreEnabled: true,
      attackerPool: [{ id: 'm_n', value: 4, status: 'normal' as const }],
      defenderPool: [],
    };
    const afterBlocked = resolveMeleeStep(duel, 'm_n', 'strike', marine, engagedNob, state.enemy, state.player, 6);
    expect(afterBlocked.defenderSpentRiled).toBe(true);
    expect(afterBlocked.defenderHp).toBe(engagedNob.hp);

    // Passing spentRiledInAction with 0 damage MUST still consume riledTokens to 0!
    const afterConsume = applyDamageToOperative(state, nob.uid, 0, marine.uid, false, {
      spentRiledInAction: afterBlocked.defenderSpentRiled,
    }).nextState;
    expect(afterConsume.operatives.find((o) => o.uid === nob.uid)!.riledTokens).toBe(0);
  });

  it('8. enforces Lucky Grot participant/timing/obscured guards and Plague Marines Disgustingly Resilient 5+ FNP + retaliation death cleanup', () => {
    const nobzState = buildState('ork_nobz_mob', 'pm_bubonic', 'armageddon');
    const grotA = nobzState.operatives.find((o) => o.template.templateId === 'nob_gun_grot')!;
    const grotB = nobzState.operatives.find((o) => o.template.templateId === 'nob_bomb_grot')!;
    const pm = nobzState.operatives.find((o) => o.side === 'enemy')!;
    const grotGun = grotA.template.weapons.find((w) => w.type === 'ranged')!;

    const baseSeq = createShootingPreview(
      grotA,
      pm,
      grotGun,
      {
        valid: true,
        distanceInches: 6,
        inCover: false,
        coverType: 'none',
        obscured: true,
        vantageBonus: false,
        vantageBreaksConceal: false,
        coachTip: '',
      },
      1,
      nobzState.player,
      nobzState.enemy,
      [grotA, grotB, pm],
      []
    );
    const rolledSeq = {
      ...baseSeq,
      stage: 'roll_defense' as const,
      expectedHit: 4,
      expectedCrit: 6,
      attackDice: [
        { id: 'd1', value: 6, status: 'normal' as const },
        { id: 'd2', value: 1, status: 'fail' as const },
      ],
    };

    // Wrong Grot (not the attacker) cannot trigger Lucky Grot
    const wrongGrot = applyLuckyGrotToShooting(rolledSeq, 'attacker', grotB, nobzState.player, nobzState.enemy, pm);
    expect(wrongGrot.luckyGrotUsedAtk).toBeFalsy();

    // Already rerolled cannot trigger Lucky Grot (must be before reroll)
    const afterReroll = applyLuckyGrotToShooting(
      { ...rolledSeq, attackerRerolled: true },
      'attacker',
      grotA,
      nobzState.player,
      nobzState.enemy,
      pm
    );
    expect(afterReroll.luckyGrotUsedAtk).toBeFalsy();

    // Valid Grot on Obscured shot copies 6 but status is capped at 'normal' (cannot become 'crit' when Obscured!)
    const validLucky = applyLuckyGrotToShooting(rolledSeq, 'attacker', grotA, nobzState.player, nobzState.enemy, pm);
    expect(validLucky.luckyGrotUsedAtk).toBe(true);
    expect(validLucky.attackDice.some((d) => d.status === 'crit')).toBe(false);
    expect(validLucky.attackDice.filter((d) => d.status === 'normal').length).toBe(2);

    // Wrong Grot in melee also blocked
    const meleePreview = createMeleePreview(grotA, pm, grotA.template.weapons.find((w) => w.type === 'melee')!, nobzState.player, nobzState.enemy, [grotA, grotB, pm], []);
    const blockedMeleeLucky = applyLuckyGrotToMelee(
      { ...meleePreview, stage: 'duel', attackerRawRolls: [{ id: 'r1', value: 6, status: 'crit' }, { id: 'r2', value: 1, status: 'fail' }] },
      'attacker',
      grotB,
      4,
      6
    );
    expect(blockedMeleeLucky.luckyGrotUsedAtk).toBeFalsy();

    // Plague Marines Disgustingly Resilient 5+ FNP: rolls [5, 6, 4, 2] out of 4 dmg => saves 2, takes 2
    const drMit = withFixedRandom([0.75, 0.95, 0.55, 0.2], () =>
      applyPostDefenseMitigation(4, pm, nobzState.enemy)
    );
    expect(drMit.mitigated).toBe(2);
    expect(drMit.finalDmg).toBe(2);

    // Lethal retaliation melee death clamps hp === 0 and wipes ap/onGuard/isCounteracting/riledTokens
    const preparedState: GameState = {
      ...nobzState,
      operatives: nobzState.operatives.map((o) =>
        o.uid === pm.uid
          ? { ...o, hp: 3, ap: 2, onGuard: true, isCounteracting: true, stunUntilNextActivation: true }
          : o
      ),
    };
    const slain = applyDamageToOperative(preparedState, pm.uid, 99, grotA.uid, true).nextState;
    const deadPm = slain.operatives.find((o) => o.uid === pm.uid)!;
    expect(deadPm.hp).toBe(0);
    expect(deadPm.ap).toBe(0);
    expect(deadPm.onGuard).toBe(false);
    expect(deadPm.isCounteracting).toBe(false);
    expect(deadPm.stunUntilNextActivation).toBe(false);
  });

  // ==================== FAMILY 3: BLAST & TORRENT MULTI-TARGET ====================

  it('9. enforces friendly 1" engagement safety & floor separation for Blast 2" and Torrent 2" targets', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const pOps = state.operatives.filter((o) => o.side === 'player');
    const eOps = state.operatives.filter((o) => o.side === 'enemy');

    const shooter: OperativeInstance = { ...pOps[0], x: 10, y: 20, elevation: 1, order: 'engage' };
    const allyEngagingSec: OperativeInstance = { ...pOps[1], x: 12.2, y: 14, elevation: 1, order: 'engage' };
    const primary: OperativeInstance = { ...eOps[0], x: 10, y: 14, elevation: 1, order: 'engage' };
    const secEngagedWithAlly: OperativeInstance = { ...eOps[1], x: 11.4, y: 14, elevation: 1, order: 'engage' };
    const secOn2F: OperativeInstance = { ...eOps[2], x: 9.2, y: 14, elevation: 2, order: 'engage' };
    const secValid: OperativeInstance = { ...eOps[3], x: 10, y: 12.6, elevation: 1, order: 'engage' };

    const blastWeapon: WeaponProfile = {
      id: 'w_blast_test',
      name: '破片榴弹',
      nameEn: 'Frag Grenade',
      type: 'ranged',
      range: 10,
      attacks: 4,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 4,
      rules: ['blast_2'],
    };

    // Primary engaged with friendly operative cannot be targeted at all
    const allyEngagingPrimary: OperativeInstance = { ...pOps[1], x: 10.9, y: 14, elevation: 1 };
    expect(
      evaluateShootingTarget(shooter, primary, blastWeapon, openKz, [shooter, allyEngagingPrimary, primary], []).valid
    ).toBe(false);

    // Secondary targets: engaged secondary & 2F secondary are excluded, valid same-floor unengaged secondary IS included
    const testState: GameState = {
      ...state,
      killzone: openKz,
      operatives: [shooter, allyEngagingSec, primary, secEngagedWithAlly, secOn2F, secValid],
    };
    const secondaries = collectBlastOrTorrentSecondaryTargets(testState, shooter, primary, blastWeapon);
    expect(secondaries.map((s) => s.target.uid)).toEqual([secValid.uid]);
  });

  it('10. differentiates Blast 2" (blastOrigin cover/wall check, ignores Conceal) vs Torrent 2" (respects shooter Conceal+Cover)', () => {
    const state = buildState('lotd_spectral', 'ork_kommandos', 'volkus');
    const pOps = state.operatives.filter((o) => o.side === 'player');
    const eOps = state.operatives.filter((o) => o.side === 'enemy');

    const heavyCoverWall = {
      id: 'cover_for_sec',
      name: '测试重掩体',
      trait: 'heavy' as const,
      visualStyle: 'ruin_l_wall' as const,
      x: 11.2,
      y: 14.8,
      width: 1.6,
      height: 0.4,
    };
    const solidWall = {
      id: 'solid_sep_wall',
      name: '实心隔墙',
      trait: 'wall' as const,
      visualStyle: 'bulkhead_wall' as const,
      x: 8.6,
      y: 12.8,
      width: 0.4,
      height: 2.6,
    };
    const kz = { ...state.killzone, terrains: [heavyCoverWall, solidWall] };

    const shooter: OperativeInstance = { ...pOps[0], x: 10, y: 19, elevation: 1, order: 'engage', inReserve: false };
    const primary: OperativeInstance = { ...eOps[0], x: 10, y: 14, elevation: 1, order: 'engage' };
    // Concealed secondary behind Heavy cover from shooter (open to primary on its left!)
    const concealedSec: OperativeInstance = { ...eOps[1], x: 11.6, y: 14, elevation: 1, order: 'conceal' };
    // Secondary behind solid bulkhead wall from primary (even though within 2")
    const walledSec: OperativeInstance = { ...eOps[2], x: 8.1, y: 14, elevation: 1, order: 'engage' };
    // Open secondary within 2"
    const openSec: OperativeInstance = { ...eOps[3], x: 10, y: 12.6, elevation: 1, order: 'engage' };

    const testState: GameState = {
      ...state,
      killzone: kz,
      operatives: [shooter, primary, concealedSec, walledSec, openSec],
    };

    const blastWeapon: WeaponProfile = {
      id: 'w_blast',
      name: '爆破炮',
      nameEn: 'Blast Gun',
      type: 'ranged',
      range: 12,
      attacks: 4,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 4,
      rules: ['blast_2'],
    };
    const torrentWeapon: WeaponProfile = {
      id: 'w_torrent',
      name: '重型喷火器',
      nameEn: 'Heavy Flamer',
      type: 'ranged',
      range: 8,
      attacks: 5,
      hit: 2,
      dmgNormal: 3,
      dmgCrit: 3,
      rules: ['torrent_2', 'saturate'],
    };

    // Blast 2" hits concealedSec & openSec (origin is primary), but NOT walledSec (solid wall blocks blast LOS!)
    const blastTargets = collectBlastOrTorrentSecondaryTargets(testState, shooter, primary, blastWeapon);
    expect(blastTargets.map((s) => s.target.uid).sort()).toEqual([concealedSec.uid, openSec.uid].sort());

    // Torrent 2" hits openSec, does NOT hit concealedSec behind Heavy cover (respects Conceal+Heavy), and NOT walledSec
    const torrentTargets = collectBlastOrTorrentSecondaryTargets(testState, shooter, primary, torrentWeapon);
    expect(torrentTargets.map((s) => s.target.uid)).toEqual([openSec.uid]);
  });

  it('11. Blast/Torrent secondary wipeout cleans up slain operative flags and triggers finalizeBattle immediately', () => {
    const state = buildState('lotd_spectral', 'ork_kommandos', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const shooter: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 10,
      y: 18,
      elevation: 1,
      order: 'engage',
      inReserve: false,
    };
    const enemies = state.operatives.filter((o) => o.side === 'enemy');
    const primaryDead: OperativeInstance = { ...enemies[0], x: 10, y: 14, hp: 0, ap: 0 };
    const lastSecEnemy: OperativeInstance = {
      ...enemies[1],
      x: 11.2,
      y: 14,
      hp: 1,
      ap: 2,
      onGuard: true,
      isCounteracting: true,
      order: 'engage',
    };
    const flamer: WeaponProfile = {
      id: 'w_torrent_wipe',
      name: '终结喷火器',
      nameEn: 'Finisher Flamer',
      type: 'ranged',
      range: 8,
      attacks: 5,
      hit: 2,
      dmgNormal: 4,
      dmgCrit: 5,
      rules: ['torrent_2', 'saturate'],
    };

    const preState: GameState = {
      ...state,
      phase: 'firefight',
      killzone: openKz,
      operatives: [shooter, primaryDead, lastSecEnemy],
    };

    // High attack rolls (6) & low defense rolls (1) guarantee lethal Torrent splash
    const afterTorrent = withFixedRandom([0.95, 0.95, 0.95, 0.95, 0.95, 0.05, 0.05, 0.05], () =>
      resolveBlastOrTorrentSecondariesImmediate(preState, shooter.uid, primaryDead.uid, flamer)
    );

    const slainSec = afterTorrent.operatives.find((o) => o.uid === lastSecEnemy.uid)!;
    expect(slainSec.hp).toBe(0);
    expect(slainSec.ap).toBe(0);
    expect(slainSec.onGuard).toBe(false);
    expect(slainSec.isCounteracting).toBe(false);
    expect(afterTorrent.screen).toBe('gameover');
    expect(afterTorrent.phase).toBe('battle_end');
    expect(afterTorrent.gameOverReason).toBe('wipeout_enemy');
  });

  // ==================== FAMILY 4: 3-WAY OBSCURED + VANTAGE + CONCEAL ====================

  it('12. 2F Vantage shoots Conceal behind Light cover (no Accurate) and NEVER behind Heavy cover', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const vantage = {
      id: 'v_test',
      name: '高台',
      trait: 'vantage' as const,
      visualStyle: 'vantage_deck' as const,
      twoStory: true,
      x: 8,
      y: 20,
      width: 4,
      height: 3,
    };
    const lightCover = {
      id: 'lc_test',
      name: '矮墙',
      trait: 'light' as const,
      visualStyle: 'barricade' as const,
      x: 9,
      y: 12.6,
      width: 2,
      height: 0.4,
    };
    const heavyCover = {
      ...lightCover,
      id: 'hc_test',
      name: '重墙',
      trait: 'heavy' as const,
      visualStyle: 'ruin_l_wall' as const,
    };
    const shooter: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 10,
      y: 21.5,
      elevation: 2,
      order: 'engage',
    };
    const concealTarget: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 10,
      y: 11.8,
      elevation: 1,
      order: 'conceal',
    };
    const rifle = { ...shooter.template.weapons.find((w) => w.type === 'ranged')!, range: undefined, rules: [] as WeaponProfile['rules'] };

    const vsLight = evaluateShootingTarget(
      shooter,
      concealTarget,
      rifle,
      { ...state.killzone, terrains: [vantage, lightCover] },
      [shooter, concealTarget],
      []
    );
    expect(vsLight.valid).toBe(true);
    expect(vsLight.vantageBreaksConceal).toBe(true);
    expect(vsLight.vantageRevealedConceal).toBe(true);
    expect(vsLight.vantageBonus).toBe(false);

    const vsHeavy = evaluateShootingTarget(
      shooter,
      concealTarget,
      rifle,
      { ...state.killzone, terrains: [vantage, heavyCover] },
      [shooter, concealTarget],
      []
    );
    expect(vsHeavy.valid).toBe(false);
  });

  it('13. 3-way Vantage (2F) + Obscured (>2" Heavy terrain) + Conceal (Light cover): downgrades Crits, suppresses Punishing, discards 1 Normal, preserves improved Cover save', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const vantage = {
      id: 'v_3way',
      name: '二层高台',
      trait: 'vantage' as const,
      visualStyle: 'vantage_deck' as const,
      twoStory: true,
      x: 8,
      y: 22,
      width: 4,
      height: 3,
    };
    const interveningHeavy = {
      id: 'heavy_mid',
      name: '中场重型废墟',
      trait: 'heavy' as const,
      visualStyle: 'ruin_l_wall' as const,
      x: 8,
      y: 16,
      width: 4,
      height: 1,
    };
    const lightCover = {
      id: 'light_tgt',
      name: '目标前轻掩体',
      trait: 'light' as const,
      visualStyle: 'barricade' as const,
      x: 9,
      y: 11.6,
      width: 2,
      height: 0.4,
    };
    const kz = { ...state.killzone, terrains: [vantage, interveningHeavy, lightCover] };
    const shooter: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 10,
      y: 23.5,
      elevation: 2,
      order: 'engage',
    };
    const target: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 10,
      y: 10.8,
      elevation: 1,
      order: 'conceal',
    };
    const punishingWep: WeaponProfile = {
      id: 'w_punish_3way',
      name: '惩罚重型步枪',
      nameEn: 'Punishing Rifle',
      type: 'ranged',
      attacks: 4,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 5,
      rules: ['punishing', 'rending', 'severe'],
    };

    const tp = evaluateShootingTarget(shooter, target, punishingWep, kz, [shooter, target], []);
    expect(tp.valid).toBe(true);
    expect(tp.inCover).toBe(true);
    expect(tp.coverType).toBe('light');
    expect(tp.obscured).toBe(true);
    expect(tp.vantageRevealedConceal).toBe(true);
    expect(tp.vantageBonus).toBe(false);

    // Roll [6, 5, 2, 1] (no Balanced sub-option): 1 Crit + 1 Normal + 2 Fails.
    // Because Obscured: Crit->Normal, NO Punishing/Rending/Severe, 1 Normal discarded => 1 Normal, 0 Crits, 1 Discarded, 2 Fails!
    const neutralPlayerTeam = { ...state.player, selectedSubOptionId: '' };
    const rolled = withFixedRandom([0.95, 0.75, 0.2, 0.05], () =>
      rollWeaponAttackPool(shooter, target, punishingWep, neutralPlayerTeam, state.enemy, [shooter, target], [], tp)
    );
    expect(rolled.dice.filter((d) => d.status === 'crit').length).toBe(0);
    expect(rolled.dice.filter((d) => d.status === 'normal').length).toBe(1);
    expect(rolled.dice.filter((d) => d.status === 'discarded').length).toBe(1);
    expect(rolled.punishingRetainedCount).toBe(0);

    // Defender still gets Vantage vs Conceal improved cover save (2 Normal auto-cover saves)
    const defParams = computeDefenseParams(target, punishingWep, tp, state.enemy, [], false);
    expect(defParams.autoCoverCount).toBe(2);
  });

  it('14. Saturate strips Vantage Light-cover saves while Obscured still suppresses Crits and discards 1 Normal', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const vantage = {
      id: 'v_sat',
      name: '高台',
      trait: 'vantage' as const,
      visualStyle: 'vantage_deck' as const,
      twoStory: true,
      x: 8,
      y: 22,
      width: 4,
      height: 3,
    };
    const heavyMid = {
      id: 'h_sat',
      name: '中场重墙',
      trait: 'heavy' as const,
      visualStyle: 'ruin_l_wall' as const,
      x: 8,
      y: 16,
      width: 4,
      height: 1,
    };
    const lightCover = {
      id: 'lc_sat',
      name: '轻掩体',
      trait: 'light' as const,
      visualStyle: 'barricade' as const,
      x: 9,
      y: 11.6,
      width: 2,
      height: 0.4,
    };
    const kz = { ...state.killzone, terrains: [vantage, heavyMid, lightCover] };
    const shooter: OperativeInstance = { ...state.operatives.find((o) => o.side === 'player')!, x: 10, y: 23.5, elevation: 2, order: 'engage' };
    const target: OperativeInstance = { ...state.operatives.find((o) => o.side === 'enemy')!, x: 10, y: 10.8, elevation: 1, order: 'conceal' };
    const satWeapon: WeaponProfile = {
      id: 'w_sat',
      name: '饱和步枪',
      nameEn: 'Saturate Gun',
      type: 'ranged',
      attacks: 3,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 4,
      rules: ['saturate'],
    };

    const tp = evaluateShootingTarget(shooter, target, satWeapon, kz, [shooter, target], []);
    expect(tp.valid).toBe(true);
    expect(tp.obscured).toBe(true);
    expect(tp.inCover).toBe(false);
    expect(tp.vantageRevealedConceal).toBe(false);

    const defParams = computeDefenseParams(target, satWeapon, tp, state.enemy, [], false);
    expect(defParams.autoCoverCount).toBe(0);
  });

  // ==================== FAMILY 5: GUARD OVERWATCH & HATCHWAY DOORS ====================

  it('15. Gallowdark Hatchway door enforces 1" accessibility & non-engaged guard, and toggles LOS + movement', () => {
    let state = buildState('aod_intercession', 'ork_kommandos', 'gallowdark');
    const door = state.killzone.terrains.find((t) => t.id === 'gd_door_sw')!;
    expect(door.isOpen).toBe(false);

    const marine = state.operatives.find((o) => o.side === 'player')!;
    const ork = state.operatives.find((o) => o.side === 'enemy')!;

    // Place marine far (>2") from door -> toggleHatchwayDoor must reject!
    const farMarine: OperativeInstance = { ...marine, x: 6.0, y: 24.0, ap: 3, order: 'engage' };
    const behindDoorOrk: OperativeInstance = { ...ork, x: 6.0, y: 15.0, order: 'engage' };
    const farState: GameState = {
      ...state,
      phase: 'firefight',
      operatives: [farMarine, behindDoorOrk],
    };
    const afterFarToggle = toggleHatchwayDoor(farState, farMarine.uid, door.id);
    expect(afterFarToggle.killzone.terrains.find((t) => t.id === door.id)!.isOpen).toBe(false);
    expect(afterFarToggle.operatives.find((o) => o.uid === farMarine.uid)!.ap).toBe(3);

    // Closed door blocks LOS and movement
    const rifle = farMarine.template.weapons.find((w) => w.type === 'ranged')!;
    const nearMarine: OperativeInstance = { ...marine, x: 6.0, y: 21.2, ap: 3, order: 'engage' };
    expect(evaluateShootingTarget(nearMarine, behindDoorOrk, rifle, state.killzone, [nearMarine, behindDoorOrk], []).valid).toBe(false);
    expect(computeFreeMovePreview(nearMarine, 6.0, 18.8, 'move', state.killzone, [nearMarine, behindDoorOrk], []).valid).toBe(false);

    // Engaged operative within 1" of enemy cannot operate hatchway
    const lockingEnemy: OperativeInstance = { ...ork, x: 6.0, y: 22.4, order: 'engage' };
    const engagedState: GameState = { ...state, phase: 'firefight', operatives: [nearMarine, lockingEnemy] };
    expect(
      toggleHatchwayDoor(engagedState, nearMarine.uid, door.id).killzone.terrains.find((t) => t.id === door.id)!.isOpen
    ).toBe(false);

    // Unengaged operative within 1" of door spends 1 AP to open it -> LOS & movement now succeed!
    state = toggleHatchwayDoor({ ...state, phase: 'firefight', operatives: [nearMarine, behindDoorOrk] }, nearMarine.uid, door.id);
    const openedDoor = state.killzone.terrains.find((t) => t.id === door.id)!;
    const updatedMarine = state.operatives.find((o) => o.uid === nearMarine.uid)!;
    expect(openedDoor.isOpen).toBe(true);
    expect(updatedMarine.ap).toBe(2);
    expect(updatedMarine.actionsPerformedThisTurn).toContain('door');
    expect(evaluateShootingTarget(updatedMarine, behindDoorOrk, rifle, state.killzone, [updatedMarine, behindDoorOrk], []).valid).toBe(true);
    expect(computeFreeMovePreview(updatedMarine, 6.0, 18.8, 'move', state.killzone, [updatedMarine, behindDoorOrk], []).valid).toBe(true);
  });

  it('16. Guard Overwatch activates via enterGuardOverwatch, fires on door-open/move into LOS, clears onGuard, and finalizes on wipeout', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'gallowdark');
    const door = state.killzone.terrains.find((t) => t.id === 'gd_door_sw')!;
    const marine: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 6.0,
      y: 21.2,
      hp: 1,
      ap: 2,
      order: 'engage',
    };
    const orkWatcher: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 6.0,
      y: 17.5,
      ap: 2,
      order: 'engage',
      onGuard: false,
    };

    // Enemy enters Guard Overwatch via engine helper
    const withGuard = enterGuardOverwatch(
      { ...state, phase: 'firefight', operatives: [marine, orkWatcher] },
      orkWatcher.uid
    );
    const guardedOrk = withGuard.operatives.find((o) => o.uid === orkWatcher.uid)!;
    expect(guardedOrk.onGuard).toBe(true);
    expect(guardedOrk.ap).toBe(1);
    expect(guardedOrk.actionsPerformedThisTurn).toContain('guard');

    // Player opens the closed door -> enemy Guard fires Overwatch, clears onGuard, and kills the last player operative!
    const afterOpen = withFixedRandom([0.95, 0.95, 0.95, 0.95, 0.05, 0.05, 0.05], () =>
      toggleHatchwayDoor(withGuard, marine.uid, door.id)
    );
    const watcherAfter = afterOpen.operatives.find((o) => o.uid === orkWatcher.uid)!;
    const marineAfter = afterOpen.operatives.find((o) => o.uid === marine.uid)!;
    expect(watcherAfter.onGuard).toBe(false);
    expect(marineAfter.hp).toBe(0);
    expect(afterOpen.screen).toBe('gameover');
    expect(afterOpen.gameOverReason).toBe('wipeout_player');
  });

  it('17. clears onGuard when guarding operative is Stunned, Incapacitated, or when Turning Point ends', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const pOps = state.operatives.filter((o) => o.side === 'player');
    const eOp = state.operatives.find((o) => o.side === 'enemy')!;
    const guard1: OperativeInstance = { ...pOps[0], hp: 14, onGuard: true };
    const guard2: OperativeInstance = { ...pOps[1], hp: 14, onGuard: true };

    const baseState: GameState = {
      ...state,
      phase: 'firefight',
      operatives: [guard1, guard2, eOp],
    };

    // Stunned while surviving clears onGuard immediately!
    const stunned = applyDamageToOperative(baseState, guard1.uid, 2, eOp.uid, true).nextState;
    const g1AfterStun = stunned.operatives.find((o) => o.uid === guard1.uid)!;
    expect(g1AfterStun.hp).toBe(12);
    expect(g1AfterStun.onGuard).toBe(false);

    // End of Turning Point clears onGuard on all remaining operatives
    const nextTp = scoreEndOfTurningPointAndAdvance(stunned);
    expect(nextTp.operatives.find((o) => o.uid === guard2.uid)!.onGuard).toBe(false);

    // Direct checkTriggersAfterMoveOrDoor does not fire for a stunned/cleared guard
    const checked = checkTriggersAfterMoveOrDoor(stunned, eOp.uid);
    expect(checked.operatives.find((o) => o.uid === guard1.uid)!.onGuard).toBe(false);
  });

  // ==================== FAMILY 6: COUNTERACT ELIGIBILITY & ACTION-REPEAT LOCK ====================

  it('18. enforces Counteract Engage requirement, max-1-per-TP cap, Wolf Scouts Storm Conceal exception, and LotD Spectral Flame Lv.2+ exception', () => {
    // Standard roster (AoD): Engage eligible, Conceal NOT eligible, already-counteracted NOT eligible
    const aodState = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const aodOps = aodState.operatives.filter((o) => o.side === 'player');
    const aodSetup: GameState = {
      ...aodState,
      operatives: aodState.operatives.map((o) => {
        if (o.uid === aodOps[0].uid) return { ...o, activatedThisTurn: true, counteractedThisTurn: false, order: 'engage' };
        if (o.uid === aodOps[1].uid) return { ...o, activatedThisTurn: true, counteractedThisTurn: false, order: 'conceal' };
        if (o.uid === aodOps[2].uid) return { ...o, activatedThisTurn: true, counteractedThisTurn: true, order: 'engage' };
        return { ...o, activatedThisTurn: false };
      }),
    };
    expect(getEligibleCounteractOperatives(aodSetup, 'player').map((o) => o.uid)).toEqual([aodOps[0].uid]);

    // Wolf Scouts: Concealed operative INSIDE 6" Elemental Storm IS eligible; Concealed OUTSIDE storm is NOT!
    const swState = buildState('sw_wolf_scouts', 'ork_kommandos', 'volkus');
    const swStorm = swState.zoneTokens.find((z) => z.type === 'storm' && z.owner === 'player')!;
    const swOps = swState.operatives.filter((o) => o.side === 'player');
    const swSetup: GameState = {
      ...swState,
      operatives: swState.operatives.map((o) => {
        if (o.uid === swOps[0].uid) {
          return { ...o, x: swStorm.x, y: swStorm.y, activatedThisTurn: true, counteractedThisTurn: false, order: 'conceal' };
        }
        if (o.uid === swOps[1].uid) {
          return { ...o, x: 1.5, y: 28.5, activatedThisTurn: true, counteractedThisTurn: false, order: 'conceal' };
        }
        return { ...o, activatedThisTurn: false };
      }),
    };
    expect(getEligibleCounteractOperatives(swSetup, 'player').map((o) => o.uid)).toEqual([swOps[0].uid]);

    // Legion of the Damned: Spectral Flame Lv.2+ (Sergeant on TP1 has pyromortisBoost=2; trooper on TP1 has 1 -> blocked until Lv.2!)
    const lotdState = buildState('lotd_spectral', 'ork_kommandos', 'armageddon');
    const lotdSgt = lotdState.operatives.find((o) => o.side === 'player' && o.template.templateId === 'lotd_sergeant')!;
    const lotdAncient = lotdState.operatives.find((o) => o.side === 'player' && !o.inReserve && o.uid !== lotdSgt.uid)!;
    const lotdTp1: GameState = {
      ...lotdState,
      turningPoint: 1,
      operatives: lotdState.operatives.map((o) => {
        if (o.uid === lotdSgt.uid) return { ...o, inReserve: false, pyromortisBoost: 2, activatedThisTurn: true, counteractedThisTurn: false, order: 'conceal' };
        if (o.uid === lotdAncient.uid) return { ...o, inReserve: false, pyromortisBoost: 1, activatedThisTurn: true, counteractedThisTurn: false, order: 'conceal' };
        return o;
      }),
    };
    expect(getEligibleCounteractOperatives(lotdTp1, 'player').map((o) => o.uid)).toEqual([lotdSgt.uid]);

    const lotdTp2 = { ...lotdTp1, turningPoint: 2 };
    expect(getEligibleCounteractOperatives(lotdTp2, 'player').map((o) => o.uid).sort()).toEqual(
      [lotdSgt.uid, lotdAncient.uid].sort()
    );
  });

  it('19. primes Counteract with 1 AP free action and strictly enforces the <= 2" Counteract movement cap', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const pOp = state.operatives.find((o) => o.side === 'player')!;
    const eOps = state.operatives.filter((o) => o.side === 'enemy');

    const preCounter: GameState = {
      ...state,
      phase: 'firefight',
      activeTurnSide: 'enemy',
      killzone: openKz,
      operatives: [
        { ...pOp, x: 11, y: 22, ap: 0, order: 'engage', activatedThisTurn: true, counteractedThisTurn: false },
        { ...eOps[0], x: 11, y: 5, ap: 0, order: 'engage', activatedThisTurn: false },
        { ...eOps[1], x: 14, y: 5, ap: 2, order: 'engage', activatedThisTurn: false },
      ],
    };

    const cwState = advanceTurnAfterActivation(preCounter, eOps[0].uid, false);
    expect(cwState.isCounteractWindow).toBe(true);
    expect(cwState.activeTurnSide).toBe('player');
    const counterOp = cwState.operatives.find((o) => o.uid === pOp.uid)!;
    expect(counterOp.isCounteracting).toBe(true);
    expect(counterOp.ap).toBe(1);
    expect(counterOp.maxAp).toBe(1);

    // 1.8" move inside Counteract is valid; 2.5" move is blocked by 2.0" cap!
    const shortMove = computeFreeMovePreview(counterOp, 11, 20.2, 'move', openKz, cwState.operatives, []);
    expect(shortMove.maxInches).toBe(2.0);
    expect(shortMove.valid).toBe(true);

    const overMove = computeFreeMovePreview(counterOp, 11, 19.5, 'move', openKz, cwState.operatives, []);
    expect(overMove.maxInches).toBe(2.0);
    expect(overMove.valid).toBe(false);
  });

  it('20. prohibits repeating any action performed earlier in the same Turning Point during Counteract and resets on next TP', () => {
    const state = buildState('aod_intercession', 'ork_kommandos', 'volkus');
    const openKz = { ...state.killzone, terrains: [] };
    const pOp: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'player')!,
      x: 11,
      y: 20,
      ap: 1,
      maxAp: 1,
      order: 'engage',
      activatedThisTurn: true,
      isCounteracting: true,
      actionsPerformedThisTurn: ['shoot', 'move'],
    };
    const enemyOp: OperativeInstance = {
      ...state.operatives.find((o) => o.side === 'enemy')!,
      x: 11,
      y: 12,
      ap: 2,
      order: 'engage',
      activatedThisTurn: false,
    };
    const rifle = pOp.template.weapons.find((w) => w.type === 'ranged')!;

    // Already performed 'shoot' and 'move' -> both blocked in Counteract, while 'dash' & 'mission' remain allowed!
    expect(canPerformActionInCounteract(pOp, 'shoot')).toBe(false);
    expect(canPerformActionInCounteract(pOp, 'move')).toBe(false);
    expect(canPerformActionInCounteract(pOp, 'dash')).toBe(true);
    expect(canPerformActionInCounteract(pOp, 'mission')).toBe(true);

    expect(evaluateShootingTarget(pOp, enemyOp, rifle, openKz, [pOp, enemyOp], []).valid).toBe(false);
    expect(computeFreeMovePreview(pOp, 11, 18.5, 'move', openKz, [pOp, enemyOp], []).valid).toBe(false);
    expect(computeFreeMovePreview(pOp, 11, 18.5, 'dash', openKz, [pOp, enemyOp], []).valid).toBe(true);

    // Objective mission action works if not yet done this turn, and blocks repeat in Counteract once recorded
    const onObjB = { ...pOp, x: 11, y: 15, actionsPerformedThisTurn: recordOperativeTurnAction(pOp, 'mission') };
    const blockedMissionState = performObjectiveMissionAction(
      { ...state, turningPoint: 2, phase: 'firefight', killzone: openKz, operatives: [onObjB, enemyOp] },
      onObjB.uid,
      'B'
    );
    expect(blockedMissionState.operatives.find((o) => o.uid === onObjB.uid)!.ap).toBe(1);

    // AI Counteract operative that already shot earlier in the same TP must NOT shoot again during Counteract
    const aiCounterOp: OperativeInstance = {
      ...enemyOp,
      x: 11,
      y: 12,
      ap: 1,
      maxAp: 1,
      activatedThisTurn: true,
      counteractedThisTurn: false,
      isCounteracting: true,
      actionsPerformedThisTurn: ['shoot'],
    };
    const aiCounterState: GameState = {
      ...state,
      phase: 'firefight',
      activeTurnSide: 'enemy',
      isCounteractWindow: true,
      killzone: openKz,
      operatives: [
        { ...pOp, isCounteracting: false, activatedThisTurn: false, hp: 14 },
        aiCounterOp,
      ],
    };
    const afterAiCounter = executeSingleAiActivation(aiCounterState, false);
    expect(afterAiCounter.operatives.find((o) => o.uid === pOp.uid)!.hp).toBe(14);
    expect(afterAiCounter.operatives.find((o) => o.uid === aiCounterOp.uid)!.counteractedThisTurn).toBe(true);

    // Next Turning Point clears actionsPerformedThisTurn cleanly!
    const tp2 = scoreEndOfTurningPointAndAdvance(aiCounterState);
    expect(tp2.operatives.find((o) => o.uid === aiCounterOp.uid)!.actionsPerformedThisTurn).toEqual([]);
  });
});
