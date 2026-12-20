import { describe, expect, it } from 'vitest';
import {
  ALL_ROSTERS,
  FACTION_GROUPS,
  ROSTER_ANGELS_OF_DEATH,
  ROSTER_HUNTER_CLADE,
  ROSTER_KOMMANDOS,
  ROSTER_PATHFINDERS,
  ROSTER_PLAGUE_MARINES,
  ROSTER_SW_STRIKE_PACK,
  ROSTER_WOLF_SCOUTS,
} from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import {
  EQUIPMENT_CARDS,
  getEquipmentRichMeta,
  getOperativeWargearTags,
  getUniqueActionRichMeta,
  getZoneTokenRuleInfo,
} from '../data/equipment';
import {
  applySquadCustomizationsToRoster,
  getAvailablePersonalWargearForOperative,
  getFactionEquipmentPool,
  getTotalSpentPersonalEp,
  getTotalSquadEpSpent,
  resolveCritOpFromD6,
  resolveKillzoneFromD6,
} from '../data/loadouts';
import {
  HD_FACTION_HERO_URLS,
  HD_OPERATIVE_SPRITE_URLS,
} from '../assets/hdPixelSprites';
import {
  computeFreeMovePreview,
  describeUnderfootSpot,
  evaluateShootingTarget,
  getOperativeFloor,
  isOperativeOnVantage,
  isValidStandingSpot,
} from '../engine/geometry';
import {
  autoCompleteMeleeDuel,
  createMeleeDuel,
  createMeleePreview,
  createShootingPreview,
  createShootingSequence,
  executeMeleeAttackerRoll,
  executeMeleeDefenderRoll,
  executeShootingAttackRoll,
  executeShootingDefenseRoll,
  getBestMeleeWeapon,
} from '../engine/combat';
import {
  activateOrTogglePloy,
  advanceTurnAfterActivation,
  applyDamageToOperative,
  commitStrategyPhaseToFirefight,
  computeMatchAdvantage,
  confirmDeploymentPhase,
  confirmInitiativeChoice,
  createInitialGameState,
  cycleDeploymentFormation,
  declareOperativeOrder,
  executeSingleAiActivation,
  getTotalVp,
  performEquipmentAction,
  performObjectiveMissionAction,
  performUniqueActionImmediate,
  repositionDeploymentOperative,
  resignOrDrawMatch,
  resolvePostActionLifecycle,
  rollInitiativeDice,
  scoreEndOfTurningPointAndAdvance,
  setTeamDeploymentOrder,
  switchOperativeBuildingFloor,
  toggleHatchwayDoor,
} from '../engine/gameLogic';
import {
  ENDGAME_PUZZLES,
  getRankInfoFromElo,
} from '../data/matchmaking';

