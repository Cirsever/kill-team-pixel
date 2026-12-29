/**
 * Pure TypeScript Tactical Magnetic Snap Anchors & 0.5" Grid / Cover Auto-Docking Engine.
 *
 * Powers mobile-first one-thumb Kill Team 3E movement without sacrificing real miniature
 * base-size collision physics (25mm / 28mm / 32mm / 40mm / 60x35mm) or tabletop rules:
 * - Pre-computes up to 7 de-clustered (>= 1.65"), rule-validated tactical snap anchors
 *   (Objective capture, Cover + Firing Lane, 2F Vantage rooftop, Stealth Cover, Flank Advance).
 * - Quantizes free-ground taps via 3-tier priority:
 *   1) Magnetic snap to anchor (<= 0.75")
 *   2) Real-base cover edge auto-docking (<= 0.45" beyond baseRadius -> edge +/- (baseRadius + 0.08"))
 *   3) Crisp 0.5" half-inch grid quantization.
 *
 * Zero DOM, React, storage, platform, or cosmetics dependencies — portable across Web Canvas
 * and WeChat Mini-Game (strictly compliant with INV-21 & WX-08).
 */

import type {
  FloorLevel,
  GameState,
  KillzoneMap,
  MovePreview,
  OperativeInstance,
  OrderState,
  TerrainFeature,
  WeaponProfile,
} from '../types/game';
import {
  computeFreeMovePreview,
  distPoints,
  evaluateShootingTarget,
  getBaseRadiusInches,
  getEffectiveMoveStat,
  getEnemiesInControlRange,
  getOperativeFloor,
  getVantageBuildingAt,
  isHeavyWeaponBlockedByMove,
  isMoveBlockedByHeavyShot,
  isValidStandingSpot,
  pointToRectDist,
  resolveErgonomicMovePreview,
} from '../engine/geometry';
import {
  canOperativeIgnoreHeavyMoveLimit,
  canPerformActionInCounteract,
  getEffectiveMaxShoots,
} from '../engine/gameLogic';

export type TacticalSnapKind =
  | 'cover_shot'
  | 'objective'
  | 'vantage'
  | 'stealth_cover'
  | 'flank_advance';

export interface TacticalSnapAnchor {
  id: string;
  x: number;
  y: number;
  elevation: FloorLevel;
  kind: TacticalSnapKind;
  badgeText: string;
  actionKind: 'move' | 'dash';
  preview: MovePreview;
  shootableEnemyCount: number;
  inCover: boolean;
  score: number;
}

export interface QuantizedMoveResult {
  x: number;
  y: number;
  elevation: FloorLevel;
  snappedAnchor: TacticalSnapAnchor | null;
  dockedToCover: boolean;
}

export type MovePlacementMode = 'snap' | 'free';

export interface QuantizeMoveOptions {
  mode?: MovePlacementMode;
  anchorSnapRadius?: number;
  coverDockExtraRange?: number;
  freeStepInches?: number;
}

const MAGNETIC_ANCHOR_SNAP_RADIUS_INCHES = 0.75;
const COVER_DOCK_EXTRA_RANGE_INCHES = 0.45;
const COVER_DOCK_INSIDE_TOLERANCE_INCHES = 0.15;
const COVER_DOCK_FLUSH_MARGIN_INCHES = 0.08;
const ANCHOR_COVER_EDGE_MARGIN_INCHES = 0.12;
const ANCHOR_PEEK_CORNER_OFFSET_INCHES = 0.35;
const MIN_ANCHOR_MOVE_DIST_INCHES = 0.85;
const MIN_ANCHOR_SEPARATION_INCHES = 1.65;
const MAX_TACTICAL_SNAP_ANCHORS = 7;

