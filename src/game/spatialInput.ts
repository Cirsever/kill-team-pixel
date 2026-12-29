/**
 * Pure TypeScript One-Thumb Direct Spatial Input & Intent Resolver.
 *
 * Implements Fire Emblem Heroes / Into the Breach-style direct tactical manipulation:
 * - Selecting an operative immediately surfaces direct Move/Dash affordances & enemy Shoot/Charge/Fight reticles.
 * - Tapping/dragging open ground moves directly (or automatically previews Dash after moving with AP remaining).
 * - Tapping an enemy directly fights, shoots (with automatic Conceal -> Engage flip when legal),
 *   charges, or prompts a compact radial Shoot-vs-Charge choice when both are available.
 *
 * Zero DOM, React, platform, or cosmetics dependencies — portable across Web Canvas and WeChat Mini-Game.
 */

import type {
  FloorLevel,
  GameState,
  MovePreview,
  OperativeInstance,
  TargetingPreview,
  WeaponProfile,
} from '../types/game';
import {
  distPoints,
  edgeDistance,
  evaluateShootingTarget,
  getBaseRadiusInches,
  getEffectiveMoveStat,
  getEnemiesInControlRange,
  getOperativeFloor,
  isHeavyWeaponBlockedByMove,
  isMoveBlockedByHeavyShot,
  isPointInStorm,
  resolveErgonomicMovePreview,
} from '../engine/geometry';
import {
  canOperativeIgnoreHeavyMoveLimit,
  canPerformActionInCounteract,
  getEffectiveMaxFights,
  getEffectiveMaxShoots,
} from '../engine/gameLogic';
import {
  quantizeAndSnapMovePoint,
  type MovePlacementMode,
  type TacticalSnapAnchor,
} from './tacticalSnap';

export interface SpatialShootTargetInfo {
  weapon: WeaponProfile;
  preview: TargetingPreview;
  requiresFlipToEngage: boolean;
}

export interface SpatialChargeTargetInfo {
  enemy: OperativeInstance;
  landingPreview: MovePreview;
  requiresFlipToEngage: boolean;
}

export interface SpatialAffordances {
  canDirectMove: boolean;
  canDirectDash: boolean;
  shootTargets: Map<string, SpatialShootTargetInfo>;
  fightTargetIds: Set<string>;
  chargeTargets: Map<string, SpatialChargeTargetInfo>;
}

export interface PendingTouchMoveConfirm {
  x: number;
  y: number;
  actionKind: 'move' | 'dash' | 'fall_back';
  preview: MovePreview;
}

export type SpatialBoardIntent =
  | { type: 'select_friendly'; opUid: string }
  | { type: 'inspect_unit'; opUid: string }
  | { type: 'direct_fight'; targetUid: string }
  | {
      type: 'direct_shoot';
      targetUid: string;
      weaponId: string;
      preview: TargetingPreview;
      flipToEngage: boolean;
    }
  | {
      type: 'direct_charge';
      targetUid: string;
      landingPreview: MovePreview;
      flipToEngage: boolean;
    }
  | {
      type: 'prompt_enemy_action_choice';
      targetUid: string;
      enemyX: number;
      enemyY: number;
      shootOption: {
        weaponId: string;
        preview: TargetingPreview;
        flipToEngage: boolean;
      };
      chargeOption: {
        landingPreview: MovePreview;
        flipToEngage: boolean;
      };
    }
  | {
      type: 'stage_touch_move_confirm';
      actionKind: 'move' | 'dash' | 'fall_back';
      preview: MovePreview;
    }
  | {
      type: 'commit_move';
      actionKind: 'move' | 'dash' | 'fall_back';
      preview: MovePreview;
    }
  | { type: 'reposition_deployment'; x: number; y: number }
  | { type: 'none'; blockedReason?: string };

const TOUCH_CONFIRM_RADIUS_INCHES = 1.8;
const CHARGE_LANDING_EDGE_LIMIT_INCHES = 0.95;

