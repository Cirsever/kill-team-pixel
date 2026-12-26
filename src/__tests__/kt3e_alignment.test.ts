import { describe, expect, it } from 'vitest';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import {
  computeDefenseParams,
  createMeleePreview,
  createShootingPreview,
  executeShootingDefenseRoll,
  inspectWeaponPoolExpectation,
  resolveMeleeStep,
} from '../engine/combat';
import {
  activateOrTogglePloy,
  advanceTurnAfterActivation,
  applyDamageToOperative,
  createInitialGameState,
  executeSingleAiActivation,
  finalizeBattle,
  passCounteractWindow,
  performUniqueActionImmediate,
  scoreEndOfTurningPointAndAdvance,
} from '../engine/gameLogic';
import {
  computeFreeMovePreview,
  distPoints,
  evaluateShootingTarget,
  getEffectiveMoveStat,
  getObjectiveControlInfo,
  isValidStandingSpot,
  resolveErgonomicMovePreview,
} from '../engine/geometry';
import { ENDGAME_PUZZLES } from '../data/matchmaking';
import { buildBootcampStageState } from '../data/bootcamp';
import type { OperativeInstance } from '../types/game';

function buildVolkusState() {
  const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
  const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
  const volkus = KILLZONES.find((k) => k.id === 'volkus')!;
  return createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster: aod,
    enemyRoster: lotd,
    killzone: volkus,
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
  });
}