interface RawAnchorCandidate {
  x: number;
  y: number;
  floor: FloorLevel;
  hintKind: TacticalSnapKind;
  badgeText: string;
  objectiveId?: 'A' | 'B' | 'C';
  heavyCoverHint?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function roundCoord(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function quantizeCoord(value: number, stepInches: number): number {
  const safeStep = stepInches > 0 && Number.isFinite(stepInches) ? stepInches : 0.5;
  return roundCoord(Math.round(value / safeStep) * safeStep);
}

function canControlActiveSide(state: GameState): boolean {
  if (state.mode === 'pvp') return true;
  if (state.mode === 'online_pvp') {
    return state.onlineRole === state.activeTurnSide;
  }
  return state.activeTurnSide === 'player';
}

function getExtraMoveBonus(
  op: OperativeInstance,
  state: GameState,
  mode: 'move' | 'dash'
): number {
  const team = op.side === 'player' ? state.player : state.enemy;
  let extra = 0;
  if (mode === 'dash' && team.activePloys.includes('ploy_montka')) {
    extra += 1;
  }
  if (mode === 'dash' && team.selectedSubOptionId === 'montka_strike') {
    extra += 0.5;
  }
  if (team.activePloys.includes('ploy_univ_flank_march')) {
    extra += 1;
  }
  if (
    team.activePloys.includes('ploy_accelerant') &&
    (op.template.sprite === 'adm_ruststalker' || op.template.sprite === 'adm_infiltrator')
  ) {
    extra += 1;
  }
  return extra;
}

function terrainRectsOverlap(a: TerrainFeature, b: TerrainFeature): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function scoreWeaponExpectedOutput(weapon: WeaponProfile): number {
  return weapon.attacks * (weapon.dmgNormal * 0.7 + weapon.dmgCrit * 0.3) * ((7 - weapon.hit) / 6);
}

function getPrimaryRangedWeaponsAfterMove(
  op: OperativeInstance,
  actionKind: 'move' | 'dash',
  selectedWeaponId: string | null,
  ignoreHeavyMoveLimit: boolean
): WeaponProfile[] {
  const simulatedMovedOp: OperativeInstance = {
    ...op,
    hasMovedThisActivation: op.hasMovedThisActivation || actionKind === 'move',
    hasDashedThisActivation: op.hasDashedThisActivation || actionKind === 'dash',
  };
  return op.template.weapons
    .filter(
      (w) =>
        w.type === 'ranged' &&
        !isHeavyWeaponBlockedByMove(simulatedMovedOp, w, ignoreHeavyMoveLimit).blocked
    )
    .sort((a, b) => {
      if (selectedWeaponId) {
        if (a.id === selectedWeaponId) return -1;
        if (b.id === selectedWeaponId) return 1;
      }
      return scoreWeaponExpectedOutput(b) - scoreWeaponExpectedOutput(a);
    })
    .slice(0, 2);
}

function countShootableEnemiesFromSpot(
  state: GameState,
  mover: OperativeInstance,
  destX: number,
  destY: number,
  destElevation: FloorLevel,
  actionKind: 'move' | 'dash',
  rangedWeapons: WeaponProfile[],
  aliveEnemies: OperativeInstance[],
  ignoreHeavyMoveLimit: boolean,
  canFlipToEngage: boolean
): { shootableCount: number; requiresFlip: boolean } {
  if (rangedWeapons.length === 0 || aliveEnemies.length === 0) {
    return { shootableCount: 0, requiresFlip: false };
  }
  const maxShoots = getEffectiveMaxShoots(mover, state.operatives);
  if (
    mover.shootCountThisActivation >= maxShoots ||
    !canPerformActionInCounteract(mover, 'shoot')
  ) {
    return { shootableCount: 0, requiresFlip: false };
  }

  const baseSimOp: OperativeInstance = {
    ...mover,
    x: destX,
    y: destY,
    elevation: destElevation,
    hasMovedThisActivation: mover.hasMovedThisActivation || actionKind === 'move',
    hasDashedThisActivation: mover.hasDashedThisActivation || actionKind === 'dash',
  };

  const evaluateWithOrder = (order: OrderState, weapons: WeaponProfile[]): number => {
    if (weapons.length === 0) return 0;
    const simOp: OperativeInstance = { ...baseSimOp, order };
    const simOps = state.operatives.map((o) => (o.uid === mover.uid ? simOp : o));
    let count = 0;
    for (const enemy of aliveEnemies) {
      for (const weapon of weapons) {
        const res = evaluateShootingTarget(
          simOp,
          enemy,
          weapon,
          state.killzone,
          simOps,
          state.zoneTokens,
          { ignoreHeavyMoveLimit }
        );
        if (res.valid) {
          count += 1;
          break;
        }
      }
    }
    return count;
  };

  if (mover.order === 'engage') {
    return {
      shootableCount: evaluateWithOrder('engage', rangedWeapons),
      requiresFlip: false,
    };
  }

  // Conceal: evaluate Silent weapons first (no flip needed)
  const silentWeapons = rangedWeapons.filter((w) => w.rules.includes('silent'));
  if (silentWeapons.length > 0) {
    const silentCount = evaluateWithOrder('conceal', silentWeapons);
    if (silentCount > 0) {
      return { shootableCount: silentCount, requiresFlip: false };
    }
  }

  // If still at start of activation (no AP spent yet) and not counteracting, evaluate flip-to-Engage
  if (canFlipToEngage) {
    const flipCount = evaluateWithOrder('engage', rangedWeapons);
    if (flipCount > 0) {
      return { shootableCount: flipCount, requiresFlip: true };
    }
  }

  return { shootableCount: 0, requiresFlip: false };
}

function isNearCoverTerrain(
  x: number,
  y: number,
  baseR: number,
  killzone: KillzoneMap
): { nearCover: boolean; heavy: boolean } {
  let nearCover = false;
  let heavy = false;
  for (const t of killzone.terrains) {
    if (t.trait !== 'light' && t.trait !== 'heavy') continue;
    const edgeDist = pointToRectDist(x, y, t.x, t.y, t.width, t.height) - baseR;
    if (edgeDist <= 1.05) {
      nearCover = true;
      if (t.trait === 'heavy') heavy = true;
    }
  }
  return { nearCover, heavy };
}

function getNearestEnemyPoint(
  refX: number,
  refY: number,
  moverSide: 'player' | 'enemy',
  killzone: KillzoneMap,
  aliveEnemies: OperativeInstance[]
): { x: number; y: number } {
  if (aliveEnemies.length === 0) {
    return {
      x: killzone.boardWidth * 0.5,
      y: moverSide === 'player' ? 3 : killzone.boardHeight - 3,
    };
  }
  let best = aliveEnemies[0];
  let bestDist = distPoints(refX, refY, best.x, best.y);
  for (let i = 1; i < aliveEnemies.length; i++) {
    const d = distPoints(refX, refY, aliveEnemies[i].x, aliveEnemies[i].y);
    if (d < bestDist) {
      bestDist = d;
      best = aliveEnemies[i];
    }
  }
  return { x: best.x, y: best.y };
}

export function computeTacticalSnapAnchors(
  state: GameState,
  desiredFloor: FloorLevel = 1
): TacticalSnapAnchor[] {
  if (state.phase !== 'firefight') return [];
  if (!canControlActiveSide(state)) return [];
  if (
    state.actionMode !== 'idle' &&
    state.actionMode !== 'move' &&
    state.actionMode !== 'dash'
  ) {
    return [];
  }

  const op =
    state.operatives.find(
      (o) => o.uid === state.selectedOperativeId && o.hp > 0 && !o.inReserve
    ) ?? null;
  if (!op || op.side !== state.activeTurnSide || op.ap < 1) return [];
  if (op.activatedThisTurn && !op.isCounteracting) return [];
  if (getEnemiesInControlRange(op, state.operatives).length > 0) return [];

  const activeTeam = op.side === 'player' ? state.player : state.enemy;
  const ignoreHeavyMoveLimit = canOperativeIgnoreHeavyMoveLimit(op, activeTeam);
  const ignoreInjuredPenalty = activeTeam.activePloys.includes('ploy_and_they_shall_know');

  const canMove =
    !op.hasMovedThisActivation &&
    !op.hasChargedThisTurn &&
    !isMoveBlockedByHeavyShot(op, 'move', ignoreHeavyMoveLimit).blocked &&
    canPerformActionInCounteract(op, 'move');

  const canDash =
    !op.hasDashedThisActivation &&
    !op.hasChargedThisTurn &&
    !isMoveBlockedByHeavyShot(op, 'dash', ignoreHeavyMoveLimit).blocked &&
    canPerformActionInCounteract(op, 'dash');

  let actionKind: 'move' | 'dash' | null = null;
  if (state.actionMode === 'move') {
    actionKind = canMove ? 'move' : null;
  } else if (state.actionMode === 'dash') {
    actionKind = canDash ? 'dash' : null;
  } else {
    // idle mode: prefer 1-AP move when available; switch to 1-AP dash once move is spent
    if (canMove) actionKind = 'move';
    else if (canDash) actionKind = 'dash';
  }
  if (!actionKind) return [];

  const killzone = state.killzone;
  const baseR = getBaseRadiusInches(op.template.baseSize);
  const startFloor = getOperativeFloor(op, killzone);
  const extraMove = getExtraMoveBonus(op, state, actionKind);
  const effMove = getEffectiveMoveStat(op, ignoreInjuredPenalty);
  const maxReach = op.isCounteracting
    ? 2.0
    : actionKind === 'dash'
    ? 3 + extraMove
    : effMove + extraMove;

  const aliveEnemies = state.operatives.filter(
    (o) => o.hp > 0 && !o.inReserve && o.side !== op.side
  );
  const rangedWeapons = getPrimaryRangedWeaponsAfterMove(
    op,
    actionKind,
    state.selectedWeaponId,
    ignoreHeavyMoveLimit
  );
  const canFlipToEngage = !op.isCounteracting && op.ap === op.maxAp;

  const boardMinX = baseR + 0.15;
  const boardMaxX = killzone.boardWidth - baseR - 0.15;
  const boardMinY = baseR + 0.15;
  const boardMaxY = killzone.boardHeight - baseR - 0.15;

  const rawCandidates: RawAnchorCandidate[] = [];
  const pushRaw = (cand: RawAnchorCandidate): void => {
    const cx = clamp(cand.x, boardMinX, boardMaxX);
    const cy = clamp(cand.y, boardMinY, boardMaxY);
    const dFromMover = distPoints(op.x, op.y, cx, cy);
    if (dFromMover < 0.7 || dFromMover > maxReach + 1.8) return;
    // Pre-dedupe tightly clustered raw probes on the same floor with same hint kind
    for (const existing of rawCandidates) {
      if (
        existing.floor === cand.floor &&
        existing.hintKind === cand.hintKind &&
        distPoints(existing.x, existing.y, cx, cy) < 0.42
      ) {
        return;
      }
    }
    rawCandidates.push({ ...cand, x: cx, y: cy });
  };

  // (a) Objective capture centers & edges (0", 0.9", 1.6" toward cover/mover)
  for (const obj of killzone.objectives) {
    const distToObj = distPoints(op.x, op.y, obj.x, obj.y);
    if (distToObj > maxReach + 2.2) continue;

    const angToMover = Math.atan2(op.y - obj.y, op.x - obj.x);
    const nearEnemy = getNearestEnemyPoint(obj.x, obj.y, op.side, killzone, aliveEnemies);
    const angAwayEnemy = Math.atan2(obj.y - nearEnemy.y, obj.x - nearEnemy.x);

    // Also bias toward nearest light/heavy cover around this objective
    let coverBiasAng: number | null = null;
    let bestCoverDist = 3.6;
    for (const t of killzone.terrains) {
      if (t.trait !== 'light' && t.trait !== 'heavy') continue;
      const tcx = t.x + t.width * 0.5;
      const tcy = t.y + t.height * 0.5;
      const d = distPoints(obj.x, obj.y, tcx, tcy);
      if (d < bestCoverDist) {
        bestCoverDist = d;
        coverBiasAng = Math.atan2(tcy - obj.y, tcx - obj.x);
      }
    }

    const objOnVantage = Boolean(getVantageBuildingAt(obj.x, obj.y, killzone));
    const floorsToTry: FloorLevel[] =
      objOnVantage && (actionKind === 'move' || startFloor === 2) ? [1, 2] : [1];

    for (const fl of floorsToTry) {
      pushRaw({
        x: obj.x,
        y: obj.y,
        floor: fl,
        hintKind: 'objective',
        badgeText: `🚩占${obj.id}`,
        objectiveId: obj.id,
      });

      const edgeRadii = [0.9, Math.min(1.6, 1.45 + baseR)];
      const angles = [angToMover, angAwayEnemy];
      if (coverBiasAng !== null) angles.push(coverBiasAng);

      for (const rad of edgeRadii) {
        for (const ang of angles) {
          pushRaw({
            x: obj.x + Math.cos(ang) * rad,
            y: obj.y + Math.sin(ang) * rad,
            floor: fl,
            hintKind: 'objective',
            badgeText: `🚩占${obj.id}`,
            objectiveId: obj.id,
          });
        }
      }
    }
  }

  // (b) Cover edges & peeking corners (light & heavy terrains)
  const edgeOffset = baseR + ANCHOR_COVER_EDGE_MARGIN_INCHES;
  for (const t of killzone.terrains) {
    if (t.trait !== 'light' && t.trait !== 'heavy') continue;
    const dToTerrain = pointToRectDist(op.x, op.y, t.x, t.y, t.width, t.height);
    if (dToTerrain > maxReach + 1.6) continue;

    const tcx = t.x + t.width * 0.5;
    const tcy = t.y + t.height * 0.5;
    const nearEnemy = getNearestEnemyPoint(tcx, tcy, op.side, killzone, aliveEnemies);
    const isHeavy = t.trait === 'heavy';

    const tryHorizontalEdge = (edgeY: number): void => {
      const xs: number[] = [
        t.x + t.width * 0.5,
        t.x - ANCHOR_PEEK_CORNER_OFFSET_INCHES,
        t.x + t.width + ANCHOR_PEEK_CORNER_OFFSET_INCHES,
      ];
      if (t.width >= 2.4) {
        xs.push(t.x + t.width * 0.25, t.x + t.width * 0.75);
      }
      for (const px of xs) {
        pushRaw({
          x: px,
          y: edgeY,
          floor: 1,
          hintKind: 'stealth_cover',
          badgeText: '🛡️掩体',
          heavyCoverHint: isHeavy,
        });
      }
    };

    const tryVerticalEdge = (edgeX: number): void => {
      const ys: number[] = [
        t.y + t.height * 0.5,
        t.y - ANCHOR_PEEK_CORNER_OFFSET_INCHES,
        t.y + t.height + ANCHOR_PEEK_CORNER_OFFSET_INCHES,
      ];
      if (t.height >= 2.4) {
        ys.push(t.y + t.height * 0.25, t.y + t.height * 0.75);
      }
      for (const py of ys) {
        pushRaw({
          x: edgeX,
          y: py,
          floor: 1,
          hintKind: 'stealth_cover',
          badgeText: '🛡️掩体',
          heavyCoverHint: isHeavy,
        });
      }
    };

    // Sample safe sides (away from enemy or facing mover)
    if (nearEnemy.y <= tcy || op.y >= tcy) {
      tryHorizontalEdge(t.y + t.height + edgeOffset);
    }
    if (nearEnemy.y >= tcy || op.y <= tcy) {
      tryHorizontalEdge(t.y - edgeOffset);
    }
    if (nearEnemy.x >= tcx || op.x <= tcx) {
      tryVerticalEdge(t.x - edgeOffset);
    }
    if (nearEnemy.x <= tcx || op.x >= tcx) {
      tryVerticalEdge(t.x + t.width + edgeOffset);
    }
  }

  // (c) 2F Vantage rooftops (Move only when climbing from 1F — Dash cannot climb 2F per INV-07!)
  if (actionKind === 'move' || startFloor === 2) {
    for (const t of killzone.terrains) {
      if (t.trait !== 'vantage') continue;
      const dToBld = pointToRectDist(op.x, op.y, t.x, t.y, t.width, t.height);
      if (dToBld > maxReach + 0.4) continue;

      const insetX = Math.min(t.width * 0.35, Math.max(0.48, baseR * 0.78));
      const insetY = Math.min(t.height * 0.35, Math.max(0.48, baseR * 0.78));
      const bldCx = t.x + t.width * 0.5;
      const bldCy = t.y + t.height * 0.5;
      const nearEnemy = getNearestEnemyPoint(bldCx, bldCy, op.side, killzone, aliveEnemies);

      const overlookY = nearEnemy.y < bldCy ? t.y + insetY : t.y + t.height - insetY;
      const approachY = op.y >= bldCy ? t.y + t.height - insetY : t.y + insetY;
      const overlookX =
        nearEnemy.x < bldCx ? t.x + insetX : t.x + t.width - insetX;

      const roofPoints = [
        { x: bldCx, y: overlookY },
        { x: t.x + insetX, y: overlookY },
        { x: t.x + t.width - insetX, y: overlookY },
        { x: bldCx, y: bldCy },
        { x: overlookX, y: bldCy },
        { x: clamp(op.x, t.x + insetX, t.x + t.width - insetX), y: approachY },
      ];

      for (const pt of roofPoints) {
        pushRaw({
          x: pt.x,
          y: pt.y,
          floor: 2,
          hintKind: 'vantage',
          badgeText: '▲2F高台',
        });
      }
    }
  }

  // (d) Clean 0.5"-aligned forward / flank advance arc toward nearest objective or map center
  const nearestObj =
    killzone.objectives.length > 0
      ? killzone.objectives.reduce((best, cur) =>
          distPoints(op.x, op.y, cur.x, cur.y) < distPoints(op.x, op.y, best.x, best.y)
            ? cur
            : best
        )
      : null;
  const goalX = nearestObj ? nearestObj.x : killzone.boardWidth * 0.5;
  const goalY = nearestObj ? nearestObj.y : killzone.boardHeight * 0.5;
  const distToGoalStart = distPoints(op.x, op.y, goalX, goalY);
  const baseAdvanceAng =
    distToGoalStart > 0.5
      ? Math.atan2(goalY - op.y, goalX - op.x)
      : op.side === 'player'
      ? -Math.PI / 2
      : Math.PI / 2;

  const advanceFloor: FloorLevel = actionKind === 'dash' ? startFloor : desiredFloor;
  const advanceAngles = [0, -0.45, 0.45, -0.9, 0.9];
  const advanceDist = Math.max(1.5, maxReach - 0.25);

  for (const angOff of advanceAngles) {
    const ang = baseAdvanceAng + angOff;
    const ax = quantizeCoord(op.x + Math.cos(ang) * advanceDist, 0.5);
    const ay = quantizeCoord(op.y + Math.sin(ang) * advanceDist, 0.5);
    pushRaw({
      x: ax,
      y: ay,
      floor: advanceFloor,
      hintKind: 'flank_advance',
      badgeText: '⏩推进',
    });
  }

  // Validate every candidate with resolveErgonomicMovePreview & score
  // Fast pre-filtering prevents unreachable cover/vantage probes from triggering expensive 100-ray fallback sweeps
  const evaluated: TacticalSnapAnchor[] = [];
  for (const cand of rawCandidates) {
    const floorArg: FloorLevel =
      actionKind === 'dash' ? startFloor : cand.floor;
    const rawDist = distPoints(op.x, op.y, cand.x, cand.y);

    if (cand.hintKind === 'stealth_cover' || cand.hintKind === 'vantage') {
      if (rawDist > maxReach + 0.05) continue;
      if (
        !isValidStandingSpot(
          cand.x,
          cand.y,
          op,
          killzone,
          state.operatives,
          false,
          floorArg
        ).ok
      ) {
        continue;
      }
      const direct = computeFreeMovePreview(
        op,
        cand.x,
        cand.y,
        actionKind,
        killzone,
        state.operatives,
        state.zoneTokens,
        extraMove,
        activeTeam.equipment,
        floorArg,
        ignoreInjuredPenalty,
        ignoreHeavyMoveLimit
      );
      if (!direct.valid) continue;
    } else if (cand.hintKind === 'objective') {
      const obj = killzone.objectives.find((o) => o.id === cand.objectiveId);
      const isObjCenter = Boolean(obj && distPoints(cand.x, cand.y, obj.x, obj.y) < 0.05);
      if (!isObjCenter) {
        if (rawDist > maxReach + 0.05) continue;
        if (
          !isValidStandingSpot(
            cand.x,
            cand.y,
            op,
            killzone,
            state.operatives,
            false,
            floorArg
          ).ok
        ) {
          continue;
        }
        const direct = computeFreeMovePreview(
          op,
          cand.x,
          cand.y,
          actionKind,
          killzone,
          state.operatives,
          state.zoneTokens,
          extraMove,
          activeTeam.equipment,
          floorArg,
          ignoreInjuredPenalty,
          ignoreHeavyMoveLimit
        );
        if (!direct.valid) continue;
      } else if (rawDist > maxReach + 1.5) {
        continue;
      }
    }

    const preview = resolveErgonomicMovePreview(
      op,
      cand.x,
      cand.y,
      actionKind,
      killzone,
      state.operatives,
      state.zoneTokens,
      extraMove,
      activeTeam.equipment,
      floorArg,
      ignoreInjuredPenalty,
      ignoreHeavyMoveLimit
    );

    if (!preview.valid) continue;
    const movedDist = distPoints(op.x, op.y, preview.destX, preview.destY);
    if (movedDist < MIN_ANCHOR_MOVE_DIST_INCHES) continue;

    const destFloor: FloorLevel = preview.destElevation ?? 1;

    // Re-verify kind integrity after ergonomic clamping
    let kind: TacticalSnapKind = cand.hintKind;
    let badgeText = cand.badgeText;

    if (kind === 'vantage') {
      if (!preview.onVantage || destFloor !== 2) continue;
    } else if (kind === 'objective') {
      const obj = killzone.objectives.find((o) => o.id === cand.objectiveId);
      const contests =
        Boolean(cand.objectiveId && preview.contestedObjectives.includes(cand.objectiveId)) ||
        (Boolean(obj) &&
          destFloor === 2 &&
          distPoints(preview.destX, preview.destY, obj!.x, obj!.y) - baseR <= 1.55);
      if (!contests) continue;
    }

    const coverProx = isNearCoverTerrain(preview.destX, preview.destY, baseR, killzone);
    const inCover =
      preview.inCoverFromEnemies > 0 ||
      (kind === 'vantage' && preview.onVantage) ||
      (aliveEnemies.length === 0 && coverProx.nearCover);

    if (kind === 'stealth_cover' && !inCover && !coverProx.nearCover) {
      continue;
    }

    const { shootableCount, requiresFlip } = countShootableEnemiesFromSpot(
      state,
      op,
      preview.destX,
      preview.destY,
      destFloor,
      actionKind,
      rangedWeapons,
      aliveEnemies,
      ignoreHeavyMoveLimit,
      canFlipToEngage
    );

    // Upgrade cover spot to cover_shot when it provides a valid firing lane
    if (kind === 'stealth_cover' && shootableCount > 0) {
      // If operative is in Conceal without Silent and already spent AP (cannot flip), keep stealth_cover;
      // otherwise tag valid cover firing lanes as cover_shot!
      if (!requiresFlip || canFlipToEngage) {
        kind = 'cover_shot';
        badgeText = '🛡️射界';
      }
    }

    const progressTowardGoal =
      distToGoalStart - distPoints(preview.destX, preview.destY, goalX, goalY);
    const progressBonus = clamp(progressTowardGoal * 1.2, -3, 7);

    let score = 0;
    if (kind === 'objective') {
      const obj = killzone.objectives.find((o) => o.id === cand.objectiveId);
      const unownedBonus = obj?.securedBy !== op.side ? 10 : 0;
      score =
        118 +
        unownedBonus +
        (inCover ? 14 : 0) +
        Math.min(shootableCount, 3) * 6 +
        (destFloor === 1 ? 6 : 0) +
        progressBonus * 0.4;
    } else if (kind === 'vantage') {
      score =
        108 +
        Math.min(shootableCount, 3) * 10 +
        (inCover ? 6 : 0) +
        progressBonus * 0.4;
    } else if (kind === 'cover_shot') {
      const concealPenalty = op.order === 'conceal' && requiresFlip ? -4 : 0;
      score =
        102 +
        Math.min(shootableCount, 3) * 9 +
        (coverProx.heavy || cand.heavyCoverHint ? 7 : 3) +
        (preview.inCoverFromEnemies > 0 ? 5 : 0) +
        concealPenalty +
        progressBonus * 0.5;
    } else if (kind === 'stealth_cover') {
      score =
        76 +
        (op.order === 'conceal' ? 12 : 0) +
        (coverProx.heavy || cand.heavyCoverHint ? 8 : 3) +
        (preview.inCoverFromEnemies > 0 ? 6 : 0) +
        progressBonus;
    } else {
      // flank_advance
      score =
        44 +
        Math.min(shootableCount, 2) * 4 +
        (inCover ? 5 : 0) +
        progressBonus;
    }

    evaluated.push({
      id: `snap_${kind}_${Math.round(preview.destX * 10)}_${Math.round(preview.destY * 10)}_f${destFloor}`,
      x: roundCoord(preview.destX),
      y: roundCoord(preview.destY),
      elevation: destFloor,
      kind,
      badgeText,
      actionKind,
      preview,
      shootableEnemyCount: shootableCount,
      inCover,
      score: Math.round(score * 100) / 100,
    });
  }

  // Sort highest priority first, then deterministically by coordinates
  evaluated.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.y !== b.y) return a.y - b.y;
    return a.x - b.x;
  });

  // Greedy de-clustering (>= 1.65" separation, max 7 crisp anchors)
  const selected: TacticalSnapAnchor[] = [];
  let advanceCount = 0;
  for (const cand of evaluated) {
    if (selected.length >= MAX_TACTICAL_SNAP_ANCHORS) break;
    if (cand.kind === 'flank_advance' && advanceCount >= 3 && selected.length >= 4) {
      continue;
    }
    const tooClose = selected.some(
      (picked) => distPoints(picked.x, picked.y, cand.x, cand.y) < MIN_ANCHOR_SEPARATION_INCHES
    );
    if (tooClose) continue;
    selected.push(cand);
    if (cand.kind === 'flank_advance') advanceCount += 1;
  }

  // If moving has already been spent (dash-only), limit to crisp high-value anchors
  return selected;
}

