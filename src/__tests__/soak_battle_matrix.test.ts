import { describe, expect, it } from 'vitest';
import {
  ALL_ROSTER_VARIANT_IDS,
  buildQuickPlayBattleState,
  createDefaultCommanderAccount,
  settleActivityRewards,
  type CommanderAccountProfile,
} from '../data/commanderProgression';
import {
  COMBAT_VFX_STYLES,
  MAP_THEMES,
  PEDESTAL_STYLES,
  TEAM_SKINS,
} from '../data/cosmetics';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES } from '../data/missions';
import {
  activateOrTogglePloy,
  applyDamageToOperative,
  commitStrategyPhaseToFirefight,
  confirmDeploymentPhase,
  confirmInitiativeChoice,
  executeSingleAiActivation,
  finalizeBattle,
  resolvePostActionLifecycle,
  rollInitiativeDice,
  scoreEndOfTurningPointAndAdvance,
} from '../engine/gameLogic';
import {
  assertBattleStateInvariants,
  simulateFullBattle,
  withSeededRandom,
  type HeadlessSimResult,
} from '../engine/headlessSim';
import type { FactionId } from '../types/game';

function buildEquippedTestProfile(matchIndex: number, playerFactionId: FactionId): CommanderAccountProfile {
  const base = createDefaultCommanderAccount({
    uid: `soak_cmd_${matchIndex}`,
    nickname: '压测指挥官',
    nowMs: 1_766_700_000_000 + matchIndex * 60_000,
  });

  const factionSkins = TEAM_SKINS.filter(
    (s) => s.factionId === playerFactionId || s.factionId === 'all'
  );
  const skin = factionSkins[matchIndex % factionSkins.length] ?? TEAM_SKINS[0];
  const pedestal = PEDESTAL_STYLES[matchIndex % PEDESTAL_STYLES.length] ?? PEDESTAL_STYLES[0];
  const vfx = COMBAT_VFX_STYLES[matchIndex % COMBAT_VFX_STYLES.length] ?? COMBAT_VFX_STYLES[0];
  const mapTheme = MAP_THEMES[matchIndex % MAP_THEMES.length] ?? MAP_THEMES[0];

  return {
    ...base,
    unlockedRosterIds: [...ALL_ROSTER_VARIANT_IDS],
    ownedCosmeticIds: [
      ...new Set([
        ...base.ownedCosmeticIds,
        skin.id,
        pedestal.id,
        vfx.id,
        mapTheme.id,
      ]),
    ],
    equippedCosmetics: {
      teamSkinsByFaction: {
        [playerFactionId]: skin.id,
      },
      pedestalId: pedestal.id,
      vfxId: vfx.id,
      mapThemeId: mapTheme.id,
    },
  };
}