describe('KT3E Tabletop Rules Alignment', () => {
  it('applies Injured -2" Move penalty (not Dash), respects ploy immunity and LotD exemption', () => {
    const state = buildVolkusState();
    const smOp = state.operatives.find((o) => o.side === 'player')!;
    const injuredSm: OperativeInstance = {
      ...smOp,
      hp: Math.floor(smOp.maxHp / 2) - 1,
    };

    expect(getEffectiveMoveStat(injuredSm, false)).toBe(Math.max(1, smOp.template.move - 2));
    expect(getEffectiveMoveStat(injuredSm, true)).toBe(smOp.template.move);

    const lotdOp = state.operatives.find((o) => o.side === 'enemy')!;
    const injuredLotd: OperativeInstance = {
      ...lotdOp,
      hp: Math.floor(lotdOp.maxHp / 2) - 1,
    };
    expect(getEffectiveMoveStat(injuredLotd, false)).toBe(lotdOp.template.move);

    const openKz = { ...state.killzone, terrains: [] };
    const overMove = computeFreeMovePreview(
      { ...injuredSm, x: 11, y: 26 },
      11,
      26 - (smOp.template.move - 0.5),
      'move',
      openKz,
      [injuredSm],
      []
    );
    expect(overMove.valid).toBe(false);

    const dashStill3 = computeFreeMovePreview(
      { ...injuredSm, x: 11, y: 26 },
      11,
      23.2,
      'dash',
      openKz,
      [injuredSm],
      []
    );
    expect(dashStill3.valid).toBe(true);
    expect(dashStill3.maxInches).toBe(3);
  });

  it('forbids Dash from climbing from 1F onto 2F Vantage decks', () => {
    const state = buildVolkusState();
    const smOp = state.operatives.find((o) => o.side === 'player')!;
    const vantageBld = state.killzone.terrains.find((t) => t.trait === 'vantage')!;
    const outsideX = vantageBld.x + vantageBld.width / 2;
    const outsideY = vantageBld.y + vantageBld.height + 0.8;

    const dashUp = computeFreeMovePreview(
      { ...smOp, x: outsideX, y: outsideY, elevation: 1 },
      vantageBld.x + vantageBld.width / 2,
      vantageBld.y + vantageBld.height - 0.8,
      'dash',
      state.killzone,
      [{ ...smOp, x: outsideX, y: outsideY, elevation: 1 }],
      [],
      0,
      [],
      2
    );
    expect(dashUp.valid).toBe(false);
  });

  it('grants Vantage vs Conceal behind Light cover 1 Crit or 2 Normal auto cover saves and stacks Accurate up to 2 on Engage', () => {
    const state = buildVolkusState();
    const vantageBld = state.killzone.terrains.find((t) => t.trait === 'vantage')!;
    const lightCover = state.killzone.terrains.find((t) => t.trait === 'light')!;

    const shooterBase = state.operatives.find((o) => o.side === 'player')!;
    const sniperWeapon = {
      ...shooterBase.template.weapons.find((w) => w.type === 'ranged')!,
      rules: ['accurate_1' as const],
      range: undefined,
    };
    const targetBase = state.operatives.find((o) => o.side === 'enemy')!;
    const target: OperativeInstance = {
      ...targetBase,
      x: lightCover.x + lightCover.width / 2,
      y: lightCover.y - 0.5,
      elevation: 1,
      order: 'conceal',
    };

    const sY = lightCover.y + lightCover.height + 3;
    const sniperPos: OperativeInstance = {
      ...shooterBase,
      x: lightCover.x + lightCover.width / 2,
      y: sY,
      elevation: 2,
      order: 'engage',
    };
    const kzTest = {
      ...state.killzone,
      terrains: [
        { ...vantageBld, x: sniperPos.x - 1.5, y: sniperPos.y - 1.5, width: 3, height: 3 },
        lightCover,
      ],
    };

    // Concealed target in Light cover: Vantage reveals target with NO Accurate bonus and 1 Crit / 2 Normal cover save
    const tpConceal = evaluateShootingTarget(
      sniperPos,
      target,
      sniperWeapon,
      kzTest,
      [sniperPos, target],
      []
    );
    expect(tpConceal.valid).toBe(true);
    expect(tpConceal.vantageBonus).toBe(false);
    expect(tpConceal.vantageRevealedConceal).toBe(true);

    // Engage target from Vantage: Accurate 1 weapon + Vantage bonus stacks up to Accurate 2
    const engageTarget: OperativeInstance = { ...target, order: 'engage' };
    const tpEngage = evaluateShootingTarget(
      sniperPos,
      engageTarget,
      sniperWeapon,
      kzTest,
      [sniperPos, engageTarget],
      []
    );
    expect(tpEngage.valid).toBe(true);
    expect(tpEngage.vantageBonus).toBe(true);

    const poolExp = inspectWeaponPoolExpectation(
      sniperPos,
      engageTarget,
      sniperWeapon,
      state.player,
      state.enemy,
      [sniperPos, engageTarget],
      [],
      tpEngage
    );
    expect(poolExp.accurateCount).toBe(2);

    const defParams = computeDefenseParams(target, sniperWeapon, tpConceal, state.enemy, [], false);
    expect(defParams.autoCoverCrit || defParams.autoCoverCount >= 2).toBe(true);

    const preview = createShootingPreview(
      sniperPos,
      target,
      sniperWeapon,
      tpConceal,
      1,
      state.player,
      state.enemy,
      [sniperPos, target],
      []
    );
    const settled = executeShootingDefenseRoll(
      { ...preview, stage: 'roll_defense', attackDice: [] },
      target,
      state.player,
      state.enemy,
      []
    );
    const autoCrit = settled.defenseDice.filter((d) => d.status === 'auto_cover_crit').length;
    const autoNorm = settled.defenseDice.filter((d) => d.status === 'auto_cover').length;
    expect(autoCrit === 1 || autoNorm === 2).toBe(true);
  });

  it('triggers Heavy Obscuring when target is >1.0" beyond Heavy terrain and blocks Heavy shoot + Move', () => {
    const state = buildVolkusState();
    const shooter = state.operatives.find((o) => o.side === 'player')!;
    const target = state.operatives.find((o) => o.side === 'enemy')!;
    const heavyWall = {
      id: 'test_heavy_wall',
      name: 'Test Heavy Wall',
      trait: 'heavy' as const,
      visualStyle: 'ruin_l_wall' as const,
      x: 8,
      y: 14,
      width: 6,
      height: 1,
    };
    const kz = { ...state.killzone, terrains: [heavyWall] };
    const sOp: OperativeInstance = { ...shooter, x: 11, y: 20, elevation: 1, order: 'engage' };
    const tOp: OperativeInstance = { ...target, x: 11, y: 11, elevation: 1, order: 'engage' };
    const heavyWep = {
      ...sOp.template.weapons.find((w) => w.type === 'ranged')!,
      rules: ['heavy_dash' as const],
      range: undefined,
    };

    const obscuredShot = evaluateShootingTarget(sOp, tOp, heavyWep, kz, [sOp, tOp], []);
    expect(obscuredShot.valid).toBe(true);
    expect(obscuredShot.obscured).toBe(true);

    // After normal move, Heavy cannot shoot unless ignoreHeavyMoveLimit is active
    const movedShooter = { ...sOp, hasMovedThisActivation: true };
    expect(
      evaluateShootingTarget(movedShooter, tOp, heavyWep, kz, [movedShooter, tOp], []).valid
    ).toBe(false);
    expect(
      evaluateShootingTarget(movedShooter, tOp, heavyWep, kz, [movedShooter, tOp], [], {
        ignoreHeavyMoveLimit: true,
      }).valid
    ).toBe(true);

    // AI operative with only Heavy ranged weapon should NOT Move after firing Heavy
    const heavyAi: OperativeInstance = {
      ...tOp,
      uid: 'ai_heavy_1',
      side: 'enemy',
      x: 11,
      y: 8,
      ap: 2,
      maxAp: 2,
      order: 'engage',
      orderDeclaredThisActivation: true,
      hasShotHeavyThisActivation: true,
      activatedThisTurn: false,
      inReserve: false,
    };
    const openState = {
      ...state,
      phase: 'firefight' as const,
      activeTurnSide: 'enemy' as const,
      selectedOperativeId: heavyAi.uid,
      killzone: { ...state.killzone, terrains: [] },
      operatives: [sOp, heavyAi],
    };
    const afterAi = executeSingleAiActivation(openState, false);
    const updatedAi = afterAi.operatives.find((o) => o.uid === heavyAi.uid)!;
    expect(updatedAi.x).toBe(11);
    expect(updatedAi.y).toBe(8);
  });

  it('triggers melee Shock only on first crit (with crit fallback) and carries melee Stun across Turning Point until activation end', () => {
    const state = buildVolkusState();
    const atk = state.operatives.find((o) => o.side === 'player')!;
    const def = state.operatives.find((o) => o.side === 'enemy')!;
    const shockStunWep = {
      ...atk.template.weapons.find((w) => w.type === 'melee')!,
      rules: ['shock' as const, 'stun' as const],
    };
    const baseDuel = createMeleePreview(atk, def, shockStunWep, state.player, state.enemy, state.operatives, []);
    const duel = {
      ...baseDuel,
      stage: 'duel' as const,
      attackerWeapon: shockStunWep,
      attackerPool: [
        { id: 'a1', value: 6, status: 'crit' as const },
        { id: 'a2', value: 6, status: 'crit' as const },
      ],
      defenderPool: [
        { id: 'd1', value: 6, status: 'crit' as const },
        { id: 'd2', value: 6, status: 'crit' as const },
      ],
      activeTurn: 'attacker' as const,
    };

    const step1 = resolveMeleeStep(duel, 'a1', 'strike', atk, def, state.player, state.enemy);
    expect(step1.shockUsedByAtk).toBe(true);
    expect(step1.stunAppliedToDef).toBe(true);
    // Defender had no normals, so Shock fell back to discarding 1 crit die (2 -> 1)
    expect(step1.defenderPool.length).toBe(1);

    // Second attacker crit must NOT trigger Shock a second time
    const step2 = resolveMeleeStep(
      { ...step1, activeTurn: 'attacker' },
      'a2',
      'strike',
      atk,
      def,
      state.player,
      state.enemy
    );
    expect(step2.defenderPool.length).toBe(1);

    // Stun carried across Turning Point when defender already activated this TP
    const activatedDefState = {
      ...state,
      phase: 'firefight' as const,
      operatives: state.operatives.map((o) =>
        o.uid === def.uid ? { ...o, inReserve: false, activatedThisTurn: true, ap: 0 } : o
      ),
    };
    const stunnedState = applyDamageToOperative(
      activatedDefState,
      def.uid,
      2,
      atk.uid,
      true
    ).nextState;
    const tp2State = scoreEndOfTurningPointAndAdvance(stunnedState);
    const stunnedNextTp = tp2State.operatives.find((o) => o.uid === def.uid)!;
    expect(stunnedNextTp.stunUntilNextActivation).toBe(true);
    expect(stunnedNextTp.aplModifier).toBe(-1);
    expect(stunnedNextTp.ap).toBe(2);

    // Stun clears at the end of that operative's regular activation
    const afterAct = advanceTurnAfterActivation(
      { ...tp2State, activeTurnSide: 'enemy' },
      def.uid,
      false
    );
    const clearedDef = afterAct.operatives.find((o) => o.uid === def.uid)!;
    expect(clearedDef.stunUntilNextActivation).toBe(false);
    expect(clearedDef.aplModifier).toBe(0);
  });

  it('does not burn counteractedThisTurn for unused operatives when passCounteractWindow is called', () => {
    const state = buildVolkusState();
    const playerOps = state.operatives.filter((o) => o.side === 'player');
    const enemyOps = state.operatives.filter((o) => o.side === 'enemy' && !o.inReserve);
    const cwState = {
      ...state,
      phase: 'firefight' as const,
      isCounteractWindow: true,
      activeTurnSide: 'player' as const,
      operatives: state.operatives.map((o) =>
        o.side === 'player'
          ? { ...o, activatedThisTurn: true, counteractedThisTurn: false, order: 'engage' as const }
          : o.uid === enemyOps[0].uid
          ? { ...o, activatedThisTurn: false }
          : o
      ),
    };
    const passed = passCounteractWindow(cwState);
    expect(passed.isCounteractWindow).toBe(false);
    expect(passed.activeTurnSide).toBe('enemy');
    const stillEligible = passed.operatives.find((o) => o.uid === playerOps[0].uid)!;
    expect(stillEligible.counteractedThisTurn).toBe(false);
  });

  it('saves and restores pre-move positions when ploy_sssshhhh is toggled off in Strategy Phase', () => {
    const kommandos = ALL_ROSTERS.find((r) => r.id === 'ork_kommandos')!;
    const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
    const volkus = KILLZONES.find((k) => k.id === 'volkus')!;
    const baseState = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: kommandos,
      enemyRoster: aod,
      killzone: volkus,
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[0],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
    });
    const stratState = {
      ...baseState,
      phase: 'strategy' as const,
      player: { ...baseState.player, cp: 3 },
      operatives: baseState.operatives.map((o) =>
        o.side === 'player' ? { ...o, order: 'conceal' as const } : o
      ),
    };
    const sssshhhhPloy = kommandos.ploys.find((p) => p.id === 'ploy_sssshhhh')!;
    const origY = stratState.operatives.find((o) => o.side === 'player')!.y;

    const afterOn = activateOrTogglePloy(stratState, sssshhhhPloy, 'player');
    const movedY = afterOn.operatives.find((o) => o.side === 'player')!.y;
    expect(movedY).toBeLessThan(origY);
    expect(afterOn.player.cp).toBe(2);

    const afterOff = activateOrTogglePloy(afterOn, sssshhhhPloy, 'player');
    const restoredY = afterOff.operatives.find((o) => o.side === 'player')!.y;
    expect(restoredY).toBe(origY);
    expect(afterOff.player.cp).toBe(3);
  });

  it('resolves ua_nobz_skav_squig with D6 > enemy APL => -1 APL and 0 HP damage', () => {
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
    const ag = KILLZONES.find((k) => k.id === 'armageddon')!;
    const state = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: nobz,
      enemyRoster: aod,
      killzone: ag,
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[0],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
      playerSquadCustom: {
        nob_dakka_boss: { personalGearIds: ['nobz_skav_squig'] },
      },
    });
    const actor = state.operatives.find(
      (o) => o.side === 'player' && o.template.templateId === 'nob_dakka_boss'
    )!;
    const target = state.operatives.find((o) => o.side === 'enemy')!;
    const hpBefore = target.hp;

    const origRandom = Math.random;
    Math.random = () => 0.9; // rollD6() => 6 > APL 3
    try {
      const next = performUniqueActionImmediate(
        {
          ...state,
          phase: 'firefight',
          operatives: state.operatives.map((o) =>
            o.uid === target.uid ? { ...o, x: actor.x + 2, y: actor.y } : o
          ),
        },
        actor.uid,
        'ua_nobz_skav_squig',
        actor.x + 2,
        actor.y,
        target.uid
      );
      const updatedTarget = next.operatives.find((o) => o.uid === target.uid)!;
      expect(updatedTarget.hp).toBe(hpBefore);
      expect(updatedTarget.aplModifier).toBe(-1);
      expect(updatedTarget.stunUntilNextActivation).toBe(true);
    } finally {
      Math.random = origRandom;
    }
  });

  it('resolveErgonomicMovePreview clamps over-range moves, routes around 1" enemy bubbles, and coerces Dash on 2-story buildings to 1F', () => {
    const state = buildVolkusState();
    const aodOp = state.operatives.find((o) => o.side === 'player')!;
    const enemyOp = state.operatives.find((o) => o.side === 'enemy')!;
    const stationedAlly: OperativeInstance = {
      ...aodOp,
      x: 11,
      y: 22.8,
      elevation: 1,
    };
    const blockingEnemy: OperativeInstance = {
      ...enemyOp,
      x: 11,
      y: 19,
      elevation: 1,
    };
    const ops = state.operatives.map((o) =>
      o.uid === stationedAlly.uid
        ? stationedAlly
        : o.uid === blockingEnemy.uid
        ? blockingEnemy
        : { ...o, x: 2, y: 2 }
    );

    // Clicking far beyond 6" range smoothly clamps along the path with autoClamped: true
    const farClamped = resolveErgonomicMovePreview(
      stationedAlly,
      11,
      8,
      'move',
      state.killzone,
      ops,
      [],
      0,
      [],
      1,
      false
    );
    expect(farClamped.valid).toBe(true);
    expect(farClamped.autoClamped).toBe(true);
    expect(farClamped.totalInches).toBeLessThanOrEqual(farClamped.maxInches + 0.05);

    // Strict preview still rejects Dash climbing onto 2F Vantage, while ergonomic preview enters 1F cleanly
    const vantageSouth = state.killzone.terrains.find((t) => t.id === 'vk_vantage_s')!;
    const dashTargetX = vantageSouth.x + vantageSouth.width / 2;
    const dashTargetY = vantageSouth.y + vantageSouth.height / 2;
    const moverNearBldg: OperativeInstance = {
      ...aodOp,
      x: dashTargetX,
      y: vantageSouth.y + vantageSouth.height + 1.1,
      elevation: 1,
    };
    const dashOps = state.operatives.map((o) =>
      o.uid === moverNearBldg.uid ? moverNearBldg : { ...o, x: 2, y: 2 }
    );

    const strictDash = computeFreeMovePreview(
      moverNearBldg,
      dashTargetX,
      dashTargetY,
      'dash',
      state.killzone,
      dashOps,
      [],
      0,
      [],
      2,
      false
    );
    expect(strictDash.valid).toBe(false);

    const smoothDash = resolveErgonomicMovePreview(
      moverNearBldg,
      dashTargetX,
      dashTargetY,
      'dash',
      state.killzone,
      dashOps,
      [],
      0,
      [],
      2,
      false
    );
    expect(smoothDash.valid).toBe(true);
    expect(smoothDash.destElevation).toBe(1);
    expect(smoothDash.climbPenaltyInches).toBe(0);
  });

  it('allows standing on Volkus 2F deck edge above 1F ruin stub while still forbidding 1F/2F base overlap', () => {
    const state = buildVolkusState();
    const smOp = state.operatives.find((o) => o.side === 'player')!;
    const allyOp = state.operatives.find((o) => o.side === 'player' && o.uid !== smOp.uid)!;
    // vk_vantage_s spans x: 5.2..9.4, y: 20.2..23.2; vk_wall_s1 overlaps its north edge at y: 19.6..20.35
    const upperMover: OperativeInstance = { ...smOp, x: 7.0, y: 21.8, elevation: 2 };
    const clearOps = state.operatives.map((o) =>
      o.uid === upperMover.uid ? upperMover : { ...o, x: 18, y: 2 }
    );
    const edgeSpot2F = isValidStandingSpot(7.0, 20.4, upperMover, state.killzone, clearOps, false, 2);
    expect(edgeSpot2F.ok).toBe(true);

    // Standing directly underneath an operative on 2F remains strictly blocked per tabletop base separation
    const opsWith2FUnit = clearOps.map((o) =>
      o.uid === allyOp.uid ? { ...o, x: 7.0, y: 21.5, elevation: 2 as const } : o
    );
    const overlap1F = isValidStandingSpot(7.0, 21.5, upperMover, state.killzone, opsWith2FUnit, false, 1);
    expect(overlap1F.ok).toBe(false);
    expect(overlap1F.reason).toContain('不可重叠');
  });

  it('renders 40mm Boss Nobz visibly larger than 32mm Marines and 25mm Grots', async () => {
    const { getOperativeRenderMetrics } = await import('../renderer/pixelSprites');
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
    const tau = ALL_ROSTERS.find((r) => r.id === 'tau_pathfinders')!;

    const dakkaBoss = nobz.operatives.find((o) => o.templateId === 'nob_dakka_boss')!;
    const klobberBoss = nobz.operatives.find((o) => o.templateId === 'nob_klobber_boss')!;
    const gunGrot = nobz.operatives.find((o) => o.templateId === 'nob_gun_grot')!;
    const marine = aod.operatives.find((o) => o.baseSize === '32mm')!;
    const pathfinder = tau.operatives.find((o) => o.baseSize === '25mm')!;

    const mBoss = getOperativeRenderMetrics(dakkaBoss);
    const mKlobber = getOperativeRenderMetrics(klobberBoss);
    const mMarine = getOperativeRenderMetrics(marine);
    const mPathfinder = getOperativeRenderMetrics(pathfinder);
    const mGrot = getOperativeRenderMetrics(gunGrot);

    expect(mBoss.targetH).toBeGreaterThan(mMarine.targetH);
    expect(mKlobber.targetH).toBeGreaterThan(mMarine.targetH);
    expect(mMarine.targetH).toBeGreaterThan(mPathfinder.targetH);
    expect(mPathfinder.targetH).toBeGreaterThan(mGrot.targetH);
    expect(mGrot.targetH).toBeLessThanOrEqual(24);
    expect(mKlobber.targetH).toBeGreaterThanOrEqual(45);
  });

  it('Puzzle 3 (浓烟绝杀夺旗): clicking directly on Objective B center (11.0, 15.0) lands cleanly inside Objective B control zone (>= 3.0" move, controlledBy player)', () => {
    const puzzle3 = ENDGAME_PUZZLES.find((p) => p.meta.id === 'puzzle_smoke_clutch')!;
    expect(puzzle3).toBeTruthy();
    const state = puzzle3.buildState();
    const captain = state.operatives.find((o) => o.template.templateId === 'sm_captain')!;
    const objB = state.killzone.objectives.find((o) => o.id === 'B')!;
    expect(objB.x).toBe(11.0);
    expect(objB.y).toBe(15.0);

    const preview = resolveErgonomicMovePreview(
      captain,
      11.0,
      15.0,
      'move',
      state.killzone,
      state.operatives,
      state.zoneTokens,
      0,
      state.player.equipment,
      1,
      false
    );

    expect(preview.valid).toBe(true);
    const displacement = distPoints(captain.x, captain.y, preview.destX, preview.destY);
    expect(displacement).toBeGreaterThanOrEqual(3.0);
    expect(preview.totalInches).toBeLessThanOrEqual(preview.maxInches + 0.05);
    expect(preview.contestedObjectives).toContain('B');

    const movedOps = state.operatives.map((o) =>
      o.uid === captain.uid
        ? { ...o, x: preview.destX, y: preview.destY, elevation: preview.destElevation }
        : o
    );
    const ctrl = getObjectiveControlInfo(objB, movedOps, state.critOp.id);
    expect(ctrl.controlledBy).toBe('player');
  });

  it('Bootcamp Stage 2 wipeout finalizes with winner === "player" so next-stage progression unlocks cleanly', () => {
    const st2 = buildBootcampStageState('bootcamp_2_vantage_dice');
    const enemy = st2.operatives.find((o) => o.side === 'enemy')!;
    const wipedState = {
      ...st2,
      operatives: st2.operatives.map((o) =>
        o.uid === enemy.uid ? { ...o, hp: 0, ap: 0 } : o
      ),
    };
    const finalized = finalizeBattle(wipedState);
    expect(finalized.screen).toBe('gameover');
    expect(finalized.bootcampStageId).toBe('bootcamp_2_vantage_dice');
    expect(finalized.gameOverReason).toBe('wipeout_enemy');
    expect(finalized.winner).toBe('player');
  });
});
