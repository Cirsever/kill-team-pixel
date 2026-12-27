import { describe, expect, it } from 'vitest';
import camera2dRaw from '../game/camera2d.ts?raw';
import directorRaw from '../game/director.ts?raw';
import spatialInputRaw from '../game/spatialInput.ts?raw';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { createInitialGameState, makeEffect } from '../engine/gameLogic';
import { distPoints, getBaseRadiusInches } from '../engine/geometry';
import {
  BOARD_CENTER_X,
  BOARD_CENTER_Y,
  DUEL_DOCK_Y_SHIFT_INCHES,
  MAX_HIT_STOP_SEC,
  MAX_SHAKE_INCHES,
  addCameraTrauma,
  createInitialCamera2D,
  focusCameraOnDuel,
  focusCameraOnPoint,
  getCameraEffectivePose,
  resetCameraToBoard,
  stepCamera2D,
} from '../game/camera2d';
import {
  consumeDirectorCameraCue,
  createInitialDirectorState,
  enqueueCombatBurst,
  getInterpolatedOperativePose,
  hasBlockingDirectorAnimation,
  ingestStateTransition,
  skipActiveDirectorClips,
  stepDirector,
} from '../game/director';
import {
  computeSpatialAffordances,
  resolveSpatialBoardIntent,
  resolveSpatialMovePreview,
  type PendingTouchMoveConfirm,
} from '../game/spatialInput';
import type { GameState, OperativeInstance, WeaponProfile } from '../types/game';