describe('MVP Content & Roster Completeness', () => {
  it('provides 8 distinct factions and 9 complete rosters including dual Space Wolves variants and Armageddon box teams', () => {
    expect(FACTION_GROUPS.length).toBeGreaterThanOrEqual(8);
    expect(ALL_ROSTERS.length).toBe(9);

    const swGroup = FACTION_GROUPS.find((g) => g.id === 'space_wolves');
    expect(swGroup).toBeDefined();
    expect(swGroup!.rosters.map((r) => r.id)).toEqual([
      'sw_wolf_scouts',
      'sw_strike_pack',
    ]);

    for (const roster of ALL_ROSTERS) {
      expect(roster.operatives.length).toBeGreaterThanOrEqual(6);
      expect(roster.ploys.length).toBe(roster.id === 'ork_nobz_mob' ? 8 : 4);
      for (const op of roster.operatives) {
        expect(op.wounds).toBeGreaterThan(0);
        expect(op.weapons.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('provides 4 themed Killzones (including 6 Armageddon maps = 9 total), 6 Crit Ops, 10 Tac Ops, and 6 Universal Equipment cards', () => {
    expect(KILLZONES.length).toBe(9);
    expect(CRIT_OPS.length).toBe(6);
    expect(TAC_OPS.length).toBe(10);
    expect(EQUIPMENT_CARDS.length).toBe(6);
  });
});

describe('Opening Deployment, Initiative Roll-Off, 4-Step Dice & Anti-Soft-Lock', () => {
  it('supports manual Opening Deployment inside 4" Drop Zone, formation cycling, and Initiative Roll-Off', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });

    // 1. Starts in interactive Opening Deployment phase
    expect(st.phase).toBe('deployment');
    const leaderUid = st.operatives[0].uid;

    // Reposition inside South 4" Drop Zone (y: 26..30) succeeds cleanly
    st = repositionDeploymentOperative(st, leaderUid, 7.8, 28.6);
    const movedOp = st.operatives.find((o) => o.uid === leaderUid)!;
    expect(movedOp.x).toBeCloseTo(7.8, 1);
    expect(movedOp.y).toBeCloseTo(28.6, 1);

    // Reposition outside Drop Zone (e.g. y = 14.0 midfield) is rejected
    st = repositionDeploymentOperative(st, leaderUid, 11.0, 14.0);
    expect(st.operatives.find((o) => o.uid === leaderUid)!.y).toBeGreaterThanOrEqual(26.0);

    // Cycle recommended tactical formations cleanly
    st = cycleDeploymentFormation(st, 'player');
    expect(st.deploymentPresetIndex).toBe(1);

    // Confirm deployment -> enters Strategy phase with undecided Initiative
    st = confirmDeploymentPhase(st);
    expect(st.phase).toBe('strategy');
    expect(st.strategyInfo.rolled).toBe(false);
    expect(st.strategyInfo.decided).toBe(false);

    st = rollInitiativeDice(st, false);
    expect(st.strategyInfo.rolled).toBe(true);
    expect(st.strategyInfo.decided).toBe(false);
    expect(st.strategyInfo.playerRoll).toBeGreaterThanOrEqual(1);
    expect(st.strategyInfo.enemyRoll).toBeGreaterThanOrEqual(1);
    expect(st.strategyInfo.winnerSide).toBeTruthy();

    // Test Wolf Scouts Pack Leader free reroll
    const enemyRollBefore = st.strategyInfo.enemyRoll;
    st = rollInitiativeDice(st, true);
    expect(st.strategyInfo.rerollUsed).toBe(true);
    if (!st.strategyInfo.tieBreakNote) {
      expect(st.strategyInfo.enemyRoll).toBe(enemyRollBefore);
    }

    // Choose to let opponent go first ('enemy')
    st = confirmInitiativeChoice(st, 'enemy');
    expect(st.strategyInfo.decided).toBe(true);
    expect(st.initiativeSide).toBe('enemy');

    st = commitStrategyPhaseToFirefight(st);
    expect(st.phase).toBe('firefight');
    expect(st.activeTurnSide).toBe('enemy');
  });

  it('prevents soft-lock when active operative dies in melee retaliation with remaining AP, and records clear gameOverReason on wipeout', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });
    st = confirmInitiativeChoice(rollInitiativeDice(confirmDeploymentPhase(st), false), 'player');
    st = commitStrategyPhaseToFirefight(st);

    // Simulate exact screenshot bug: Fangbearer has 2/3 AP left and gets slain (hp -> 0) in melee retaliation!
    const fang = st.operatives.find((o) => o.template.templateId === 'ws_fangbearer')!;
    st = {
      ...st,
      activeTurnSide: 'player',
      selectedOperativeId: fang.uid,
      operatives: st.operatives.map((o) =>
        o.uid === fang.uid ? { ...o, ap: 2, hp: 0, fangSaveUsed: true } : o
      ),
    };

    const recovered = resolvePostActionLifecycle(st, fang.uid);
    // Must automatically end dead Fangbearer's turn and rotate to Enemy!
    expect(recovered.activeTurnSide).toBe('enemy');
    const nextSelected = recovered.operatives.find(
      (o) => o.uid === recovered.selectedOperativeId
    );
    expect(nextSelected).toBeDefined();
    expect(nextSelected!.hp).toBeGreaterThan(0);

    // Simulate wiping out all enemy operatives mid-activation -> immediate gameover with explicit reason!
    const wipedEnemyState = {
      ...recovered,
      operatives: recovered.operatives.map((o) =>
        o.side === 'enemy' ? { ...o, hp: 0 } : o
      ),
    };
    const ended = resolvePostActionLifecycle(wipedEnemyState, recovered.operatives[0].uid);
    expect(ended.screen).toBe('gameover');
    expect(ended.gameOverReason).toBe('wipeout_enemy');
    expect(ended.gameOverSummary).toContain('全员阵亡');
  });

  it('executes 4-step Shooting (confirm_target -> roll_attack -> roll_defense -> settled) and 4-step Melee (confirm_target -> roll_attacker -> roll_defender -> duel)', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });
    st = confirmInitiativeChoice(rollInitiativeDice(st, false), 'player');
    st = commitStrategyPhaseToFirefight(st);

    const shooter = { ...st.operatives[0], x: 10, y: 22, order: 'engage' as const };
    const defender = {
      ...st.operatives.find((o) => o.side === 'enemy')!,
      x: 10,
      y: 14,
      order: 'engage' as const,
    };
    const rangedWep = shooter.template.weapons.find((w) => w.type === 'ranged')!;
    const tp = evaluateShootingTarget(
      shooter,
      defender,
      rangedWep,
      st.killzone,
      [shooter, defender],
      st.zoneTokens
    );

    // Step 1: Preview without rolling dice
    const s1 = createShootingPreview(
      shooter,
      defender,
      rangedWep,
      tp,
      1,
      st.player,
      st.enemy,
      [shooter, defender],
      st.zoneTokens
    );
    expect(s1.stage).toBe('confirm_target');
    expect(s1.expectedAttackDice).toBe(rangedWep.attacks);
    expect(s1.attackDice.length).toBe(0);
    expect(s1.defenseDice.length).toBe(0);

    // Step 2: Manual Attack Roll
    const s2 = executeShootingAttackRoll(
      s1,
      shooter,
      defender,
      st.player,
      st.enemy,
      [shooter, defender],
      st.zoneTokens
    );
    expect(s2.stage).toBe('roll_defense');
    expect(s2.attackDice.length).toBe(s1.expectedAttackDice);
    expect(s2.defenseDice.length).toBe(0);

    // Step 3 & 4: Manual Defense Roll -> Settled (including Plague Marine DR rolls if totalDamage > 0)
    const s3 = executeShootingDefenseRoll(
      s2,
      defender,
      st.player,
      st.enemy,
      st.zoneTokens
    );
    expect(s3.stage).toBe('settled');
    expect(s3.defenseDice.length).toBe(s3.expectedDefenseDice);
    if (s3.totalDamage > 0) {
      expect(s3.drRolls?.length).toBe(s3.totalDamage);
    }

    // Melee 4-step verification
    const meleeWep = getBestMeleeWeapon(shooter);
    const m1 = createMeleePreview(
      shooter,
      defender,
      meleeWep,
      st.player,
      st.enemy,
      [shooter, defender],
      st.zoneTokens
    );
    expect(m1.stage).toBe('confirm_target');
    expect(m1.attackerRawRolls.length).toBe(0);

    const m2 = executeMeleeAttackerRoll(
      m1,
      shooter,
      defender,
      st.player,
      st.enemy,
      [shooter, defender],
      st.zoneTokens
    );
    expect(m2.stage).toBe('roll_defender');
    expect(m2.attackerRawRolls.length).toBe(m1.atkExpectedDice);
    expect(m2.defenderRawRolls.length).toBe(0);

    const m3 = executeMeleeDefenderRoll(
      m2,
      shooter,
      defender,
      st.player,
      st.enemy,
      [shooter, defender],
      st.zoneTokens
    );
    expect(m3.stage).toBe('duel');
    expect(m3.defenderRawRolls.length).toBe(m1.defExpectedDice);
  });
});

