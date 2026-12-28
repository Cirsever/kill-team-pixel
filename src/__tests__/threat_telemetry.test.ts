import { beforeEach, describe, expect, it } from 'vitest';
import threatTelemetryRaw from '../game/threatTelemetry.ts?raw';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { createInitialGameState } from '../engine/gameLogic';
import { computeSpotThreatTelemetry } from '../game/threatTelemetry';
import {
  PIECE_RENDER_STYLE_STORAGE_KEY,
  readSavedPieceRenderStyle,
  savePieceRenderStyle,
} from '../renderer/tacticalTokenRenderer';
import { platformStorage } from '../platform';
import type {
  GameState,
  KillzoneMap,
  OperativeInstance,
  TerrainFeature,
} from '../types/game';

function buildCustomBattleState(terrains: TerrainFeature[]): {
  state: GameState;
  playerOp: OperativeInstance;
  enemyOp: OperativeInstance;
} {
  const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
  const orks = ALL_ROSTERS.find((r) => r.id === 'ork_kommandos')!;
  const baseVolkus = KILLZONES.find((k) => k.id === 'volkus')!;

  const customKillzone: KillzoneMap = {
    ...baseVolkus,
    terrains,
    objectives: [
      { id: 'A', label: 'A', x: 5, y: 15 },
      { id: 'B', label: 'B', x: 11, y: 15 },
      { id: 'C', label: 'C', x: 17, y: 15 },
    ],
  };

  const base = createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster: aod,
    enemyRoster: orks,
    killzone: customKillzone,
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
  });

  const rawPlayer =
    base.operatives.find(
      (o) =>
        o.side === 'player' &&
        o.template.weapons.some(
          (w) => w.type === 'ranged' && w.range === undefined && !w.rules.includes('heavy')
        )
    ) ?? base.operatives.find((o) => o.side === 'player')!;

  const rawEnemy =
    base.operatives.find(
      (o) =>
        o.side === 'enemy' &&
        o.template.weapons.some(
          (w) => w.type === 'ranged' && w.range === undefined && !w.rules.includes('heavy')
        )
    ) ?? base.operatives.find((o) => o.side === 'enemy')!;

  const playerOp: OperativeInstance = {
    ...rawPlayer,
    x: 11,
    y: 20,
    elevation: 1,
    order: 'engage',
    ap: rawPlayer.maxAp,
    activatedThisTurn: false,
    orderDeclaredThisActivation: false,
    hasMovedThisActivation: false,
    hasDashedThisActivation: false,
    hasChargedThisTurn: false,
    shootCountThisActivation: 0,
    fightCountThisActivation: 0,
    actionsPerformedThisTurn: [],
  };

  const enemyOp: OperativeInstance = {
    ...rawEnemy,
    x: 11,
    y: 10,
    elevation: 1,
    order: 'engage',
    ap: rawEnemy.maxAp,
    activatedThisTurn: false,
    orderDeclaredThisActivation: false,
    hasMovedThisActivation: false,
    hasDashedThisActivation: false,
    hasChargedThisTurn: false,
    shootCountThisActivation: 0,
    fightCountThisActivation: 0,
    actionsPerformedThisTurn: [],
  };

  const state: GameState = {
    ...base,
    phase: 'firefight',
    activeTurnSide: 'player',
    actionMode: 'idle',
    killzone: customKillzone,
    operatives: [playerOp, enemyOp],
    selectedOperativeId: playerOp.uid,
    zoneTokens: [],
  };

  return { state, playerOp, enemyOp };
}

