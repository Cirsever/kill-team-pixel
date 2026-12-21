import { describe, expect, it } from 'vitest';
import { ALL_ROSTERS } from '../data/factions';
import {
  getOperativeWeaponOptions,
  resolveCritOpFromD6,
  resolveKillzoneFromD6,
} from '../data/loadouts';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import {
  activateOrTogglePloy,
  applyDamageToOperative,
  createInitialGameState,
  getEffectiveMaxFights,
  getEffectiveMaxShoots,
  grantOrFlipNobzRiled,
  materialiseReserveOperative,
  performObjectiveMissionAction,
  performUniqueActionImmediate,
  scoreEndOfTurningPointAndAdvance,
} from '../engine/gameLogic';
import {
  activateRiledIgnoreDamageForShooting,
  applyLuckyGrotToShooting,
  createMeleePreview,
  createShootingPreview,
  recomputeShootingOutcome,
  resolveMeleeStep,
} from '../engine/combat';
import { evaluateShootingTarget } from '../engine/geometry';
import { serializeBoardForLlm } from '../engine/llmAi';

describe('Kill Team: Armageddon Engine, Map, Missions & Strict Conceal Rules', () => {
  it('exposes Killzone: Armageddon, Signal Pulse, Sequence Code, Blood Ritual, Flare Signal and D6 mappings', () => {
    expect(KILLZONES.some((k) => k.id === 'armageddon')).toBe(true);
    expect(resolveKillzoneFromD6(5)).toBe('armageddon');
    expect(resolveKillzoneFromD6(6)).toBe('armageddon');
    expect(resolveCritOpFromD6(5)).toBe('signal_pulse');
    expect(resolveCritOpFromD6(6)).toBe('sequence_code');
    expect(CRIT_OPS.some((c) => c.id === 'signal_pulse')).toBe(true);
    expect(CRIT_OPS.some((c) => c.id === 'sequence_code')).toBe(true);
    expect(TAC_OPS.some((t) => t.id === 'blood_ritual')).toBe(true);
    expect(TAC_OPS.some((t) => t.id === 'flare_signal')).toBe(true);
  });

  it('gives Nobz Mob official Armageddon 2026.12 stats, weapons, loadouts (incl. Boss Nob / Klaw Boss), and team-wide equipment', async () => {
    const { applySquadCustomizationsToRoster } = await import('../data/loadouts');
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const killa = nobz.operatives.find((o) => o.templateId === 'nob_killa_boss')!;
    expect(killa.apl).toBe(3);
    expect(killa.wounds).toBe(16);
    expect(killa.baseSize).toBe('40mm');
    expect(getOperativeWeaponOptions(killa).length).toBeGreaterThanOrEqual(5);

    const klobber = nobz.operatives.find((o) => o.templateId === 'nob_klobber_boss')!;
    expect(klobber.apl).toBe(3);
    expect(klobber.wounds).toBe(15);
    expect(getOperativeWeaponOptions(klobber).length).toBeGreaterThanOrEqual(3);

    const dakka = nobz.operatives.find((o) => o.templateId === 'nob_dakka_boss')!;
    expect(getOperativeWeaponOptions(dakka).some((o) => o.id === 'nob_dk_klaw_boss')).toBe(true);

    const grot = nobz.operatives.find((o) => o.templateId === 'nob_bomb_grot')!;
    expect(grot.save).toBe(5);
    expect(grot.wounds).toBe(5);

    const knifeGrot = nobz.operatives.find((o) => o.templateId === 'nob_knife_grot')!;
    expect(knifeGrot.weapons.some((w) => w.type === 'ranged')).toBe(false);
    expect(knifeGrot.concealChargeAlways).toBe(true);

    // Team-wide 'Eavy Armour & Bosspoles affect all Nobz but exclude Grots!
    const customized = applySquadCustomizationsToRoster(nobz, {
      nob_killa_boss: { personalGearIds: ['nobz_eavy_armour', 'nobz_bosspole'] },
    });
    const modDakka = customized.operatives.find((o) => o.templateId === 'nob_dakka_boss')!;
    const modGrot = customized.operatives.find((o) => o.templateId === 'nob_bomb_grot')!;
    expect(modDakka.move).toBe(5);
    expect(modDakka.save).toBe(4);
    expect(modDakka.passives.some((p) => p.id === 'gear_nobz_bosspole')).toBe(true);
    expect(modGrot.move).toBe(6);
    expect(modGrot.save).toBe(5);
  });

  it('deploys Legion of the Damned with 2 on-board + 6 in Reserve and materialises max 2 per Turning Point', () => {
    const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    let state = createInitialGameState({
      mode: 'pvp',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: lotd,
      enemyRoster: nobz,
      killzone: KILLZONES.find((k) => k.id === 'armageddon')!,
      critOp: CRIT_OPS.find((c) => c.id === 'signal_pulse')!,
      playerTacOp: TAC_OPS.find((t) => t.id === 'blood_ritual')!,
      enemyTacOp: TAC_OPS.find((t) => t.id === 'flare_signal')!,
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'tac',
    });

    const onBoard = state.operatives.filter((o) => o.side === 'player' && !o.inReserve);
    const reserves = state.operatives.filter((o) => o.side === 'player' && o.inReserve);
    expect(onBoard.length).toBe(2);
    expect(reserves.length).toBe(6);

    // Materialise 2 reserves successfully, 3rd must be blocked by per-TP cap of 2!
    state = materialiseReserveOperative(state, reserves[0].uid);
    state = materialiseReserveOperative(state, reserves[1].uid);
    const afterTwo = state.operatives.filter((o) => o.side === 'player' && !o.inReserve).length;
    expect(afterTwo).toBe(4);
    state = materialiseReserveOperative(state, reserves[2].uid);
    expect(state.operatives.filter((o) => o.side === 'player' && !o.inReserve).length).toBe(4);
  });

  it('strictly blocks shooting Concealed Ammo Runt Grot in cover even with Vantage & Omnispex, and hides Concealed targets from LLM JSON', () => {
    const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const armageddon = KILLZONES.find((k) => k.id === 'armageddon')!;

    const state = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: nobz,
      enemyRoster: lotd,
      killzone: armageddon,
      critOp: CRIT_OPS.find((c) => c.id === 'signal_pulse')!,
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
    });

    // Place Bomb Grot on Conceal inside South Bunker (Heavy cover) with Omnispex scanned flag set
    const grot = state.operatives.find((o) => o.template.templateId === 'nob_bomb_grot')!;
    const sniper = state.operatives.find((o) => o.side === 'enemy' && !o.inReserve)!;
    const grotHidden = {
      ...grot,
      x: 6.5,
      y: 21.0,
      order: 'conceal' as const,
      omnispexScanned: true,
    };
    const vantageShooter = {
      ...sniper,
      x: 15.0,
      y: 8.5,
      elevation: 2 as const,
      order: 'engage' as const,
    };
    const weapon = vantageShooter.template.weapons.find((w) => w.type === 'ranged')!;
    const check = evaluateShootingTarget(
      vantageShooter,
      grotHidden,
      weapon,
      armageddon,
      [grotHidden, vantageShooter],
      []
    );
    expect(check.valid).toBe(false);

    // LLM serializer must never leak Concealed Grot in legalShootTargets
    const snap = serializeBoardForLlm({
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === grot.uid ? grotHidden : o.uid === sniper.uid ? vantageShooter : o
      ),
    });
    for (const op of snap.aiOperatives) {
      expect(op.legalShootTargets.some((t) => t.uid === grot.uid)).toBe(false);
    }
  });

  it('grants Riled token on Nob damage, enables Ammo Runt 3" double-shoot, and scores Sequence Code straight bonus', () => {
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
    let state = createInitialGameState({
      mode: 'pvp',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: nobz,
      enemyRoster: lotd,
      killzone: KILLZONES.find((k) => k.id === 'armageddon')!,
      critOp: CRIT_OPS.find((c) => c.id === 'sequence_code')!,
      playerTacOp: TAC_OPS.find((t) => t.id === 'blood_ritual')!,
      enemyTacOp: TAC_OPS.find((t) => t.id === 'flare_signal')!,
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
    });

    const dakka = state.operatives.find((o) => o.template.templateId === 'nob_dakka_boss')!;
    const grot = state.operatives.find((o) => o.template.templateId === 'nob_gun_grot')!;

    // Place Grot within 3" of Dakka Boss -> double shoot unlocked!
    state = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === grot.uid ? { ...o, x: dakka.x + 1.5, y: dakka.y } : o
      ),
    };
    const liveDakka = state.operatives.find((o) => o.uid === dakka.uid)!;
    expect(getEffectiveMaxShoots(liveDakka, state.operatives)).toBe(2);
    expect(getEffectiveMaxFights(liveDakka)).toBe(2);

    // Damaging Dakka Boss grants Riled Token
    const dmgRes = applyDamageToOperative(state, dakka.uid, 3);
    expect(dmgRes.nextState.operatives.find((o) => o.uid === dakka.uid)!.riledTokens).toBe(1);

    // Sequence Code: coding A, B, C yields 1 + 1 + (1 + 2 bonus) = 5 VP
    let seqState = {
      ...dmgRes.nextState,
      operatives: dmgRes.nextState.operatives.map((o) =>
        o.uid === dakka.uid ? { ...o, ap: 3 } : o
      ),
    };
    seqState = performObjectiveMissionAction(seqState, dakka.uid, 'A');
    seqState = performObjectiveMissionAction(seqState, dakka.uid, 'B');
    seqState = performObjectiveMissionAction(seqState, dakka.uid, 'C');
    expect(seqState.player.score.critVp).toBe(5);

    // Verify end-of-TP advances LotD Pyromortis to level 2 (+1 for Sergeant lotd_grasp => 3) & APL 3 cleanly
    const nextTpState = scoreEndOfTurningPointAndAdvance(seqState);
    expect(nextTpState.turningPoint).toBe(2);
    const enemySgt = nextTpState.operatives.find(
      (o) => o.side === 'enemy' && o.template.templateId === 'lotd_sergeant'
    )!;
    const enemyAncient = nextTpState.operatives.find(
      (o) => o.side === 'enemy' && o.template.templateId !== 'lotd_sergeant' && !o.inReserve
    )!;
    expect(enemySgt.pyromortisBoost).toBe(3);
    expect(enemySgt.ap).toBe(3);
    expect(enemyAncient.pyromortisBoost).toBe(2);
    expect(enemyAncient.ap).toBe(3);
  });

  it('verifies calibrated official KT3E stats across LotD, Wolf Scouts, AoD, Kommandos, and pure Pathfinders', () => {
    const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
    const lotdSgt = lotd.operatives.find((o) => o.templateId === 'lotd_sergeant')!;
    expect(lotdSgt.apl).toBe(2);
    expect(lotdSgt.wounds).toBe(13);
    const lotdTrooper = lotd.operatives.find((o) => o.templateId === 'lotd_spectral_1')!;
    expect(lotdTrooper.apl).toBe(2);
    expect(lotdTrooper.wounds).toBe(12);
    expect(lotdTrooper.weapons.find((w) => w.type === 'melee')!.rules).toContain('brutal');

    const ws = ALL_ROSTERS.find((r) => r.id === 'sw_wolf_scouts')!;
    for (const op of ws.operatives.filter((o) => !o.isBeastOrDrone)) {
      expect(op.wounds).toBe(13);
    }

    const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
    expect(aod.operatives.find((o) => o.templateId === 'sm_sniper')!.move).toBe(7);

    const ork = ALL_ROSTERS.find((r) => r.id === 'ork_kommandos')!;
    const orkNob = ork.operatives.find((o) => o.templateId === 'ork_nob')!;
    expect(orkNob.wounds).toBe(13);
    expect(orkNob.weapons.find((w) => w.type === 'melee')!.rules).toContain('brutal');

    const tau = ALL_ROSTERS.find((r) => r.id === 'tau_pathfinders')!;
    expect(tau.operatives.some((o) => o.nameEn.includes('XV26'))).toBe(false);
    const marksman = tau.operatives.find((o) => o.templateId === 'tau_stealth')!;
    expect(marksman.wounds).toBe(8);
    expect(marksman.apl).toBe(2);
    expect(marksman.save).toBe(5);
  });

  it('auto-switches from max_tokens to max_completion_tokens and omits temperature on newer/reasoning models', async () => {
    const { testLlmConnection, usesCompletionTokensParam } = await import('../engine/llmAi');
    expect(usesCompletionTokensParam('gpt-5-mini')).toBe(true);
    expect(usesCompletionTokensParam('gpt-6')).toBe(true);
    expect(usesCompletionTokensParam('gpt-6.2-sol')).toBe(true);
    expect(usesCompletionTokensParam('openai/o3-mini')).toBe(true);
    expect(usesCompletionTokensParam('o4-mini')).toBe(true);
    expect(usesCompletionTokensParam('o5-mini')).toBe(true);
    expect(usesCompletionTokensParam('gpt-4o-mini')).toBe(false);
    expect(usesCompletionTokensParam('deepseek-chat')).toBe(false);

    const origFetch = globalThis.fetch;
    const seenBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      seenBodies.push(body);
      if ('max_tokens' in body) {
        return new Response(
          JSON.stringify({
            error: { message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if ('temperature' in body) {
        return new Response(
          JSON.stringify({
            error: { message: "Unsupported value: 'temperature' does not support 0 with this model." },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const res = await testLlmConnection({
        enabled: true,
        baseUrl: 'https://api.example.com/v1',
        model: 'custom-reasoning-model',
        apiKey: 'test-key',
      });
      expect(res.ok).toBe(true);
      expect(seenBodies.length).toBe(3);
      expect('max_completion_tokens' in seenBodies[2]).toBe(true);
      expect('max_tokens' in seenBodies[2]).toBe(false);
      expect('temperature' in seenBodies[2]).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('defines 6 distinct, overlap-free Killzone: Armageddon maps with bunkers and tank wrecks', () => {
    const agMaps = KILLZONES.filter((k) => k.series === 'armageddon');
    expect(agMaps.length).toBe(6);
    expect(agMaps.map((m) => m.id)).toEqual([
      'armageddon',
      'armageddon_2',
      'armageddon_3',
      'armageddon_4',
      'armageddon_5',
      'armageddon_6',
    ]);
    for (const kz of agMaps) {
      const bunkers = kz.terrains.filter((t) => t.visualStyle === 'bunker');
      const tanks = kz.terrains.filter((t) => t.visualStyle === 'tank_wreck');
      expect(bunkers.length).toBe(2);
      expect(tanks.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < kz.terrains.length; i++) {
        const a = kz.terrains[i];
        expect(a.x).toBeGreaterThanOrEqual(0.4);
        expect(a.x + a.width).toBeLessThanOrEqual(kz.boardWidth - 0.4);
        expect(a.y).toBeGreaterThanOrEqual(3.9);
        expect(a.y + a.height).toBeLessThanOrEqual(kz.boardHeight - 3.9);
        for (let j = i + 1; j < kz.terrains.length; j++) {
          const b = kz.terrains[j];
          const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          expect(ox > 0.01 && oy > 0.01, `${kz.id}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
      }
    }
  });

  it('implements all 8 official Nobz Mob ploys (4 Strategy + 4 Firefight), Stop Mukkin About, and Riled 1D6/+1D3 with mutual exclusion', () => {
    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
    expect(nobz.ploys.length).toBe(8);
    expect(nobz.ploys.filter((p) => p.type === 'strategy').map((p) => p.id)).toEqual([
      'ploy_nobz_dakka',
      'ploy_nobz_waaagh',
      'ploy_nobz_get_stuck_in',
      'ploy_nobz_never_beaten',
    ]);
    expect(nobz.ploys.filter((p) => p.type === 'firefight').map((p) => p.id)).toEqual([
      'ploy_nobz_up_for_a_scrap',
      'ploy_nobz_lucky_grot',
      'ploy_nobz_duff_up',
      'ploy_nobz_ere_we_go',
    ]);

    let state = createInitialGameState({
      mode: 'pvp',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: nobz,
      enemyRoster: aod,
      killzone: KILLZONES.find((k) => k.id === 'armageddon')!,
      critOp: CRIT_OPS[0],
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
    });

    const killa = state.operatives.find((o) => o.template.templateId === 'nob_killa_boss')!;
    const skorcha = state.operatives.find((o) => o.template.templateId === 'nob_skorcha_boss')!;
    const grot = state.operatives.find((o) => o.template.templateId === 'nob_gun_grot')!;
    const enemySgt = state.operatives.find((o) => o.side === 'enemy')!;

    // 1. Killa Boss Stop Mukkin' About! grants Riled token to nearby non-Grot Nob
    state = {
      ...state,
      phase: 'firefight',
      operatives: state.operatives.map((o) =>
        o.uid === skorcha.uid
          ? { ...o, x: killa.x + 2, y: killa.y, order: 'conceal' as const, riledTokens: 0 }
          : o
      ),
    };
    state = performUniqueActionImmediate(state, killa.uid, 'ua_stop_mukkin_about', skorcha.x, skorcha.y, skorcha.uid);
    expect(state.operatives.find((o) => o.uid === skorcha.uid)!.riledTokens).toBe(1);

    // 2. Flip Conceal -> Engage on dice collection preserves existing Riled, then 1D6 ignore excludes Crits
    const flipRes = grantOrFlipNobzRiled(state, skorcha.uid, {
      flipToEngage: true,
      grantRiled: false,
      sourceLabel: '防御骰',
    });
    expect(flipRes.flipped).toBe(true);
    expect(flipRes.gainedRiled).toBe(false);
    const engagedSkorcha = flipRes.nextState.operatives.find((o) => o.uid === skorcha.uid)!;
    expect(engagedSkorcha.order).toBe('engage');
    expect(engagedSkorcha.riledTokens).toBe(1);

    const rifle = enemySgt.template.weapons.find((w) => w.type === 'ranged')!;
    const baseSeq = createShootingPreview(
      enemySgt,
      engagedSkorcha,
      rifle,
      {
        valid: true,
        distanceInches: 4,
        inCover: false,
        coverType: 'none',
        obscured: false,
        vantageBonus: false,
        vantageBreaksConceal: false,
        coachTip: '',
      },
      1,
      flipRes.nextState.enemy,
      flipRes.nextState.player,
      flipRes.nextState.operatives,
      flipRes.nextState.zoneTokens
    );
    // 1 Normal (3 dmg) + 1 Crit (4 dmg) => total 7, only 3 eligible for Riled 1D6!
    const settledMixed = recomputeShootingOutcome(
      {
        ...baseSeq,
        stage: 'settled',
        attackDice: [
          { id: 'a1', value: 4, status: 'normal' },
          { id: 'a2', value: 6, status: 'crit' },
        ],
        defenseDice: [],
      },
      engagedSkorcha,
      flipRes.nextState.enemy,
      flipRes.nextState.player
    );
    expect(settledMixed.totalDamage).toBe(rifle.dmgNormal + rifle.dmgCrit);
    expect(settledMixed.riledEligibleNormalDamage).toBe(rifle.dmgNormal);

    // Even rolling a 6 on 1D6 caps ignored damage at normal damage (cannot ignore Crit damage!)
    const afterRiledIgnore = activateRiledIgnoreDamageForShooting(settledMixed, engagedSkorcha, 6);
    expect(afterRiledIgnore.riledSpentInAction).toBe(true);
    expect(afterRiledIgnore.riledIgnoredDamage).toBe(rifle.dmgNormal);

    // Mutual exclusion: if Riled was gained in same shooting action, 1D6 ignore is blocked
    const gainedSameSeq = { ...settledMixed, riledGainedInAction: true };
    const blockedIgnore = activateRiledIgnoreDamageForShooting(gainedSameSeq, engagedSkorcha, 6);
    expect(blockedIgnore.riledSpentInAction).toBe(false);

    // Outside-modal auto Riled ignore removes token and does NOT re-grant Riled in same action
    const autoDmgRes = applyDamageToOperative(
      flipRes.nextState,
      skorcha.uid,
      5,
      enemySgt.uid,
      false,
      { allowAutoRiledIgnore: true, riledIgnoreRollOverride: 4 }
    );
    expect(autoDmgRes.riledIgnoredDamage).toBe(4);
    const skorchaAfterAuto = autoDmgRes.nextState.operatives.find((o) => o.uid === skorcha.uid)!;
    expect(skorchaAfterAuto.hp).toBe(engagedSkorcha.maxHp - 1);
    expect(skorchaAfterAuto.riledTokens).toBe(0);

    // 3. Melee Duel: +1D3 Riled strike, 1D6 Riled normal ignore, and Duff Up blocking Parry
    const meleePreview = createMeleePreview(
      engagedSkorcha,
      enemySgt,
      engagedSkorcha.template.weapons.find((w) => w.type === 'melee')!,
      { ...flipRes.nextState.player, activePloys: ['ploy_nobz_duff_up'] },
      flipRes.nextState.enemy,
      flipRes.nextState.operatives,
      flipRes.nextState.zoneTokens
    );
    expect(meleePreview.duffUpActive).toBe(true);
    expect(meleePreview.attackerStartedWithRiled).toBe(true);

    const duelReady = {
      ...meleePreview,
      stage: 'duel' as const,
      attackerRiledStrikeArmed: true,
      attackerPool: [{ id: 'm1', value: 4, status: 'normal' as const }],
      defenderPool: [{ id: 'd1', value: 5, status: 'normal' as const }],
    };
    // Duff Up blocks parry attempt
    const afterParryAttempt = resolveMeleeStep(
      duelReady,
      'm1',
      'parry',
      engagedSkorcha,
      enemySgt,
      flipRes.nextState.player,
      flipRes.nextState.enemy
    );
    expect(afterParryAttempt.attackerPool.length).toBe(1);

    // Strike with +1D3 (override=3) -> dmgNormal + 3
    const atkWep = duelReady.attackerWeapon;
    const afterRiledStrike = resolveMeleeStep(
      duelReady,
      'm1',
      'strike',
      engagedSkorcha,
      enemySgt,
      flipRes.nextState.player,
      flipRes.nextState.enemy,
      3
    );
    expect(afterRiledStrike.attackerSpentRiled).toBe(true);
    expect(duelReady.defenderHp - afterRiledStrike.defenderHp).toBe(atkWep.dmgNormal + 3);

    // 4. Lucky Grot changes failed Grot die to highest roll (6) and discards remaining fails
    const grotSeq = applyLuckyGrotToShooting(
      {
        ...baseSeq,
        attackerId: grot.uid,
        stage: 'roll_defense',
        expectedHit: 5,
        expectedCrit: 6,
        attackDice: [
          { id: 'g1', value: 6, status: 'crit' },
          { id: 'g2', value: 2, status: 'fail' },
          { id: 'g3', value: 1, status: 'fail' },
        ],
      },
      'attacker',
      grot,
      flipRes.nextState.player,
      flipRes.nextState.enemy,
      enemySgt
    );
    expect(grotSeq.luckyGrotUsedAtk).toBe(true);
    expect(grotSeq.attackDice.filter((d) => d.status === 'crit').length).toBe(2);
    expect(grotSeq.attackDice.filter((d) => d.status === 'discarded').length).toBe(1);

    // 5. Up For A Scrap deals 1D3+1 (>=2) damage to shooter within 2"
    const upForScrapCard = nobz.ploys.find((p) => p.id === 'ploy_nobz_up_for_a_scrap')!;
    const scrapState = activateOrTogglePloy(
      {
        ...flipRes.nextState,
        operatives: flipRes.nextState.operatives.map((o) =>
          o.uid === enemySgt.uid ? { ...o, x: engagedSkorcha.x + 1.2, y: engagedSkorcha.y } : o
        ),
        shootingModal: {
          ...settledMixed,
          targeting: { ...settledMixed.targeting, distanceInches: 1.2 },
        },
      },
      upForScrapCard,
      'player'
    );
    const sgtAfterScrap = scrapState.operatives.find((o) => o.uid === enemySgt.uid)!;
    expect(sgtAfterScrap.hp).toBeLessThanOrEqual(enemySgt.maxHp - 2);
  });

  it('excludes Grots from Nobz Boss wargear, grants +1 crit dmg on nobz_waaagh_bash charge, maps manifestation beacons properly, and clears stale aiBanner on player handover', async () => {
    const { getAvailablePersonalWargearForOperative } = await import('../data/loadouts');
    const { getZoneTokenRuleInfo } = await import('../data/equipment');
    const { advanceTurnAfterActivation } = await import('../engine/gameLogic');

    const nobz = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
    const lotd = ALL_ROSTERS.find((r) => r.id === 'lotd_spectral')!;
    const grotTpl = nobz.operatives.find((o) => o.templateId === 'nob_bomb_grot')!;
    const killaTpl = nobz.operatives.find((o) => o.templateId === 'nob_killa_boss')!;
    const hackaTpl = nobz.operatives.find((o) => o.templateId === 'nob_hacka_boss')!;

    expect(getAvailablePersonalWargearForOperative('nobz_mob', grotTpl).length).toBe(0);
    expect(
      getAvailablePersonalWargearForOperative('nobz_mob', killaTpl).some(
        (g) => g.id === 'nobz_bosspole'
      )
    ).toBe(true);
    expect(
      getAvailablePersonalWargearForOperative('nobz_mob', hackaTpl).some(
        (g) => g.id === 'nobz_bosspole'
      )
    ).toBe(false);

    const tokenInfo = getZoneTokenRuleInfo({
      id: 'm1',
      type: 'manifestation',
      owner: 'player',
      x: 10,
      y: 10,
      radius: 1.5,
      label: '显现信标',
    });
    expect(tokenInfo.title).toContain('显现信标');
    expect(tokenInfo.title).not.toContain('电磁');

    const baseState = createInitialGameState({
      mode: 'pve',
      aiDifficulty: 'veteran',
      coachMode: false,
      playerRoster: nobz,
      enemyRoster: lotd,
      killzone: KILLZONES.find((k) => k.id === 'armageddon')!,
      critOp: CRIT_OPS.find((c) => c.id === 'signal_pulse')!,
      playerTacOp: TAC_OPS[0],
      enemyTacOp: TAC_OPS[1],
      playerPrimaryOp: 'crit',
      enemyPrimaryOp: 'kill',
    });

    // nobz_waaagh_bash adds +1 crit dmg when striking after Charge
    const bashBoss = {
      ...baseState.operatives.find((o) => o.template.templateId === 'nob_hacka_boss')!,
      hasChargedThisTurn: true,
      template: {
        ...hackaTpl,
        passives: [
          ...hackaTpl.passives,
          {
            id: 'gear_nobz_waaagh_bash',
            name: '突击战吼配装',
            nameEn: 'Charge Bash Gear',
            triggerLabel: '装备加成',
            description: '',
          },
        ],
      },
    };
    const enemyTarget = baseState.operatives.find((o) => o.side === 'enemy' && !o.inReserve)!;
    const duel = createMeleePreview(
      bashBoss,
      enemyTarget,
      bashBoss.template.weapons.find((w) => w.type === 'melee')!,
      baseState.player,
      baseState.enemy,
      [bashBoss, enemyTarget],
      []
    );
    const critStep = resolveMeleeStep(
      {
        ...duel,
        stage: 'duel' as const,
        attackerPool: [{ id: 'c1', value: 6, status: 'crit' as const }],
        defenderPool: [],
      },
      'c1',
      'strike',
      bashBoss,
      enemyTarget,
      baseState.player,
      baseState.enemy
    );
    expect(duel.defenderHp - critStep.defenderHp).toBe(duel.attackerWeapon.dmgCrit + 1);

    // Handing turn from AI back to player clears stale aiBanner
    const enemyOp = baseState.operatives.find((o) => o.side === 'enemy' && !o.inReserve)!;
    const playerOp = baseState.operatives.find((o) => o.side === 'player' && !o.inReserve)!;
    const handed = advanceTurnAfterActivation(
      {
        ...baseState,
        phase: 'firefight',
        activeTurnSide: 'enemy',
        aiBanner: '🤖 旧战报提示',
        operatives: baseState.operatives.map((o) =>
          o.uid === playerOp.uid ? { ...o, activatedThisTurn: false } : o
        ),
      },
      enemyOp.uid,
      false
    );
    expect(handed.activeTurnSide).toBe('player');
    expect(handed.aiBanner).toBeNull();
  });
});