describe('Wave 1: 9x9 Roster Matchup x 9 Killzone Deterministic Battle Soak & Fuzz Suite', () => {
  it('completes all 81 (9x9) Roster matchups across all 9 Killzones, 6 Crit Ops, and equipped cosmetics through Game Over & settleActivityRewards with zero invariant violations', () => {
    expect(ALL_ROSTERS.length).toBe(9);
    expect(KILLZONES.length).toBe(9);
    expect(CRIT_OPS.length).toBe(6);

    const seenKillzones = new Set<string>();
    const seenCritOps = new Set<string>();
    const seenMapThemes = new Set<string>();
    const seenPedestals = new Set<string>();
    const seenVfx = new Set<string>();

    let totalActivations = 0;
    let totalSteps = 0;
    let totalTurns = 0;
    let totalCounteracts = 0;
    let totalReserveManifests = 0;
    let totalPloys = 0;
    let totalShots = 0;
    let totalMelees = 0;
    let totalObjActions = 0;

    let matchIndex = 0;
    let rollingProfile = buildEquippedTestProfile(0, ALL_ROSTERS[0].factionId);

    for (let pi = 0; pi < ALL_ROSTERS.length; pi++) {
      const playerRoster = ALL_ROSTERS[pi];
      for (let ei = 0; ei < ALL_ROSTERS.length; ei++) {
        const enemyRoster = ALL_ROSTERS[ei];

        // Latin-square rotation ensures every roster sees every Killzone across its 9 matchups
        const killzone = KILLZONES[(pi + ei) % KILLZONES.length];
        const critOp = CRIT_OPS[matchIndex % CRIT_OPS.length];

        const profileForMatch = buildEquippedTestProfile(matchIndex, playerRoster.factionId);
        const seed = 10001 + matchIndex * 97;

        const initialState = buildQuickPlayBattleState(profileForMatch, {
          rosterId: playerRoster.id,
          enemyRosterId: enemyRoster.id,
          killzoneId: killzone.id,
          critOpId: critOp.id,
          aiDifficulty: 'veteran',
          isRankedMatch: true,
          coachMode: true,
          seed,
        });

        expect(initialState.player.roster.id).toBe(playerRoster.id);
        expect(initialState.enemy.roster.id).toBe(enemyRoster.id);
        expect(initialState.killzone.id).toBe(killzone.id);
        expect(initialState.critOp.id).toBe(critOp.id);
        expect(initialState.cosmetics).toBeDefined();

        seenKillzones.add(initialState.killzone.id);
        seenCritOps.add(initialState.critOp.id);
        if (initialState.cosmetics?.mapThemeId) seenMapThemes.add(initialState.cosmetics.mapThemeId);
        if (initialState.cosmetics?.playerPedestalId) {
          seenPedestals.add(initialState.cosmetics.playerPedestalId);
        }
        if (initialState.cosmetics?.playerVfxId) seenVfx.add(initialState.cosmetics.playerVfxId);

        const sim: HeadlessSimResult = simulateFullBattle(initialState, {
          seed,
          maxSteps: 240,
          cycleDeploymentPreset: matchIndex % 3 === 1,
          interactiveEnemyCombat: false,
        });

        // Terminal state invariants
        expect(sim.finalState.screen).toBe('gameover');
        expect(sim.finalState.phase).toBe('battle_end');
        expect(sim.finalState.gameOverReason).toBeTruthy();
        expect(sim.finalState.turningPoint).toBeGreaterThanOrEqual(1);
        expect(sim.finalState.turningPoint).toBeLessThanOrEqual(4);
        expect(Number.isFinite(sim.playerVp)).toBe(true);
        expect(Number.isFinite(sim.enemyVp)).toBe(true);
        expect(sim.playerVp).toBeGreaterThanOrEqual(0);
        expect(sim.enemyVp).toBeGreaterThanOrEqual(0);
        assertBattleStateInvariants(
          sim.finalState,
          `final_${playerRoster.id}_vs_${enemyRoster.id}`
        );

        // Settle rewards into rolling commander account profile & assert finite progression
        const prevGold = rollingProfile.gold;
        const prevMatches = rollingProfile.stats.totalMatches;
        const settled = settleActivityRewards(rollingProfile, {
          kind: 'match',
          outcome: sim.outcome,
          mode: sim.finalState.mode,
          aiDifficulty: sim.finalState.aiDifficulty,
          isRankedMatch: sim.finalState.isRankedMatch,
          turningPoint: sim.finalState.turningPoint,
          playerVp: sim.playerVp,
          enemyKills: sim.enemyKills,
          gameOverReason: sim.finalState.gameOverReason,
          nowMs: 1_766_700_000_000 + matchIndex * 120_000,
        });

        expect(Number.isFinite(settled.profile.gold)).toBe(true);
        expect(Number.isFinite(settled.profile.xp)).toBe(true);
        expect(Number.isFinite(settled.profile.level)).toBe(true);
        expect(Number.isFinite(settled.profile.stats.elo)).toBe(true);
        expect(settled.profile.gold).toBeGreaterThanOrEqual(prevGold);
        expect(settled.profile.level).toBeGreaterThanOrEqual(1);
        expect(settled.profile.level).toBeLessThanOrEqual(30);
        expect(settled.profile.stats.totalMatches).toBe(prevMatches + 1);
        expect(settled.antiFarmTriggered).toBe(false);
        rollingProfile = settled.profile;

        totalActivations += sim.metrics.activations;
        totalSteps += sim.metrics.steps;
        totalTurns += sim.metrics.turningPointsPlayed;
        totalCounteracts += sim.metrics.counteracts;
        totalReserveManifests += sim.metrics.reserveMaterialisations;
        totalPloys += sim.metrics.ploysCast;
        totalShots += sim.metrics.shotsFired;
        totalMelees += sim.metrics.meleesFought;
        totalObjActions += sim.metrics.objectiveActions;

        matchIndex += 1;
      }
    }

    // Coverage assertions across the 81-matchup matrix
    expect(matchIndex).toBe(81);
    expect(seenKillzones.size).toBe(9);
    expect(seenCritOps.size).toBe(6);
    expect(seenMapThemes.size).toBe(MAP_THEMES.length);
    expect(seenPedestals.size).toBe(PEDESTAL_STYLES.length);
    expect(seenVfx.size).toBe(COMBAT_VFX_STYLES.length);
    expect(rollingProfile.stats.totalMatches).toBe(81);

    // Meaningful combat & lifecycle activity actually happened across the matrix
    expect(totalSteps).toBeGreaterThan(2000);
    expect(totalActivations).toBeGreaterThan(1500);
    expect(totalTurns).toBeGreaterThan(200);
    expect(totalCounteracts).toBeGreaterThan(0);
    expect(totalReserveManifests).toBeGreaterThan(0);
    expect(totalPloys).toBeGreaterThan(100);
    expect(totalShots + totalMelees).toBeGreaterThan(200);
    expect(totalObjActions).toBeGreaterThan(0);

    console.info(
      `[Wave1-Soak-81] matches=${matchIndex} steps=${totalSteps} activations=${totalActivations} turns=${totalTurns} counteracts=${totalCounteracts} reserves=${totalReserveManifests} ploys=${totalPloys} shots=${totalShots} melees=${totalMelees} objActions=${totalObjActions}`
    );
  }, 30000);

  it('completes 9 interactive-modal PVE matches (all 9 rosters & 9 killzones with interactiveEnemyCombat=true) with zero dead-operative modal stalls', () => {
    let totalInteractiveSteps = 0;
    let totalInteractiveActivations = 0;
    let totalInteractiveTurns = 0;

    for (let i = 0; i < ALL_ROSTERS.length; i++) {
      const playerRoster = ALL_ROSTERS[i];
      const enemyRoster = ALL_ROSTERS[(i + 4) % ALL_ROSTERS.length];
      const killzone = KILLZONES[i];
      const critOp = CRIT_OPS[i % CRIT_OPS.length];
      const profile = buildEquippedTestProfile(200 + i, playerRoster.factionId);
      const seed = 77000 + i * 313;

      const initialState = buildQuickPlayBattleState(profile, {
        rosterId: playerRoster.id,
        enemyRosterId: enemyRoster.id,
        killzoneId: killzone.id,
        critOpId: critOp.id,
        aiDifficulty: 'veteran',
        seed,
      });

      const sim = simulateFullBattle(initialState, {
        seed,
        maxSteps: 260,
        interactiveEnemyCombat: true,
      });

      expect(sim.finalState.screen).toBe('gameover');
      expect(sim.finalState.shootingModal).toBeNull();
      expect(sim.finalState.meleeModal).toBeNull();
      totalInteractiveSteps += sim.metrics.steps;
      totalInteractiveActivations += sim.metrics.activations;
      totalInteractiveTurns += sim.metrics.turningPointsPlayed;
    }

    expect(totalInteractiveSteps).toBeGreaterThan(150);
    console.info(
      `[Wave1-Soak-Interactive-9] matches=9 steps=${totalInteractiveSteps} activations=${totalInteractiveActivations} turns=${totalInteractiveTurns}`
    );
  });

  it('produces 100% deterministic replay outcomes for identical seeds', () => {
    const profile = buildEquippedTestProfile(5, 'legion_of_the_damned');
    const seed = 424242;

    const runOnce = () => {
      const init = buildQuickPlayBattleState(profile, {
        rosterId: 'lotd_spectral',
        enemyRosterId: 'ork_nobz_mob',
        killzoneId: 'armageddon_3',
        critOpId: 'sequence_code',
        aiDifficulty: 'veteran',
        seed,
      });
      return simulateFullBattle(init, { seed, maxSteps: 240 });
    };

    const a = runOnce();
    const b = runOnce();

    expect(a.playerVp).toBe(b.playerVp);
    expect(a.enemyVp).toBe(b.enemyVp);
    expect(a.metrics).toEqual(b.metrics);
    expect(a.finalState.gameOverReason).toBe(b.finalState.gameOverReason);
    expect(
      a.finalState.operatives.map((o) => [o.uid, o.x, o.y, o.hp, o.ap])
    ).toEqual(
      b.finalState.operatives.map((o) => [o.uid, o.x, o.y, o.hp, o.ap])
    );
  });

  it('regression: slaying a counteracting/guarding operative immediately clears isCounteracting, onGuard, and ap (plus finalizeBattle cleanup)', () => {
    const profile = buildEquippedTestProfile(11, 'legion_of_the_damned');
    let st = buildQuickPlayBattleState(profile, {
      rosterId: 'lotd_spectral',
      enemyRosterId: 'sw_strike_pack',
      killzoneId: 'armageddon_2',
      critOpId: 'signal_pulse',
      seed: 901,
    });
    const victim = st.operatives.find((o) => o.side === 'player')!;
    st = {
      ...st,
      phase: 'firefight',
      isCounteractWindow: true,
      operatives: st.operatives.map((o) =>
        o.uid === victim.uid
          ? { ...o, hp: 3, ap: 1, isCounteracting: true, onGuard: true }
          : o
      ),
    };

    const damaged = applyDamageToOperative(st, victim.uid, 5).nextState;
    const deadOp = damaged.operatives.find((o) => o.uid === victim.uid)!;
    expect(deadOp.hp).toBe(0);
    expect(deadOp.isCounteracting).toBe(false);
    expect(deadOp.onGuard).toBe(false);
    expect(deadOp.ap).toBe(0);

    // Even if finalizeBattle is invoked on a state with stale counteract/guard flags, it clears them cleanly
    const staleFinished = finalizeBattle({
      ...damaged,
      operatives: damaged.operatives.map((o) =>
        o.uid === victim.uid ? { ...o, isCounteracting: true, onGuard: true } : o
      ),
    });
    expect(staleFinished.operatives.every((o) => !o.isCounteracting && !o.onGuard)).toBe(true);
  });

  it('regression: interactive AI modal return & resolvePostActionLifecycle AI resume always increment stateVersion', () => {
    const profile = buildEquippedTestProfile(12, 'space_wolves');
    let st = buildQuickPlayBattleState(profile, {
      rosterId: 'sw_wolf_scouts',
      enemyRosterId: 'pm_bubonic',
      killzoneId: 'volkus',
      critOpId: 'transmission',
      seed: 902,
    });
    st = confirmDeploymentPhase(st);
    st = rollInitiativeDice(st, false);
    st = confirmInitiativeChoice(st, 'enemy');
    st = commitStrategyPhaseToFirefight(st);

    const enemyShooter = st.operatives.find(
      (o) => o.side === 'enemy' && o.template.weapons.some((w) => w.type === 'ranged')
    )!;
    const playerTarget = st.operatives.find((o) => o.side === 'player')!;
    // Place them cleanly in open sightline so AI immediately fires an interactive shot
    st = {
      ...st,
      activeTurnSide: 'enemy',
      selectedOperativeId: enemyShooter.uid,
      operatives: st.operatives.map((o) =>
        o.uid === enemyShooter.uid
          ? { ...o, x: 11.0, y: 12.0, order: 'engage', ap: 3, maxAp: 3 }
          : o.uid === playerTarget.uid
          ? { ...o, x: 11.0, y: 16.0, order: 'engage', hp: 14, maxHp: 14 }
          : o
      ),
    };

    const verBefore = st.stateVersion;
    const afterModalOpen = executeSingleAiActivation(st, true);
    expect(afterModalOpen.shootingModal).not.toBeNull();
    expect(afterModalOpen.stateVersion).toBeGreaterThan(verBefore);

    const resumed = resolvePostActionLifecycle(
      { ...afterModalOpen, shootingModal: null },
      enemyShooter.uid,
      enemyShooter.uid
    );
    expect(resumed.stateVersion).toBeGreaterThan(afterModalOpen.stateVersion);
  });

  it('regression: commitStrategyPhaseToFirefight auto-materialises LotD reserve and never selects an inReserve operative', () => {
    const profile = buildEquippedTestProfile(13, 'legion_of_the_damned');
    let st = buildQuickPlayBattleState(profile, {
      rosterId: 'lotd_spectral',
      enemyRosterId: 'aod_intercession',
      killzoneId: 'armageddon_4',
      critOpId: 'secure',
      seed: 903,
    });
    st = confirmDeploymentPhase(st);
    // Kill all on-board player LotD units, leaving only inReserve units alive
    st = {
      ...st,
      turningPoint: 2,
      operatives: st.operatives.map((o) =>
        o.side === 'player' && !o.inReserve ? { ...o, hp: 0, ap: 0 } : o
      ),
    };
    st = rollInitiativeDice(st, false);
    st = confirmInitiativeChoice(st, 'player');
    const firefight = commitStrategyPhaseToFirefight(st);

    expect(firefight.phase).toBe('firefight');
    expect(firefight.selectedOperativeId).toBeTruthy();
    const selected = firefight.operatives.find((o) => o.uid === firefight.selectedOperativeId)!;
    expect(selected.hp).toBeGreaterThan(0);
    expect(selected.inReserve).toBe(false);
    assertBattleStateInvariants(firefight, 'regression_lotd_reserve_firefight');
  });

  it('regression: executeSingleAiActivation with 0 actionable enemies outside Counteract never soft-locks', () => {
    const profile = buildEquippedTestProfile(14, 'angels_of_death');
    let st = buildQuickPlayBattleState(profile, {
      rosterId: 'aod_intercession',
      enemyRosterId: 'lotd_spectral',
      killzoneId: 'volkus',
      critOpId: 'loot',
      seed: 904,
    });
    st = confirmDeploymentPhase(st);
    st = rollInitiativeDice(st, false);
    st = confirmInitiativeChoice(st, 'enemy');
    st = commitStrategyPhaseToFirefight(st);

    // Exhaust enemy materialisedThisTurn (2/2) and mark all on-board enemies activated
    st = {
      ...st,
      isCounteractWindow: false,
      activeTurnSide: 'enemy',
      enemy: { ...st.enemy, materialisedThisTurn: 2 },
      operatives: st.operatives.map((o) =>
        o.side === 'enemy' && !o.inReserve ? { ...o, activatedThisTurn: true, ap: 0 } : o
      ),
    };
    const verBefore = st.stateVersion;
    const next = executeSingleAiActivation(st, false);
    expect(next.stateVersion).toBeGreaterThan(verBefore);
    expect(next.activeTurnSide).toBe('player');
    assertBattleStateInvariants(next, 'regression_ai_empty_candidates');
  });

  it('regression: ploy_nobz_get_stuck_in wiping out the last enemy in Strategy Phase immediately triggers gameover', () => {
    const profile = buildEquippedTestProfile(15, 'nobz_mob');
    let st = buildQuickPlayBattleState(profile, {
      rosterId: 'ork_nobz_mob',
      enemyRosterId: 'tau_pathfinders',
      killzoneId: 'gallowdark',
      critOpId: 'extraction',
      seed: 905,
    });
    st = confirmDeploymentPhase(st);
    st = rollInitiativeDice(st, false);
    st = confirmInitiativeChoice(st, 'player');

    const nob = st.operatives.find(
      (o) => o.side === 'player' && !o.template.templateId.includes('grot')
    )!;
    const lastEnemy = st.operatives.find((o) => o.side === 'enemy')!;
    const getStuckIn = st.player.roster.ploys.find((p) => p.id === 'ploy_nobz_get_stuck_in')!;
    expect(getStuckIn).toBeDefined();

    // Put 1-HP sole surviving enemy in control range of Engaged Nob
    st = {
      ...st,
      selectedOperativeId: nob.uid,
      operatives: st.operatives.map((o) => {
        if (o.uid === nob.uid) {
          return { ...o, x: 11.0, y: 15.0, order: 'engage', hp: 16, maxHp: 16 };
        }
        if (o.uid === lastEnemy.uid) {
          return { ...o, x: 11.0, y: 14.2, order: 'engage', hp: 1 };
        }
        if (o.side === 'enemy') {
          return { ...o, hp: 0, ap: 0 };
        }
        return o;
      }),
    };

    const afterPloy = withSeededRandom(905, () =>
      activateOrTogglePloy(st, getStuckIn, 'player')
    );
    expect(afterPloy.operatives.filter((o) => o.side === 'enemy' && o.hp > 0).length).toBe(0);
    expect(afterPloy.screen).toBe('gameover');
    expect(afterPloy.phase).toBe('battle_end');
    assertBattleStateInvariants(afterPloy, 'regression_get_stuck_in_wipeout');
  });

  it('regression: scoreEndOfTurningPointAndAdvance keeps ap=0 and activatedThisTurn=true on slain operatives', () => {
    const profile = buildEquippedTestProfile(16, 'space_wolves');
    let st = buildQuickPlayBattleState(profile, {
      rosterId: 'sw_wolf_scouts',
      enemyRosterId: 'sw_wolf_scouts',
      killzoneId: 'volkus',
      critOpId: 'transmission',
      seed: 906,
    });
    st = confirmDeploymentPhase(st);
    st = commitStrategyPhaseToFirefight(st);
    const deadOp = st.operatives[0];
    const killed = applyDamageToOperative(st, deadOp.uid, 99).nextState;
    const tp2 = scoreEndOfTurningPointAndAdvance(killed);

    expect(tp2.turningPoint).toBe(2);
    const deadAfter = tp2.operatives.find((o) => o.uid === deadOp.uid)!;
    expect(deadAfter.hp).toBe(0);
    expect(deadAfter.ap).toBe(0);
    expect(deadAfter.isCounteracting).toBe(false);
    expect(deadAfter.onGuard).toBe(false);
    expect(deadAfter.activatedThisTurn).toBe(true);
    assertBattleStateInvariants(tp2, 'regression_tp_advance_dead_op');
  });
});