describe('Real-Time Threat & Sightline Telemetry (threatTelemetry.ts)', () => {
  it('detects outgoingShots, incomingThreats, and 无掩护暴露 in open ground', () => {
    const { state, playerOp, enemyOp } = buildCustomBattleState([]);
    const telemetry = computeSpotThreatTelemetry(playerOp, 11, 18, 1, state);

    expect(telemetry.destX).toBe(11);
    expect(telemetry.destY).toBe(18);
    expect(telemetry.destFloor).toBe(1);
    expect(telemetry.outgoingShots).toHaveLength(1);
    expect(telemetry.outgoingShots[0].enemyUid).toBe(enemyOp.uid);
    expect(telemetry.outgoingShots[0].inCover).toBe(false);

    expect(telemetry.incomingThreats).toHaveLength(1);
    expect(telemetry.incomingThreats[0].enemyUid).toBe(enemyOp.uid);
    expect(telemetry.incomingThreats[0].moverInCover).toBe(false);
    expect(telemetry.coverLabel).toBe('无掩护暴露');
  });

  it('reports 轻掩护 and 重掩护 with moverInCover=true when Engage behind cover', () => {
    const lightCover: TerrainFeature = {
      id: 'test_light_barricade',
      name: '轻路障',
      trait: 'light',
      x: 9.5,
      y: 16.5,
      width: 3.0,
      height: 0.7,
      visualStyle: 'barricade',
    };
    const { state: lightState, playerOp: lightMover } = buildCustomBattleState([lightCover]);
    const lightTel = computeSpotThreatTelemetry(lightMover, 11, 18, 1, lightState);

    expect(lightTel.incomingThreats).toHaveLength(1);
    expect(lightTel.incomingThreats[0].moverInCover).toBe(true);
    expect(lightTel.coverLabel).toBe('轻掩护');

    const heavyCover: TerrainFeature = {
      id: 'test_heavy_ruin',
      name: '重废墟',
      trait: 'heavy',
      x: 9.5,
      y: 16.5,
      width: 3.0,
      height: 0.7,
      visualStyle: 'ruin_l_wall',
    };
    const { state: heavyState, playerOp: heavyMover } = buildCustomBattleState([heavyCover]);
    const heavyTel = computeSpotThreatTelemetry(heavyMover, 11, 18, 1, heavyState);

    expect(heavyTel.incomingThreats).toHaveLength(1);
    expect(heavyTel.incomingThreats[0].moverInCover).toBe(true);
    expect(heavyTel.coverLabel).toBe('重掩护');
  });

  it('differentiates Conceal vs Engage orders behind cover and checks flip/silent outgoing rules', () => {
    const lightCover: TerrainFeature = {
      id: 'test_cover_conceal',
      name: '轻掩体',
      trait: 'light',
      x: 9.5,
      y: 16.5,
      width: 3.0,
      height: 0.7,
      visualStyle: 'barricade',
    };
    const { state, playerOp, enemyOp } = buildCustomBattleState([lightCover]);

    // Case 1: Fresh Conceal mover (hasn't spent AP yet -> can flip to Engage to shoot, but stays safe from enemy while Concealed)
    const concealFreshMover: OperativeInstance = {
      ...playerOp,
      order: 'conceal',
      ap: playerOp.maxAp,
      orderDeclaredThisActivation: false,
      hasMovedThisActivation: false,
    };
    const state1: GameState = {
      ...state,
      operatives: [concealFreshMover, enemyOp],
    };
    const telFresh = computeSpotThreatTelemetry(concealFreshMover, 11, 18, 1, state1);
    expect(telFresh.incomingThreats).toHaveLength(0);
    expect(telFresh.coverLabel).toBe('隐蔽安全');
    expect(telFresh.outgoingShots).toHaveLength(1);

    // Case 2: Conceal mover already declared order / spent AP and has no silent weapon -> outgoingShots = []
    const concealLockedMover: OperativeInstance = {
      ...concealFreshMover,
      ap: Math.max(1, concealFreshMover.maxAp - 1),
      orderDeclaredThisActivation: true,
      hasMovedThisActivation: true,
    };
    const state2: GameState = {
      ...state,
      operatives: [concealLockedMover, enemyOp],
    };
    const telLocked = computeSpotThreatTelemetry(concealLockedMover, 11, 18, 1, state2);
    expect(telLocked.incomingThreats).toHaveLength(0);
    expect(telLocked.coverLabel).toBe('隐蔽安全');
    expect(telLocked.outgoingShots).toHaveLength(0);

    // Case 3: Conceal locked mover WITH a Silent ranged weapon -> still has valid outgoingShots
    const silentMover: OperativeInstance = {
      ...concealLockedMover,
      template: {
        ...concealLockedMover.template,
        weapons: [
          {
            id: 'test_silent_rifle',
            name: '消音狙击枪',
            nameEn: 'Silent Sniper',
            type: 'ranged',
            attacks: 4,
            hit: 2,
            dmgNormal: 3,
            dmgCrit: 4,
            rules: ['silent'],
          },
        ],
      },
    };
    const state3: GameState = {
      ...state,
      operatives: [silentMover, enemyOp],
    };
    const telSilent = computeSpotThreatTelemetry(silentMover, 11, 18, 1, state3);
    expect(telSilent.incomingThreats).toHaveLength(0);
    expect(telSilent.outgoingShots).toHaveLength(1);
  });

  it('blocks both outgoingShots and incomingThreats across a solid LOS-blocking wall', () => {
    const solidWall: TerrainFeature = {
      id: 'test_solid_bulkhead',
      name: '实心舱壁',
      trait: 'wall',
      x: 6.0,
      y: 14.0,
      width: 10.0,
      height: 0.8,
      visualStyle: 'bulkhead_wall',
    };
    const { state, playerOp } = buildCustomBattleState([solidWall]);
    const tel = computeSpotThreatTelemetry(playerOp, 11, 18, 1, state);

    expect(tel.outgoingShots).toHaveLength(0);
    expect(tel.incomingThreats).toHaveLength(0);
  });

  it('reports 2F制高 on a 2F Vantage deck and ignores already-activated Conceal non-silent enemies', () => {
    const vantageDeck: TerrainFeature = {
      id: 'test_vantage_deck',
      name: '双层高台',
      trait: 'vantage',
      x: 8.5,
      y: 17.0,
      width: 5.0,
      height: 3.5,
      twoStory: true,
      visualStyle: 'vantage_deck',
    };
    const { state, playerOp, enemyOp } = buildCustomBattleState([vantageDeck]);

    // Enemy has already activated this TP in Conceal with no silent weapon
    const spentConcealEnemy: OperativeInstance = {
      ...enemyOp,
      activatedThisTurn: true,
      order: 'conceal',
      isCounteracting: false,
      template: {
        ...enemyOp.template,
        weapons: enemyOp.template.weapons.map((w) => ({
          ...w,
          rules: w.rules.filter((r) => r !== 'silent'),
        })),
      },
    };
    const stateActivated: GameState = {
      ...state,
      operatives: [playerOp, spentConcealEnemy],
    };

    const telVantage = computeSpotThreatTelemetry(playerOp, 11, 18.5, 2, stateActivated);
    expect(telVantage.coverLabel).toBe('2F制高');
    expect(telVantage.incomingThreats).toHaveLength(0);
    expect(telVantage.outgoingShots).toHaveLength(1);

    // If enemy has NOT activated yet (even starting in Conceal), they are treated as a live threat
    const readyConcealEnemy: OperativeInstance = {
      ...spentConcealEnemy,
      activatedThisTurn: false,
    };
    const stateReady: GameState = {
      ...state,
      operatives: [playerOp, readyConcealEnemy],
    };
    const telThreatened = computeSpotThreatTelemetry(playerOp, 11, 18.5, 2, stateReady);
    expect(telThreatened.incomingThreats).toHaveLength(1);
    expect(telThreatened.incomingThreats[0].enemyUid).toBe(readyConcealEnemy.uid);
  });

  it('keeps src/game/threatTelemetry.ts strictly pure TS (INV-21 & WX-08)', () => {
    const codeOnly = threatTelemetryRaw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/\b(?:window|document|navigator|wx)\./);
    expect(codeOnly).not.toMatch(/\b(?:localStorage|sessionStorage|cosmetics)\b/);
    expect(codeOnly).not.toMatch(/from\s+['"]react['"]/);
    expect(codeOnly).not.toMatch(/from\s+['"][^'"]*platform['"]/);
  });
});

describe('Piece Render Style Persistence (tacticalTokenRenderer.ts)', () => {
  beforeEach(() => {
    platformStorage.removeItem(PIECE_RENDER_STYLE_STORAGE_KEY);
  });

  it('defaults to token when no saved style exists and persists chibi/token cleanly', () => {
    expect(readSavedPieceRenderStyle()).toBe('token');

    savePieceRenderStyle('chibi');
    expect(readSavedPieceRenderStyle()).toBe('chibi');

    savePieceRenderStyle('token');
    expect(readSavedPieceRenderStyle()).toBe('token');
  });
});