describe('Free Inch-Ruler Movement, Doors, Breaching, Fall Back & Elemental Storm', () => {
  it('supports continuous inch movement, Vantage climb cost, and Climbing Gear exemption', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_ANGELS_OF_DEATH,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0], // Volkus
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[6],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
      playerEquipment: [],
    });
    st = commitStrategyPhaseToFirefight(st);

    const mover = { ...st.operatives[0], x: 6.5, y: 24.0 };
    // Climb onto South Vantage deck (x: 5.2..9.4, y: 20.2..23.2)
    const withoutGear = computeFreeMovePreview(
      mover,
      6.8,
      21.5,
      'move',
      st.killzone,
      st.operatives,
      st.zoneTokens,
      0,
      []
    );
    expect(withoutGear.onVantage).toBe(true);
    expect(withoutGear.climbPenaltyInches).toBeGreaterThan(0);

    const withGear = computeFreeMovePreview(
      mover,
      6.8,
      21.5,
      'move',
      st.killzone,
      st.operatives,
      st.zoneTokens,
      0,
      ['eq_climbing_rope']
    );
    expect(withGear.climbPenaltyInches).toBe(0);
    expect(withGear.totalInches).toBeLessThan(withoutGear.totalInches);
  });

  it('allows Wolf Scouts to Charge while Concealed inside 6" Elemental Storm, and blocks outside Storm', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });
    st = commitStrategyPhaseToFirefight(st);

    // Place enemy inside Player's Storm (center 11.0, 18.5, radius 6)
    const scout = { ...st.operatives[0], x: 11.0, y: 23.0, order: 'conceal' as const };
    const enemyInStorm = {
      ...st.operatives.find((o) => o.side === 'enemy')!,
      x: 11.0,
      y: 18.0,
    };
    const ops = [scout, enemyInStorm];

    const chargeInStorm = computeFreeMovePreview(
      scout,
      11.0,
      19.1,
      'charge',
      st.killzone,
      ops,
      st.zoneTokens
    );
    expect(chargeInStorm.valid).toBe(true);

    // Now test without Storm: Conceal Charge should be rejected for Wolf Scout
    const chargeNoStorm = computeFreeMovePreview(
      scout,
      11.0,
      19.1,
      'charge',
      st.killzone,
      ops,
      []
    );
    expect(chargeNoStorm.valid).toBe(false);
  });

  it('handles Gallowdark Hatchway doors, Ork Breacha Boy wall-breaching, and 2AP Fall Back', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_KOMMANDOS,
      enemyRoster: ROSTER_HUNTER_CLADE,
      killzone: KILLZONES[1], // Gallowdark
      critOp: CRIT_OPS[1],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'tac',
      enemyPrimaryOp: 'crit',
    });
    st = commitStrategyPhaseToFirefight(st);

    const breacha = st.operatives.find((o) => o.template.templateId === 'ork_breacha')!;
    const regularBoy = st.operatives.find((o) => o.template.templateId === 'ork_boy_1')!;

    // Position both south of solid Gallowdark bulkhead wall (y=20.0, x=9.0)
    const bPos = { ...breacha, x: 9.5, y: 21.6 };
    const rPos = { ...regularBoy, x: 9.5, y: 21.6 };

    const breachMove = computeFreeMovePreview(
      bPos,
      9.5,
      18.2,
      'move',
      st.killzone,
      [bPos],
      []
    );
    expect(breachMove.valid).toBe(true);

    const blockedMove = computeFreeMovePreview(
      rPos,
      9.5,
      18.2,
      'move',
      st.killzone,
      [rPos],
      []
    );
    // Regular boy cannot walk straight through solid bulkhead when doors are closed!
    expect(blockedMove.valid).toBe(false);

    // Open South-West Door (gd_door_sw at x=4.8..7.2, y=20.0)
    const boyAtDoor = { ...regularBoy, x: 6.0, y: 21.2, ap: 2 };
    st = {
      ...st,
      operatives: st.operatives.map((o) => (o.uid === boyAtDoor.uid ? boyAtDoor : o)),
    };
    st = toggleHatchwayDoor(st, boyAtDoor.uid, 'gd_door_sw');
    const doorAfter = st.killzone.terrains.find((t) => t.id === 'gd_door_sw')!;
    expect(doorAfter.isOpen).toBe(true);

    // Test 2AP Fall Back when locked in 1" Control Range
    const enemyCloser = {
      ...st.operatives.find((o) => o.side === 'enemy')!,
      x: 6.0,
      y: 20.0,
    };
    const lockedBoy = { ...boyAtDoor, x: 6.0, y: 21.5, ap: 2 };
    const normalMoveBlocked = computeFreeMovePreview(
      lockedBoy,
      6.0,
      24.5,
      'move',
      st.killzone,
      [lockedBoy, enemyCloser],
      []
    );
    expect(normalMoveBlocked.valid).toBe(false);

    const fallBackOk = computeFreeMovePreview(
      lockedBoy,
      6.0,
      24.5,
      'fall_back',
      st.killzone,
      [lockedBoy, enemyCloser],
      []
    );
    expect(fallBackOk.valid).toBe(true);
  });
});

