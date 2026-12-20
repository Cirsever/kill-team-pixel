import { describe, expect, it } from 'vitest';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import {
  getCombinedPloysForRoster,
  MAP_TACTICAL_GUIDES,
  PREGAME_RITUAL_STEPS,
  ROSTER_TACTICAL_GUIDES,
  UNIVERSAL_PLOYS,
} from '../data/tactics';
import { activateOrTogglePloy, createInitialGameState } from '../engine/gameLogic';

describe('Tactical Library Data & Rich KT Tactics', () => {
  it('provides sub-options (doctrines/philosophies/kulturs) and tactical guides for all 9 rosters', () => {
    expect(ALL_ROSTERS.length).toBe(9);
    expect(ALL_ROSTERS.some((r) => r.id === 'lotd_spectral')).toBe(true);
    expect(ALL_ROSTERS.some((r) => r.id === 'ork_nobz_mob')).toBe(true);
    for (const roster of ALL_ROSTERS) {
      expect(roster.subOptions?.length ?? 0).toBeGreaterThanOrEqual(2);
      const guide = ROSTER_TACTICAL_GUIDES.find((g) => g.rosterId === roster.id);
      expect(guide, `Missing guide for ${roster.id}`).toBeDefined();
      expect(getCombinedPloysForRoster(roster.ploys).length).toBe(
        roster.ploys.length + UNIVERSAL_PLOYS.length
      );
    }
  });

  it('provides tactical map guides for every killzone (including all 6 Armageddon maps) and a 6-step pre-game ritual', () => {
    expect(KILLZONES.length).toBe(9);
    for (const kz of KILLZONES) {
      const guide = MAP_TACTICAL_GUIDES.find((g) => g.killzoneId === kz.id);
      expect(guide, `Missing map guide for ${kz.id}`).toBeDefined();
      expect(guide?.keyLanes.length).toBeGreaterThanOrEqual(3);
    }
    expect(PREGAME_RITUAL_STEPS.length).toBe(6);
  });

  it('applies chosen starting doctrine subOptionId in createInitialGameState', () => {
    const tau = ALL_ROSTERS.find((r) => r.id === 'tau_pathfinders')!;
    const dg = ALL_ROSTERS.find((r) => r.id === 'pm_bubonic')!;
    const state = createInitialGameState({
      mode: 'pvp',
      aiDifficulty: 'recruit',
      coachMode: false,
      playerRoster: tau,
      enemyRoster: dg,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'tac',
      playerSubOptionId: 'montka_strike',
      enemySubOptionId: 'rotten_resilience',
    });

    expect(state.player.selectedSubOptionId).toBe('montka_strike');
    expect(state.enemy.selectedSubOptionId).toBe('rotten_resilience');
  });

  it('fixes ploy_machine_heal to actually restore +4 HP during firefight', () => {
    const admech = ALL_ROSTERS.find((r) => r.id === 'admech_clade')!;
    const dg = ALL_ROSTERS.find((r) => r.id === 'pm_bubonic')!;
    const healPloy = admech.ploys.find((p) => p.id === 'ploy_machine_heal')!;

    let state = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'recruit',
      coachMode: false,
      playerRoster: admech,
      enemyRoster: dg,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });

    const firstOp = state.operatives.find((o) => o.side === 'player')!;
    state = {
      ...state,
      phase: 'firefight',
      selectedOperativeId: firstOp.uid,
      operatives: state.operatives.map((o) =>
        o.uid === firstOp.uid ? { ...o, hp: Math.max(1, o.maxHp - 5) } : o
      ),
    };

    const beforeHp = state.operatives.find((o) => o.uid === firstOp.uid)!.hp;
    const after = activateOrTogglePloy(state, healPloy);
    const afterHp = after.operatives.find((o) => o.uid === firstOp.uid)!.hp;

    expect(afterHp).toBe(beforeHp + 4);
    expect(after.player.cp).toBe(state.player.cp - healPloy.cpCost);
  });

  it('supports universal core ploys: Go To Ground and Flank March toggle/refund', () => {
    const sw = ALL_ROSTERS[0];
    const dg = ALL_ROSTERS.find((r) => r.id === 'pm_bubonic')!;
    const flankMarch = UNIVERSAL_PLOYS.find(
      (p) => p.id === 'ploy_univ_flank_march'
    )!;
    const goToGround = UNIVERSAL_PLOYS.find(
      (p) => p.id === 'ploy_univ_go_to_ground'
    )!;

    let state = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'recruit',
      coachMode: false,
      playerRoster: sw,
      enemyRoster: dg,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'crit',
    });

    // Strategy phase: activate and refund Flank March
    const initialCp = state.player.cp;
    state = { ...state, phase: 'strategy' };
    state = activateOrTogglePloy(state, flankMarch);
    expect(state.player.activePloys).toContain(flankMarch.id);
    expect(state.player.cp).toBe(initialCp - 1);

    state = activateOrTogglePloy(state, flankMarch);
    expect(state.player.activePloys).not.toContain(flankMarch.id);
    expect(state.player.cp).toBe(initialCp);

    // Firefight phase: activate Go To Ground
    const actor = state.operatives.find((o) => o.side === 'player')!;
    state = {
      ...state,
      phase: 'firefight',
      selectedOperativeId: actor.uid,
      operatives: state.operatives.map((o) =>
        o.uid === actor.uid ? { ...o, order: 'engage', obscuredBuff: false } : o
      ),
    };

    const after = activateOrTogglePloy(state, goToGround);
    const updatedActor = after.operatives.find((o) => o.uid === actor.uid)!;
    expect(updatedActor.order).toBe('conceal');
    expect(updatedActor.obscuredBuff).toBe(true);
    expect(after.player.activePloys).toContain(goToGround.id);
  });

  it('launches Kill Team: Armageddon (Legion of the Damned vs Nobz Mob) and fires signature ploys', () => {
    const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    expect(lotd.operatives.length).toBe(8);
    expect(nobz.operatives.length).toBe(8);

    let state = createInitialGameState({
      mode: 'pvp',
      aiDifficulty: 'recruit',
      coachMode: false,
      playerRoster: lotd,
      enemyRoster: nobz,
      killzone: KILLZONES[0],
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
      playerSubOptionId: 'lotd_vengeance',
      enemySubOptionId: 'nobz_waaagh_bash',
    });

    expect(state.player.selectedSubOptionId).toBe('lotd_vengeance');
    expect(state.enemy.selectedSubOptionId).toBe('nobz_waaagh_bash');

    const sgt = state.operatives.find((o) => o.side === 'player')!;
    const killaBoss = state.operatives.find((o) => o.side === 'enemy')!;
    const mendPloy = lotd.ploys.find((p) => p.id === 'ploy_lotd_spectral_mend')!;
    const stuckInPloy = nobz.ploys.find((p) => p.id === 'ploy_nobz_get_stuck_in')!;

    state = {
      ...state,
      phase: 'firefight',
      activeTurnSide: 'player',
      selectedOperativeId: sgt.uid,
      operatives: state.operatives.map((o) =>
        o.uid === sgt.uid ? { ...o, hp: o.maxHp - 5 } : o
      ),
    };
    const afterMend = activateOrTogglePloy(state, mendPloy, 'player');
    expect(afterMend.operatives.find((o) => o.uid === sgt.uid)!.hp).toBe(
      sgt.maxHp - 1
    );

    const enemyTurnState = {
      ...afterMend,
      phase: 'strategy' as const,
      activeTurnSide: 'enemy' as const,
      selectedOperativeId: killaBoss.uid,
      operatives: afterMend.operatives.map((o) =>
        o.uid === killaBoss.uid
          ? { ...o, x: sgt.x + 1.1, y: sgt.y, order: 'engage' as const }
          : o
      ),
    };
    const afterStuckIn = activateOrTogglePloy(enemyTurnState, stuckInPloy, 'enemy');
    expect(stuckInPloy.type).toBe('strategy');
    expect(afterStuckIn.enemy.activePloys).toContain('ploy_nobz_get_stuck_in');
  });
});
