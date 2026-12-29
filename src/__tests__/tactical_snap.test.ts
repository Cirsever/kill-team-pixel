import { describe, expect, it } from 'vitest';
import tacticalSnapRaw from '../game/tacticalSnap.ts?raw';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { createInitialGameState, resolveDropZoneSpot } from '../engine/gameLogic';
import { distPoints, getBaseRadiusInches } from '../engine/geometry';
import {
  computeTacticalSnapAnchors,
  quantizeAndSnapMovePoint,
} from '../game/tacticalSnap';
import {
  resolveSpatialBoardIntent,
  resolveSpatialMovePreview,
  type PendingTouchMoveConfirm,
} from '../game/spatialInput';
import type { GameState, KillzoneMap, OperativeInstance } from '../types/game';

function buildVolkusFirefightState(): GameState {
  const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
  const orks = ALL_ROSTERS.find((r) => r.id === 'ork_kommandos')!;
  const volkus = KILLZONES.find((k) => k.id === 'volkus')!;
  const base = createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster: aod,
    enemyRoster: orks,
    killzone: volkus,
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
  });

  const playerOps = base.operatives.filter((o) => o.side === 'player');
  const enemyOps = base.operatives.filter((o) => o.side === 'enemy');
  const p0 =
    playerOps.find((o) =>
      o.template.weapons.some((w) => w.type === 'ranged' && w.range === undefined && !w.rules.includes('heavy'))
    ) ?? playerOps[0]!;
  const p1 = playerOps.find((o) => o.uid !== p0.uid)!;
  const e0 = enemyOps[0]!;
  const e1 = enemyOps[1]!;

  // Position p0 near Objective B (11, 15) and midfield cover (vk_crate_b_s at x:10..12.2, y:17.3..18.05)
  // Position p1 right below Volkus 2-story vantage stronghold vk_vantage_s (x:5.2..9.4, y:20.2..23.2)
  const positionedOps: OperativeInstance[] = [
    {
      ...p0,
      x: 11.0,
      y: 19.8,
      elevation: 1,
      order: 'engage',
      ap: p0.maxAp,
      activatedThisTurn: false,
      hasMovedThisActivation: false,
      hasDashedThisActivation: false,
      hasChargedThisTurn: false,
    },
    {
      ...p1,
      x: 7.2,
      y: 24.4,
      elevation: 1,
      order: 'engage',
      ap: p1.maxAp,
      activatedThisTurn: false,
      hasMovedThisActivation: false,
      hasDashedThisActivation: false,
      hasChargedThisTurn: false,
    },
    {
      ...e0,
      x: 11.0,
      y: 10.2,
      elevation: 1,
      order: 'engage',
      ap: e0.maxAp,
      activatedThisTurn: false,
    },
    {
      ...e1,
      x: 15.8,
      y: 11.0,
      elevation: 1,
      order: 'engage',
      ap: e1.maxAp,
      activatedThisTurn: false,
    },
  ];

  return {
    ...base,
    phase: 'firefight',
    activeTurnSide: 'player',
    actionMode: 'idle',
    operatives: positionedOps,
    selectedOperativeId: p0.uid,
    zoneTokens: [],
  };
}

function buildNobzTestOperatives(): { nob40mm: OperativeInstance; grot25mm: OperativeInstance } {
  const nobzRoster = ALL_ROSTERS.find((r) => r.id === 'ork_nobz_mob')!;
  const aod = ALL_ROSTERS.find((r) => r.id === 'aod_intercession')!;
  const volkus = KILLZONES.find((k) => k.id === 'volkus')!;
  const base = createInitialGameState({
    mode: 'pve',
    aiDifficulty: 'veteran',
    coachMode: false,
    playerRoster: nobzRoster,
    enemyRoster: aod,
    killzone: volkus,
    critOp: CRIT_OPS[0],
    playerTacOp: TAC_OPS[0],
    enemyTacOp: TAC_OPS[0],
    playerPrimaryOp: 'crit',
    enemyPrimaryOp: 'kill',
  });

  const nob40mm = base.operatives.find(
    (o) => o.side === 'player' && o.template.baseSize === '40mm'
  )!;
  const grot25mm = base.operatives.find(
    (o) => o.side === 'player' && o.template.baseSize === '25mm'
  )!;
  return { nob40mm, grot25mm };
}