describe('Line of Sight, Cover, Vantage, Silent, Smoke & Combat Resolution', () => {
  it('enforces Conceal + Cover, Vantage breaking Light Conceal, Silent shooting, and Smoke Obscuring', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PATHFINDERS,
      killzone: KILLZONES[0], // Volkus
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });
    st = commitStrategyPhaseToFirefight(st);

    const frosteye = {
      ...st.operatives.find((o) => o.template.templateId === 'ws_frosteye')!,
      x: 11.0,
      y: 23.0,
      order: 'conceal' as const,
    };
    const silentGun = frosteye.template.weapons[0];

    // Target hiding in Conceal right behind midfield light barricade (x=10.0..12.2, y=17.3..18.05 -> put enemy at y=16.7, shooter at y=23.0)
    const concealedTarget = {
      ...st.operatives.find((o) => o.side === 'enemy')!,
      x: 11.0,
      y: 16.7,
      order: 'conceal' as const,
    };

    const groundCheck = evaluateShootingTarget(
      frosteye,
      concealedTarget,
      silentGun,
      st.killzone,
      [frosteye, concealedTarget],
      []
    );
    expect(groundCheck.valid).toBe(false);

    // Put Frosteye on South Vantage (x=6.8, y=21.5) -> Vantage breaks Light Conceal AND Silent shoots while Concealed!
    const vantageFrosteye = { ...frosteye, x: 7.0, y: 21.5 };
    const lightTargetForVantage = {
      ...concealedTarget,
      x: 4.2,
      y: 15.8, // behind vk_crate_a (x=3.3..5.1, y=16.4..17.3)
    };
    const vantageCheck = evaluateShootingTarget(
      vantageFrosteye,
      lightTargetForVantage,
      silentGun,
      st.killzone,
      [vantageFrosteye, lightTargetForVantage],
      []
    );
    expect(vantageCheck.valid).toBe(true);
    expect(vantageCheck.vantageBreaksConceal).toBe(true);

    // Throw Smoke Grenade between shooter and target -> target becomes Obscured!
    st = performEquipmentAction(
      {
        ...st,
        operatives: st.operatives.map((o) =>
          o.uid === vantageFrosteye.uid ? { ...vantageFrosteye, ap: 3 } : o
        ),
      },
      vantageFrosteye.uid,
      'eq_smoke_grenade',
      5.6,
      18.6
    );
    const smokeCheck = evaluateShootingTarget(
      vantageFrosteye,
      { ...lightTargetForVantage, order: 'engage' },
      silentGun,
      st.killzone,
      [vantageFrosteye, lightTargetForVantage],
      st.zoneTokens
    );
    expect(smokeCheck.valid).toBe(true);
    expect(smokeCheck.obscured).toBe(true);
  });

  it('resolves Shooting, Melee Strike/Parry Duels, and Fangbearer Morkai life-save cleanly', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_SW_STRIKE_PACK,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[2], // Fenrisian Rig
      critOp: CRIT_OPS[2], // Loot
      playerTacOp: TAC_OPS[2],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'kill',
      enemyPrimaryOp: 'crit',
    });
    st = commitStrategyPhaseToFirefight(st);

    const wgLeader = st.operatives[0];
    const plagueChamp = st.operatives.find((o) => o.side === 'enemy')!;

    // Melee Duel resolution
    const duel = createMeleeDuel(
      { ...wgLeader, hasChargedThisTurn: true },
      plagueChamp,
      getBestMeleeWeapon(wgLeader),
      st.player,
      st.enemy,
      st.operatives,
      st.zoneTokens
    );
    const finishedDuel = autoCompleteMeleeDuel(
      duel,
      wgLeader,
      plagueChamp,
      st.player,
      st.enemy
    );
    expect(finishedDuel.finished).toBe(true);

    // Test Wolf Scouts Fangbearer Morkai Vigil life-save within 3"
    let wsState = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });
    const fang = wsState.operatives.find(
      (o) => o.template.templateId === 'ws_fangbearer'
    )!;
    const skjald = wsState.operatives.find(
      (o) => o.template.templateId === 'ws_skjald'
    )!;
    wsState = {
      ...wsState,
      operatives: wsState.operatives.map((o) =>
        o.uid === fang.uid
          ? { ...o, x: 10.0, y: 25.0 }
          : o.uid === skjald.uid
          ? { ...o, x: 11.2, y: 25.0 }
          : o
      ),
    };
    const lethalRes = applyDamageToOperative(wsState, skjald.uid, 99);
    expect(lethalRes.savedByFang).toBe(true);
    expect(lethalRes.killed).toBe(false);
    expect(
      lethalRes.nextState.operatives.find((o) => o.uid === skjald.uid)!.hp
    ).toBe(1);

    // Test Shooting Sequence creation & Skjald Call the Storm unique action
    const stormMoved = performUniqueActionImmediate(
      lethalRes.nextState,
      skjald.uid,
      'call_storm',
      11.0,
      15.0
    );
    const stormTok = stormMoved.zoneTokens.find(
      (z) => z.type === 'storm' && z.owner === 'player'
    )!;
    expect(stormTok.x).toBe(11.0);
    expect(stormTok.y).toBe(15.0);

    const gunner = ROSTER_SW_STRIKE_PACK.operatives.find(
      (o) => o.templateId === 'sw_grey_hunter'
    )!;
    const gunnerInst = {
      ...st.operatives[0],
      template: gunner,
      order: 'engage' as const,
      x: 10,
      y: 20,
    };
    const targetInst = { ...plagueChamp, x: 10, y: 12, order: 'engage' as const };
    const tp = evaluateShootingTarget(
      gunnerInst,
      targetInst,
      gunner.weapons[0],
      st.killzone,
      [gunnerInst, targetInst],
      []
    );
    const seq = createShootingSequence(
      gunnerInst,
      targetInst,
      gunner.weapons[0],
      tp,
      st.player,
      st.enemy,
      [gunnerInst, targetInst],
      []
    );
    expect(seq.attackDice.length).toBe(4);
  });
});

describe('Full 4-Turning-Point Battle Lifecycle & Counteract Simulation', () => {
  it('completes a full 4-Turning-Point match (Wolf Scouts 6-man vs Ork Kommandos 8-man with Counteract) through to Battle Report', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_KOMMANDOS,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[2], // Loot
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[2],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
    });

    let sawCounteract = false;
    let safetySteps = 0;

    while (st.screen !== 'gameover' && safetySteps < 200) {
      safetySteps++;
      if (st.phase === 'deployment') {
        st = confirmDeploymentPhase(st);
        continue;
      }
      if (st.phase === 'strategy') {
        st = commitStrategyPhaseToFirefight(st);
        continue;
      }

      if (st.isCounteractWindow) {
        sawCounteract = true;
      }

      if (st.activeTurnSide === 'enemy') {
        st = executeSingleAiActivation(st);
      } else {
        const activePlayerOp = st.operatives.find(
          (o) => o.uid === st.selectedOperativeId
        );
        if (!activePlayerOp) break;
        // Move player operative slightly toward objective B and perform Loot if on objective, then end activation
        if (activePlayerOp.ap >= 1 && !activePlayerOp.isCounteracting) {
          const ny = Math.max(15.0, activePlayerOp.y - 3.5);
          st = {
            ...st,
            operatives: st.operatives.map((o) =>
              o.uid === activePlayerOp.uid ? { ...o, x: 11.0, y: ny, ap: o.ap - 1 } : o
            ),
          };
          if (ny <= 15.5 && activePlayerOp.ap >= 2 && !activePlayerOp.template.isBeastOrDrone) {
            st = performObjectiveMissionAction(st, activePlayerOp.uid, 'B');
          }
        }
        st = advanceTurnAfterActivation(
          st,
          activePlayerOp.uid,
          st.isCounteractWindow
        );
      }
    }

    expect(st.screen).toBe('gameover');
    expect(st.phase).toBe('battle_end');
    expect(st.gameOverReason).toBeDefined();
    expect(st.gameOverSummary?.length).toBeGreaterThan(10);
    expect(sawCounteract).toBe(true);
    expect(getTotalVp(st.player)).toBeGreaterThanOrEqual(0);
    expect(getTotalVp(st.player)).toBeLessThanOrEqual(21);
    expect(getTotalVp(st.enemy)).toBeGreaterThanOrEqual(0);
    expect(getTotalVp(st.enemy)).toBeLessThanOrEqual(21);
  });

  it('provides rich range, AoE, and tactical explanations for all Equipment, Specialist Traps, and Zone Tokens', () => {
    for (const eq of EQUIPMENT_CARDS) {
      const meta = getEquipmentRichMeta(eq.id);
      expect(meta.shortSpec.length).toBeGreaterThan(4);
      expect(meta.howToUse.length).toBeGreaterThan(12);
    }

    const smokeMeta = getEquipmentRichMeta('eq_smoke_grenade');
    expect(smokeMeta.castRangeInches).toBe(6);
    expect(smokeMeta.aoeRadiusInches).toBe(2.5);
    expect(smokeMeta.card.summary).toContain('遮蔽');

    const trapmaster = ROSTER_WOLF_SCOUTS.operatives.find(
      (o) => o.templateId === 'ws_trapmaster'
    )!;
    const mineMeta = getUniqueActionRichMeta(trapmaster.uniqueActions[0]);
    expect(mineMeta.castRangeInches).toBe(4);
    expect(mineMeta.aoeRadiusInches).toBe(1.8);
    expect(mineMeta.limitLabel).toContain('每局');
    expect(getOperativeWargearTags(trapmaster)[0]).toContain('布设电磁雷');

    const mineRule = getZoneTokenRuleInfo({
      id: 'mine_test',
      type: 'haywire_mine',
      owner: 'player',
      x: 11,
      y: 16,
      radius: 1.8,
      label: '⚡电磁脉冲雷',
    });
    expect(mineRule.title).toContain('诡雷');
    expect(mineRule.desc).toContain('APL');
  });
});