function canControlActiveSide(state: GameState): boolean {
  if (state.mode === 'pvp') return true;
  if (state.mode === 'online_pvp') {
    return state.onlineRole === state.activeTurnSide;
  }
  return state.activeTurnSide === 'player';
}

function canControlDeploymentSide(state: GameState): boolean {
  const deployer = state.deployingSide ?? 'player';
  if (state.mode === 'pvp') return true;
  if (state.mode === 'online_pvp') {
    return state.onlineRole === deployer;
  }
  return deployer === 'player';
}

export function getExtraMoveInchesForMode(
  op: OperativeInstance,
  state: GameState,
  mode: 'move' | 'dash' | 'fall_back' | 'charge'
): number {
  const team = op.side === 'player' ? state.player : state.enemy;
  let extra = 0;
  if (mode === 'dash' && team.activePloys.includes('ploy_montka')) {
    extra += 1;
  }
  if (mode === 'dash' && team.selectedSubOptionId === 'montka_strike') {
    extra += 0.5;
  }
  if (
    (mode === 'move' || mode === 'dash') &&
    team.activePloys.includes('ploy_univ_flank_march')
  ) {
    extra += 1;
  }
  if (
    mode === 'charge' &&
    (team.selectedSubOptionId === 'conqueror' ||
      team.selectedSubOptionId === 'nobz_waaagh_bash')
  ) {
    extra += 0.5;
  }
  if (mode === 'charge' && team.activePloys.includes('ploy_savage_fury')) {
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

function isControllableFirefightOp(
  state: GameState,
  op: OperativeInstance | null
): op is OperativeInstance {
  if (!op || state.phase !== 'firefight') return false;
  if (!canControlActiveSide(state)) return false;
  if (op.hp <= 0 || op.inReserve) return false;
  if (op.side !== state.activeTurnSide) return false;
  if (op.activatedThisTurn && !op.isCounteracting) return false;
  return true;
}

function computeDirectMoveFlags(
  state: GameState,
  selectedOp: OperativeInstance
): { canDirectMove: boolean; canDirectDash: boolean } {
  const activeTeam = selectedOp.side === 'player' ? state.player : state.enemy;
  const ignoreHeavyMoveLimit = canOperativeIgnoreHeavyMoveLimit(selectedOp, activeTeam);
  const engaged = getEnemiesInControlRange(selectedOp, state.operatives).length > 0;

  const canDirectMove =
    selectedOp.ap >= 1 &&
    !selectedOp.hasMovedThisActivation &&
    !selectedOp.hasChargedThisTurn &&
    !engaged &&
    !isMoveBlockedByHeavyShot(selectedOp, 'move', ignoreHeavyMoveLimit).blocked &&
    canPerformActionInCounteract(selectedOp, 'move');

  const canDirectDash =
    selectedOp.ap >= 1 &&
    !selectedOp.hasDashedThisActivation &&
    !selectedOp.hasChargedThisTurn &&
    !engaged &&
    !isMoveBlockedByHeavyShot(selectedOp, 'dash', ignoreHeavyMoveLimit).blocked &&
    canPerformActionInCounteract(selectedOp, 'dash');

  return { canDirectMove, canDirectDash };
}

function scoreWeaponForTarget(weapon: WeaponProfile): number {
  return weapon.attacks * (weapon.dmgNormal * 0.7 + weapon.dmgCrit * 0.3) * ((7 - weapon.hit) / 6);
}

function findBestChargeLandingForEnemy(
  state: GameState,
  charger: OperativeInstance,
  enemy: OperativeInstance,
  extraChargeInches: number,
  ignoreInjuredPenalty: boolean,
  ignoreHeavyMoveLimit: boolean
): MovePreview | null {
  const activeTeam = charger.side === 'player' ? state.player : state.enemy;
  const moverR = getBaseRadiusInches(charger.template.baseSize);
  const enemyR = getBaseRadiusInches(enemy.template.baseSize);
  const enemyFloor = getOperativeFloor(enemy, state.killzone);

  const effMove = getEffectiveMoveStat(charger, ignoreInjuredPenalty);
  const maxChargeReach =
    (charger.isCounteracting ? 2.0 : effMove + 2 + extraChargeInches) +
    CHARGE_LANDING_EDGE_LIMIT_INCHES +
    0.5;
  if (edgeDistance(charger, enemy) > maxChargeReach) {
    return null;
  }

  const approachAngle = Math.atan2(charger.y - enemy.y, charger.x - enemy.x);
  const angleOffsets = [0, 0.42, -0.42, 0.9, -0.9, 1.5, -1.5, Math.PI];
  const contactRadii = [moverR + enemyR + 0.14, moverR + enemyR + 0.52];

  let best: MovePreview | null = null;
  for (const rad of contactRadii) {
    for (const offset of angleOffsets) {
      const ang = approachAngle + offset;
      const cx = enemy.x + Math.cos(ang) * rad;
      const cy = enemy.y + Math.sin(ang) * rad;
      const preview = resolveErgonomicMovePreview(
        charger,
        cx,
        cy,
        'charge',
        state.killzone,
        state.operatives,
        state.zoneTokens,
        extraChargeInches,
        activeTeam.equipment,
        enemyFloor,
        ignoreInjuredPenalty,
        ignoreHeavyMoveLimit
      );
      if (!preview.valid) continue;
      const landingFloor = preview.destElevation ?? 1;
      if (landingFloor !== enemyFloor) continue;
      const landingEdgeDist = Math.max(
        0,
        distPoints(preview.destX, preview.destY, enemy.x, enemy.y) - moverR - enemyR
      );
      if (landingEdgeDist > CHARGE_LANDING_EDGE_LIMIT_INCHES) continue;
      if (!best || preview.totalInches < best.totalInches) {
        best = preview;
      }
    }
    if (best) break;
  }

  return best;
}

export function computeSpatialAffordances(
  state: GameState,
  selectedOp: OperativeInstance | null
): SpatialAffordances {
  const shootTargets = new Map<string, SpatialShootTargetInfo>();
  const fightTargetIds = new Set<string>();
  const chargeTargets = new Map<string, SpatialChargeTargetInfo>();

  if (!isControllableFirefightOp(state, selectedOp)) {
    return {
      canDirectMove: false,
      canDirectDash: false,
      shootTargets,
      fightTargetIds,
      chargeTargets,
    };
  }

  const activeTeam = selectedOp.side === 'player' ? state.player : state.enemy;
  const ignoreHeavyMoveLimit = canOperativeIgnoreHeavyMoveLimit(selectedOp, activeTeam);
  const ignoreInjuredPenalty = activeTeam.activePloys.includes('ploy_and_they_shall_know');
  const engagedEnemies = getEnemiesInControlRange(selectedOp, state.operatives);
  const canChangeOrderNow = !selectedOp.isCounteracting && selectedOp.ap === selectedOp.maxAp;

  const { canDirectMove, canDirectDash } = computeDirectMoveFlags(state, selectedOp);

  // 1. Melee Fight targets (1" control range)
  const maxFights = getEffectiveMaxFights(selectedOp);
  const canFight =
    selectedOp.ap >= 1 &&
    engagedEnemies.length > 0 &&
    canPerformActionInCounteract(selectedOp, 'fight') &&
    selectedOp.fightCountThisActivation < maxFights;
  if (canFight) {
    for (const enemy of engagedEnemies) {
      fightTargetIds.add(enemy.uid);
    }
  }

  const aliveEnemies = state.operatives.filter(
    (o) => o.hp > 0 && !o.inReserve && o.side !== selectedOp.side
  );

  // 2. Shooting targets (including Silent in Conceal, or flip-to-Engage at full AP)
  const maxShoots = getEffectiveMaxShoots(selectedOp, state.operatives);
  const usableRanged = selectedOp.template.weapons
    .filter(
      (w) =>
        w.type === 'ranged' &&
        !isHeavyWeaponBlockedByMove(selectedOp, w, ignoreHeavyMoveLimit).blocked
    )
    .sort((a, b) => {
      if (state.selectedWeaponId) {
        if (a.id === state.selectedWeaponId) return -1;
        if (b.id === state.selectedWeaponId) return 1;
      }
      return scoreWeaponForTarget(b) - scoreWeaponForTarget(a);
    });

  const canShootBase =
    selectedOp.ap >= 1 &&
    engagedEnemies.length === 0 &&
    usableRanged.length > 0 &&
    selectedOp.shootCountThisActivation < maxShoots &&
    canPerformActionInCounteract(selectedOp, 'shoot');

  if (canShootBase) {
    const silentWeapons = usableRanged.filter((w) => w.rules.includes('silent'));
    const nonSilentWeapons = usableRanged.filter((w) => !w.rules.includes('silent'));
    const engageSim: OperativeInstance = { ...selectedOp, order: 'engage' };

    for (const enemy of aliveEnemies) {
      if (selectedOp.order === 'engage') {
        for (const weapon of usableRanged) {
          const preview = evaluateShootingTarget(
            selectedOp,
            enemy,
            weapon,
            state.killzone,
            state.operatives,
            state.zoneTokens,
            { ignoreHeavyMoveLimit }
          );
          if (preview.valid) {
            shootTargets.set(enemy.uid, {
              weapon,
              preview,
              requiresFlipToEngage: false,
            });
            break;
          }
        }
      } else {
        // In Conceal: check Silent weapons first (no flip required)
        let matched = false;
        for (const weapon of silentWeapons) {
          const preview = evaluateShootingTarget(
            selectedOp,
            enemy,
            weapon,
            state.killzone,
            state.operatives,
            state.zoneTokens,
            { ignoreHeavyMoveLimit }
          );
          if (preview.valid) {
            shootTargets.set(enemy.uid, {
              weapon,
              preview,
              requiresFlipToEngage: false,
            });
            matched = true;
            break;
          }
        }
        // Otherwise, if at activation start (ap === maxAp && !isCounteracting), simulate flipping to Engage
        if (!matched && canChangeOrderNow) {
          for (const weapon of nonSilentWeapons) {
            const preview = evaluateShootingTarget(
              engageSim,
              enemy,
              weapon,
              state.killzone,
              state.operatives,
              state.zoneTokens,
              { ignoreHeavyMoveLimit }
            );
            if (preview.valid) {
              shootTargets.set(enemy.uid, {
                weapon,
                preview,
                requiresFlipToEngage: true,
              });
              break;
            }
          }
        }
      }
    }
  }

  // 3. Charge targets (valid landing spot within 0.95" edge distance of enemy)
  const canChargeBase =
    selectedOp.ap >= 1 &&
    !selectedOp.hasMovedThisActivation &&
    !selectedOp.hasDashedThisActivation &&
    !selectedOp.hasChargedThisTurn &&
    engagedEnemies.length === 0 &&
    !isMoveBlockedByHeavyShot(selectedOp, 'charge', ignoreHeavyMoveLimit).blocked &&
    canPerformActionInCounteract(selectedOp, 'charge');

  if (canChargeBase) {
    const startInFriendlyStorm = isPointInStorm(
      selectedOp.x,
      selectedOp.y,
      selectedOp.side,
      state.zoneTokens
    );
    const isWolfScoutUnit =
      selectedOp.template.sprite.startsWith('sw_') ||
      selectedOp.template.templateId === 'ws_fenrisian_wolf';
    const extraCharge = getExtraMoveInchesForMode(selectedOp, state, 'charge');
    const engageChargerSim: OperativeInstance = { ...selectedOp, order: 'engage' };

    for (const enemy of aliveEnemies) {
      const enemyInFriendlyStorm = isPointInStorm(
        enemy.x,
        enemy.y,
        selectedOp.side,
        state.zoneTokens
      );
      const canConcealCharge =
        Boolean(selectedOp.template.concealChargeAlways) ||
        (isWolfScoutUnit && (startInFriendlyStorm || enemyInFriendlyStorm));

      if (selectedOp.order === 'conceal' && !canConcealCharge && !canChangeOrderNow) {
        continue;
      }

      const requiresFlipToEngage = selectedOp.order === 'conceal' && !canConcealCharge;
      const chargerSim = requiresFlipToEngage ? engageChargerSim : selectedOp;
      const landingPreview = findBestChargeLandingForEnemy(
        state,
        chargerSim,
        enemy,
        extraCharge,
        ignoreInjuredPenalty,
        ignoreHeavyMoveLimit
      );
      if (landingPreview) {
        chargeTargets.set(enemy.uid, {
          enemy,
          landingPreview,
          requiresFlipToEngage,
        });
      }
    }
  }

  return {
    canDirectMove,
    canDirectDash,
    shootTargets,
    fightTargetIds,
    chargeTargets,
  };
}

export function resolveSpatialMovePreview(
  state: GameState,
  selectedOp: OperativeInstance,
  worldX: number,
  worldY: number,
  desiredFloor: FloorLevel,
  snapAnchors?: TacticalSnapAnchor[],
  placementMode: MovePlacementMode = 'snap'
): {
  actionKind: 'move' | 'dash' | 'fall_back';
  preview: MovePreview;
  snappedAnchor?: TacticalSnapAnchor | null;
  dockedToCover?: boolean;
} | null {
  if (!isControllableFirefightOp(state, selectedOp)) return null;

  let actionKind: 'move' | 'dash' | 'fall_back';
  if (state.actionMode === 'fall_back') {
    actionKind = 'fall_back';
  } else if (state.actionMode === 'dash') {
    actionKind = 'dash';
  } else if (state.actionMode === 'move') {
    actionKind = 'move';
  } else if (state.actionMode === 'idle') {
    const { canDirectMove, canDirectDash } = computeDirectMoveFlags(state, selectedOp);
    if (canDirectMove) {
      actionKind = 'move';
    } else if (!canDirectMove && canDirectDash) {
      actionKind = 'dash';
    } else {
      return null;
    }
  } else {
    return null;
  }

  let targetX = worldX;
  let targetY = worldY;
  let targetFloor: FloorLevel = desiredFloor;
  let snappedAnchor: TacticalSnapAnchor | null | undefined;
  let dockedToCover: boolean | undefined;

  if (
    (snapAnchors !== undefined || placementMode === 'free') &&
    (actionKind === 'move' || actionKind === 'dash')
  ) {
    const eligibleAnchors =
      placementMode === 'free'
        ? []
        : state.actionMode === 'idle'
        ? snapAnchors ?? []
        : (snapAnchors ?? []).filter((a) => a.actionKind === actionKind);
    const quantizeOpts =
      placementMode === 'free'
        ? ({ mode: 'free', freeStepInches: 0.05 } as const)
        : ({ mode: 'snap', anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 } as const);
    const quantized = quantizeAndSnapMovePoint(
      worldX,
      worldY,
      selectedOp,
      state.killzone,
      eligibleAnchors,
      desiredFloor,
      0.5,
      quantizeOpts
    );
    if (quantized.snappedAnchor) {
      return {
        actionKind: quantized.snappedAnchor.actionKind,
        preview: quantized.snappedAnchor.preview,
        snappedAnchor: quantized.snappedAnchor,
        dockedToCover: quantized.dockedToCover,
      };
    }
    targetX = quantized.x;
    targetY = quantized.y;
    targetFloor = quantized.elevation;
    snappedAnchor = null;
    dockedToCover = quantized.dockedToCover;
  }

  const activeTeam = selectedOp.side === 'player' ? state.player : state.enemy;
  const extraMove = getExtraMoveInchesForMode(selectedOp, state, actionKind);
  const ignoreInjuredPenalty = activeTeam.activePloys.includes('ploy_and_they_shall_know');
  const ignoreHeavyMoveLimit = canOperativeIgnoreHeavyMoveLimit(selectedOp, activeTeam);
  const floorForMove: FloorLevel =
    actionKind === 'dash' ? getOperativeFloor(selectedOp, state.killzone) : targetFloor;

  const preview = resolveErgonomicMovePreview(
    selectedOp,
    targetX,
    targetY,
    actionKind,
    state.killzone,
    state.operatives,
    state.zoneTokens,
    extraMove,
    activeTeam.equipment,
    floorForMove,
    ignoreInjuredPenalty,
    ignoreHeavyMoveLimit
  );

  if (snapAnchors !== undefined || placementMode === 'free') {
    return { actionKind, preview, snappedAnchor, dockedToCover };
  }
  return { actionKind, preview };
}

function findOperativeAtPoint(
  state: GameState,
  worldX: number,
  worldY: number,
  pointerType: 'mouse' | 'touch' | 'pen'
): OperativeInstance | null {
  const hitPad = pointerType === 'touch' ? 0.52 : 0.36;
  let best: OperativeInstance | null = null;
  let bestDist = Infinity;

  for (const op of state.operatives) {
    if (op.hp <= 0 || op.inReserve) continue;
    const d = distPoints(worldX, worldY, op.x, op.y);
    const hitRadius = getBaseRadiusInches(op.template.baseSize) + hitPad;
    if (d <= hitRadius && d < bestDist) {
      bestDist = d;
      best = op;
    }
  }
  return best;
}

function isWithinTouchConfirmTarget(
  worldX: number,
  worldY: number,
  pending: PendingTouchMoveConfirm
): boolean {
  return (
    distPoints(worldX, worldY, pending.preview.destX, pending.preview.destY) <=
      TOUCH_CONFIRM_RADIUS_INCHES ||
    distPoints(worldX, worldY, pending.x, pending.y) <= TOUCH_CONFIRM_RADIUS_INCHES
  );
}

export function resolveSpatialBoardIntent(
  state: GameState,
  worldX: number,
  worldY: number,
  pointerType: 'mouse' | 'touch' | 'pen',
  pendingTouchConfirm: PendingTouchMoveConfirm | null,
  desiredFloor: FloorLevel,
  snapAnchors?: TacticalSnapAnchor[],
  placementMode: MovePlacementMode = 'snap'
): SpatialBoardIntent {
  const clickedOp = findOperativeAtPoint(state, worldX, worldY, pointerType);
  const selectedOp =
    state.operatives.find(
      (o) => o.uid === state.selectedOperativeId && o.hp > 0 && !o.inReserve
    ) ?? null;

  // 1. Deployment Phase
  if (state.phase === 'deployment') {
    const deployer = state.deployingSide ?? 'player';
    if (clickedOp) {
      if (clickedOp.side === deployer) {
        if (
          selectedOp &&
          clickedOp.uid === selectedOp.uid &&
          canControlDeploymentSide(state) &&
          distPoints(worldX, worldY, selectedOp.x, selectedOp.y) > 0.25
        ) {
          return { type: 'reposition_deployment', x: worldX, y: worldY };
        }
        return { type: 'select_friendly', opUid: clickedOp.uid };
      }
      return { type: 'inspect_unit', opUid: clickedOp.uid };
    }
    if (canControlDeploymentSide(state) && selectedOp && selectedOp.side === deployer) {
      return { type: 'reposition_deployment', x: worldX, y: worldY };
    }
    return { type: 'none' };
  }

  // 2. Non-firefight phases (Strategy / Battle End)
  if (state.phase !== 'firefight') {
    if (clickedOp) {
      return { type: 'inspect_unit', opUid: clickedOp.uid };
    }
    return { type: 'none' };
  }

  const canControl = canControlActiveSide(state);

  // Check if player tapped directly on a Tactical Magnetic Anchor (takes priority over stale touch staging)
  const tappedMagneticAnchor =
    placementMode !== 'free' &&
    snapAnchors &&
    snapAnchors.length > 0 &&
    isControllableFirefightOp(state, selectedOp) &&
    (state.actionMode === 'idle' ||
      state.actionMode === 'move' ||
      state.actionMode === 'dash')
      ? snapAnchors.find(
          (a) =>
            (state.actionMode === 'idle' || a.actionKind === state.actionMode) &&
            Math.min(
              distPoints(worldX, worldY, a.x, a.y),
              distPoints(worldX, worldY, a.preview.destX, a.preview.destY)
            ) <= 0.45
        ) ?? null
      : null;

  // 3. Touch 2nd-tap confirmation on staged move ghost
  if (
    pointerType === 'touch' &&
    pendingTouchConfirm &&
    !tappedMagneticAnchor &&
    isControllableFirefightOp(state, selectedOp) &&
    isWithinTouchConfirmTarget(worldX, worldY, pendingTouchConfirm) &&
    (!clickedOp || clickedOp.uid === selectedOp.uid)
  ) {
    return {
      type: 'commit_move',
      actionKind: pendingTouchConfirm.actionKind,
      preview: pendingTouchConfirm.preview,
    };
  }

  // 4. Clicking a friendly operative of the active controllable side
  if (canControl && clickedOp && clickedOp.side === state.activeTurnSide) {
    if (!selectedOp) {
      return { type: 'select_friendly', opUid: clickedOp.uid };
    }
    if (clickedOp.uid === selectedOp.uid) {
      return { type: 'inspect_unit', opUid: clickedOp.uid };
    }
    const canSwitchSelection =
      selectedOp.activatedThisTurn ||
      (!selectedOp.hasMovedThisActivation &&
        !selectedOp.hasDashedThisActivation &&
        selectedOp.shootCountThisActivation === 0 &&
        selectedOp.fightCountThisActivation === 0 &&
        !state.isCounteractWindow);
    if (canSwitchSelection) {
      return { type: 'select_friendly', opUid: clickedOp.uid };
    }
    return { type: 'inspect_unit', opUid: clickedOp.uid };
  }

  // 5. If active side is not controllable or no controllable selected operative
  if (!isControllableFirefightOp(state, selectedOp)) {
    if (clickedOp) {
      return { type: 'inspect_unit', opUid: clickedOp.uid };
    }
    return { type: 'none' };
  }

  const affordances = computeSpatialAffordances(state, selectedOp);

  // 6. Clicking an enemy operative
  if (clickedOp && clickedOp.side !== selectedOp.side) {
    if (state.actionMode === 'fight') {
      if (affordances.fightTargetIds.has(clickedOp.uid)) {
        return { type: 'direct_fight', targetUid: clickedOp.uid };
      }
      return { type: 'none', blockedReason: '目标不在 1" 近战控制范围内' };
    }

    if (state.actionMode === 'shoot') {
      const shootInfo = affordances.shootTargets.get(clickedOp.uid);
      if (shootInfo) {
        return {
          type: 'direct_shoot',
          targetUid: clickedOp.uid,
          weaponId: shootInfo.weapon.id,
          preview: shootInfo.preview,
          flipToEngage: shootInfo.requiresFlipToEngage,
        };
      }
      const fallbackWeapon =
        selectedOp.template.weapons.find((w) => w.id === state.selectedWeaponId) ??
        selectedOp.template.weapons.find((w) => w.type === 'ranged');
      if (fallbackWeapon) {
        const activeTeam = selectedOp.side === 'player' ? state.player : state.enemy;
        const evalRes = evaluateShootingTarget(
          selectedOp,
          clickedOp,
          fallbackWeapon,
          state.killzone,
          state.operatives,
          state.zoneTokens,
          { ignoreHeavyMoveLimit: canOperativeIgnoreHeavyMoveLimit(selectedOp, activeTeam) }
        );
        return {
          type: 'none',
          blockedReason: evalRes.blockedReason || '无合法射击视线或超出射程',
        };
      }
      return { type: 'none', blockedReason: '当前特工无可用远程武器' };
    }

    if (state.actionMode === 'charge') {
      const chargeInfo = affordances.chargeTargets.get(clickedOp.uid);
      if (chargeInfo) {
        return {
          type: 'direct_charge',
          targetUid: clickedOp.uid,
          landingPreview: chargeInfo.landingPreview,
          flipToEngage: chargeInfo.requiresFlipToEngage,
        };
      }
      return { type: 'none', blockedReason: '超出冲锋距离或落点受阻' };
    }

    if (state.actionMode === 'idle') {
      // Priority 1: Melee fight if within 1" control range
      if (affordances.fightTargetIds.has(clickedOp.uid)) {
        return { type: 'direct_fight', targetUid: clickedOp.uid };
      }

      const shootInfo = affordances.shootTargets.get(clickedOp.uid);
      const chargeInfo = affordances.chargeTargets.get(clickedOp.uid);

      // Priority 2: Both Shoot and Charge legal -> prompt compact radial choice
      if (shootInfo && chargeInfo) {
        return {
          type: 'prompt_enemy_action_choice',
          targetUid: clickedOp.uid,
          enemyX: clickedOp.x,
          enemyY: clickedOp.y,
          shootOption: {
            weaponId: shootInfo.weapon.id,
            preview: shootInfo.preview,
            flipToEngage: shootInfo.requiresFlipToEngage,
          },
          chargeOption: {
            landingPreview: chargeInfo.landingPreview,
            flipToEngage: chargeInfo.requiresFlipToEngage,
          },
        };
      }

      // Priority 3: Direct Shoot
      if (shootInfo) {
        return {
          type: 'direct_shoot',
          targetUid: clickedOp.uid,
          weaponId: shootInfo.weapon.id,
          preview: shootInfo.preview,
          flipToEngage: shootInfo.requiresFlipToEngage,
        };
      }

      // Priority 4: Direct Charge
      if (chargeInfo) {
        return {
          type: 'direct_charge',
          targetUid: clickedOp.uid,
          landingPreview: chargeInfo.landingPreview,
          flipToEngage: chargeInfo.requiresFlipToEngage,
        };
      }

      // Fallback: inspect enemy unit datacard
      return { type: 'inspect_unit', opUid: clickedOp.uid };
    }
  }

  // 7. Clicking open ground for Move / Dash / Fall Back (or Direct Spatial Idle Mode)
  if (
    state.actionMode === 'idle' ||
    state.actionMode === 'move' ||
    state.actionMode === 'dash' ||
    state.actionMode === 'fall_back'
  ) {
    const moveRes = resolveSpatialMovePreview(
      state,
      selectedOp,
      worldX,
      worldY,
      desiredFloor,
      snapAnchors,
      placementMode
    );
    if (!moveRes) {
      return { type: 'none', blockedReason: '当前特工无法执行移动或冲刺' };
    }
    if (!moveRes.preview.valid) {
      return {
        type: 'none',
        blockedReason: moveRes.preview.reasonIfInvalid || '目标位置不可到达',
      };
    }

    // Critical Mobile UX: Tapping directly on a glowing Tactical Magnetic Anchor commits in 1 tap even on touch!
    if (moveRes.snappedAnchor) {
      return {
        type: 'commit_move',
        actionKind: moveRes.snappedAnchor.actionKind,
        preview: moveRes.snappedAnchor.preview,
      };
    }

    if (pointerType === 'touch') {
      if (
        pendingTouchConfirm &&
        isWithinTouchConfirmTarget(worldX, worldY, pendingTouchConfirm)
      ) {
        return {
          type: 'commit_move',
          actionKind: pendingTouchConfirm.actionKind,
          preview: pendingTouchConfirm.preview,
        };
      }
      return {
        type: 'stage_touch_move_confirm',
        actionKind: moveRes.actionKind,
        preview: moveRes.preview,
      };
    }

    return {
      type: 'commit_move',
      actionKind: moveRes.actionKind,
      preview: moveRes.preview,
    };
  }

  return { type: 'none' };
}