function buildOpenFirefightState(): GameState {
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

  // Strip obstacles for deterministic open-board geometry tests
  const openKillzone = {
    ...base.killzone,
    terrains: [],
  };

  const playerOps = base.operatives.filter((o) => o.side === 'player');
  const p0 =
    playerOps.find(
      (o) =>
        o.template.weapons.some(
          (w) =>
            w.type === 'ranged' && w.range === undefined && !w.rules.includes('silent')
        ) && !o.template.weapons.some((w) => w.type === 'ranged' && w.rules.includes('silent'))
    ) ?? playerOps[0]!;
  const p1 = playerOps.find((o) => o.uid !== p0.uid)!;
  const e0 = base.operatives.find((o) => o.side === 'enemy')!;
  const e1 = base.operatives.filter((o) => o.side === 'enemy')[1]!;

  const positionedOps: OperativeInstance[] = [
    {
      ...p0,
      x: 10,
      y: 20,
      elevation: 1,
      order: 'engage',
      ap: p0.maxAp,
      activatedThisTurn: false,
    },
    {
      ...p1,
      x: 5,
      y: 24,
      elevation: 1,
      order: 'conceal',
      ap: p1.maxAp,
      activatedThisTurn: false,
    },
    {
      ...e0,
      x: 10,
      y: 8,
      elevation: 1,
      order: 'engage',
      ap: e0.maxAp,
      activatedThisTurn: false,
    },
    {
      ...e1,
      x: 16,
      y: 8,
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
    killzone: openKillzone,
    operatives: positionedOps,
    selectedOperativeId: positionedOps[0].uid,
    zoneTokens: [],
  };
}

describe('Phase 1A: Camera2D pure spring-damped camera', () => {
  it('converges exponentially toward focused targets and clamps bounds cleanly', () => {
    let cam = createInitialCamera2D();
    expect(cam.x).toBe(BOARD_CENTER_X);
    expect(cam.y).toBe(BOARD_CENTER_Y);
    expect(cam.zoom).toBe(1);

    // Out-of-bounds focus targets must clamp to safe board framing limits
    cam = focusCameraOnPoint(cam, 99, -10, 5.0);
    expect(cam.targetX).toBe(18);
    expect(cam.targetY).toBe(5);
    expect(cam.targetZoom).toBe(2.0);
    expect(cam.duelSpotlight.active).toBe(false);

    // Step 1.5s in 30ms ticks -> exponential spring should converge within 0.01
    for (let i = 0; i < 50; i++) {
      cam = stepCamera2D(cam, 0.03);
    }
    expect(cam.x).toBeCloseTo(18, 2);
    expect(cam.y).toBeCloseTo(5, 2);
    expect(cam.zoom).toBeCloseTo(2.0, 2);

    // Reset returns to board center (11, 15) zoom 1.0
    cam = resetCameraToBoard(cam);
    expect(cam.targetX).toBe(BOARD_CENTER_X);
    expect(cam.targetY).toBe(BOARD_CENTER_Y);
    expect(cam.targetZoom).toBe(1);
    for (let i = 0; i < 60; i++) {
      cam = stepCamera2D(cam, 0.03);
    }
    expect(cam.x).toBeCloseTo(BOARD_CENTER_X, 2);
    expect(cam.y).toBeCloseTo(BOARD_CENTER_Y, 2);
    expect(cam.zoom).toBeCloseTo(1, 2);
  });

  it('frames duels with +2.4" southward Y-offset above bottom duel dock and fades spotlight alpha', () => {
    let cam = createInitialCamera2D();
    // Close duel at (8, 12) vs (12, 14) -> midpoint (10, 13), dist ~ 4.47
    cam = focusCameraOnDuel(cam, 8, 12, 12, 14);
    expect(cam.targetX).toBeCloseTo(10, 5);
    expect(cam.targetY).toBeCloseTo(13 + DUEL_DOCK_Y_SHIFT_INCHES, 5);
    expect(cam.targetZoom).toBeGreaterThanOrEqual(1.16);
    expect(cam.targetZoom).toBeLessThanOrEqual(1.52);
    expect(cam.duelSpotlight.active).toBe(true);
    expect(cam.duelSpotlight.ax).toBe(8);
    expect(cam.duelSpotlight.dy).toBe(14);

    // Long-range duel clamps zoom smoothly to >= 1.16
    const longCam = focusCameraOnDuel(createInitialCamera2D(), 2, 4, 20, 24);
    expect(longCam.targetZoom).toBeCloseTo(1.16, 4);

    // Stepping fades duelSpotlight.alpha smoothly toward 1
    for (let i = 0; i < 40; i++) {
      cam = stepCamera2D(cam, 0.025);
    }
    expect(cam.duelSpotlight.alpha).toBeGreaterThan(0.98);

    // Resetting deactivates spotlight and fades alpha back to 0
    cam = resetCameraToBoard(cam);
    for (let i = 0; i < 40; i++) {
      cam = stepCamera2D(cam, 0.025);
    }
    expect(cam.duelSpotlight.alpha).toBe(0);
  });

  it('applies quadratic trauma shake bounded within +-0.45" and decays cleanly to zero', () => {
    let cam = createInitialCamera2D();
    cam = addCameraTrauma(cam, 0.5);
    expect(cam.trauma).toBe(0.5);

    const halfAmp = Math.hypot(cam.shakeOffsetX, cam.shakeOffsetY);
    expect(Math.abs(cam.shakeOffsetX)).toBeLessThanOrEqual(MAX_SHAKE_INCHES);
    expect(Math.abs(cam.shakeOffsetY)).toBeLessThanOrEqual(MAX_SHAKE_INCHES);

    const fullCam = addCameraTrauma(createInitialCamera2D(), 1.5); // clamps trauma to 1.0
    expect(fullCam.trauma).toBe(1);
    const fullAmp = Math.hypot(fullCam.shakeOffsetX, fullCam.shakeOffsetY);
    // Quadratic scaling: trauma=1.0 produces 4x amplitude of trauma=0.5 at identical initial phase
    expect(fullAmp / halfAmp).toBeCloseTo(4.0, 2);

    const pose = getCameraEffectivePose(fullCam);
    expect(pose.x).toBeCloseTo(fullCam.x + fullCam.shakeOffsetX, 6);
    expect(pose.y).toBeCloseTo(fullCam.y + fullCam.shakeOffsetY, 6);

    // Trauma decays at 2.4/s -> after 0.5s trauma=1.0 should hit 0
    let stepped = fullCam;
    for (let i = 0; i < 20; i++) {
      stepped = stepCamera2D(stepped, 0.03);
    }
    expect(stepped.trauma).toBe(0);
    expect(stepped.shakeOffsetX).toBe(0);
    expect(stepped.shakeOffsetY).toBe(0);
  });

  it('freezes camera motion and peak shake during hitStopRemainingSec and releases cleanly', () => {
    let cam = focusCameraOnPoint(createInitialCamera2D(), 16, 20, 1.4);
    cam = addCameraTrauma(cam, 0.8, 0.5); // clamps hitStop to MAX_HIT_STOP_SEC (0.12s)
    expect(cam.hitStopRemainingSec).toBe(MAX_HIT_STOP_SEC);

    const peakShakeX = cam.shakeOffsetX;
    const peakShakeY = cam.shakeOffsetY;
    const startX = cam.x;
    expect(Math.abs(peakShakeX)).toBeGreaterThan(0.1);

    // Step 0.05s (< 0.12s): hit-stop holds impact frame completely frozen
    cam = stepCamera2D(cam, 0.05);
    expect(cam.hitStopRemainingSec).toBeCloseTo(0.07, 5);
    expect(cam.x).toBe(startX);
    expect(cam.trauma).toBe(0.8);
    expect(cam.shakeOffsetX).toBe(peakShakeX);
    expect(cam.shakeOffsetY).toBe(peakShakeY);

    // Step 0.10s (consumes remaining 0.07s hit-stop, advances 0.03s of spring + decay)
    cam = stepCamera2D(cam, 0.1);
    expect(cam.hitStopRemainingSec).toBe(0);
    expect(cam.x).toBeGreaterThan(startX);
    expect(cam.trauma).toBeLessThan(0.8);
  });

  it('clamps extreme or invalid dtSec safely without NaN or overshoot', () => {
    const start = focusCameraOnPoint(createInitialCamera2D(), 16, 20, 1.5);
    const nanStep = stepCamera2D(start, Number.NaN);
    expect(nanStep).toEqual(start);

    const hugeStep = stepCamera2D(start, 999);
    const clampedStep = stepCamera2D(start, 0.1);
    expect(hugeStep.x).toBeCloseTo(clampedStep.x, 6);
    expect(hugeStep.y).toBeCloseTo(clampedStep.y, 6);
    expect(hugeStep.zoom).toBeCloseTo(clampedStep.zoom, 6);
  });
});

describe('Phase 1A: BattleDirector choreography queue', () => {
  it('enqueues smooth LocomotionClip and cameraCue when an AI operative moves (zero 0ms teleport)', () => {
    const prev = buildOpenFirefightState();
    const enemyOp = prev.operatives.find((o) => o.side === 'enemy')!;
    const next: GameState = {
      ...prev,
      activeTurnSide: 'enemy',
      operatives: prev.operatives.map((o) =>
        o.uid === enemyOp.uid ? { ...o, x: enemyOp.x + 4.5, y: enemyOp.y + 3.0 } : o
      ),
    };

    const dir = ingestStateTransition(createInitialDirectorState(), prev, next);
    expect(dir.locomotionClips).toHaveLength(1);
    const clip = dir.locomotionClips[0];
    expect(clip.opUid).toBe(enemyOp.uid);
    expect(clip.fromX).toBe(enemyOp.x);
    expect(clip.fromY).toBe(enemyOp.y);
    expect(clip.toX).toBe(enemyOp.x + 4.5);
    expect(clip.toY).toBe(enemyOp.y + 3.0);
    expect(clip.durationSec).toBeGreaterThanOrEqual(0.28);
    expect(clip.durationSec).toBeLessThanOrEqual(0.55);
    expect(hasBlockingDirectorAnimation(dir)).toBe(true);

    // Camera cue tracks moving AI unit
    expect(dir.cameraCue).not.toBeNull();
    expect(dir.cameraCue!.x).toBeCloseTo(enemyOp.x + 4.5, 4);
    expect(dir.cameraCue!.y).toBeCloseTo(enemyOp.y + 3.0, 4);
  });

  it('enqueues FloatingPopup, knockback RecoilState, and trauma/hitStop cameraCue on HP decrease & kill', () => {
    const prev = buildOpenFirefightState();
    const enemyOp = prev.operatives.find((o) => o.side === 'enemy')!;
    const playerOp = prev.operatives.find((o) => o.side === 'player')!;

    // Normal hit (-3 HP)
    const afterNormalHit: GameState = {
      ...prev,
      selectedOperativeId: playerOp.uid,
      operatives: prev.operatives.map((o) =>
        o.uid === enemyOp.uid ? { ...o, hp: Math.max(1, o.hp - 3) } : o
      ),
    };
    const dirHit = ingestStateTransition(createInitialDirectorState(), prev, afterNormalHit);
    expect(dirHit.popups).toHaveLength(1);
    expect(dirHit.popups[0].text).toBe('-3');
    expect(dirHit.popups[0].color).toBe('#ff5252');
    expect(dirHit.recoilsByOp[enemyOp.uid]).toBeDefined();
    expect(dirHit.cameraCue?.trauma).toBeCloseTo(0.3, 4);
    expect(dirHit.cameraCue?.hitStopSec).toBeCloseTo(0.025, 4);

    // Heavy/lethal hit (slain -> 0 HP)
    const afterKill: GameState = {
      ...prev,
      operatives: prev.operatives.map((o) =>
        o.uid === enemyOp.uid ? { ...o, hp: 0 } : o
      ),
    };
    const dirKill = ingestStateTransition(createInitialDirectorState(), prev, afterKill);
    expect(dirKill.popups).toHaveLength(1);
    expect(dirKill.popups[0].text).toContain('💀 击破!');
    expect(dirKill.popups[0].color).toBe('#ffd54f');
    expect(dirKill.popups[0].isCrit).toBe(true);
    expect(dirKill.cameraCue?.trauma).toBeCloseTo(0.55, 4);
    expect(dirKill.cameraCue?.hitStopSec).toBeCloseTo(0.055, 4);
  });

  it('enqueues ProjectileClips only for newly added beam/slash/explosion effects', () => {
    const existingFx = makeEffect({
      type: 'beam',
      x: 10,
      y: 20,
      targetX: 10,
      targetY: 8,
      color: '#ffd54f',
    });
    const prev: GameState = {
      ...buildOpenFirefightState(),
      effects: [existingFx],
    };
    const newPlasma = makeEffect({
      type: 'beam',
      x: 10,
      y: 20,
      targetX: 16,
      targetY: 8,
      color: '#5ce1ff',
    });
    const newSlash = makeEffect({
      type: 'slash',
      x: 10,
      y: 9,
      targetX: 10,
      targetY: 8,
      color: '#ff6b6b',
    });
    const next: GameState = {
      ...prev,
      effects: [existingFx, newPlasma, newSlash],
    };

    const dir = ingestStateTransition(createInitialDirectorState(), prev, next);
    expect(dir.projectileClips).toHaveLength(2);
    expect(dir.projectileClips[0].style).toBe('plasma');
    expect(dir.projectileClips[1].style).toBe('slash');
    expect(hasBlockingDirectorAnimation(dir)).toBe(true);
  });

  it('emits phaseBanner on phase/TP transition (<=0.95s) and suppresses routine activation handover spam', () => {
    const prev = buildOpenFirefightState();
    const strategyPrev: GameState = { ...prev, phase: 'strategy', turningPoint: 2 };
    const firefightNext: GameState = { ...prev, phase: 'firefight', turningPoint: 2, activeTurnSide: 'player' };

    const dirPhase = ingestStateTransition(createInitialDirectorState(), strategyPrev, firefightNext);
    expect(dirPhase.phaseBanner?.title).toContain('第 2 转折点 · 交火开启');
    expect(dirPhase.phaseBanner?.tone).toBe('blue');
    expect(dirPhase.phaseBanner?.durationSec).toBeLessThanOrEqual(0.95);

    const enemyTurnNext: GameState = { ...firefightNext, activeTurnSide: 'enemy' };
    const dirTurn = ingestStateTransition(createInitialDirectorState(), firefightNext, enemyTurnNext);
    expect(dirTurn.phaseBanner).toBeNull();
  });

  it('interpolates midpoint walk-hop pose and decaying recoil accurately', () => {
    const prev = buildOpenFirefightState();
    const p0 = prev.operatives[0];
    const movedOp: OperativeInstance = { ...p0, x: p0.x + 4, y: p0.y - 4 };
    const next: GameState = {
      ...prev,
      operatives: prev.operatives.map((o) => (o.uid === p0.uid ? movedOp : o)),
    };

    let dir = ingestStateTransition(createInitialDirectorState(), prev, next);
    const clip = dir.locomotionClips[0];

    // Step to ~45% of locomotion duration (sin(0.45 * 3π) != 0 -> clear positive hop)
    const targetElapsed = clip.durationSec * 0.45;
    let acc = 0;
    while (acc < targetElapsed) {
      const step = Math.min(0.02, targetElapsed - acc);
      dir = stepDirector(dir, step);
      acc += step;
    }

    const midPose = getInterpolatedOperativePose(dir, movedOp);
    expect(midPose.isWalking).toBe(true);
    expect(midPose.x).toBeGreaterThan(p0.x);
    expect(midPose.x).toBeLessThan(movedOp.x);
    expect(midPose.y).toBeLessThan(p0.y);
    expect(midPose.y).toBeGreaterThan(movedOp.y);
    expect(midPose.hopOffsetPx).toBeGreaterThan(0.5);

    // Enqueue combat burst directly (e.g. from OnBoardDuelDock) and verify recoil + skip
    dir = enqueueCombatBurst(dir, {
      attackerUid: prev.operatives[2].uid,
      defenderUid: movedOp.uid,
      fromX: 10,
      fromY: 8,
      toX: movedOp.x,
      toY: movedOp.y,
      isPlasma: true,
      isCrit: true,
      damageText: '暴击 -5',
    });
    expect(dir.projectileClips.some((c) => c.style === 'plasma')).toBe(true);
    expect(dir.cameraCue?.trauma).toBeCloseTo(0.55, 4);

    const recoiledPose = getInterpolatedOperativePose(dir, movedOp);
    expect(Math.hypot(recoiledPose.recoilX, recoiledPose.recoilY)).toBeGreaterThan(0.1);

    // Consuming camera cue clears it without altering active clips
    const consumed = consumeDirectorCameraCue(dir);
    expect(consumed.cameraCue).toBeNull();
    expect(hasBlockingDirectorAnimation(consumed)).toBe(true);

    // Skipping active clips guarantees zero soft-lock
    const skipped = skipActiveDirectorClips(consumed);
    expect(hasBlockingDirectorAnimation(skipped)).toBe(false);
    expect(skipped.locomotionClips).toHaveLength(0);
    expect(skipped.projectileClips).toHaveLength(0);
    expect(skipped.phaseBanner).toBeNull();
    const settledPose = getInterpolatedOperativePose(skipped, movedOp);
    expect(settledPose.isWalking).toBe(false);
    expect(settledPose.x).toBe(movedOp.x);
    expect(settledPose.y).toBe(movedOp.y);
    expect(settledPose.hopOffsetPx).toBe(0);
  });
});

describe('Phase 1A: SpatialInput one-thumb direct manipulation', () => {
  it('selects friendly operative when tapped in idle mode and inspects when already selected', () => {
    const state = buildOpenFirefightState();
    const p0 = state.operatives[0];
    const p1 = state.operatives[1];

    const selectIntent = resolveSpatialBoardIntent(state, p1.x, p1.y, 'mouse', null, 1);
    expect(selectIntent).toEqual({ type: 'select_friendly', opUid: p1.uid });

    const inspectIntent = resolveSpatialBoardIntent(state, p0.x, p0.y, 'mouse', null, 1);
    expect(inspectIntent).toEqual({ type: 'inspect_unit', opUid: p0.uid });
  });

  it('commits move on mouse 1-click and automatically promotes to dash after hasMovedThisActivation', () => {
    const state = buildOpenFirefightState();
    const p0 = state.operatives[0];

    // 1. Fresh operative in idle mode -> mouse click on ground 4" ahead returns commit_move ('move')
    const moveIntent = resolveSpatialBoardIntent(state, p0.x, p0.y - 4, 'mouse', null, 1);
    expect(moveIntent.type).toBe('commit_move');
    if (moveIntent.type === 'commit_move') {
      expect(moveIntent.actionKind).toBe('move');
      expect(moveIntent.preview.valid).toBe(true);
    }

    // 2. After moving once with AP remaining -> idle mode automatically previews & commits 'dash' (3")
    const afterMovedState: GameState = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === p0.uid
          ? { ...o, hasMovedThisActivation: true, ap: Math.max(1, o.ap - 1) }
          : o
      ),
    };
    const afterMovedOp = afterMovedState.operatives[0];
    const dashPreviewRes = resolveSpatialMovePreview(
      afterMovedState,
      afterMovedOp,
      afterMovedOp.x,
      afterMovedOp.y - 2.5,
      1
    );
    expect(dashPreviewRes?.actionKind).toBe('dash');
    expect(dashPreviewRes?.preview.valid).toBe(true);

    const dashIntent = resolveSpatialBoardIntent(
      afterMovedState,
      afterMovedOp.x,
      afterMovedOp.y - 2.5,
      'mouse',
      null,
      1
    );
    expect(dashIntent.type).toBe('commit_move');
    if (dashIntent.type === 'commit_move') {
      expect(dashIntent.actionKind).toBe('dash');
      expect(dashIntent.preview.valid).toBe(true);
    }
  });

  it('stages touch move confirmation on 1st tap and commits on 2nd tap within 1.8" of ghost', () => {
    const state = buildOpenFirefightState();
    const p0 = state.operatives[0];
    const destX = p0.x + 2;
    const destY = p0.y - 3;

    // 1st touch tap -> stage_touch_move_confirm
    const firstTap = resolveSpatialBoardIntent(state, destX, destY, 'touch', null, 1);
    expect(firstTap.type).toBe('stage_touch_move_confirm');
    if (firstTap.type !== 'stage_touch_move_confirm') return;

    const pending: PendingTouchMoveConfirm = {
      x: destX,
      y: destY,
      actionKind: firstTap.actionKind,
      preview: firstTap.preview,
    };

    // 2nd touch tap within 1.8" of staged ghost -> commit_move
    const confirmTap = resolveSpatialBoardIntent(
      state,
      firstTap.preview.destX + 0.8,
      firstTap.preview.destY - 0.5,
      'touch',
      pending,
      1
    );
    expect(confirmTap.type).toBe('commit_move');
    if (confirmTap.type === 'commit_move') {
      expect(confirmTap.actionKind).toBe('move');
      expect(confirmTap.preview.destX).toBeCloseTo(firstTap.preview.destX, 4);
    }

    // Tapping far away (> 1.8") on a different valid spot re-stages instead of committing old ghost
    const retargetTap = resolveSpatialBoardIntent(
      state,
      p0.x - 3,
      p0.y - 2,
      'touch',
      pending,
      1
    );
    expect(retargetTap.type).toBe('stage_touch_move_confirm');
  });

  it('resolves direct_fight when tapping an enemy within 1" melee control range', () => {
    const base = buildOpenFirefightState();
    const p0 = base.operatives[0];
    const e0 = base.operatives[2];
    const contactDist =
      getBaseRadiusInches(p0.template.baseSize) + getBaseRadiusInches(e0.template.baseSize) + 0.3;

    const meleeState: GameState = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.uid === e0.uid ? { ...o, x: p0.x, y: p0.y - contactDist } : o
      ),
    };

    const affordances = computeSpatialAffordances(meleeState, meleeState.operatives[0]);
    expect(affordances.fightTargetIds.has(e0.uid)).toBe(true);
    expect(affordances.canDirectMove).toBe(false);

    const intent = resolveSpatialBoardIntent(
      meleeState,
      p0.x,
      p0.y - contactDist,
      'mouse',
      null,
      1
    );
    expect(intent).toEqual({ type: 'direct_fight', targetUid: e0.uid });
  });

  it('resolves direct_shoot with flipToEngage=true when in conceal at full AP', () => {
    const base = buildOpenFirefightState();
    const p0 = base.operatives[0];
    const e0 = base.operatives[2];
    // Place enemy 14" away (shootable by bolter, out of 8" charge range), operative in Conceal at full AP
    const concealState: GameState = {
      ...base,
      operatives: base.operatives.map((o) => {
        if (o.uid === p0.uid) {
          return { ...o, order: 'conceal', ap: o.maxAp };
        }
        if (o.uid === e0.uid) {
          return { ...o, x: p0.x, y: p0.y - 14 };
        }
        return o;
      }),
    };

    const intent = resolveSpatialBoardIntent(
      concealState,
      p0.x,
      p0.y - 14,
      'mouse',
      null,
      1
    );
    expect(intent.type).toBe('direct_shoot');
    if (intent.type === 'direct_shoot') {
      expect(intent.targetUid).toBe(e0.uid);
      expect(intent.flipToEngage).toBe(true);
      expect(intent.preview.valid).toBe(true);
    }
  });

  it('prefers Silent weapons without flipping order when shooting from Conceal', () => {
    const base = buildOpenFirefightState();
    const p0 = base.operatives[0];
    const e0 = base.operatives[2];
    const silentRifle: WeaponProfile = {
      id: 'test_silent_rifle',
      name: '静默狙击步枪',
      nameEn: 'Silent Sniper Rifle',
      type: 'ranged',
      attacks: 4,
      hit: 3,
      dmgNormal: 3,
      dmgCrit: 4,
      rules: ['silent'],
    };

    const silentState: GameState = {
      ...base,
      operatives: base.operatives.map((o) => {
        if (o.uid === p0.uid) {
          return {
            ...o,
            order: 'conceal',
            ap: o.maxAp,
            template: {
              ...o.template,
              weapons: [...o.template.weapons, silentRifle],
            },
          };
        }
        if (o.uid === e0.uid) {
          return { ...o, x: p0.x, y: p0.y - 14 };
        }
        return o;
      }),
    };

    const intent = resolveSpatialBoardIntent(silentState, p0.x, p0.y - 14, 'mouse', null, 1);
    expect(intent.type).toBe('direct_shoot');
    if (intent.type === 'direct_shoot') {
      expect(intent.weaponId).toBe('test_silent_rifle');
      expect(intent.flipToEngage).toBe(false);
    }
  });

  it('prompts prompt_enemy_action_choice when an enemy is BOTH shootable and chargeable in idle mode', () => {
    const base = buildOpenFirefightState();
    const p0 = base.operatives[0];
    const e0 = base.operatives[2];
    // 5" away -> well within both bolter range AND 8" charge distance!
    const bothState: GameState = {
      ...base,
      operatives: base.operatives.map((o) =>
        o.uid === e0.uid ? { ...o, x: p0.x, y: p0.y - 5.0 } : o
      ),
    };

    const intent = resolveSpatialBoardIntent(bothState, p0.x, p0.y - 5.0, 'mouse', null, 1);
    expect(intent.type).toBe('prompt_enemy_action_choice');
    if (intent.type === 'prompt_enemy_action_choice') {
      expect(intent.targetUid).toBe(e0.uid);
      expect(intent.shootOption.preview.valid).toBe(true);
      expect(intent.chargeOption.landingPreview.valid).toBe(true);
      const edgeDist =
        distPoints(
          intent.chargeOption.landingPreview.destX,
          intent.chargeOption.landingPreview.destY,
          p0.x,
          p0.y - 5.0
        ) -
        getBaseRadiusInches(p0.template.baseSize) -
        getBaseRadiusInches(e0.template.baseSize);
      expect(edgeDist).toBeLessThanOrEqual(0.95);
    }
  });

  it('resolves direct_charge when enemy is chargeable but not shootable (melee-only operative)', () => {
    const base = buildOpenFirefightState();
    const p0 = base.operatives[0];
    const e0 = base.operatives[2];
    const meleeOnlyWeapons = p0.template.weapons.filter((w) => w.type === 'melee');

    const chargeOnlyState: GameState = {
      ...base,
      operatives: base.operatives.map((o) => {
        if (o.uid === p0.uid) {
          return {
            ...o,
            order: 'engage',
            template: { ...o.template, weapons: meleeOnlyWeapons },
          };
        }
        if (o.uid === e0.uid) {
          return { ...o, x: p0.x, y: p0.y - 5.5 };
        }
        return o;
      }),
    };

    const intent = resolveSpatialBoardIntent(
      chargeOnlyState,
      p0.x,
      p0.y - 5.5,
      'mouse',
      null,
      1
    );
    expect(intent.type).toBe('direct_charge');
    if (intent.type === 'direct_charge') {
      expect(intent.targetUid).toBe(e0.uid);
      expect(intent.landingPreview.valid).toBe(true);
      expect(intent.flipToEngage).toBe(false);
    }
  });

  it('handles deployment phase selection, inspection, and ground repositioning', () => {
    const base = buildOpenFirefightState();
    const p1 = base.operatives[1];
    const e0 = base.operatives[2];
    const deployState: GameState = {
      ...base,
      phase: 'deployment',
      deployingSide: 'player',
    };

    expect(resolveSpatialBoardIntent(deployState, p1.x, p1.y, 'mouse', null, 1)).toEqual({
      type: 'select_friendly',
      opUid: p1.uid,
    });
    expect(resolveSpatialBoardIntent(deployState, e0.x, e0.y, 'mouse', null, 1)).toEqual({
      type: 'inspect_unit',
      opUid: e0.uid,
    });
    expect(resolveSpatialBoardIntent(deployState, 11.5, 27.5, 'mouse', null, 1)).toEqual({
      type: 'reposition_deployment',
      x: 11.5,
      y: 27.5,
    });
  });

  it('enforces 100% pure TypeScript isolation in src/game/* (zero DOM, React, storage, or cosmetics)', () => {
    const sources: Array<[string, string]> = [
      ['camera2d.ts', camera2dRaw],
      ['director.ts', directorRaw],
      ['spatialInput.ts', spatialInputRaw],
    ];
    const forbidden =
      /\b(?:window|document|navigator|localStorage|sessionStorage)\b|from\s+['"](?:react|[^'"]*cosmetics)['"]/g;

    for (const [file, src] of sources) {
      // Strip block & line comments before checking code tokens
      const stripped = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      const matches = stripped.match(forbidden);
      expect(matches, `${file} must remain 100% pure TS`).toBeNull();
    }
  });
});