describe('Pre-Game D6 Roll, Per-Operative Wargear Configurator & Conceal/Engage Balance', () => {
  it('resolves all D6 faces (1..6) deterministically for Killzone Map and Crit Op Mission', () => {
    expect(resolveKillzoneFromD6(1)).toBe('volkus');
    expect(resolveKillzoneFromD6(2)).toBe('volkus');
    expect(resolveKillzoneFromD6(3)).toBe('gallowdark');
    expect(resolveKillzoneFromD6(4)).toBe('fenris_rig');
    expect(resolveKillzoneFromD6(5)).toBe('armageddon');
    expect(resolveKillzoneFromD6(6)).toBe('armageddon');

    expect(resolveCritOpFromD6(1)).toBe('transmission');
    expect(resolveCritOpFromD6(2)).toBe('secure');
    expect(resolveCritOpFromD6(3)).toBe('loot');
    expect(resolveCritOpFromD6(4)).toBe('extraction');
    expect(resolveCritOpFromD6(5)).toBe('signal_pulse');
    expect(resolveCritOpFromD6(6)).toBe('sequence_code');
  });

  it('preserves Wolf Scouts & Strike Pack defaults when uncustomized, and applies per-operative Ork Kommandos & Space Wolves wargear', () => {
    const uncustomizedScouts = applySquadCustomizationsToRoster(ROSTER_WOLF_SCOUTS, {});
    expect(uncustomizedScouts.operatives.map((o) => o.weapons[0].id)).toEqual(
      ROSTER_WOLF_SCOUTS.operatives.map((o) => o.weapons[0].id)
    );

    const uncustomizedStrike = applySquadCustomizationsToRoster(ROSTER_SW_STRIKE_PACK, {});
    expect(uncustomizedStrike.operatives.map((o) => o.weapons[0].id)).toEqual(
      ROSTER_SW_STRIKE_PACK.operatives.map((o) => o.weapons[0].id)
    );

    // Ork Kommandos expose 6 personal wargear items for ranged+melee Nob, and 5 for melee-only Breacha Boy
    const nobOrig = ROSTER_KOMMANDOS.operatives.find(
      (o) => o.templateId === 'ork_nob'
    )!;
    const breachaOrig = ROSTER_KOMMANDOS.operatives.find(
      (o) => o.templateId === 'ork_breacha'
    )!;
    expect(
      getAvailablePersonalWargearForOperative('kommandos', nobOrig).length
    ).toBe(6);
    expect(
      getAvailablePersonalWargearForOperative('kommandos', breachaOrig).length
    ).toBe(5);

    const customOrkCfg = {
      ork_breacha: {
        personalGearIds: ['ork_dynamite'],
        initialOrder: 'conceal' as const,
      },
      ork_snipa: {
        personalGearIds: ['ork_grapnel'],
        initialOrder: 'conceal' as const,
      },
      ork_rokkit: {
        personalGearIds: ['ork_extra_choppa'],
        initialOrder: 'engage' as const,
      },
    };
    expect(getTotalSpentPersonalEp(ROSTER_KOMMANDOS, customOrkCfg)).toBe(4);

    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_KOMMANDOS,
      enemyRoster: ROSTER_PATHFINDERS,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
      playerSquadCustom: customOrkCfg,
    });

    const breachaOp = st.operatives.find(
      (o) => o.template.templateId === 'ork_breacha'
    )!;
    const snipaOp = st.operatives.find(
      (o) => o.template.templateId === 'ork_snipa'
    )!;
    const rokkitOp = st.operatives.find(
      (o) => o.template.templateId === 'ork_rokkit'
    )!;

    expect(
      breachaOp.template.uniqueActions.some((u) => u.id === 'ua_ork_dynamite')
    ).toBe(true);
    expect(snipaOp.template.move).toBe(7); // 6" + 1" Grapnel
    expect(
      rokkitOp.template.weapons.some((w) => w.id === 'ork_eq_choppa_wep')
    ).toBe(true);
    expect(rokkitOp.order).toBe('engage');
    expect(breachaOp.order).toBe('conceal');

    // Execute Dynamite AoE action in Firefight
    st = commitStrategyPhaseToFirefight(confirmDeploymentPhase(st));
    const targetEnemy = st.operatives.find((o) => o.side === 'enemy')!;
    st = {
      ...st,
      operatives: st.operatives.map((o) =>
        o.uid === breachaOp.uid
          ? { ...o, x: 11, y: 18 }
          : o.uid === targetEnemy.uid
          ? { ...o, x: 11, y: 14.5 }
          : o
      ),
    };
    const hpBefore = st.operatives.find((o) => o.uid === targetEnemy.uid)!.hp;
    st = performUniqueActionImmediate(
      st,
      breachaOp.uid,
      'ua_ork_dynamite',
      11,
      14.5
    );
    const hpAfter = st.operatives.find((o) => o.uid === targetEnemy.uid)!.hp;
    expect(hpBefore - hpAfter).toBeGreaterThanOrEqual(5);
  });

  it('protects Space Wolves on Turn 1 with Conceal + Drop Zone cover, grants 6" Elemental Storm ranged obscuring, and locks Order after spending AP', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_SW_STRIKE_PACK,
      enemyRoster: ROSTER_PATHFINDERS,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[2],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'kill',
      enemyPrimaryOp: 'crit',
    });

    // 1. All Space Wolves default to Conceal behind Drop Zone cover on Turn 1
    const playerOps = st.operatives.filter((o) => o.side === 'player');
    expect(playerOps.every((o) => o.order === 'conceal')).toBe(true);

    const enemyRailgunner = {
      ...st.operatives.find((o) => o.template.templateId === 'tau_rail')!,
      order: 'engage' as const,
    };
    const railWep = enemyRailgunner.template.weapons[0];

    // Flat-ground cross-map shot from Enemy Drop Zone MUST be invalid against Concealed Space Wolves behind Drop Zone cover!
    for (const swOp of playerOps) {
      const check = evaluateShootingTarget(
        enemyRailgunner,
        swOp,
        railWep,
        st.killzone,
        st.operatives,
        st.zoneTokens
      );
      expect(check.inCover).toBe(true);
      expect(check.valid).toBe(false);
    }

    // 2. Team-wide deployment order helper works in deployment phase
    st = setTeamDeploymentOrder(st, 'player', 'engage');
    expect(
      st.operatives.filter((o) => o.side === 'player').every((o) => o.order === 'engage')
    ).toBe(true);
    st = setTeamDeploymentOrder(st, 'player', 'conceal');

    // 3. In Firefight, declareOperativeOrder works at full AP and locks once AP < maxAp
    st = confirmInitiativeChoice(
      rollInitiativeDice(confirmDeploymentPhase(st), false),
      'player'
    );
    st = commitStrategyPhaseToFirefight(st);
    const leader = st.operatives.find((o) => o.side === 'player')!;
    st = declareOperativeOrder(st, leader.uid, 'engage');
    expect(st.operatives.find((o) => o.uid === leader.uid)!.order).toBe('engage');
    expect(
      st.operatives.find((o) => o.uid === leader.uid)!.orderDeclaredThisActivation
    ).toBe(true);

    // Spend 1 AP -> order cannot be flipped back mid-activation!
    st = {
      ...st,
      operatives: st.operatives.map((o) =>
        o.uid === leader.uid ? { ...o, ap: o.maxAp - 1 } : o
      ),
    };
    st = declareOperativeOrder(st, leader.uid, 'conceal');
    expect(st.operatives.find((o) => o.uid === leader.uid)!.order).toBe('engage');

    // 4. Space Wolves 6" Elemental Storm grants ranged Obscured beyond 2.5"
    const stormScoutState = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PATHFINDERS,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });
    const swInStorm = {
      ...stormScoutState.operatives[0],
      x: 11.0,
      y: 18.5, // inside 6" storm
      order: 'engage' as const,
    };
    const distantShooter = {
      ...stormScoutState.operatives.find(
        (o) => o.template.templateId === 'tau_rail'
      )!,
      x: 11.0,
      y: 8.0, // unlimited range Rail Rifle with unobstructed sightline
      order: 'engage' as const,
    };
    const stormCheck = evaluateShootingTarget(
      distantShooter,
      swInStorm,
      distantShooter.template.weapons[0],
      stormScoutState.killzone,
      [swInStorm, distantShooter],
      stormScoutState.zoneTokens
    );
    expect(stormCheck.valid).toBe(true);
    expect(stormCheck.obscured).toBe(true);
  });

  it('provides distinct Faction Equipment for all 6 factions, unified 4 EP Squad Equipment math, and 100% Q-version Chibi sprite coverage', () => {
    for (const fg of FACTION_GROUPS) {
      const fPool = getFactionEquipmentPool(fg.id);
      expect(fPool.length).toBeGreaterThanOrEqual(4);
      expect(HD_FACTION_HERO_URLS[fg.id]).toMatch(/^data:image\/webp;base64,/);
    }

    for (const roster of ALL_ROSTERS) {
      for (const op of roster.operatives) {
        expect(HD_OPERATIVE_SPRITE_URLS[op.sprite]).toMatch(
          /^data:image\/webp;base64,/
        );
      }
    }

    const totalEp = getTotalSquadEpSpent(
      ROSTER_KOMMANDOS,
      { ork_breacha: { personalGearIds: ['ork_dynamite'] } },
      2 // 2 universal equipment items (1 EP each) + 2 EP dynamite = 4 EP
    );
    expect(totalEp).toBe(4);
  });
});