export function quantizeAndSnapMovePoint(
  rawX: number,
  rawY: number,
  mover: OperativeInstance,
  killzone: KillzoneMap,
  anchors: TacticalSnapAnchor[],
  desiredFloor: FloorLevel = 1,
  stepInches = 0.5,
  options?: QuantizeMoveOptions
): QuantizedMoveResult {
  const minX = 0.5;
  const maxX = Math.max(minX, killzone.boardWidth - 0.5);
  const minY = 0.5;
  const maxY = Math.max(minY, killzone.boardHeight - 0.5);

  if (options?.mode === 'free') {
    const freeStep =
      options.freeStepInches !== undefined &&
      options.freeStepInches > 0 &&
      Number.isFinite(options.freeStepInches)
        ? options.freeStepInches
        : 0.05;
    const fx = clamp(quantizeCoord(rawX, freeStep), minX, maxX);
    const fy = clamp(quantizeCoord(rawY, freeStep), minY, maxY);
    const gridElev: FloorLevel = getVantageBuildingAt(fx, fy, killzone) ? desiredFloor : 1;
    return {
      x: fx,
      y: fy,
      elevation: gridElev,
      snappedAnchor: null,
      dockedToCover: false,
    };
  }

  const anchorSnapRadius =
    options?.anchorSnapRadius !== undefined &&
    options.anchorSnapRadius >= 0 &&
    Number.isFinite(options.anchorSnapRadius)
      ? options.anchorSnapRadius
      : MAGNETIC_ANCHOR_SNAP_RADIUS_INCHES;
  const coverDockExtraRange =
    options?.coverDockExtraRange !== undefined &&
    options.coverDockExtraRange >= 0 &&
    Number.isFinite(options.coverDockExtraRange)
      ? options.coverDockExtraRange
      : COVER_DOCK_EXTRA_RANGE_INCHES;

  // Priority 1: Magnetic Anchor Snap (default <= 0.75", configurable via options.anchorSnapRadius)
  let nearestAnchor: TacticalSnapAnchor | null = null;
  let nearestAnchorDist = Infinity;
  for (const anchor of anchors) {
    const d = Math.min(
      distPoints(rawX, rawY, anchor.x, anchor.y),
      distPoints(rawX, rawY, anchor.preview.destX, anchor.preview.destY)
    );
    if (d <= anchorSnapRadius && d < nearestAnchorDist) {
      nearestAnchorDist = d;
      nearestAnchor = anchor;
    }
  }
  if (nearestAnchor) {
    return {
      x: roundCoord(nearestAnchor.preview.destX),
      y: roundCoord(nearestAnchor.preview.destY),
      elevation: nearestAnchor.elevation,
      snappedAnchor: nearestAnchor,
      dockedToCover: nearestAnchor.inCover,
    };
  }

  // Priority 2: Real-Base Cover Edge Auto-Docking (light / heavy / wall terrains)
  const baseR = getBaseRadiusInches(mover.template.baseSize);
  const maxDockOutside = baseR + coverDockExtraRange;
  const dockOffset = baseR + COVER_DOCK_FLUSH_MARGIN_INCHES;
  const vantageAtRaw =
    desiredFloor === 2 ? getVantageBuildingAt(rawX, rawY, killzone) : null;

  let bestDock: { x: number; y: number; distMetric: number } | null = null;

  for (const t of killzone.terrains) {
    if (t.trait !== 'light' && t.trait !== 'heavy' && t.trait !== 'wall') continue;
    // On 2F Vantage decks, overlapping 1F heavy ruin wall stubs do not block the upper floor
    if (vantageAtRaw && t.trait === 'heavy' && terrainRectsOverlap(t, vantageAtRaw)) {
      continue;
    }

    const left = t.x;
    const right = t.x + t.width;
    const top = t.y;
    const bottom = t.y + t.height;

    const isInside =
      rawX >= left && rawX <= right && rawY >= top && rawY <= bottom;

    if (isInside) {
      // Only dock if within 0.15" inside the closest edge of the rect
      const dLeft = rawX - left;
      const dRight = right - rawX;
      const dTop = rawY - top;
      const dBottom = bottom - rawY;
      const minIn = Math.min(dLeft, dRight, dTop, dBottom);
      if (minIn > COVER_DOCK_INSIDE_TOLERANCE_INCHES) continue;

      let sx = rawX;
      let sy = rawY;
      if (minIn === dTop) {
        sx = clamp(quantizeCoord(rawX, stepInches), minX, maxX);
        sy = clamp(roundCoord(top - dockOffset), minY, maxY);
      } else if (minIn === dBottom) {
        sx = clamp(quantizeCoord(rawX, stepInches), minX, maxX);
        sy = clamp(roundCoord(bottom + dockOffset), minY, maxY);
      } else if (minIn === dLeft) {
        sx = clamp(roundCoord(left - dockOffset), minX, maxX);
        sy = clamp(quantizeCoord(rawY, stepInches), minY, maxY);
      } else {
        sx = clamp(roundCoord(right + dockOffset), minX, maxX);
        sy = clamp(quantizeCoord(rawY, stepInches), minY, maxY);
      }

      if (!bestDock || minIn < bestDock.distMetric) {
        bestDock = { x: sx, y: sy, distMetric: minIn };
      }
      continue;
    }

    // Outside terrain rect: check each face where point lies on the exterior side
    const edgeSpanPad = 0.25;

    // Top face (rawY < top)
    if (rawX >= left - edgeSpanPad && rawX <= right + edgeSpanPad) {
      const outTop = top - rawY;
      if (outTop >= 0 && outTop <= maxDockOutside) {
        const excess = rawX < left ? left - rawX : rawX > right ? rawX - right : 0;
        const metric = Math.hypot(outTop, excess);
        if (!bestDock || metric < bestDock.distMetric) {
          bestDock = {
            x: clamp(quantizeCoord(rawX, stepInches), minX, maxX),
            y: clamp(roundCoord(top - dockOffset), minY, maxY),
            distMetric: metric,
          };
        }
      }

      // Bottom face (rawY > bottom)
      const outBottom = rawY - bottom;
      if (outBottom >= 0 && outBottom <= maxDockOutside) {
        const excess = rawX < left ? left - rawX : rawX > right ? rawX - right : 0;
        const metric = Math.hypot(outBottom, excess);
        if (!bestDock || metric < bestDock.distMetric) {
          bestDock = {
            x: clamp(quantizeCoord(rawX, stepInches), minX, maxX),
            y: clamp(roundCoord(bottom + dockOffset), minY, maxY),
            distMetric: metric,
          };
        }
      }
    }

    // Left / Right faces
    if (rawY >= top - edgeSpanPad && rawY <= bottom + edgeSpanPad) {
      const outLeft = left - rawX;
      if (outLeft >= 0 && outLeft <= maxDockOutside) {
        const excess = rawY < top ? top - rawY : rawY > bottom ? rawY - bottom : 0;
        const metric = Math.hypot(outLeft, excess);
        if (!bestDock || metric < bestDock.distMetric) {
          bestDock = {
            x: clamp(roundCoord(left - dockOffset), minX, maxX),
            y: clamp(quantizeCoord(rawY, stepInches), minY, maxY),
            distMetric: metric,
          };
        }
      }

      const outRight = rawX - right;
      if (outRight >= 0 && outRight <= maxDockOutside) {
        const excess = rawY < top ? top - rawY : rawY > bottom ? rawY - bottom : 0;
        const metric = Math.hypot(outRight, excess);
        if (!bestDock || metric < bestDock.distMetric) {
          bestDock = {
            x: clamp(roundCoord(right + dockOffset), minX, maxX),
            y: clamp(quantizeCoord(rawY, stepInches), minY, maxY),
            distMetric: metric,
          };
        }
      }
    }
  }

  if (bestDock) {
    const dockElev: FloorLevel = getVantageBuildingAt(bestDock.x, bestDock.y, killzone)
      ? desiredFloor
      : 1;
    return {
      x: bestDock.x,
      y: bestDock.y,
      elevation: dockElev,
      snappedAnchor: null,
      dockedToCover: true,
    };
  }

  // Priority 3: 0.5" Half-Inch Grid Quantization
  const qx = clamp(quantizeCoord(rawX, stepInches), minX, maxX);
  const qy = clamp(quantizeCoord(rawY, stepInches), minY, maxY);
  const gridElev: FloorLevel = getVantageBuildingAt(qx, qy, killzone) ? desiredFloor : 1;

  return {
    x: qx,
    y: qy,
    elevation: gridElev,
    snappedAnchor: null,
    dockedToCover: false,
  };
}