describe('v3.5 Tactical Magnetic Snap Anchors & Quantization Engine', () => {
  it('computes valid, de-clustered (>= 1.65" apart, <= 7) tactical anchors including objective & cover_shot/stealth_cover on Volkus', () => {
    const state = buildVolkusFirefightState();
    const p0 = state.operatives[0];
    const anchors = computeTacticalSnapAnchors(state, 1);

    expect(anchors.length).toBeGreaterThanOrEqual(2);
    expect(anchors.length).toBeLessThanOrEqual(7);

    // Every anchor must be rule-validated, >= 0.85" from mover, and cost 1 AP right now
    for (const anchor of anchors) {
      expect(anchor.preview.valid).toBe(true);
      expect(anchor.actionKind).toBe('move');
      expect(distPoints(p0.x, p0.y, anchor.preview.destX, anchor.preview.destY)).toBeGreaterThanOrEqual(
        0.85
      );
    }

    // Strict pairwise de-clustering (>= 1.65" separation)
    for (let i = 0; i < anchors.length; i++) {
      for (let j = i + 1; j < anchors.length; j++) {
        const sep = distPoints(anchors[i].x, anchors[i].y, anchors[j].x, anchors[j].y);
        expect(sep).toBeGreaterThanOrEqual(1.65 - 1e-6);
      }
    }

    // Sorted highest-score first
    for (let i = 1; i < anchors.length; i++) {
      expect(anchors[i - 1].score).toBeGreaterThanOrEqual(anchors[i].score);
    }

    // Near Objective B & midfield cover -> must surface objective AND cover_shot / stealth_cover anchors
    const kinds = new Set(anchors.map((a) => a.kind));
    expect(kinds.has('objective')).toBe(true);
    expect(kinds.has('cover_shot') || kinds.has('stealth_cover')).toBe(true);
    expect(anchors.some((a) => a.kind === 'objective' && a.badgeText === '🚩占B')).toBe(true);
  });

  it('generates 2F Vantage rooftop anchors on Volkus for Move, and NEVER for Dash (INV-07)', () => {
    const base = buildVolkusFirefightState();
    const p1 = base.operatives[1]; // Positioned at (7.2, 24.4) right south of 2-story vk_vantage_s
    const vantageState: GameState = {
      ...base,
      selectedOperativeId: p1.uid,
    };

    const moveAnchors = computeTacticalSnapAnchors(vantageState, 1);
    const vantageAnchor = moveAnchors.find((a) => a.kind === 'vantage');
    expect(vantageAnchor).toBeDefined();
    expect(vantageAnchor!.elevation).toBe(2);
    expect(vantageAnchor!.badgeText).toBe('▲2F高台');
    expect(vantageAnchor!.actionKind).toBe('move');
    expect(vantageAnchor!.preview.valid).toBe(true);
    expect(vantageAnchor!.preview.onVantage).toBe(true);

    // After Move is spent (Dash only) -> Dash cannot climb 1F -> 2F Vantage!
    const afterMoveState: GameState = {
      ...vantageState,
      operatives: vantageState.operatives.map((o) =>
        o.uid === p1.uid ? { ...o, hasMovedThisActivation: true, ap: 1 } : o
      ),
    };
    const dashAnchors = computeTacticalSnapAnchors(afterMoveState, 1);
    expect(dashAnchors.every((a) => a.actionKind === 'dash')).toBe(true);
    expect(dashAnchors.some((a) => a.kind === 'vantage' && a.elevation === 2)).toBe(false);
  });

  it('returns empty anchors when operative is engaged in 1" control range, out of AP, or outside firefight', () => {
    const base = buildVolkusFirefightState();
    const p0 = base.operatives[0];
    const e0 = base.operatives[2];

    const strategyState: GameState = { ...base, phase: 'strategy' };
    expect(computeTacticalSnapAnchors(strategyState)).toEqual([]);

    const zeroApState: GameState = {
      ...base,
      operatives: base.operatives.map((o) => (o.uid === p0.uid ? { ...o, ap: 0 } : o)),
    };
    expect(computeTacticalSnapAnchors(zeroApState)).toEqual([]);

    const contactDist =
      getBaseRadiusInches(p0.template.baseSize) + getBaseRadiusInches(e0.template.baseSize) + 0.25;
    const engagedState: GameState = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.uid === e0.uid ? { ...o, x: p0.x, y: p0.y - contactDist } : o
      ),
    };
    expect(computeTacticalSnapAnchors(engagedState)).toEqual([]);
  });

  it('quantizeAndSnapMovePoint enforces 3-tier priority: magnetic anchor (<=0.75"), real-base cover docking (40mm vs 25mm), and 0.5" open-ground grid', () => {
    const state = buildVolkusFirefightState();
    const p0 = state.operatives[0];
    const anchors = computeTacticalSnapAnchors(state, 1);
    const targetAnchor = anchors[0];
    expect(targetAnchor).toBeDefined();

    // Priority 1: Tap within 0.75" of an anchor snaps magnetically to anchor destination
    const snapped = quantizeAndSnapMovePoint(
      targetAnchor.x + 0.4,
      targetAnchor.y - 0.3,
      p0,
      state.killzone,
      anchors,
      1
    );
    expect(snapped.snappedAnchor?.id).toBe(targetAnchor.id);
    expect(snapped.x).toBeCloseTo(targetAnchor.preview.destX, 4);
    expect(snapped.y).toBeCloseTo(targetAnchor.preview.destY, 4);
    expect(snapped.elevation).toBe(targetAnchor.elevation);

    // Priority 2: Real-base cover edge auto-docking — 40mm Ork Nob (r=0.79") vs 25mm Grot (r=0.50")
    const { nob40mm, grot25mm } = buildNobzTestOperatives();
    expect(getBaseRadiusInches(nob40mm.template.baseSize)).toBeCloseTo(0.79, 4);
    expect(getBaseRadiusInches(grot25mm.template.baseSize)).toBeCloseTo(0.5, 4);

    const wallKillzone: KillzoneMap = {
      ...state.killzone,
      terrains: [
        {
          id: 'test_cover_wall',
          name: '测试掩体墙',
          trait: 'heavy',
          x: 8.0,
          y: 14.0,
          width: 6.0,
          height: 1.0, // bottom edge at y = 15.0
          visualStyle: 'ruin_l_wall',
        },
      ],
    };

    // Both tap the exact same world point (11.22, 15.65) south of the wall (bottom = 15.0)
    const nobDock = quantizeAndSnapMovePoint(11.22, 15.65, nob40mm, wallKillzone, [], 1, 0.5);
    const grotDock = quantizeAndSnapMovePoint(11.22, 15.65, grot25mm, wallKillzone, [], 1, 0.5);

    expect(nobDock.snappedAnchor).toBeNull();
    expect(grotDock.snappedAnchor).toBeNull();
    expect(nobDock.dockedToCover).toBe(true);
    expect(grotDock.dockedToCover).toBe(true);

    // Parallel X quantized to 0.5" (11.22 -> 11.0); perpendicular Y docked flush at edge + baseR + 0.08"
    expect(nobDock.x).toBe(11.0);
    expect(grotDock.x).toBe(11.0);
    expect(nobDock.y).toBeCloseTo(15.0 + 0.79 + 0.08, 4); // 15.87
    expect(grotDock.y).toBeCloseTo(15.0 + 0.5 + 0.08, 4); // 15.58
    expect(nobDock.y - grotDock.y).toBeCloseTo(0.29, 4); // Exact 40mm vs 25mm radius difference!

    // Priority 3: Open ground far from anchors & walls quantizes cleanly to 0.5" increments
    const openGrid1 = quantizeAndSnapMovePoint(4.38, 5.19, grot25mm, wallKillzone, [], 1, 0.5);
    expect(openGrid1.snappedAnchor).toBeNull();
    expect(openGrid1.dockedToCover).toBe(false);
    expect(openGrid1.x).toBe(4.5);
    expect(openGrid1.y).toBe(5.0);

    const openGrid2 = quantizeAndSnapMovePoint(4.74, 4.81, nob40mm, wallKillzone, [], 1, 0.5);
    expect(openGrid2.snappedAnchor).toBeNull();
    expect(openGrid2.dockedToCover).toBe(false);
    expect(openGrid2.x).toBe(4.5);
    expect(openGrid2.y).toBe(5.0);
  });

  it('resolveSpatialBoardIntent on touch commits in 1 tap on a magnetic anchor and stages 0.5"-quantized confirm on arbitrary open ground', () => {
    const state = buildVolkusFirefightState();
    const p0 = state.operatives[0];
    const anchors = computeTacticalSnapAnchors(state, 1);
    const chosenAnchor = anchors[0];
    expect(chosenAnchor).toBeDefined();

    // 1. Touch tap directly on a glowing magnetic anchor (offset 0.3" within 0.75" snap radius)
    //    -> commits IMMEDIATELY in 1 tap even with pendingTouchConfirm = null!
    const anchorTouchIntent = resolveSpatialBoardIntent(
      state,
      chosenAnchor.x + 0.25,
      chosenAnchor.y - 0.2,
      'touch',
      null,
      1,
      anchors
    );
    expect(anchorTouchIntent.type).toBe('commit_move');
    if (anchorTouchIntent.type === 'commit_move') {
      expect(anchorTouchIntent.actionKind).toBe(chosenAnchor.actionKind);
      expect(anchorTouchIntent.preview.destX).toBeCloseTo(chosenAnchor.preview.destX, 4);
      expect(anchorTouchIntent.preview.destY).toBeCloseTo(chosenAnchor.preview.destY, 4);
    }

    // 2. Touch tap on arbitrary non-anchor open ground -> stages touch confirm with 0.5"-quantized coords
    const openState: GameState = {
      ...state,
      killzone: {
        ...state.killzone,
        terrains: [],
        objectives: [],
      },
    };
    const farAnchorList = [
      {
        ...chosenAnchor,
        x: 16.0,
        y: 22.0,
        preview: { ...chosenAnchor.preview, destX: 16.0, destY: 22.0 },
      },
    ];
    const rawTapX = p0.x - 2.18; // quantizes to 9.0
    const rawTapY = p0.y - 2.71; // quantizes to 17.0
    const openTouchIntent = resolveSpatialBoardIntent(
      openState,
      rawTapX,
      rawTapY,
      'touch',
      null,
      1,
      farAnchorList
    );
    expect(openTouchIntent.type).toBe('stage_touch_move_confirm');
    if (openTouchIntent.type === 'stage_touch_move_confirm') {
      expect(openTouchIntent.actionKind).toBe('move');
      expect(openTouchIntent.preview.valid).toBe(true);
      expect(openTouchIntent.preview.destX).toBe(9.0);
      expect(openTouchIntent.preview.destY).toBe(17.0);

      // 3. Even if a touch confirm is staged, tapping a magnetic anchor commits the anchor immediately in 1 tap
      const stalePending: PendingTouchMoveConfirm = {
        x: 9.0,
        y: 17.0,
        actionKind: openTouchIntent.actionKind,
        preview: openTouchIntent.preview,
      };
      const overrideAnchorTap = resolveSpatialBoardIntent(
        state,
        chosenAnchor.x,
        chosenAnchor.y,
        'touch',
        stalePending,
        1,
        anchors
      );
      expect(overrideAnchorTap.type).toBe('commit_move');
      if (overrideAnchorTap.type === 'commit_move') {
        expect(overrideAnchorTap.preview.destX).toBeCloseTo(chosenAnchor.preview.destX, 4);
        expect(overrideAnchorTap.preview.destY).toBeCloseTo(chosenAnchor.preview.destY, 4);
      }
    }

    // 4. resolveSpatialMovePreview also reports snappedAnchor metadata when snapAnchors provided
    const previewWithSnap = resolveSpatialMovePreview(
      state,
      p0,
      chosenAnchor.x + 0.15,
      chosenAnchor.y - 0.15,
      1,
      anchors
    );
    expect(previewWithSnap?.snappedAnchor?.id).toBe(chosenAnchor.id);
  });

  it('enforces 100% pure TypeScript isolation in src/game/tacticalSnap.ts (INV-21 & WX-08)', () => {
    const stripped = tacticalSnapRaw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    const forbidden =
      /\b(?:window|document|navigator|wx|fetch|localStorage|sessionStorage)\b|from\s+['"](?:react|[^'"]*(?:cosmetics|platform))['"]/g;
    expect(stripped.match(forbidden)).toBeNull();
  });

  it('v4.2 quantizeAndSnapMovePoint free mode bypasses magnetic anchors & cover dock with 0.05" precision', () => {
    const state = buildVolkusFirefightState();
    const p0 = state.operatives[0];
    const anchors = computeTacticalSnapAnchors(state, 1);
    const targetAnchor = anchors[0];
    expect(targetAnchor).toBeDefined();

    // Right next to a magnetic anchor (0.12" away) -> free mode MUST NOT snap to anchor
    const freeNearAnchor = quantizeAndSnapMovePoint(
      targetAnchor.x + 0.12,
      targetAnchor.y - 0.08,
      p0,
      state.killzone,
      anchors,
      1,
      0.5,
      { mode: 'free', freeStepInches: 0.05 }
    );
    expect(freeNearAnchor.snappedAnchor).toBeNull();
    expect(freeNearAnchor.dockedToCover).toBe(false);
    expect(freeNearAnchor.x).toBeCloseTo(
      Math.round((targetAnchor.x + 0.12) * 20) / 20,
      4
    );
    expect(freeNearAnchor.y).toBeCloseTo(
      Math.round((targetAnchor.y - 0.08) * 20) / 20,
      4
    );

    // Right next to a heavy cover wall -> free mode MUST NOT dock to cover edge, rounds to 0.05"
    const { grot25mm } = buildNobzTestOperatives();
    const wallKillzone: KillzoneMap = {
      ...state.killzone,
      terrains: [
        {
          id: 'test_free_wall',
          name: '自由模式测试墙',
          trait: 'heavy',
          x: 8.0,
          y: 14.0,
          width: 6.0,
          height: 1.0,
          visualStyle: 'ruin_l_wall',
        },
      ],
    };
    const freeNearWall = quantizeAndSnapMovePoint(
      11.23,
      15.67,
      grot25mm,
      wallKillzone,
      [],
      1,
      0.5,
      { mode: 'free', freeStepInches: 0.05 }
    );
    expect(freeNearWall.snappedAnchor).toBeNull();
    expect(freeNearWall.dockedToCover).toBe(false);
    expect(freeNearWall.x).toBeCloseTo(11.25, 4);
    expect(freeNearWall.y).toBeCloseTo(15.65, 4);
  });

  it('v4.2 softer snap mode ({ anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 }) misses at 0.60" and hits at 0.40"', () => {
    const state = buildVolkusFirefightState();
    const p0 = state.operatives[0];
    const anchors = computeTacticalSnapAnchors(state, 1);
    const targetAnchor = anchors[0];
    expect(targetAnchor).toBeDefined();

    // 0.60" away from anchor -> legacy default (0.75") snaps, softer snap (0.45") misses!
    const softMiss = quantizeAndSnapMovePoint(
      targetAnchor.x + 0.6,
      targetAnchor.y,
      p0,
      state.killzone,
      [targetAnchor],
      1,
      0.5,
      { mode: 'snap', anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 }
    );
    expect(softMiss.snappedAnchor).toBeNull();

    // 0.40" away from anchor -> softer snap (0.45") hits!
    const softHit = quantizeAndSnapMovePoint(
      targetAnchor.x + 0.4,
      targetAnchor.y,
      p0,
      state.killzone,
      [targetAnchor],
      1,
      0.5,
      { mode: 'snap', anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 }
    );
    expect(softHit.snappedAnchor?.id).toBe(targetAnchor.id);

    // Cover dock with softer coverDockExtraRange (0.28") vs legacy (0.45") for 25mm base (r = 0.50")
    const { grot25mm } = buildNobzTestOperatives();
    const wallKillzone: KillzoneMap = {
      ...state.killzone,
      terrains: [
        {
          id: 'test_soft_cover',
          name: '轻吸附测试墙',
          trait: 'heavy',
          x: 8.0,
          y: 14.0,
          width: 6.0,
          height: 1.0, // bottom edge at y = 15.0
          visualStyle: 'ruin_l_wall',
        },
      ],
    };
    // outBottom = 0.88" -> > 0.50 + 0.28 (0.78"), <= 0.50 + 0.45 (0.95")
    const softCoverMiss = quantizeAndSnapMovePoint(
      11.0,
      15.88,
      grot25mm,
      wallKillzone,
      [],
      1,
      0.5,
      { mode: 'snap', anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 }
    );
    expect(softCoverMiss.dockedToCover).toBe(false);

    // outBottom = 0.72" -> <= 0.50 + 0.28 (0.78") -> docks cleanly
    const softCoverHit = quantizeAndSnapMovePoint(
      11.0,
      15.72,
      grot25mm,
      wallKillzone,
      [],
      1,
      0.5,
      { mode: 'snap', anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 }
    );
    expect(softCoverHit.dockedToCover).toBe(true);
  });

  it('v4.2 resolveSpatialMovePreview & resolveSpatialBoardIntent skip tappedMagneticAnchor in free mode', () => {
    const state = buildVolkusFirefightState();
    const p0 = state.operatives[0];
    const openState: GameState = {
      ...state,
      killzone: {
        ...state.killzone,
        terrains: [],
        objectives: [],
      },
    };
    const anchors = computeTacticalSnapAnchors(openState, 1);
    const targetAnchor = anchors[0];
    expect(targetAnchor).toBeDefined();

    // Slightly offset from anchor on clear ground
    const tapX = targetAnchor.x + 0.14;
    const tapY = targetAnchor.y - 0.12;

    const freePreview = resolveSpatialMovePreview(
      openState,
      p0,
      tapX,
      tapY,
      1,
      anchors,
      'free'
    );
    expect(freePreview).not.toBeNull();
    expect(freePreview!.snappedAnchor).toBeNull();
    expect(freePreview!.dockedToCover).toBe(false);
    expect(freePreview!.preview.valid).toBe(true);
    expect(freePreview!.preview.destX).toBeCloseTo(Math.round(tapX * 20) / 20, 4);
    expect(freePreview!.preview.destY).toBeCloseTo(Math.round(tapY * 20) / 20, 4);

    // On touch in 'free' mode, tapping right on an anchor MUST stage touch confirm instead of 1-tap anchor snap!
    const freeTouchIntent = resolveSpatialBoardIntent(
      openState,
      tapX,
      tapY,
      'touch',
      null,
      1,
      anchors,
      'free'
    );
    expect(freeTouchIntent.type).toBe('stage_touch_move_confirm');
    if (freeTouchIntent.type === 'stage_touch_move_confirm') {
      expect(freeTouchIntent.preview.destX).toBeCloseTo(Math.round(tapX * 20) / 20, 4);
      expect(freeTouchIntent.preview.destY).toBeCloseTo(Math.round(tapY * 20) / 20, 4);
    }

    // In 'snap' mode, tapping 0.60" from anchor misses tappedMagneticAnchor (tightened to 0.45")
    const snapMissIntent = resolveSpatialBoardIntent(
      openState,
      targetAnchor.x + 0.6,
      targetAnchor.y,
      'touch',
      null,
      1,
      [targetAnchor],
      'snap'
    );
    expect(snapMissIntent.type).toBe('stage_touch_move_confirm');
  });

  it('v4.2 deployment micro-nudge (> 0.25" from selected op center) repositions while <= 0.25" keeps selection', () => {
    const base = buildVolkusFirefightState();
    const p0 = { ...base.operatives[0], x: 11.0, y: 28.0 };
    const p1 = { ...base.operatives[1], x: 6.0, y: 28.0 };
    const e0 = { ...base.operatives[2], x: 11.0, y: 2.0 };
    const deployState: GameState = {
      ...base,
      phase: 'deployment',
      deployingSide: 'player',
      selectedOperativeId: p0.uid,
      operatives: [p0, p1, e0],
    };

    // Micro-nudge 0.40" off selected op center (still inside operative hit pad) -> reposition_deployment
    const microNudge = resolveSpatialBoardIntent(
      deployState,
      p0.x + 0.4,
      p0.y,
      'mouse',
      null,
      1
    );
    expect(microNudge).toEqual({
      type: 'reposition_deployment',
      x: p0.x + 0.4,
      y: p0.y,
    });

    // Click within 0.25" of selected op center -> select_friendly
    const centerTap = resolveSpatialBoardIntent(
      deployState,
      p0.x + 0.15,
      p0.y - 0.1,
      'mouse',
      null,
      1
    );
    expect(centerTap).toEqual({ type: 'select_friendly', opUid: p0.uid });

    // Click a different friendly op -> select_friendly
    const otherFriendlyTap = resolveSpatialBoardIntent(
      deployState,
      p1.x + 0.35,
      p1.y,
      'mouse',
      null,
      1
    );
    expect(otherFriendlyTap).toEqual({ type: 'select_friendly', opUid: p1.uid });

    // Click an enemy op -> inspect_unit
    const enemyTap = resolveSpatialBoardIntent(
      deployState,
      e0.x,
      e0.y,
      'mouse',
      null,
      1
    );
    expect(enemyTap).toEqual({ type: 'inspect_unit', opUid: e0.uid });
  });

  it('v4.2 resolveDropZoneSpot preserves fine 0.05" micro-adjustments during opening deployment', () => {
    const base = buildVolkusFirefightState();
    const p0 = { ...base.operatives[0], x: 11.0, y: 28.0 };
    const deployState: GameState = {
      ...base,
      phase: 'deployment',
      deployingSide: 'player',
      killzone: {
        ...base.killzone,
        terrains: [],
      },
      operatives: [p0],
    };

    const spot = resolveDropZoneSpot(deployState, p0, 11.24, 27.63);
    expect(spot.ok).toBe(true);
    expect(spot.x).toBeCloseTo(11.25, 4);
    expect(spot.y).toBeCloseTo(27.65, 4);

    // Out of blue 4" drop zone -> rejected
    const outSpot = resolveDropZoneSpot(deployState, p0, 11.25, 24.5);
    expect(outSpot.ok).toBe(false);
  });
});