describe('Space Wolves Exclusive Relics & Chess/Go Competitive Match Architecture', () => {
  it('assigns Purity Seal and Wolfteeth Necklace exclusively to Space Wolves rather than Universal Equipment', () => {
    // Universal Equipment shelf must be faction-neutral (Comms & Ammo Cache) and NOT contain Space Wolves relics
    for (const eq of EQUIPMENT_CARDS) {
      expect(eq.name).not.toContain('狼牙项链');
      expect(eq.name).not.toContain('纯洁圣印');
    }
    const commsCard = EQUIPMENT_CARDS.find((c) => c.id === 'eq_purity_talisman')!;
    expect(commsCard.name).toContain('战术通讯');

    // Space Wolves exclusive Faction Equipment contains Fenrisian Wolfteeth Necklace & Russ Purity Seal
    const swPool = getFactionEquipmentPool('space_wolves');
    expect(swPool.some((g) => g.id === 'sw_wolfteeth_necklace')).toBe(true);
    expect(swPool.some((g) => g.id === 'sw_purity_seal')).toBe(true);

    // Other factions do NOT get Space Wolves Wolfteeth Necklace or Purity Seal
    for (const fg of FACTION_GROUPS.filter((f) => f.id !== 'space_wolves')) {
      const otherPool = getFactionEquipmentPool(fg.id);
      expect(otherPool.some((g) => g.id === 'sw_wolfteeth_necklace')).toBe(false);
      expect(otherPool.some((g) => g.id === 'sw_purity_seal')).toBe(false);
    }

    // Applying Wolfteeth Necklace + Purity Seal to Space Wolves operatives boosts stats & grants Balanced rule
    const customizedSw = applySquadCustomizationsToRoster(ROSTER_WOLF_SCOUTS, {
      ws_pack_leader: { personalGearIds: ['sw_wolfteeth_necklace'] },
      ws_trapmaster: { personalGearIds: ['sw_purity_seal'] },
    });
    const leader = customizedSw.operatives.find(
      (o) => o.templateId === 'ws_pack_leader'
    )!;
    const trapmaster = customizedSw.operatives.find(
      (o) => o.templateId === 'ws_trapmaster'
    )!;
    expect(leader.weapons.every((w) => w.rules.includes('balanced'))).toBe(true);
    expect(trapmaster.wounds).toBe(14); // 13 (official KT3E) + 1 from sw_purity_seal
  });

  it('builds all 3 Chess-style Tactical Endgame Puzzles cleanly and resolves instant puzzle victory', () => {
    expect(ENDGAME_PUZZLES.length).toBe(3);

    // Puzzle 1: Storm Ambush -> slaying target railgunner immediately solves puzzle
    let p1 = ENDGAME_PUZZLES[0].buildState();
    expect(p1.phase).toBe('firefight');
    expect(p1.puzzleMeta?.id).toBe('puzzle_storm_ambush');
    const railTarget = p1.operatives.find(
      (o) => o.template.templateId === 'tau_rail'
    )!;
    const leader1 = p1.operatives.find((o) => o.side === 'player')!;
    p1 = applyDamageToOperative(p1, railTarget.uid, 99, leader1.uid).nextState;
    p1 = resolvePostActionLifecycle(p1, leader1.uid);
    expect(p1.screen).toBe('gameover');
    expect(p1.gameOverReason).toBe('puzzle_solved');

    // Puzzle 2: Breacha Boy + Heavy Dynamite builds cleanly with ua_ork_dynamite equipped
    const p2 = ENDGAME_PUZZLES[1].buildState();
    expect(p2.puzzleMeta?.id).toBe('puzzle_breacha_dynamite');
    const breacha2 = p2.operatives.find(
      (o) => o.template.templateId === 'ork_breacha'
    )!;
    expect(
      breacha2.template.uniqueActions.some((u) => u.id === 'ua_ork_dynamite')
    ).toBe(true);

    // Puzzle 3: Smoke Clutch -> transmitting objective B immediately solves puzzle
    let p3 = ENDGAME_PUZZLES[2].buildState();
    expect(p3.puzzleMeta?.id).toBe('puzzle_smoke_clutch');
    const captain = p3.operatives.find(
      (o) => o.template.templateId === 'sm_captain'
    )!;
    // Move Captain onto Objective B (11.0, 15.0) and perform objective action
    p3 = {
      ...p3,
      operatives: p3.operatives.map((o) =>
        o.uid === captain.uid ? { ...o, x: 11.0, y: 15.2 } : o
      ),
    };
    p3 = performObjectiveMissionAction(p3, captain.uid, 'B');
    p3 = resolvePostActionLifecycle(p3, captain.uid);
    expect(p3.screen).toBe('gameover');
    expect(p3.gameOverReason).toBe('puzzle_solved');
  });

  it('computes Go-style live positional win-rate, Chess resign/draw endings, Kyu/Dan ELO tiers, and AI lastMoveTrace', () => {
    expect(getRankInfoFromElo(1020).danLabel).toBe('9级');
    expect(getRankInfoFromElo(1200).danLabel).toBe('3级');
    expect(getRankInfoFromElo(1380).danLabel).toBe('三段');
    expect(getRankInfoFromElo(1680).danLabel).toBe('九段');

    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PATHFINDERS,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });

    const evenAdv = computeMatchAdvantage(st);
    expect(evenAdv.playerWinPct).toBeGreaterThanOrEqual(45);
    expect(evenAdv.playerWinPct).toBeLessThanOrEqual(55);

    // Agreed draw & Player resign
    const drawn = resignOrDrawMatch(st, 'agreed_draw');
    expect(drawn.screen).toBe('gameover');
    expect(drawn.gameOverReason).toBe('agreed_draw');

    const resigned = resignOrDrawMatch(st, 'resign_player');
    expect(resigned.screen).toBe('gameover');
    expect(resigned.gameOverReason).toBe('resign_player');
    expect(getTotalVp(resigned.enemy)).toBeGreaterThan(getTotalVp(resigned.player));

    // AI activation records lastMoveTrace when moving
    st = commitStrategyPhaseToFirefight(confirmDeploymentPhase(st));
    st = { ...st, activeTurnSide: 'enemy' };
    st = executeSingleAiActivation(st, false);
    expect(st.lastMoveTrace).toBeDefined();
    expect(st.lastMoveTrace?.side).toBe('enemy');
  });
});

describe('Per-Turn CP Economy, Multi-Ploy Stacking & 2.5D Two-Story Multi-Floor Engine', () => {
  it('awards +1/+1 CP in TP1, awards +1 CP to Initiative and +2 CP catch-up to Non-Initiative in TP2+, and supports stacking multiple Ploys + Strategy toggle refund', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PLAGUE_MARINES,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[6],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });

    // Wolf Scouts start at 3 CP (2 base + 1 Skjald Rune Prophecy); Plague Marines start at 2 CP
    expect(st.player.cp).toBe(3);
    expect(st.enemy.cp).toBe(2);

    st = confirmDeploymentPhase(st);
    st = rollInitiativeDice(st, false);
    st = confirmInitiativeChoice(st, 'player');

    // TP1: Both sides gain +1 CP -> Player 4 CP, Enemy 3 CP!
    expect(st.player.cp).toBe(4);
    expect(st.enemy.cp).toBe(3);
    expect(st.player.lastCpGain).toBe(1);
    expect(st.enemy.lastCpGain).toBe(1);

    // Strategy Phase: Player stacks TWO different Strategy Ploys in the same Turning Point!
    const stratPloys = st.player.roster.ploys.filter((p) => p.type === 'strategy');
    expect(stratPloys.length).toBeGreaterThanOrEqual(2);

    st = activateOrTogglePloy(st, stratPloys[0], 'player');
    st = activateOrTogglePloy(st, stratPloys[1], 'player');
    expect(st.player.activePloys).toEqual([stratPloys[0].id, stratPloys[1].id]);
    expect(st.player.cp).toBe(2);

    // Clicking an active Strategy Ploy again during Strategy Phase refunds its CP!
    st = activateOrTogglePloy(st, stratPloys[1], 'player');
    expect(st.player.activePloys).toEqual([stratPloys[0].id]);
    expect(st.player.cp).toBe(3);

    // Re-enable second Strategy Ploy, enter Firefight, and stack TWO Firefight Ploys in the same round!
    st = activateOrTogglePloy(st, stratPloys[1], 'player');
    st = commitStrategyPhaseToFirefight(st);
    const ffPloys = st.player.roster.ploys.filter((p) => p.type === 'firefight');
    st = activateOrTogglePloy(st, ffPloys[0], 'player');
    st = activateOrTogglePloy(st, ffPloys[1], 'player');
    expect(st.player.activePloys.length).toBe(4);
    expect(st.player.cp).toBe(0);

    // Advance to TP2 and give Enemy Initiative -> Enemy gets +1 CP, Player gets +2 CP catch-up!
    st = scoreEndOfTurningPointAndAdvance(st);
    expect(st.turningPoint).toBe(2);
    expect(st.player.cp).toBe(0); // Not double-awarded before Initiative confirmation!

    st = rollInitiativeDice(st, false);
    st = confirmInitiativeChoice(st, 'enemy');
    expect(st.player.cp).toBe(2);
    expect(st.player.lastCpGain).toBe(2);
  });

  it('supports active choice between 1F Indoor (0" climb) and 2F Vantage (+1.5" climb), separate 1F/2F base collision, and in-place 1AP floor switching', () => {
    let st = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: true,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_PATHFINDERS,
      killzone: KILLZONES[0], // Volkus South 2-story building: x=5.2..9.4, y=20.2..23.2
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[4],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
      playerEquipment: [],
    });
    st = commitStrategyPhaseToFirefight(confirmDeploymentPhase(st));

    const scout = { ...st.operatives[0], x: 7.0, y: 24.4, elevation: 1 as const, ap: 3 };

    // 1. Entering 1F Indoor costs 0" climb penalty and keeps operative off 2F Vantage!
    const enter1F = computeFreeMovePreview(
      scout,
      7.0,
      21.8,
      'move',
      st.killzone,
      [scout],
      [],
      0,
      [],
      1
    );
    expect(enter1F.valid).toBe(true);
    expect(enter1F.isTwoStoryBuildingAtDest).toBe(true);
    expect(enter1F.destElevation).toBe(1);
    expect(enter1F.onVantage).toBe(false);
    expect(enter1F.climbPenaltyInches).toBe(0);

    // 2. Entering 2F Upper Platform costs +1.5" climb penalty and grants Vantage!
    const climb2F = computeFreeMovePreview(
      scout,
      7.0,
      21.8,
      'move',
      st.killzone,
      [scout],
      [],
      0,
      [],
      2
    );
    expect(climb2F.valid).toBe(true);
    expect(climb2F.destElevation).toBe(2);
    expect(climb2F.onVantage).toBe(true);
    expect(climb2F.climbPenaltyInches).toBe(1.5);
    expect(climb2F.totalInches).toBeGreaterThan(enter1F.totalInches);

    // 3. Disallow overlapping base footprints across 1F and 2F so miniatures stay cleanly readable and never stack!
    const unitOn1F = { ...scout, x: 7.0, y: 21.8, elevation: 1 as const };
    const secondUnit = { ...st.operatives[1], x: 7.0, y: 24.4, elevation: 1 as const };
    expect(
      isValidStandingSpot(7.0, 21.8, secondUnit, st.killzone, [unitOn1F], false, 1).ok
    ).toBe(false);
    expect(
      isValidStandingSpot(7.0, 21.8, secondUnit, st.killzone, [unitOn1F], false, 2).ok
    ).toBe(false);
    expect(
      isValidStandingSpot(8.6, 21.8, secondUnit, st.killzone, [unitOn1F], false, 2).ok
    ).toBe(true);

    // 4. In-place 1AP ladder floor switch (1F -> 2F -> 1F) & underfoot description
    st = {
      ...st,
      operatives: st.operatives.map((o) => (o.uid === unitOn1F.uid ? unitOn1F : o)),
    };
    expect(getOperativeFloor(unitOn1F, st.killzone)).toBe(1);
    expect(isOperativeOnVantage(unitOn1F, st.killzone)).toBe(false);
    expect(
      describeUnderfootSpot(7.0, 21.8, 1, unitOn1F.template.baseSize, st.killzone)
    ).toContain('1F');

    st = switchOperativeBuildingFloor(st, unitOn1F.uid);
    const switchedUp = st.operatives.find((o) => o.uid === unitOn1F.uid)!;
    expect(getOperativeFloor(switchedUp, st.killzone)).toBe(2);
    expect(isOperativeOnVantage(switchedUp, st.killzone)).toBe(true);
    expect(switchedUp.ap).toBe(2);
  });

  it('supports symmetric 1P Blue and 2P Red custom wargear, stances, equipment, and sealed secret cards in Hotseat PVP', () => {
    const blueLeaderId = ROSTER_WOLF_SCOUTS.operatives[0].templateId;
    const redNobId = ROSTER_KOMMANDOS.operatives[0].templateId;
    const redFactionPool = getFactionEquipmentPool(ROSTER_KOMMANDOS.factionId);
    expect(redFactionPool.length).toBeGreaterThan(0);
    const redGearId = redFactionPool[0].id;

    const pvpState = createInitialGameState({
      mode: 'pvp',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: ROSTER_WOLF_SCOUTS,
      enemyRoster: ROSTER_KOMMANDOS,
      killzone: KILLZONES[1],
      critOp: CRIT_OPS[2],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[3],
      playerPrimaryOp: 'tac',
      enemyPrimaryOp: 'kill',
      playerEquipment: ['eq_smoke_grenade'],
      enemyEquipment: ['eq_med_stimms', 'eq_climbing_rope'],
      playerSquadCustom: {
        [blueLeaderId]: {
          initialOrder: 'engage',
          personalGearIds: ['wg_wolftooth_necklace'],
        },
      },
      enemySquadCustom: {
        [redNobId]: {
          initialOrder: 'engage',
          personalGearIds: [redGearId],
        },
      },
    });

    // Both sides start in Deployment with their Tac Ops strictly unrevealed and zero secret leaks in battleLog
    expect(pvpState.mode).toBe('pvp');
    expect(pvpState.phase).toBe('deployment');
    expect(pvpState.player.tacOpRevealed).toBe(false);
    expect(pvpState.enemy.tacOpRevealed).toBe(false);
    expect(pvpState.player.primaryOp).toBe('tac');
    expect(pvpState.enemy.primaryOp).toBe('kill');
    expect(
      pvpState.battleLog.some(
        (line) =>
          line.includes(pvpState.player.tacOp.name) ||
          line.includes(pvpState.enemy.tacOp.name)
      )
    ).toBe(false);

    // Verify 2P Red custom equipment (+1 HP from eq_med_stimms), initial stance, and personal faction gear
    expect(pvpState.enemy.equipment).toEqual([
      'eq_med_stimms',
      'eq_climbing_rope',
    ]);
    const deployedNob = pvpState.operatives.find(
      (o) => o.side === 'enemy' && o.template.templateId === redNobId
    )!;
    expect(deployedNob.order).toBe('engage');
    expect(deployedNob.personalGearIds).toContain(redGearId);
    expect(deployedNob.maxHp).toBeGreaterThan(
      ROSTER_KOMMANDOS.operatives[0].wounds
    );
  });
});


