import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BaseSize,
  FloorLevel,
  FloorViewMode,
  GameState,
  KillzoneMap,
  MovePreview,
  OperativeInstance,
  TargetingPreview,
} from '../types/game';
import {
  describeUnderfootSpot,
  distPoints,
  edgeDistance,
  evaluateShootingTarget,
  getBaseRadiusInches,
  getEffectiveMoveStat,
  getEnemiesInControlRange,
  getObjectiveControlInfo,
  getOperativeFloor,
  getVantageBuildingAt,
  isValidStandingSpot,
  pointToRectDist,
  resolveErgonomicMovePreview,
} from '../engine/geometry';
import {
  getEligibleCounteractOperatives,
  resolveDropZoneSpot,
} from '../engine/gameLogic';
import { sfx } from '../engine/sfx';
import { computeMobileCoverZoom, MAX_ZOOM, MIN_ZOOM } from './boardViewport';
import { useBoardViewport } from './useBoardViewport';
import { platformStorage, platformViewport } from '../platform';
import { getZoneTokenRuleInfo } from '../data/equipment';
import { applyMapThemePalette } from '../data/cosmetics';
import { createRendererCanvas } from '../renderer/canvasFactory';
import {
  BattleParticlePool,
  drawStylizedPedestalRim,
} from '../renderer/particleVfx';
import {
  getOperativeBoardSprite,
  getOperativeRenderMetrics,
  preloadOperativeHdSprites,
} from '../renderer/pixelSprites';
import { buildStaticTerrainCacheKey } from '../renderer/staticTerrainCache';
import {
  addCameraTrauma,
  createInitialCamera2D,
  focusCameraOnDuel,
  focusCameraOnPoint,
  getCameraEffectivePose,
  resetCameraToBoard,
  stepCamera2D,
  type Camera2DState,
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
  type DirectorState,
} from '../game/director';
import {
  computeSpatialAffordances,
  getExtraMoveInchesForMode,
  resolveSpatialBoardIntent,
  resolveSpatialMovePreview,
  type PendingTouchMoveConfirm,
  type SpatialAffordances,
} from '../game/spatialInput';
import {
  computeTacticalSnapAnchors,
  quantizeAndSnapMovePoint,
  type MovePlacementMode,
  type TacticalSnapAnchor,
} from '../game/tacticalSnap';
import {
  computeSpotThreatTelemetry,
  type SpotThreatTelemetry,
} from '../game/threatTelemetry';
import {
  drawLegendKillzoneTerrain,
  drawTacticalTokenOperative,
  getTokenBaseRadiiPx,
  readSavedPieceRenderStyle,
  savePieceRenderStyle,
  type PieceRenderStyle,
} from '../renderer/tacticalTokenRenderer';

export interface CombatVisualBurstSignal {
  seq: number;
  attackerUid: string;
  defenderUid?: string;
  weaponName?: string;
  isPlasma?: boolean;
  isMelee?: boolean;
  isCrit?: boolean;
  damageText?: string;
}

interface EnemyActionChoicePopup {
  contextKey: string;
  targetUid: string;
  enemyName: string;
  enemyX: number;
  enemyY: number;
  leftPx: number;
  topPx: number;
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

interface PrecisionDragMoveState {
  active: boolean;
  moved: boolean;
  pointerId: number;
  isDeploymentDrag?: boolean;
  dragOpUid?: string;
  deployPreview?: { ok: boolean; x: number; y: number; reason?: string } | null;
  actionKind: 'move' | 'dash' | 'fall_back' | null;
  preview: MovePreview | null;
  snappedAnchor: TacticalSnapAnchor | null;
  dockedToCover: boolean;
  worldX: number;
  worldY: number;
  startClientX: number;
  startClientY: number;
  clientX: number;
  clientY: number;
}

const MOVE_PLACEMENT_MODE_STORAGE_KEY = 'kt_move_placement_mode_v4';

function readSavedPlacementMode(): MovePlacementMode {
  try {
    const saved = platformStorage.getItem(MOVE_PLACEMENT_MODE_STORAGE_KEY);
    if (saved === 'free') return 'free';
    return 'snap';
  } catch {
    return 'snap';
  }
}

function savePlacementMode(mode: MovePlacementMode): void {
  try {
    platformStorage.setItem(
      MOVE_PLACEMENT_MODE_STORAGE_KEY,
      mode === 'free' ? 'free' : 'snap'
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

const MOBILE_CANVAS_SCOPED_CSS = `
.killzone-canvas-wrap .mobile-cam-toggle-btn {
  display: none;
}
.killzone-canvas-wrap #toggle-piece-style-btn,
.killzone-canvas-wrap #toggle-placement-mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.45);
  background: rgba(11, 17, 29, 0.88);
  color: #94a3b8;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  touch-action: manipulation;
  user-select: none;
  transition: border-color 140ms ease, background 140ms ease;
}
.killzone-canvas-wrap #toggle-piece-style-btn:hover,
.killzone-canvas-wrap #toggle-placement-mode-btn:hover {
  border-color: rgba(56, 189, 248, 0.82);
  background: rgba(15, 23, 42, 0.94);
}
.killzone-canvas-wrap #toggle-piece-style-btn .piece-style-opt.active,
.killzone-canvas-wrap #toggle-placement-mode-btn .piece-style-opt.active {
  color: #38bdf8;
  font-weight: 800;
}
.killzone-canvas-wrap #toggle-piece-style-btn.is-chibi .piece-style-opt.active {
  color: #fbbf24;
}
.killzone-canvas-wrap #toggle-placement-mode-btn.is-free {
  border-color: rgba(52, 211, 153, 0.62);
}
.killzone-canvas-wrap #toggle-placement-mode-btn.is-free .piece-style-opt.active {
  color: #34d399;
}
.killzone-canvas-wrap #toggle-piece-style-btn .piece-style-sep,
.killzone-canvas-wrap #toggle-placement-mode-btn .piece-style-sep {
  opacity: 0.45;
  margin: 0 1px;
}
@media (max-width: 639px) {
  .killzone-canvas-wrap .floor-view-group,
  .killzone-canvas-wrap .canvas-zoom-controls {
    display: none !important;
  }
  .killzone-canvas-wrap #toggle-piece-style-btn,
  .killzone-canvas-wrap #toggle-placement-mode-btn {
    height: 28px;
    padding: 0 9px;
    font-size: 11.5px;
  }
  .killzone-canvas-wrap .mobile-cam-toggle-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    position: absolute;
    bottom: 10px;
    right: 10px;
    z-index: 22;
    height: 30px;
    padding: 0 11px;
    border-radius: 999px;
    border: 1px solid rgba(125, 211, 252, 0.58);
    background: rgba(11, 18, 28, 0.84);
    color: #e6f6ff;
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.48);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    touch-action: manipulation;
    user-select: none;
  }
  .killzone-canvas-wrap .mobile-cam-toggle-btn.is-overview {
    border-color: rgba(251, 191, 36, 0.76);
    color: #fef3c7;
  }
}
`;

function getBaseEllipsePx(baseSize: BaseSize): { rx: number; ry: number } {
  if (baseSize === '60x35mm') {
    return {
      rx: Math.round(1.12 * PX_PER_INCH),
      ry: Math.round(0.68 * PX_PER_INCH),
    };
  }
  const r = Math.round(getBaseRadiusInches(baseSize) * PX_PER_INCH);
  return { rx: r, ry: r };
}

function getOperativeVisualCenterPx(
  op: OperativeInstance,
  killzone: KillzoneMap,
  pieceStyle: PieceRenderStyle = 'chibi'
): { x: number; y: number } {
  if (pieceStyle === 'token') {
    return {
      x: op.x * PX_PER_INCH,
      y: op.y * PX_PER_INCH,
    };
  }
  const opFloor = getOperativeFloor(op, killzone);
  return {
    x: op.x * PX_PER_INCH,
    y: op.y * PX_PER_INCH - (opFloor === 2 ? 6 : 0),
  };
}

function formatSnapAnchorTag(
  anchor: TacticalSnapAnchor,
  pieceStyle: PieceRenderStyle
): string {
  if (pieceStyle !== 'token') return anchor.badgeText;
  if (anchor.kind === 'cover_shot') return '射界';
  if (anchor.kind === 'vantage') return '2F高台';
  if (anchor.kind === 'stealth_cover') return '掩护';
  if (anchor.kind === 'flank_advance') return '推进';
  if (anchor.kind === 'objective') {
    const objLetter = /[ABC]/.exec(anchor.badgeText)?.[0];
    return objLetter ? `占${objLetter}` : '占点';
  }
  return anchor.badgeText.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim() || '落点';
}

function drawSpotThreatTelemetryLines(
  ctx: CanvasRenderingContext2D,
  telemetry: SpotThreatTelemetry,
  killzone: KillzoneMap,
  operatives: OperativeInstance[],
  pieceStyle: PieceRenderStyle,
  originPx?: { x: number; y: number }
): void {
  const ox = originPx ? originPx.x : telemetry.destX * PX_PER_INCH;
  const oy = originPx
    ? originPx.y
    : telemetry.destY * PX_PER_INCH -
      (pieceStyle === 'chibi' && telemetry.destFloor === 2 ? 6 : 0);

  const resolveEnemyPx = (enemyUid: string, enemyX: number, enemyY: number) => {
    const enOp = operatives.find((o) => o.uid === enemyUid);
    if (enOp) return getOperativeVisualCenterPx(enOp, killzone, pieceStyle);
    return { x: enemyX * PX_PER_INCH, y: enemyY * PX_PER_INCH };
  };

  ctx.save();
  // Incoming enemy threats: crisp #f43f5e (1.4px [4,4] dashed)
  if (telemetry.incomingThreats.length > 0) {
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    for (const thr of telemetry.incomingThreats) {
      const ep = resolveEnemyPx(thr.enemyUid, thr.enemyX, thr.enemyY);
      ctx.beginPath();
      ctx.moveTo(ep.x, ep.y);
      ctx.lineTo(ox, oy);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.fillStyle = '#f43f5e';
    for (const thr of telemetry.incomingThreats) {
      const ep = resolveEnemyPx(thr.enemyUid, thr.enemyX, thr.enemyY);
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Outgoing firing lanes: crisp #38bdf8 (1.6px solid)
  if (telemetry.outgoingShots.length > 0) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([]);
    for (const shot of telemetry.outgoingShots) {
      const ep = resolveEnemyPx(shot.enemyUid, shot.enemyX, shot.enemyY);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ep.x, ep.y);
      ctx.stroke();
    }
    ctx.fillStyle = '#38bdf8';
    for (const shot of telemetry.outgoingShots) {
      const ep = resolveEnemyPx(shot.enemyUid, shot.enemyX, shot.enemyY);
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function formatTelemetryReadout(
  distanceInches: number | null,
  telemetry: SpotThreatTelemetry,
  extraSuffix?: string
): string {
  const parts: string[] = [];
  if (distanceInches !== null) {
    parts.push(`${distanceInches}"`);
  }
  parts.push(telemetry.coverLabel);
  parts.push(`射${telemetry.outgoingShots.length} / 胁${telemetry.incomingThreats.length}`);
  if (extraSuffix) {
    parts.push(extraSuffix);
  }
  return parts.join(' · ');
}

function clampCastTarget(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  maxRange?: number
): { x: number; y: number; dist: number } {
  const dist = distPoints(sx, sy, tx, ty);
  if (!maxRange || dist <= maxRange || dist < 0.001) {
    return { x: tx, y: ty, dist };
  }
  const ratio = maxRange / dist;
  return {
    x: Math.max(0.8, Math.min(21.2, sx + (tx - sx) * ratio)),
    y: Math.max(0.8, Math.min(29.2, sy + (ty - sy) * ratio)),
    dist: maxRange,
  };
}

interface BattlefieldCanvasProps {
  state: GameState;
  canControlActiveSide: boolean;
  combatBurstSignal?: CombatVisualBurstSignal | null;
  pieceStyle?: PieceRenderStyle;
  onTogglePieceStyle?: () => void;
  onHoverOperativeChange?: (opUid: string | null) => void;
  onSelectOperative: (uid: string) => void;
  onInspectOperative: (uid: string) => void;
  onCommitMove: (preview: MovePreview) => void;
  onDirectCommitSpatialMove?: (
    actionKind: 'move' | 'dash' | 'fall_back',
    preview: MovePreview
  ) => void;
  onDirectShootEnemy?: (
    targetUid: string,
    weaponId: string,
    preview: TargetingPreview,
    flipToEngage: boolean
  ) => void;
  onDirectChargeEnemy?: (
    targetUid: string,
    landingPreview: MovePreview,
    flipToEngage: boolean
  ) => void;
  onSelectShootTarget: (targetUid: string, preview: TargetingPreview) => void;
  onSelectFightTarget: (targetUid: string) => void;
  onCommitUniqueActionAt: (x: number, y: number, targetUid?: string) => void;
  onCommitEquipmentAt: (x: number, y: number) => void;
  onCommitStrategyStormAt: (x: number, y: number) => void;
  onRepositionDeploymentAt: (x: number, y: number, opUid?: string) => void;
  onToggleFloorViewMode?: (mode: FloorViewMode) => void;
  onChangeTargetMoveFloor?: (floor: FloorLevel) => void;
  onSwitchBuildingFloorInPlace?: () => void;
}

const PX_PER_INCH = 24;
const CANVAS_W = 22 * PX_PER_INCH; // 528 logical px
const CANVAS_H = 30 * PX_PER_INCH; // 720 logical px
const RENDER_SCALE = 3; // 1584x2160 Steam HD-2D super-sampled vector text & UI layer
const HD_UI_FONT =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", system-ui, -apple-system, sans-serif';

function getExtraMoveInches(op: OperativeInstance, st: GameState): number {
  const team = op.side === 'player' ? st.player : st.enemy;
  let extra = 0;
  if (st.actionMode === 'dash' && team.activePloys.includes('ploy_montka')) extra += 1;
  if (st.actionMode === 'dash' && team.selectedSubOptionId === 'montka_strike') {
    extra += 0.5;
  }
  if (
    (st.actionMode === 'move' || st.actionMode === 'dash') &&
    team.activePloys.includes('ploy_univ_flank_march')
  ) {
    extra += 1;
  }
  if (
    st.actionMode === 'charge' &&
    (team.selectedSubOptionId === 'conqueror' ||
      team.selectedSubOptionId === 'nobz_waaagh_bash')
  ) {
    extra += 0.5;
  }
  if (
    st.actionMode === 'charge' &&
    team.activePloys.includes('ploy_savage_fury')
  ) {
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

const pillTextWidthCache = new Map<string, number>();

function measureCachedPillWidth(ctx: CanvasRenderingContext2D, font: string, text: string): number {
  const key = `${font}|${text}`;
  const hit = pillTextWidthCache.get(key);
  if (hit !== undefined) return hit;
  ctx.font = font;
  const width = ctx.measureText(text).width;
  if (pillTextWidthCache.size > 400) {
    pillTextWidthCache.clear();
  }
  pillTextWidthCache.set(key, width);
  return width;
}

function drawHdPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  opts: {
    bg?: string;
    border?: string;
    color?: string;
    dotColor?: string;
    fontSize?: number;
    maxWidth?: number;
  } = {}
) {
  const fontSize = opts.fontSize ?? 11.5;
  const font = `700 ${fontSize}px ${HD_UI_FONT}`;
  const dotSpace = opts.dotColor ? 13 : 0;
  const rawW = measureCachedPillWidth(ctx, font, text) + 16 + dotSpace;
  const maxW = opts.maxWidth ?? CANVAS_W - 12;
  const w = Math.min(maxW, rawW);
  const h = Math.round(fontSize + 9);
  const left = Math.max(6, Math.min(CANVAS_W - w - 6, cx - w / 2));
  const top = Math.max(6, Math.min(CANVAS_H - h - 6, cy - h / 2));

  ctx.save();
  ctx.font = font;

  // Fast crisp offset drop-plate instead of expensive ctx.shadowBlur
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(left + 1, top + 2, w, h, 5);
  } else {
    ctx.rect(left + 1, top + 2, w, h);
  }
  ctx.fill();

  ctx.fillStyle = opts.bg ?? 'rgba(15, 20, 28, 0.94)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(left, top, w, h, 5);
  } else {
    ctx.rect(left, top, w, h);
  }
  ctx.fill();

  ctx.strokeStyle = opts.border ?? '#6ec6ff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (opts.dotColor) {
    ctx.fillStyle = opts.dotColor;
    ctx.beginPath();
    ctx.arc(left + 10, top + h / 2, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = opts.color ?? '#f7f2e4';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 8 + dotSpace, top + h / 2 + 0.5, w - 16 - dotSpace);
  ctx.restore();
}

const BattlefieldCanvasInner: React.FC<BattlefieldCanvasProps> = ({
  state,
  canControlActiveSide,
  combatBurstSignal,
  pieceStyle,
  onTogglePieceStyle,
  onHoverOperativeChange,
  onSelectOperative,
  onInspectOperative,
  onCommitMove,
  onDirectCommitSpatialMove,
  onDirectShootEnemy,
  onDirectChargeEnemy,
  onSelectShootTarget,
  onSelectFightTarget,
  onCommitUniqueActionAt,
  onCommitEquipmentAt,
  onCommitStrategyStormAt,
  onRepositionDeploymentAt,
  onToggleFloorViewMode,
  onChangeTargetMoveFloor,
  onSwitchBuildingFloorInPlace,
}) => {
  const {
    viewportRef,
    zoomScale,
    viewportSize,
    getViewportSize,
    focusBoardInches,
    changeZoom,
    resetZoom,
    canvasRef,
    handlers,
    didDrag,
    clearDragFlag,
  } = useBoardViewport();

  const wrapRef = useRef<HTMLDivElement | null>(null);

  const [internalPieceStyle, setInternalPieceStyle] = useState<PieceRenderStyle>(() =>
    readSavedPieceRenderStyle()
  );
  const activePieceStyle: PieceRenderStyle = pieceStyle ?? internalPieceStyle;
  const handleTogglePieceStyle = useCallback(() => {
    if (onTogglePieceStyle) {
      onTogglePieceStyle();
    } else {
      setInternalPieceStyle((prev) => {
        const next: PieceRenderStyle = prev === 'token' ? 'chibi' : 'token';
        savePieceRenderStyle(next);
        return next;
      });
    }
  }, [onTogglePieceStyle]);

  const [placementMode, setPlacementMode] = useState<MovePlacementMode>(() =>
    readSavedPlacementMode()
  );
  const placementModeRef = useRef<MovePlacementMode>(placementMode);
  const handleTogglePlacementMode = useCallback(() => {
    setPlacementMode((prev) => {
      const next: MovePlacementMode = prev === 'snap' ? 'free' : 'snap';
      savePlacementMode(next);
      return next;
    });
  }, []);

  // Ref-backed hover coordinates prevent React re-renders on every pointermove!
  const hoverInchesRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredOpIdRef = useRef<string | null>(null);
  const [hoveredOpId, setHoveredOpId] = useState<string | null>(null);
  const [focusedZoneId, setFocusedZoneId] = useState<string | null>(null);
  const [enemyChoicePopup, setEnemyChoicePopup] = useState<EnemyActionChoicePopup | null>(null);
  const [mobileFollowCam, setMobileFollowCam] = useState<boolean>(true);
  const lastAutoFocusKeyRef = useRef<string | null>(null);
  const lastAutoVpKeyRef = useRef<string>('');

  // 60fps Game Camera & Battle Director state refs
  const cameraRef = useRef<Camera2DState>(createInitialCamera2D());
  const directorRef = useRef<DirectorState>(createInitialDirectorState());
  const prevStateRef = useRef<GameState | null>(null);
  const lastBurstSeqRef = useRef<number>(0);

  // One-thumb pointer type, touch 2-tap staging, and precision operative drag refs
  const lastPointerTypeRef = useRef<'mouse' | 'touch' | 'pen'>('mouse');
  const pendingTouchConfirmRef = useRef<PendingTouchMoveConfirm | null>(null);
  const dragMoveRef = useRef<PrecisionDragMoveState | null>(null);
  const lastSnappedAnchorIdRef = useRef<string | null>(null);
  const suppressNextClickUntilRef = useRef<number>(0);

  const scheduleDrawRef = useRef<() => void>(() => {});
  const staticTerrainCacheRef = useRef<{
    key: string;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const particlePoolRef = useRef<BattleParticlePool | null>(null);
  const zoneGradCacheRef = useRef<Map<string, CanvasGradient>>(new Map());
  const movePreviewCacheRef = useRef<{
    key: string;
    actionKind: 'move' | 'dash' | 'fall_back' | 'charge';
    preview: MovePreview;
    sightTargets: Array<{ x: number; y: number }>;
    telemetry: SpotThreatTelemetry | null;
  } | null>(null);
  const hoverTelemetryCacheRef = useRef<{
    key: string;
    telemetry: SpotThreatTelemetry;
  } | null>(null);

  const callbacksRef = useRef({
    onHoverOperativeChange,
    onSelectOperative,
    onInspectOperative,
    onCommitMove,
    onDirectCommitSpatialMove,
    onDirectShootEnemy,
    onDirectChargeEnemy,
    onSelectShootTarget,
    onSelectFightTarget,
    onCommitUniqueActionAt,
    onCommitEquipmentAt,
    onCommitStrategyStormAt,
    onRepositionDeploymentAt,
  });

  useEffect(() => {
    callbacksRef.current = {
      onHoverOperativeChange,
      onSelectOperative,
      onInspectOperative,
      onCommitMove,
      onDirectCommitSpatialMove,
      onDirectShootEnemy,
      onDirectChargeEnemy,
      onSelectShootTarget,
      onSelectFightTarget,
      onCommitUniqueActionAt,
      onCommitEquipmentAt,
      onCommitStrategyStormAt,
      onRepositionDeploymentAt,
    };
  }, [
    onHoverOperativeChange,
    onSelectOperative,
    onInspectOperative,
    onCommitMove,
    onDirectCommitSpatialMove,
    onDirectShootEnemy,
    onDirectChargeEnemy,
    onSelectShootTarget,
    onSelectFightTarget,
    onCommitUniqueActionAt,
    onCommitEquipmentAt,
    onCommitStrategyStormAt,
    onRepositionDeploymentAt,
  ]);

  const [blockedNotice, setBlockedNotice] = useState<{
    x: number;
    y: number;
    text: string;
    expiresAt: number;
  } | null>(null);

  const selectedOp = useMemo(
    () => state.operatives.find((o) => o.uid === state.selectedOperativeId) ?? null,
    [state.operatives, state.selectedOperativeId]
  );
  const viewMode: FloorViewMode = state.floorViewMode ?? 'all_25d';
  const desiredMoveFloor: FloorLevel = state.targetMoveFloor ?? 2;

  // Memoized 1-Thumb Direct Spatial Affordances (active even in actionMode === 'idle')
  const spatialAffordances = useMemo<SpatialAffordances>(() => {
    if (
      !canControlActiveSide ||
      state.phase !== 'firefight' ||
      !selectedOp ||
      selectedOp.hp <= 0 ||
      Boolean(state.shootingModal) ||
      Boolean(state.meleeModal)
    ) {
      return {
        canDirectMove: false,
        canDirectDash: false,
        shootTargets: new Map(),
        fightTargetIds: new Set(),
        chargeTargets: new Map(),
      };
    }
    return computeSpatialAffordances(state, selectedOp);
  }, [canControlActiveSide, state, selectedOp]);

  const spatialAffordancesRef = useRef<SpatialAffordances>(spatialAffordances);
  useEffect(() => {
    spatialAffordancesRef.current = spatialAffordances;
    scheduleDrawRef.current();
  }, [spatialAffordances]);

  // Memoized Tactical Magnetic Snap Anchors for one-thumb movement & cover docking
  const snapAnchors = useMemo<TacticalSnapAnchor[]>(() => {
    if (
      placementMode === 'free' ||
      !canControlActiveSide ||
      state.phase !== 'firefight' ||
      !selectedOp ||
      selectedOp.hp <= 0 ||
      Boolean(state.shootingModal) ||
      Boolean(state.meleeModal)
    ) {
      return [];
    }
    return computeTacticalSnapAnchors(state, desiredMoveFloor);
  }, [placementMode, canControlActiveSide, state, selectedOp, desiredMoveFloor]);

  const snapAnchorsRef = useRef<TacticalSnapAnchor[]>(snapAnchors);
  useEffect(() => {
    snapAnchorsRef.current = snapAnchors;
    scheduleDrawRef.current();
  }, [snapAnchors]);

  const computeMobileFocusTarget = useCallback(
    (vp: { width: number; height: number }): { x: number; y: number; zoom: number } => {
      const coverZoom = computeMobileCoverZoom(vp);
      if (state.shootingModal || state.meleeModal) {
        return {
          x: 11,
          y: 15,
          zoom: Math.min(coverZoom, 1.12),
        };
      }
      if (state.phase === 'deployment') {
        const deployer = state.deployingSide ?? 'player';
        return {
          x: 11,
          y: deployer === 'player' ? 24.5 : 5.5,
          zoom: Math.max(coverZoom, 1.45),
        };
      }
      if (state.phase === 'strategy') {
        return { x: 11, y: 15, zoom: coverZoom };
      }
      if (state.phase === 'firefight') {
        const focusOp =
          (selectedOp && selectedOp.hp > 0 && !selectedOp.inReserve ? selectedOp : null) ??
          state.operatives.find(
            (o) => o.side === state.activeTurnSide && o.hp > 0 && !o.inReserve
          ) ??
          null;
        const targetZoom = Math.max(coverZoom, 1.6);
        if (!focusOp) {
          return { x: 11, y: 15, zoom: targetZoom };
        }
        const toCx = 11 - focusOp.x;
        const toCy = 15 - focusOp.y;
        const distC = Math.hypot(toCx, toCy);
        const bias = distC > 0.01 ? Math.min(1.8, distC) : 0;
        const fx = focusOp.x + (distC > 0.01 ? (toCx / distC) * bias : 0);
        const fy = focusOp.y + (distC > 0.01 ? (toCy / distC) * bias : 0);
        return { x: fx, y: fy, zoom: targetZoom };
      }
      return { x: 11, y: 15, zoom: coverZoom };
    },
    [
      state.shootingModal,
      state.meleeModal,
      state.phase,
      state.deployingSide,
      state.activeTurnSide,
      state.operatives,
      selectedOp,
    ]
  );

  // Mobile portrait Full-Bleed Zero-Letterbox & 1.60x Smart Follow Camera (harmonized during duels)
  useEffect(() => {
    const screenWidth = globalThis.innerWidth || viewportSize.width;
    const isMobilePortrait =
      viewportSize.width > 0 && screenWidth <= 639 && viewportSize.height > 0;
    if (!isMobilePortrait) {
      if (lastAutoFocusKeyRef.current !== null) {
        lastAutoFocusKeyRef.current = null;
        lastAutoVpKeyRef.current = '';
        resetZoom();
      } else {
        lastAutoFocusKeyRef.current = null;
        lastAutoVpKeyRef.current = '';
      }
      return;
    }

    const duelModal = state.shootingModal ?? state.meleeModal;
    if (!mobileFollowCam && !duelModal) {
      if (lastAutoFocusKeyRef.current?.startsWith('duel|')) {
        lastAutoFocusKeyRef.current = null;
        focusBoardInches(11, 15, 1, true);
      }
      return;
    }

    const focusKey = duelModal
      ? `duel|${state.shootingModal ? 'shoot' : 'melee'}|${duelModal.attackerId}|${duelModal.defenderId}`
      : state.phase === 'deployment'
      ? `deploy|${state.deployingSide ?? 'player'}`
      : state.phase === 'strategy'
      ? `strategy|${state.turningPoint}`
      : state.phase === 'firefight'
      ? `firefight|${state.activeTurnSide}|${state.selectedOperativeId ?? 'none'}`
      : state.phase;
    const vpKey = `${Math.round(viewportSize.width)}x${Math.round(viewportSize.height)}`;

    if (
      focusKey === lastAutoFocusKeyRef.current &&
      vpKey === lastAutoVpKeyRef.current
    ) {
      return;
    }
    const shouldAnimate = lastAutoFocusKeyRef.current !== null;
    lastAutoFocusKeyRef.current = focusKey;
    lastAutoVpKeyRef.current = vpKey;

    const target = computeMobileFocusTarget(viewportSize);
    focusBoardInches(target.x, target.y, target.zoom, shouldAnimate);
  }, [
    viewportSize,
    mobileFollowCam,
    state.shootingModal,
    state.meleeModal,
    state.phase,
    state.deployingSide,
    state.turningPoint,
    state.activeTurnSide,
    state.selectedOperativeId,
    computeMobileFocusTarget,
    focusBoardInches,
    resetZoom,
  ]);

  const handleToggleMobileCam = useCallback(() => {
    const isOverviewNow = !mobileFollowCam || zoomScale <= 1.12;
    const vp = getViewportSize();
    if (isOverviewNow) {
      setMobileFollowCam(true);
      const focusKey =
        state.phase === 'deployment'
          ? `deploy|${state.deployingSide ?? 'player'}`
          : state.phase === 'strategy'
          ? `strategy|${state.turningPoint}`
          : state.phase === 'firefight'
          ? `firefight|${state.activeTurnSide}|${state.selectedOperativeId ?? 'none'}`
          : state.phase;
      lastAutoFocusKeyRef.current = focusKey;
      lastAutoVpKeyRef.current = `${Math.round(vp.width)}x${Math.round(vp.height)}`;
      const target = computeMobileFocusTarget(vp);
      focusBoardInches(target.x, target.y, target.zoom, true);
    } else {
      setMobileFollowCam(false);
      focusBoardInches(11, 15, 1, true);
    }
  }, [
    mobileFollowCam,
    zoomScale,
    getViewportSize,
    state.phase,
    state.deployingSide,
    state.turningPoint,
    state.activeTurnSide,
    state.selectedOperativeId,
    computeMobileFocusTarget,
    focusBoardInches,
  ]);

  const choiceContextKey = `${state.stateVersion}|${state.selectedOperativeId ?? ''}|${state.actionMode}`;
  const activeEnemyChoicePopup =
    enemyChoicePopup && enemyChoicePopup.contextKey === choiceContextKey
      ? enemyChoicePopup
      : null;

  // Clear staged touch confirmation, active drag & move preview cache when game state / selection changes
  useEffect(() => {
    pendingTouchConfirmRef.current = null;
    dragMoveRef.current = null;
    lastSnappedAnchorIdRef.current = null;
    movePreviewCacheRef.current = null;
    hoverTelemetryCacheRef.current = null;
  }, [state.stateVersion, state.selectedOperativeId, state.actionMode, placementMode]);

  const latestPropsRef = useRef({
    state,
    canControlActiveSide,
    selectedOp,
    viewMode,
    desiredMoveFloor,
    focusedZoneId,
    blockedNotice,
    pieceStyle: activePieceStyle,
    placementMode,
  });
  useEffect(() => {
    placementModeRef.current = placementMode;
    latestPropsRef.current = {
      state,
      canControlActiveSide,
      selectedOp,
      viewMode,
      desiredMoveFloor,
      focusedZoneId,
      blockedNotice,
      pieceStyle: activePieceStyle,
      placementMode,
    };
    scheduleDrawRef.current();
  }, [
    state,
    canControlActiveSide,
    selectedOp,
    viewMode,
    desiredMoveFloor,
    focusedZoneId,
    blockedNotice,
    activePieceStyle,
    placementMode,
  ]);

  // Ingest GameState diffs into BattleDirector & drive Camera2D live framing/trauma
  useEffect(() => {
    let nextDirector = ingestStateTransition(
      directorRef.current,
      prevStateRef.current,
      state
    );
    prevStateRef.current = state;

    const cue = nextDirector.cameraCue;
    const duelModal = state.shootingModal ?? state.meleeModal;
    if (duelModal) {
      const atk = state.operatives.find((o) => o.uid === duelModal.attackerId);
      const def = state.operatives.find((o) => o.uid === duelModal.defenderId);
      if (atk && def) {
        const baseDuelCam = focusCameraOnDuel(
          cameraRef.current,
          atk.x,
          atk.y,
          def.x,
          def.y
        );
        const vp = getViewportSize();
        const screenW = globalThis.innerWidth || vp.width;
        if (vp.width > 0 && screenW <= 639 && vp.height > 0) {
          const coverZoom = computeMobileCoverZoom(vp);
          const duelVpZoom = Math.min(coverZoom, 1.12);
          const pxPerInch =
            Math.min(vp.width / 22, vp.height / 30) * duelVpZoom;
          const dockOverlapPx = Math.max(
            140,
            Math.min((vp.height + 110) * 0.54, 345) - 74
          );
          const visibleUpperPx = Math.max(160, vp.height - dockOverlapPx);
          const availInX = vp.width / Math.max(1, pxPerInch);
          const availInY = visibleUpperPx / Math.max(1, pxPerInch);
          const spanX = Math.abs(def.x - atk.x);
          const spanY = Math.abs(def.y - atk.y);
          const fitZoomX = availInX / Math.max(8, spanX + 4.5);
          const fitZoomY = availInY / Math.max(8, spanY + 4.5);
          const mobileCamZoom = Math.max(
            0.85,
            Math.min(1.15, fitZoomX, fitZoomY)
          );
          const upShiftPx = (vp.height - visibleUpperPx) * 0.5;
          const shiftWorldY = Math.max(
            2.2,
            Math.min(9.5, upShiftPx / Math.max(1, pxPerInch * mobileCamZoom))
          );
          const mx = (atk.x + def.x) * 0.5;
          const my = (atk.y + def.y) * 0.5;
          cameraRef.current = {
            ...baseDuelCam,
            targetX: Math.max(3, Math.min(19, mx)),
            targetY: Math.max(5, Math.min(29.5, my + shiftWorldY)),
            targetZoom: mobileCamZoom,
          };
        } else {
          cameraRef.current = baseDuelCam;
        }
      }
    } else if (cue && cue.zoom !== undefined && state.activeTurnSide === 'enemy') {
      cameraRef.current = focusCameraOnPoint(
        cameraRef.current,
        cue.x,
        cue.y,
        cue.zoom
      );
    } else {
      cameraRef.current = resetCameraToBoard(cameraRef.current);
    }

    if (cue && (cue.trauma || cue.hitStopSec)) {
      cameraRef.current = addCameraTrauma(
        cameraRef.current,
        cue.trauma ?? 0,
        cue.hitStopSec ?? 0
      );
    }

    if (cue) {
      nextDirector = consumeDirectorCameraCue(nextDirector);
    }
    directorRef.current = nextDirector;
    scheduleDrawRef.current();
  }, [state, getViewportSize]);

  // Trigger live on-board tracers/slashes + camera trauma from OnBoardDuelDock bursts
  useEffect(() => {
    if (!combatBurstSignal || combatBurstSignal.seq === lastBurstSeqRef.current) {
      return;
    }
    lastBurstSeqRef.current = combatBurstSignal.seq;
    const curOps = latestPropsRef.current.state.operatives;
    const atk = curOps.find((o) => o.uid === combatBurstSignal.attackerUid);
    if (!atk) return;
    const def = combatBurstSignal.defenderUid
      ? curOps.find((o) => o.uid === combatBurstSignal.defenderUid)
      : undefined;

    let nextDirector = enqueueCombatBurst(directorRef.current, {
      attackerUid: atk.uid,
      defenderUid: def?.uid,
      fromX: atk.x,
      fromY: atk.y,
      toX: def ? def.x : atk.x,
      toY: def ? def.y : atk.y,
      weaponName: combatBurstSignal.weaponName,
      isPlasma: combatBurstSignal.isPlasma,
      isMelee: combatBurstSignal.isMelee,
      isCrit: combatBurstSignal.isCrit,
      damageText: combatBurstSignal.damageText,
    });
    const cue = nextDirector.cameraCue;
    if (cue) {
      cameraRef.current = addCameraTrauma(
        cameraRef.current,
        cue.trauma ?? 0.3,
        cue.hitStopSec ?? 0.025
      );
      nextDirector = consumeDirectorCameraCue(nextDirector);
    }
    directorRef.current = nextDirector;
    scheduleDrawRef.current();
  }, [combatBurstSignal]);

  // Preload HD WebP sprites whenever roster composition changes and trigger repaint on decode
  const rosterKey = useMemo(
    () => state.operatives.map((o) => o.template.sprite).join(','),
    [state.operatives]
  );
  useEffect(() => {
    return preloadOperativeHdSprites(
      state.operatives.map((o) => o.template),
      () => scheduleDrawRef.current()
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey]);

  // Precompute valid shooting targets once per state change instead of inside the RAF draw loop
  const precomputedShootTargets = useMemo(() => {
    const map = new Map<string, { tp: TargetingPreview }>();
    if (
      state.phase !== 'firefight' ||
      state.actionMode !== 'shoot' ||
      !selectedOp ||
      selectedOp.hp <= 0
    ) {
      return map;
    }
    const wep =
      selectedOp.template.weapons.find((w) => w.id === state.selectedWeaponId) ||
      selectedOp.template.weapons.find((w) => w.type === 'ranged');
    if (!wep) return map;

    const activeTeam = selectedOp.side === 'player' ? state.player : state.enemy;
    const ignoreHeavyMoveLimit =
      activeTeam.activePloys.includes('ploy_montka') ||
      activeTeam.activePloys.includes('lotd_burning_vanguard');

    for (const en of state.operatives) {
      if (en.hp <= 0 || en.inReserve || en.side === selectedOp.side) continue;
      const tp = evaluateShootingTarget(
        selectedOp,
        en,
        wep,
        state.killzone,
        state.operatives,
        state.zoneTokens,
        { ignoreHeavyMoveLimit }
      );
      map.set(en.uid, { tp });
    }
    return map;
  }, [
    state.phase,
    state.actionMode,
    state.selectedWeaponId,
    state.player,
    state.enemy,
    state.killzone,
    state.operatives,
    state.zoneTokens,
    selectedOp,
  ]);

  const precomputedShootTargetsRef = useRef(precomputedShootTargets);
  useEffect(() => {
    precomputedShootTargetsRef.current = precomputedShootTargets;
  }, [precomputedShootTargets]);

  // Inverse-transform screen pointer coordinates through active Camera2D pose -> world inches
  const eventToInches = (
    clientX: number,
    clientY: number,
    clampToBounds = false
  ): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    if (
      !clampToBounds &&
      (clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom)
    ) {
      return null;
    }
    const clampedClientX = clampToBounds
      ? Math.max(rect.left, Math.min(rect.right, clientX))
      : clientX;
    const clampedClientY = clampToBounds
      ? Math.max(rect.top, Math.min(rect.bottom, clientY))
      : clientY;
    const screenX =
      ((clampedClientX - rect.left) / rect.width) * state.killzone.boardWidth;
    const screenY =
      ((clampedClientY - rect.top) / rect.height) * state.killzone.boardHeight;
    const pose = getCameraEffectivePose(cameraRef.current);
    const safeZoom = Math.max(0.2, pose.zoom);
    const rawX =
      (screenX - state.killzone.boardWidth * 0.5) / safeZoom + pose.x;
    const rawY =
      (screenY - state.killzone.boardHeight * 0.5) / safeZoom + pose.y;
    // Quantize to 0.05" to keep pointer hover crisp without sub-pixel pathfinding churn
    const nx = Math.round(rawX * 20) / 20;
    const ny = Math.round(rawY * 20) / 20;
    return {
      x: Math.max(0.2, Math.min(state.killzone.boardWidth - 0.2, nx)),
      y: Math.max(0.2, Math.min(state.killzone.boardHeight - 0.2, ny)),
    };
  };

  // Project a world inch coordinate into pixel position inside .killzone-canvas-wrap
  const projectWorldToWrapPx = (
    worldX: number,
    worldY: number
  ): { leftPx: number; topPx: number } => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) {
      return { leftPx: 180, topPx: 180 };
    }
    const cRect = canvas.getBoundingClientRect();
    const wRect = wrap.getBoundingClientRect();
    const pose = getCameraEffectivePose(cameraRef.current);
    const screenX = (worldX - pose.x) * pose.zoom + state.killzone.boardWidth * 0.5;
    const screenY = (worldY - pose.y) * pose.zoom + state.killzone.boardHeight * 0.5;
    const rawLeft =
      cRect.left - wRect.left + (screenX / state.killzone.boardWidth) * cRect.width;
    const rawTop =
      cRect.top - wRect.top + (screenY / state.killzone.boardHeight) * cRect.height - 46;
    const leftPx = Math.max(92, Math.min(Math.max(92, wRect.width - 92), rawLeft));
    const topPx = Math.max(48, Math.min(Math.max(48, wRect.height - 64), rawTop));
    return { leftPx, topPx };
  };

  const findOperativeAt = useCallback(
    (ix: number, iy: number): OperativeInstance | null => {
      const px = ix * PX_PER_INCH;
      const py = iy * PX_PER_INCH;
      const touchPadPx = lastPointerTypeRef.current === 'touch' ? 8 : 0;
      const isTokenMode = activePieceStyle === 'token';
      let best: OperativeInstance | null = null;
      let bestScore = Infinity;

      for (const op of state.operatives) {
        if (op.hp <= 0 || op.inReserve) continue;
        const opFloor = getOperativeFloor(op, state.killzone);
        const { rx, ry } = isTokenMode
          ? getTokenBaseRadiiPx(op.template.baseSize, PX_PER_INCH)
          : getBaseEllipsePx(op.template.baseSize);
        const vis = getOperativeVisualCenterPx(op, state.killzone, activePieceStyle);

        const dxPx = px - vis.x;
        const dyBasePx = py - vis.y;
        const ellipNorm =
          (dxPx * dxPx) / Math.pow(rx + 4 + touchPadPx, 2) +
          (dyBasePx * dyBasePx) / Math.pow(ry + 4 + touchPadPx, 2);

        let inStandeeBox = false;
        let centerDist = Math.hypot(dxPx, dyBasePx) / PX_PER_INCH;
        if (!isTokenMode) {
          const metrics = getOperativeRenderMetrics(op.template);
          const footY = vis.y + Math.round(ry * 0.22);
          const halfW = metrics.maxW / 2 + 3 + touchPadPx;
          inStandeeBox =
            px >= vis.x - halfW &&
            px <= vis.x + halfW &&
            py >= footY - metrics.targetH - 2 - touchPadPx &&
            py <= footY + 2 + touchPadPx;
          centerDist = Math.hypot(dxPx, py - (vis.y - metrics.targetH * 0.25)) / PX_PER_INCH;
        }

        if (ellipNorm <= 1 || inStandeeBox) {
          const floorPenalty =
            viewMode === 'floor_1' && opFloor === 2
              ? 0.55
              : viewMode === 'floor_2' && opFloor === 1
              ? 0.55
              : 0;
          const score = centerDist + floorPenalty;
          if (score < bestScore) {
            best = op;
            bestScore = score;
          }
        }
      }
      return best;
    },
    [state.operatives, state.killzone, viewMode, activePieceStyle]
  );

  const showCanvasFeedback = (x: number, y: number, text: string) => {
    setBlockedNotice({
      x,
      y,
      text,
      expiresAt: Date.now() + 2500,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen' || e.pointerType === 'mouse') {
      lastPointerTypeRef.current = e.pointerType;
    }
    suppressNextClickUntilRef.current = 0;

    // Cancel any stale drag if a second touch finger lands (allows pinch zoom)
    if (dragMoveRef.current && dragMoveRef.current.pointerId !== e.pointerId) {
      dragMoveRef.current = null;
      lastSnappedAnchorIdRef.current = null;
      hoverInchesRef.current = null;
      scheduleDrawRef.current();
      return;
    }

    if (e.button > 0 && e.pointerType !== 'touch') return;

    // Direct Drag-and-Drop During Opening Deployment (grab ANY friendly operative directly!)
    const deployer = state.deployingSide ?? 'player';
    const canControlDeploySide =
      state.phase === 'deployment' &&
      !state.shootingModal &&
      !state.meleeModal &&
      (state.mode === 'pvp'
        ? true
        : state.mode === 'online_pvp'
        ? state.onlineRole === deployer
        : deployer === 'player');

    if (canControlDeploySide) {
      const pt = eventToInches(e.clientX, e.clientY);
      if (!pt) return;
      const hitPad = e.pointerType === 'touch' ? 0.62 : 0.44;
      let grabOp: OperativeInstance | null = null;
      let bestDist = Infinity;
      for (const op of state.operatives) {
        if (op.hp <= 0 || op.inReserve || op.side !== deployer) continue;
        const d = distPoints(pt.x, pt.y, op.x, op.y);
        const grabRadius = getBaseRadiusInches(op.template.baseSize) + hitPad;
        if (d <= grabRadius && d < bestDist) {
          bestDist = d;
          grabOp = op;
        }
      }
      if (!grabOp) {
        const hitOp = findOperativeAt(pt.x, pt.y);
        if (hitOp && hitOp.side === deployer) {
          grabOp = hitOp;
        }
      }
      if (grabOp) {
        e.stopPropagation();
        clearDragFlag();
        platformViewport.trySetPointerCapture(e.currentTarget, e.pointerId);
        lastSnappedAnchorIdRef.current = null;
        dragMoveRef.current = {
          active: true,
          moved: false,
          pointerId: e.pointerId,
          isDeploymentDrag: true,
          dragOpUid: grabOp.uid,
          deployPreview: { ok: true, x: grabOp.x, y: grabOp.y },
          actionKind: null,
          preview: null,
          snappedAnchor: null,
          dockedToCover: false,
          worldX: pt.x,
          worldY: pt.y,
          startClientX: e.clientX,
          startClientY: e.clientY,
          clientX: e.clientX,
          clientY: e.clientY,
        };
        scheduleDrawRef.current();
      }
      return;
    }

    const curAffordances = spatialAffordancesRef.current;
    const canPrecisionDrag =
      canControlActiveSide &&
      state.phase === 'firefight' &&
      !state.shootingModal &&
      !state.meleeModal &&
      selectedOp !== null &&
      selectedOp.hp > 0 &&
      selectedOp.side === state.activeTurnSide &&
      (curAffordances.canDirectMove ||
        curAffordances.canDirectDash ||
        state.actionMode === 'move' ||
        state.actionMode === 'dash' ||
        state.actionMode === 'fall_back');

    if (!canPrecisionDrag || !selectedOp) return;

    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;

    const distToOp = distPoints(pt.x, pt.y, selectedOp.x, selectedOp.y);
    const pending = pendingTouchConfirmRef.current;
    const distToPending = pending
      ? Math.min(
          distPoints(pt.x, pt.y, pending.preview.destX, pending.preview.destY),
          distPoints(pt.x, pt.y, pending.x, pending.y)
        )
      : Infinity;

    if (Math.min(distToOp, distToPending) <= 1.55) {
      // Capture operative precision drag; prevent outer viewport from panning the 1.6x camera
      e.stopPropagation();
      clearDragFlag();
      platformViewport.trySetPointerCapture(e.currentTarget, e.pointerId);
      lastSnappedAnchorIdRef.current = null;
      dragMoveRef.current = {
        active: true,
        moved: false,
        pointerId: e.pointerId,
        actionKind: null,
        preview: null,
        snappedAnchor: null,
        dockedToCover: false,
        worldX: pt.x,
        worldY: pt.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        clientX: e.clientX,
        clientY: e.clientY,
      };
      scheduleDrawRef.current();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragMoveRef.current;
    if (drag && drag.active && drag.pointerId === e.pointerId) {
      if (drag.isDeploymentDrag && drag.dragOpUid) {
        e.stopPropagation();
        drag.clientX = e.clientX;
        drag.clientY = e.clientY;
        if (
          !drag.moved &&
          Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) >= 6
        ) {
          drag.moved = true;
        }
        if (!drag.moved) return;

        const rawPt = eventToInches(e.clientX, e.clientY, true);
        if (!rawPt) return;
        const dragOp = state.operatives.find(
          (o) => o.uid === drag.dragOpUid && o.hp > 0 && !o.inReserve
        );
        if (!dragOp) return;

        const spot = resolveDropZoneSpot(state, dragOp, rawPt.x, rawPt.y);
        drag.worldX = rawPt.x;
        drag.worldY = rawPt.y;
        drag.deployPreview = spot;
        hoverInchesRef.current = { x: spot.x, y: spot.y };
        scheduleDrawRef.current();
        return;
      }

      if (selectedOp) {
        e.stopPropagation();
        drag.clientX = e.clientX;
        drag.clientY = e.clientY;
        if (
          !drag.moved &&
          Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) >= 8
        ) {
          drag.moved = true;
        }
        if (!drag.moved) return;

        const rawPt = eventToInches(e.clientX, e.clientY, true);
        if (!rawPt) return;

        const curPlacementMode = placementModeRef.current;
        const eligibleAnchors =
          curPlacementMode === 'free'
            ? []
            : state.actionMode === 'idle'
            ? snapAnchorsRef.current
            : state.actionMode === 'move' || state.actionMode === 'dash'
            ? snapAnchorsRef.current.filter((a) => a.actionKind === state.actionMode)
            : [];
        const quantizeOpts =
          curPlacementMode === 'free'
            ? ({ mode: 'free', freeStepInches: 0.05 } as const)
            : ({ mode: 'snap', anchorSnapRadius: 0.45, coverDockExtraRange: 0.28 } as const);
        const quantized = quantizeAndSnapMovePoint(
          rawPt.x,
          rawPt.y,
          selectedOp,
          state.killzone,
          eligibleAnchors,
          desiredMoveFloor,
          0.5,
          quantizeOpts
        );
        hoverInchesRef.current = { x: quantized.x, y: quantized.y };

        const moveRes = resolveSpatialMovePreview(
          state,
          selectedOp,
          quantized.x,
          quantized.y,
          quantized.elevation,
          curPlacementMode === 'free' ? [] : snapAnchorsRef.current,
          curPlacementMode
        );
        drag.worldX = rawPt.x;
        drag.worldY = rawPt.y;
        drag.actionKind = moveRes?.actionKind ?? null;
        drag.preview = moveRes?.preview ?? null;
        drag.snappedAnchor = moveRes?.snappedAnchor ?? quantized.snappedAnchor ?? null;
        drag.dockedToCover = Boolean(moveRes?.dockedToCover || quantized.dockedToCover);
        const nextSnappedId = drag.snappedAnchor?.id ?? null;
        if (nextSnappedId && nextSnappedId !== lastSnappedAnchorIdRef.current) {
          sfx.playSnapTick();
        }
        lastSnappedAnchorIdRef.current = nextSnappedId;
        scheduleDrawRef.current();
        return;
      }
    }

    if (e.buttons || e.pointerType === 'touch') return;
    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;
    const prevPt = hoverInchesRef.current;
    const moved = !prevPt || prevPt.x !== pt.x || prevPt.y !== pt.y;
    hoverInchesRef.current = pt;

    const hitOp = findOperativeAt(pt.x, pt.y);
    const nextHoverId = hitOp?.uid ?? null;
    if (nextHoverId !== hoveredOpIdRef.current) {
      hoveredOpIdRef.current = nextHoverId;
      setHoveredOpId(nextHoverId);
      callbacksRef.current.onHoverOperativeChange?.(nextHoverId);
    }
    if (moved) {
      scheduleDrawRef.current();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragMoveRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const wasMoved = drag.moved;
    const isDeploymentDrag = Boolean(drag.isDeploymentDrag);
    const dragOpUid = drag.dragOpUid;
    const deployPreview = drag.deployPreview ?? null;
    const preview = drag.preview;
    const actionKind = drag.actionKind;
    const dropWorldX = drag.worldX;
    const dropWorldY = drag.worldY;
    dragMoveRef.current = null;
    lastSnappedAnchorIdRef.current = null;

    if (!wasMoved) {
      scheduleDrawRef.current();
      return;
    }

    suppressNextClickUntilRef.current = Date.now() + 350;
    hoverInchesRef.current = null;
    pendingTouchConfirmRef.current = null;

    if (isDeploymentDrag) {
      if (deployPreview?.ok && dragOpUid) {
        callbacksRef.current.onRepositionDeploymentAt(
          deployPreview.x,
          deployPreview.y,
          dragOpUid
        );
      } else if (deployPreview && !deployPreview.ok) {
        showCanvasFeedback(
          dropWorldX,
          dropWorldY,
          `⚠️ ${deployPreview.reason || '无法部署在该处'}`
        );
      }
      scheduleDrawRef.current();
      return;
    }

    if (
      preview &&
      preview.valid &&
      selectedOp &&
      distPoints(selectedOp.x, selectedOp.y, preview.destX, preview.destY) >= 0.6
    ) {
      if (
        state.actionMode === 'idle' &&
        actionKind &&
        callbacksRef.current.onDirectCommitSpatialMove
      ) {
        callbacksRef.current.onDirectCommitSpatialMove(actionKind, preview);
      } else {
        callbacksRef.current.onCommitMove(preview);
      }
    } else if (preview && !preview.valid) {
      showCanvasFeedback(
        dropWorldX,
        dropWorldY,
        `⚠️ ${preview.reasonIfInvalid || '目标位置不可落脚'}`
      );
    }
    scheduleDrawRef.current();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragMoveRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragMoveRef.current = null;
    lastSnappedAnchorIdRef.current = null;
    hoverInchesRef.current = null;
    scheduleDrawRef.current();
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Date.now() < suppressNextClickUntilRef.current) {
      suppressNextClickUntilRef.current = 0;
      return;
    }
    if (didDrag.current) return;

    // Tap-to-skip blocking BattleDirector locomotion/tracer clips for snappy competitive cadence
    if (hasBlockingDirectorAnimation(directorRef.current)) {
      directorRef.current = skipActiveDirectorClips(directorRef.current);
      scheduleDrawRef.current();
      return;
    }

    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;

    setEnemyChoicePopup(null);
    const clickedOp = findOperativeAt(pt.x, pt.y);

    // Strategy Phase Storm Placement!
    if (state.phase === 'strategy' && state.actionMode === 'strategy_place_storm') {
      callbacksRef.current.onCommitStrategyStormAt(pt.x, pt.y);
      return;
    }

    // Specialist Unique Action target click (clamped to specialist action range)
    if (
      canControlActiveSide &&
      selectedOp &&
      state.actionMode === 'unique_action' &&
      state.selectedUniqueActionId
    ) {
      const def = selectedOp.template.uniqueActions.find(
        (u) => u.id === state.selectedUniqueActionId
      );
      const clamped = clampCastTarget(
        selectedOp.x,
        selectedOp.y,
        pt.x,
        pt.y,
        def?.range
      );
      const hitTarget =
        clickedOp &&
        (!def?.range ||
          distPoints(selectedOp.x, selectedOp.y, clickedOp.x, clickedOp.y) <=
            def.range + 0.8)
          ? clickedOp.uid
          : undefined;
      callbacksRef.current.onCommitUniqueActionAt(clamped.x, clamped.y, hitTarget);
      return;
    }

    // Equipment placement click (Smoke 6" / Frag 6" / Portable Barricade 2")
    if (
      canControlActiveSide &&
      selectedOp &&
      (state.actionMode === 'throw_smoke' ||
        state.actionMode === 'throw_eq_frag' ||
        state.actionMode === 'place_eq_barricade')
    ) {
      const maxEqRange = state.actionMode === 'place_eq_barricade' ? 2.0 : 6.0;
      const clamped = clampCastTarget(
        selectedOp.x,
        selectedOp.y,
        pt.x,
        pt.y,
        maxEqRange
      );
      callbacksRef.current.onCommitEquipmentAt(clamped.x, clamped.y);
      return;
    }

    // Explicit Charge mode on open ground (allows landing anywhere within 1" of an enemy)
    if (
      canControlActiveSide &&
      selectedOp &&
      selectedOp.side === state.activeTurnSide &&
      state.actionMode === 'charge' &&
      (!clickedOp || clickedOp.side === selectedOp.side)
    ) {
      if (
        clickedOp &&
        clickedOp.side === selectedOp.side &&
        clickedOp.uid !== selectedOp.uid &&
        !selectedOp.hasMovedThisActivation &&
        selectedOp.shootCountThisActivation === 0 &&
        !state.isCounteractWindow &&
        distPoints(pt.x, pt.y, clickedOp.x, clickedOp.y) <=
          getBaseRadiusInches(clickedOp.template.baseSize) + 0.08
      ) {
        callbacksRef.current.onSelectOperative(clickedOp.uid);
        return;
      }
      const activeTeam =
        selectedOp.side === 'player' ? state.player : state.enemy;
      const ignoreInjuredPenalty = activeTeam.activePloys.includes(
        'ploy_and_they_shall_know'
      );
      const preview = resolveErgonomicMovePreview(
        selectedOp,
        pt.x,
        pt.y,
        'charge',
        state.killzone,
        state.operatives,
        state.zoneTokens,
        getExtraMoveInches(selectedOp, state),
        activeTeam.equipment,
        desiredMoveFloor,
        ignoreInjuredPenalty
      );
      if (preview.valid) {
        callbacksRef.current.onCommitMove(preview);
      } else {
        showCanvasFeedback(
          pt.x,
          pt.y,
          `⚠️ 无法落脚：${preview.reasonIfInvalid || `${preview.totalInches}" 超出冲锋上限`}`
        );
      }
      return;
    }

    // Explicit Fight mode floor-mismatch diagnostic when clicking an enemy
    if (
      canControlActiveSide &&
      selectedOp &&
      state.actionMode === 'fight' &&
      clickedOp &&
      clickedOp.side !== selectedOp.side
    ) {
      const opFloor = getOperativeFloor(selectedOp, state.killzone);
      const enemyFloor = getOperativeFloor(clickedOp, state.killzone);
      if (opFloor !== enemyFloor) {
        showCanvasFeedback(
          clickedOp.x,
          clickedOp.y,
          `🔒 楼层不同无法近战：我方在 ${opFloor}F，敌方在 ${enemyFloor}F！`
        );
        return;
      }
      if (edgeDistance(selectedOp, clickedOp) <= 1.05) {
        callbacksRef.current.onSelectFightTarget(clickedOp.uid);
        return;
      }
    }

    // Unified 1-Thumb Direct Spatial Intent Resolver (Deployment + Firefight Idle / Move / Dash / Fall Back / Shoot / Charge / Fight)
    const curPlacementMode = placementModeRef.current;
    const intent = resolveSpatialBoardIntent(
      state,
      pt.x,
      pt.y,
      lastPointerTypeRef.current,
      pendingTouchConfirmRef.current,
      desiredMoveFloor,
      curPlacementMode === 'free' ? [] : snapAnchorsRef.current,
      curPlacementMode
    );

    switch (intent.type) {
      case 'select_friendly':
        pendingTouchConfirmRef.current = null;
        callbacksRef.current.onSelectOperative(intent.opUid);
        return;
      case 'inspect_unit':
        pendingTouchConfirmRef.current = null;
        callbacksRef.current.onInspectOperative(intent.opUid);
        return;
      case 'reposition_deployment':
        callbacksRef.current.onRepositionDeploymentAt(intent.x, intent.y);
        return;
      case 'direct_fight':
        pendingTouchConfirmRef.current = null;
        callbacksRef.current.onSelectFightTarget(intent.targetUid);
        return;
      case 'direct_shoot':
        pendingTouchConfirmRef.current = null;
        if (callbacksRef.current.onDirectShootEnemy) {
          callbacksRef.current.onDirectShootEnemy(
            intent.targetUid,
            intent.weaponId,
            intent.preview,
            intent.flipToEngage
          );
        } else {
          callbacksRef.current.onSelectShootTarget(intent.targetUid, intent.preview);
        }
        return;
      case 'direct_charge':
        pendingTouchConfirmRef.current = null;
        if (callbacksRef.current.onDirectChargeEnemy) {
          callbacksRef.current.onDirectChargeEnemy(
            intent.targetUid,
            intent.landingPreview,
            intent.flipToEngage
          );
        } else {
          callbacksRef.current.onCommitMove(intent.landingPreview);
        }
        return;
      case 'prompt_enemy_action_choice': {
        pendingTouchConfirmRef.current = null;
        const targetEnemy = state.operatives.find((o) => o.uid === intent.targetUid);
        const pos = projectWorldToWrapPx(intent.enemyX, intent.enemyY);
        setEnemyChoicePopup({
          contextKey: choiceContextKey,
          targetUid: intent.targetUid,
          enemyName: targetEnemy?.template.shortName ?? '敌方目标',
          enemyX: intent.enemyX,
          enemyY: intent.enemyY,
          leftPx: pos.leftPx,
          topPx: pos.topPx,
          shootOption: intent.shootOption,
          chargeOption: intent.chargeOption,
        });
        return;
      }
      case 'stage_touch_move_confirm':
        pendingTouchConfirmRef.current = {
          x: pt.x,
          y: pt.y,
          actionKind: intent.actionKind,
          preview: intent.preview,
        };
        scheduleDrawRef.current();
        return;
      case 'commit_move':
        pendingTouchConfirmRef.current = null;
        if (
          state.actionMode === 'idle' &&
          callbacksRef.current.onDirectCommitSpatialMove
        ) {
          callbacksRef.current.onDirectCommitSpatialMove(
            intent.actionKind,
            intent.preview
          );
        } else {
          callbacksRef.current.onCommitMove(intent.preview);
        }
        return;
      case 'none':
        pendingTouchConfirmRef.current = null;
        if (intent.blockedReason) {
          showCanvasFeedback(pt.x, pt.y, `⚠️ ${intent.blockedReason}`);
        }
        scheduleDrawRef.current();
        return;
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (didDrag.current && e.button !== 2) return;
    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;
    const hit = findOperativeAt(pt.x, pt.y);
    if (hit) callbacksRef.current.onInspectOperative(hit.uid);
  };

  useEffect(() => {
    let animId = 0;
    let idleTimerId: ReturnType<typeof globalThis.setTimeout> | undefined;
    let lastFrameNow = 0;
    let destroyed = false;

    const drawStaticGroundAndTerrains = (
      sCtx: CanvasRenderingContext2D,
      kz: KillzoneMap,
      mapThemeId: string,
      curViewMode: FloorViewMode
    ) => {
      sCtx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
      sCtx.imageSmoothingEnabled = false;
      const pal = applyMapThemePalette(kz.groundPalette, mapThemeId);

      // 1. Pixel Ground Texture (Static portion)
      sCtx.fillStyle = pal.bg;
      sCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      if (kz.id === 'volkus') {
        sCtx.fillStyle = pal.mid;
        sCtx.fillRect(3.2 * PX_PER_INCH, 0, 15.6 * PX_PER_INCH, CANVAS_H);
        sCtx.fillStyle = pal.road;
        sCtx.fillRect(8.4 * PX_PER_INCH, 0, 5.2 * PX_PER_INCH, CANVAS_H);
        sCtx.fillStyle = '#5c584c';
        sCtx.fillRect(8.4 * PX_PER_INCH - 4, 0, 4, CANVAS_H);
        sCtx.fillRect(13.6 * PX_PER_INCH, 0, 4, CANVAS_H);
        sCtx.fillStyle = '#b9bfba';
        for (let y = 16; y < CANVAS_H; y += 36) {
          sCtx.fillRect(11 * PX_PER_INCH - 2, y, 4, 16);
        }
      } else if (kz.id === 'gallowdark') {
        sCtx.fillStyle = pal.road;
        for (let y = 0; y < CANVAS_H; y += 72) {
          sCtx.fillRect(0, y, CANVAS_W, 2);
        }
        for (let x = 0; x < CANVAS_W; x += 88) {
          sCtx.fillRect(x, 0, 2, CANVAS_H);
        }
        sCtx.fillStyle = '#434f5e';
        for (let y = 8; y < CANVAS_H; y += 72) {
          for (let x = 8; x < CANVAS_W; x += 88) {
            sCtx.fillRect(x, y, 3, 3);
          }
        }
      } else {
        sCtx.fillStyle = pal.road;
        sCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        sCtx.fillStyle = pal.bg;
        sCtx.fillRect(2.2 * PX_PER_INCH, 3.6 * PX_PER_INCH, 17.6 * PX_PER_INCH, 22.8 * PX_PER_INCH);
        sCtx.fillStyle = pal.mid;
        sCtx.fillRect(8.2 * PX_PER_INCH, 0, 5.6 * PX_PER_INCH, CANVAS_H);
      }

      sCtx.fillStyle = pal.accent;
      for (let i = 0; i < 65; i++) {
        const rx = ((i * 97 + 31) % 250) * 2;
        const ry = ((i * 151 + 19) % 350) * 2;
        sCtx.fillRect(rx, ry, 4, 4);
      }

      // Drop Zone & Midline dashed guides
      sCtx.save();
      sCtx.setLineDash([6, 6]);
      sCtx.lineWidth = 1.5;
      sCtx.strokeStyle = 'rgba(220, 90, 80, 0.35)';
      sCtx.beginPath();
      sCtx.moveTo(0, 4 * PX_PER_INCH);
      sCtx.lineTo(CANVAS_W, 4 * PX_PER_INCH);
      sCtx.stroke();

      sCtx.strokeStyle = 'rgba(90, 165, 255, 0.38)';
      sCtx.beginPath();
      sCtx.moveTo(0, 26 * PX_PER_INCH);
      sCtx.lineTo(CANVAS_W, 26 * PX_PER_INCH);
      sCtx.stroke();

      sCtx.strokeStyle = 'rgba(245, 235, 210, 0.16)';
      sCtx.beginPath();
      sCtx.moveTo(0, 15 * PX_PER_INCH);
      sCtx.lineTo(CANVAS_W, 15 * PX_PER_INCH);
      sCtx.stroke();
      sCtx.restore();

      // Tabletop Inch Scale Ticks
      sCtx.save();
      sCtx.font = `700 10px ${HD_UI_FONT}`;
      sCtx.textBaseline = 'middle';
      sCtx.textAlign = 'left';
      for (let inch = 2; inch < 30; inch += 2) {
        const py = inch * PX_PER_INCH;
        const isMajor = inch % 4 === 0;
        sCtx.fillStyle = isMajor
          ? 'rgba(248, 240, 216, 0.72)'
          : 'rgba(240, 228, 200, 0.38)';
        sCtx.fillRect(0, py - 0.75, isMajor ? 7 : 4, 1.5);
        sCtx.fillRect(CANVAS_W - (isMajor ? 7 : 4), py - 0.75, isMajor ? 7 : 4, 1.5);
        if (isMajor) {
          sCtx.strokeStyle = 'rgba(15, 19, 26, 0.85)';
          sCtx.lineWidth = 2.6;
          sCtx.strokeText(`${inch}"`, 9, py + 0.5);
          sCtx.fillStyle = 'rgba(248, 242, 224, 0.88)';
          sCtx.fillText(`${inch}"`, 9, py + 0.5);
        }
      }
      sCtx.restore();

      // Optional Multi-Layer Debug Coordinate Grid (2" x 2")
      if (curViewMode === 'layer_debug') {
        sCtx.save();
        sCtx.strokeStyle = 'rgba(110, 225, 255, 0.22)';
        sCtx.lineWidth = 1;
        sCtx.font = `700 9px ${HD_UI_FONT}`;
        sCtx.fillStyle = 'rgba(145, 235, 255, 0.72)';
        for (let gx = 2; gx < 22; gx += 2) {
          sCtx.beginPath();
          sCtx.moveTo(gx * PX_PER_INCH, 0);
          sCtx.lineTo(gx * PX_PER_INCH, CANVAS_H);
          sCtx.stroke();
          sCtx.fillText(`${gx}"`, gx * PX_PER_INCH + 2, 12);
        }
        for (let gy = 2; gy < 30; gy += 2) {
          sCtx.beginPath();
          sCtx.moveTo(0, gy * PX_PER_INCH);
          sCtx.lineTo(CANVAS_W, gy * PX_PER_INCH);
          sCtx.stroke();
        }
        sCtx.restore();
      }

      // 2. Render Rich 2.5D Terrain Features & Two-Story Multi-Layer Buildings
      const sortedTerrains = [...kz.terrains].sort((a, b) => {
        const order = (t: string) =>
          t === 'vantage' ? 0 : t === 'obscuring' ? 1 : t === 'light' ? 2 : 3;
        return order(a.trait) - order(b.trait);
      });

      for (const t of sortedTerrains) {
        const tx = Math.round(t.x * PX_PER_INCH);
        const ty = Math.round(t.y * PX_PER_INCH);
        const tw = Math.round(t.width * PX_PER_INCH);
        const th = Math.round(t.height * PX_PER_INCH);

        if (t.trait === 'vantage') {
          sCtx.save();
          const wallDepth = 8;

          // Step A: 1F Ground Interior Tile Floor & Arched Entrances
          sCtx.fillStyle = 'rgba(0, 0, 0, 0.42)';
          sCtx.fillRect(tx + 4, ty + 5, tw, th + 3);
          sCtx.fillStyle = '#252b34';
          sCtx.fillRect(tx, ty, tw, th);

          for (let iy = ty + 3; iy < ty + th - 3; iy += 10) {
            for (let ix = tx + 3; ix < tx + tw - 3; ix += 10) {
              if (((ix + iy) / 10) % 2 === 0) {
                sCtx.fillStyle = 'rgba(120, 195, 235, 0.12)';
                sCtx.fillRect(ix, iy, 8, 8);
              }
            }
          }

          const doorW = Math.min(26, Math.max(16, Math.round(tw * 0.24)));
          const doorX = Math.round(tx + tw / 2 - doorW / 2);
          sCtx.fillStyle = '#151920';
          sCtx.fillRect(doorX, ty, doorW, 5);
          sCtx.fillRect(doorX, ty + th - 5, doorW, 5);
          sCtx.fillStyle = '#64d2ff';
          sCtx.fillRect(doorX + 2, ty + 1, doorW - 4, 2);
          sCtx.fillRect(doorX + 2, ty + th - 3, doorW - 4, 2);

          // Step B: 2F Upper Platform according to FloorViewMode (pure static layer)
          if (curViewMode === 'floor_1') {
            sCtx.strokeStyle = 'rgba(100, 210, 255, 0.78)';
            sCtx.lineWidth = 2;
            sCtx.setLineDash([6, 4]);
            sCtx.strokeRect(tx + 1, ty + 1, tw - 2, th - 2);
            sCtx.setLineDash([]);
            const cleanF1Name = (t.floor1Name || '一层室内掩体')
              .replace(/^1F\s*/i, '')
              .replace(/\s*\(0"攀爬\)\s*/g, '')
              .trim();
            drawHdPill(sCtx, tx + tw / 2, ty + th + 10, `🏠 1F ${cleanF1Name}`, {
              bg: 'rgba(12, 24, 34, 0.94)',
              border: '#64d2ff',
              color: '#dff7ff',
              fontSize: 10,
            });
          } else {
            sCtx.fillStyle = t.visualStyle === 'rig_gantry' ? '#2c3844' : '#433f36';
            sCtx.fillRect(tx, ty + th - wallDepth, tw, wallDepth + 2);
            sCtx.fillStyle = '#12161d';
            sCtx.fillRect(doorX, ty + th - wallDepth + 1, doorW, wallDepth + 1);
            sCtx.strokeStyle = '#64d2ff';
            sCtx.lineWidth = 1.3;
            sCtx.strokeRect(doorX, ty + th - wallDepth + 1, doorW, wallDepth);

            const roofY = ty - 5;
            sCtx.save();
            sCtx.globalAlpha = 0.95;
            sCtx.fillStyle = t.visualStyle === 'rig_gantry' ? '#4f6375' : '#736d5e';
            sCtx.fillRect(tx, roofY, tw, th);

            sCtx.fillStyle = 'rgba(18, 22, 28, 0.28)';
            for (let gx = tx + 8; gx < tx + tw - 4; gx += 10) {
              sCtx.fillRect(gx, roofY + 4, 2, th - 8);
            }
            sCtx.restore();

            const ladderX =
              t.ladderSide === 'right'
                ? tx + tw - 10
                : t.ladderSide === 'north' || t.ladderSide === 'south'
                ? tx + 8
                : tx + 3;
            sCtx.fillStyle = '#1b1f26';
            sCtx.fillRect(ladderX - 1, roofY + 4, 9, Math.min(th - 4, 34));
            sCtx.fillStyle = '#ffd54f';
            for (let ly = roofY + 6; ly < roofY + Math.min(th - 2, 36); ly += 5) {
              sCtx.fillRect(ladderX, ly, 7, 2.2);
            }

            sCtx.strokeStyle = curViewMode === 'floor_2' ? '#ffe066' : '#d8b768';
            sCtx.lineWidth = curViewMode === 'floor_2' ? 2.6 : 2;
            sCtx.strokeRect(tx + 1, roofY + 1, tw - 2, th - 2);

            if (curViewMode === 'layer_debug') {
              drawHdPill(
                sCtx,
                tx + tw / 2,
                roofY + 11,
                `🏢 双层: 1F室内 + ▲2F高台 (${t.width}"×${t.height}")`,
                {
                  bg: 'rgba(14, 22, 32, 0.94)',
                  border: '#64d2ff',
                  color: '#e8fbff',
                  fontSize: 9.5,
                }
              );
            } else {
              drawHdPill(
                sCtx,
                tx + tw - 44,
                roofY + th - 10,
                '🏠1F / ▲2F双层楼',
                {
                  bg: 'rgba(16, 20, 27, 0.92)',
                  border: '#d4b46a',
                  color: '#ffe89e',
                  fontSize: 9.8,
                }
              );
            }
          }
          sCtx.restore();
        } else if (t.trait === 'obscuring') {
          sCtx.save();
          sCtx.fillStyle = 'rgba(185, 230, 250, 0.22)';
          sCtx.fillRect(tx, ty, tw, th);
          sCtx.strokeStyle = 'rgba(160, 225, 255, 0.65)';
          sCtx.setLineDash([4, 4]);
          sCtx.strokeRect(tx, ty, tw, th);
          sCtx.restore();
          drawHdPill(sCtx, tx + 32, ty + 12, '遮蔽雾区', {
            bg: 'rgba(16, 24, 34, 0.9)',
            border: '#8be0ff',
            color: '#e0f7ff',
            dotColor: '#7ce8ff',
            fontSize: 10,
          });
        } else if (t.trait === 'light') {
          sCtx.fillStyle = 'rgba(0,0,0,0.35)';
          sCtx.fillRect(tx + 3, ty + 3, tw, th);
          const bodyCol =
            t.visualStyle === 'fuel_drums'
              ? '#b84b39'
              : t.visualStyle === 'plasma_pillar'
              ? '#326378'
              : t.visualStyle === 'vox_mast'
              ? '#5c6b73'
              : t.visualStyle === 'ammo_crate'
              ? '#647048'
              : '#85785a';
          sCtx.fillStyle = bodyCol;
          sCtx.fillRect(tx, ty, tw, th);
          sCtx.fillStyle = 'rgba(0,0,0,0.22)';
          for (let sx = tx + 10; sx < tx + tw - 4; sx += 12) {
            sCtx.fillRect(sx, ty + 2, 2, th - 4);
          }
          sCtx.strokeStyle = '#1e2229';
          sCtx.lineWidth = 2;
          sCtx.strokeRect(tx, ty, tw, th);
          sCtx.fillStyle = 'rgba(255,255,255,0.22)';
          sCtx.fillRect(tx + 2, ty + 2, tw - 4, 3);
          if (t.visualStyle === 'ammo_crate') {
            sCtx.fillStyle = '#e8c455';
            sCtx.fillRect(tx + tw / 2 - 3, ty + th / 2 - 2, 6, 4);
          } else if (t.visualStyle === 'vox_mast' || t.visualStyle === 'plasma_pillar') {
            sCtx.fillStyle = '#63ebff';
            sCtx.fillRect(tx + tw / 2 - 4, ty + th / 2 - 3, 8, 6);
          }
        } else if (t.trait === 'heavy' || t.trait === 'wall') {
          sCtx.fillStyle = 'rgba(0,0,0,0.5)';
          sCtx.fillRect(tx + 4, ty + 5, tw, th);
          sCtx.fillStyle = t.trait === 'wall' ? '#1c2128' : '#4e5256';
          sCtx.fillRect(tx, ty, tw, th);
          sCtx.fillStyle = t.trait === 'wall' ? '#3a4554' : '#8e928f';
          sCtx.fillRect(tx + 2, ty + 2, tw - 4, Math.max(4, th - 6));
          sCtx.fillStyle = '#20242a';
          if (tw > th) {
            for (let wx = tx + 8; wx < tx + tw - 8; wx += 14) {
              sCtx.fillRect(wx, ty + 4, 6, Math.max(4, th - 8));
            }
            if (t.trait === 'heavy' && tw >= 40) {
              sCtx.fillStyle = '#d9b44a';
              sCtx.fillRect(tx + Math.floor(tw / 2) - 2, ty + 4, 4, 4);
            }
          } else {
            for (let wy = ty + 8; wy < ty + th - 8; wy += 14) {
              sCtx.fillRect(tx + 4, wy, Math.max(4, tw - 8), 6);
            }
          }
          sCtx.strokeStyle = '#12151a';
          sCtx.lineWidth = 2;
          sCtx.strokeRect(tx, ty, tw, th);
        } else if (t.trait === 'door') {
          if (t.isOpen) {
            sCtx.save();
            sCtx.strokeStyle = '#52f296';
            sCtx.setLineDash([4, 3]);
            sCtx.lineWidth = 2;
            sCtx.strokeRect(tx + 1, ty + 1, tw - 2, th - 2);
            sCtx.fillStyle = 'rgba(82, 242, 150, 0.16)';
            sCtx.fillRect(tx, ty, tw, th);
            sCtx.restore();
          } else {
            sCtx.fillStyle = '#73362c';
            sCtx.fillRect(tx, ty, tw, th);
            sCtx.fillStyle = '#d99b38';
            sCtx.fillRect(tx + 3, ty + 3, 4, 4);
            sCtx.fillRect(tx + tw - 7, ty + th - 7, 4, 4);
            sCtx.strokeStyle = '#15181e';
            sCtx.lineWidth = 2;
            sCtx.strokeRect(tx, ty, tw, th);
            sCtx.fillStyle = '#ff4d4d';
            sCtx.fillRect(tx + tw / 2 - 4, ty + th / 2 - 4, 8, 8);
          }
        }
      }
    };

    const drawDynamicVantage1FCutaways = (
      dCtx: CanvasRenderingContext2D,
      kz: KillzoneMap,
      curState: GameState,
      curViewMode: FloorViewMode,
      curDesiredMoveFloor: FloorLevel,
      curHoverInches: { x: number; y: number } | null
    ) => {
      if (curViewMode === 'floor_1') return;

      for (const t of kz.terrains) {
        if (t.trait !== 'vantage') continue;
        const opsOn1FInside = curState.operatives.filter(
          (o) =>
            o.hp > 0 &&
            !o.inReserve &&
            getOperativeFloor(o, kz) === 1 &&
            o.x >= t.x - 0.15 &&
            o.x <= t.x + t.width + 0.15 &&
            o.y >= t.y - 0.15 &&
            o.y <= t.y + t.height + 0.15
        );
        const isPreviewing1FHere =
          Boolean(curHoverInches) &&
          curDesiredMoveFloor === 1 &&
          (curState.actionMode === 'move' ||
            curState.actionMode === 'dash' ||
            curState.actionMode === 'fall_back' ||
            curState.actionMode === 'charge') &&
          curHoverInches!.x >= t.x - 0.2 &&
          curHoverInches!.x <= t.x + t.width + 0.2 &&
          curHoverInches!.y >= t.y - 0.2 &&
          curHoverInches!.y <= t.y + t.height + 0.2;

        if (opsOn1FInside.length === 0 && !isPreviewing1FHere) continue;

        const tx = Math.round(t.x * PX_PER_INCH);
        const ty = Math.round(t.y * PX_PER_INCH);
        const tw = Math.round(t.width * PX_PER_INCH);
        const th = Math.round(t.height * PX_PER_INCH);
        const wallDepth = 8;
        const roofY = ty - 5;
        const doorW = Math.min(26, Math.max(16, Math.round(tw * 0.24)));
        const doorX = Math.round(tx + tw / 2 - doorW / 2);

        dCtx.save();
        // Repaint 1F interior underneath translucent 2F roof for this building only
        dCtx.fillStyle = '#252b34';
        dCtx.fillRect(tx, ty, tw, th);
        for (let iy = ty + 3; iy < ty + th - 3; iy += 10) {
          for (let ix = tx + 3; ix < tx + tw - 3; ix += 10) {
            if (((ix + iy) / 10) % 2 === 0) {
              dCtx.fillStyle = 'rgba(120, 195, 235, 0.12)';
              dCtx.fillRect(ix, iy, 8, 8);
            }
          }
        }
        dCtx.fillStyle = t.visualStyle === 'rig_gantry' ? '#2c3844' : '#433f36';
        dCtx.fillRect(tx, ty + th - wallDepth, tw, wallDepth + 2);
        dCtx.fillStyle = '#12161d';
        dCtx.fillRect(doorX, ty + th - wallDepth + 1, doorW, wallDepth + 1);
        dCtx.strokeStyle = '#64d2ff';
        dCtx.lineWidth = 1.3;
        dCtx.strokeRect(doorX, ty + th - wallDepth + 1, doorW, wallDepth);

        dCtx.save();
        dCtx.globalAlpha = 0.56;
        dCtx.fillStyle = t.visualStyle === 'rig_gantry' ? '#4f6375' : '#736d5e';
        dCtx.fillRect(tx, roofY, tw, th);
        dCtx.fillStyle = 'rgba(18, 22, 28, 0.28)';
        for (let gx = tx + 8; gx < tx + tw - 4; gx += 10) {
          dCtx.fillRect(gx, roofY + 4, 2, th - 8);
        }
        dCtx.restore();

        const cutawayPoints: Array<{ x: number; y: number; r: number }> = [
          ...opsOn1FInside.map((o) => ({
            x: o.x * PX_PER_INCH,
            y: o.y * PX_PER_INCH,
            r: 22,
          })),
          ...(isPreviewing1FHere && curHoverInches
            ? [
                {
                  x: curHoverInches.x * PX_PER_INCH,
                  y: curHoverInches.y * PX_PER_INCH,
                  r: 24,
                },
              ]
            : []),
        ];
        for (const cp of cutawayPoints) {
          dCtx.save();
          dCtx.beginPath();
          dCtx.arc(cp.x, cp.y, cp.r, 0, Math.PI * 2);
          dCtx.clip();
          dCtx.fillStyle = '#1f2833';
          dCtx.fillRect(tx, ty, tw, th);
          for (let iy = ty + 3; iy < ty + th - 3; iy += 10) {
            for (let ix = tx + 3; ix < tx + tw - 3; ix += 10) {
              if (((ix + iy) / 10) % 2 === 0) {
                dCtx.fillStyle = 'rgba(100, 210, 255, 0.22)';
                dCtx.fillRect(ix, iy, 8, 8);
              }
            }
          }
          dCtx.restore();

          dCtx.save();
          dCtx.strokeStyle = '#64d2ff';
          dCtx.lineWidth = 1.6;
          dCtx.setLineDash([3, 3]);
          dCtx.beginPath();
          dCtx.arc(cp.x, cp.y, cp.r, 0, Math.PI * 2);
          dCtx.stroke();
          dCtx.restore();
        }

        const ladderX =
          t.ladderSide === 'right'
            ? tx + tw - 10
            : t.ladderSide === 'north' || t.ladderSide === 'south'
            ? tx + 8
            : tx + 3;
        dCtx.fillStyle = '#1b1f26';
        dCtx.fillRect(ladderX - 1, roofY + 4, 9, Math.min(th - 4, 34));
        dCtx.fillStyle = '#ffd54f';
        for (let ly = roofY + 6; ly < roofY + Math.min(th - 2, 36); ly += 5) {
          dCtx.fillRect(ladderX, ly, 7, 2.2);
        }

        dCtx.strokeStyle = curViewMode === 'floor_2' ? '#ffe066' : '#d8b768';
        dCtx.lineWidth = curViewMode === 'floor_2' ? 2.6 : 2;
        dCtx.strokeRect(tx + 1, roofY + 1, tw - 2, th - 2);

        if (curViewMode === 'layer_debug') {
          drawHdPill(
            dCtx,
            tx + tw / 2,
            roofY + 11,
            `🏢 双层: 1F室内 + ▲2F高台 (${t.width}"×${t.height}")`,
            {
              bg: 'rgba(14, 22, 32, 0.94)',
              border: '#64d2ff',
              color: '#e8fbff',
              fontSize: 9.5,
            }
          );
        } else {
          drawHdPill(
            dCtx,
            tx + tw - 44,
            roofY + th - 10,
            opsOn1FInside.length > 0
              ? `🏠1F(${opsOn1FInside.length}) · ▲2F高台`
              : '🏠1F / ▲2F双层楼',
            {
              bg: 'rgba(16, 20, 27, 0.92)',
              border: '#d4b46a',
              color: '#ffe89e',
              fontSize: 9.8,
            }
          );
        }
        dCtx.restore();
      }
    };

    const render = (now: number) => {
      animId = 0;
      if (destroyed) return;
      const dtSec =
        lastFrameNow > 0
          ? Math.min(0.1, Math.max(0.008, (now - lastFrameNow) / 1000))
          : 0.016;
      lastFrameNow = now;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        state,
        canControlActiveSide: curCanControl,
        selectedOp,
        viewMode,
        desiredMoveFloor,
        focusedZoneId,
        blockedNotice,
        pieceStyle: curPieceStyle,
        placementMode: curPlacementMode,
      } = latestPropsRef.current;
      const hoverInches = hoverInchesRef.current;
      const hoveredOpId = hoveredOpIdRef.current;
      const curAffordances = spatialAffordancesRef.current;
      const curSnapAnchors = snapAnchorsRef.current;
      const curPendingTouch = pendingTouchConfirmRef.current;
      const curDragMove = dragMoveRef.current;

      // Step 60fps spring-damped Camera2D & choreographed BattleDirector
      cameraRef.current = stepCamera2D(cameraRef.current, dtSec);
      directorRef.current = stepDirector(directorRef.current, dtSec);
      const cam = cameraRef.current;
      const director = directorRef.current;
      const camPose = getCameraEffectivePose(cam);
      const isCameraTransformed =
        Math.abs(camPose.zoom - 1) > 0.005 ||
        Math.hypot(camPose.x - 11, camPose.y - 15) > 0.05;

      ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
      ctx.imageSmoothingEnabled = curPieceStyle === 'token';
      const deferredTopLabels: Array<() => void> = [];

      const kz = state.killzone;

      // 1 & 2: Static Offscreen Cache Blit for Ground + Buildings/Terrains + Doors
      const openDoorIds = kz.terrains
        .filter((t) => t.trait === 'door' && Boolean(t.isOpen))
        .map((t) => t.id);
      const terrainIds = kz.terrains.map((t) => t.id);
      const mapThemeId = state.cosmetics?.mapThemeId ?? 'map_theme_classic';
      const staticCacheKey = `${buildStaticTerrainCacheKey({ killzoneId: kz.id, mapThemeId, floorViewMode: viewMode, canvasWidthPx: CANVAS_W, canvasHeightPx: CANVAS_H, dpr: RENDER_SCALE, openDoorIds, terrainIds })}|${curPieceStyle}`;

      if (!staticTerrainCacheRef.current || staticTerrainCacheRef.current.key !== staticCacheKey) {
        const offCanvas =
          staticTerrainCacheRef.current?.canvas ??
          createRendererCanvas(CANVAS_W * RENDER_SCALE, CANVAS_H * RENDER_SCALE);
        if (
          offCanvas.width !== CANVAS_W * RENDER_SCALE ||
          offCanvas.height !== CANVAS_H * RENDER_SCALE
        ) {
          offCanvas.width = CANVAS_W * RENDER_SCALE;
          offCanvas.height = CANVAS_H * RENDER_SCALE;
        }
        const offCtx = offCanvas.getContext('2d');
        if (offCtx) {
          if (curPieceStyle === 'token') {
            drawLegendKillzoneTerrain(
              offCtx,
              kz,
              viewMode,
              CANVAS_W,
              CANVAS_H,
              PX_PER_INCH,
              RENDER_SCALE
            );
          } else {
            drawStaticGroundAndTerrains(offCtx, kz, mapThemeId, viewMode);
          }
          staticTerrainCacheRef.current = { key: staticCacheKey, canvas: offCanvas };
        }
      }

      // Open world-space camera transform block (closed before screen-space phase banner)
      ctx.save();
      if (isCameraTransformed) {
        ctx.fillStyle = curPieceStyle === 'token' ? '#0d1522' : '#0e141c';
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
        ctx.scale(camPose.zoom, camPose.zoom);
        ctx.translate(-camPose.x * PX_PER_INCH, -camPose.y * PX_PER_INCH);
      }

      if (staticTerrainCacheRef.current) {
        ctx.drawImage(
          staticTerrainCacheRef.current.canvas,
          0,
          0,
          CANVAS_W,
          CANVAS_H
        );
      }

      // Dynamic 1F X-Ray Cutaways & Ambient Pixel Effects (2.5D Chibi mode only; Token mode stays crisp schematic)
      if (curPieceStyle !== 'token') {
        drawDynamicVantage1FCutaways(
          ctx,
          kz,
          state,
          viewMode,
          desiredMoveFloor,
          hoverInches
        );

        // Lightweight Animated Ice Floes (Fenris) & Drifting Fog (Obscuring Terrain)
        if (kz.id !== 'volkus' && kz.id !== 'gallowdark') {
          ctx.fillStyle = 'rgba(180, 220, 245, 0.18)';
          for (let i = 0; i < 12; i++) {
            const wy = (i * 64 + Math.floor(now / 180)) % CANVAS_H;
            if (wy < 3.5 * PX_PER_INCH || wy > 26.3 * PX_PER_INCH) {
              ctx.fillRect(8 + (i % 2) * (CANVAS_W - 36), wy, 22, 10);
            }
          }
        }
        for (const t of kz.terrains) {
          if (t.trait !== 'obscuring') continue;
          const tx = Math.round(t.x * PX_PER_INCH);
          const ty = Math.round(t.y * PX_PER_INCH);
          const tw = Math.round(t.width * PX_PER_INCH);
          const th = Math.round(t.height * PX_PER_INCH);
          const phase = Math.floor(now / 260);
          ctx.fillStyle = 'rgba(225, 248, 255, 0.45)';
          for (let p = 0; p < 6; p++) {
            const pxOff = ((p * 19 + phase * 3) % Math.max(12, tw - 12)) + 4;
            const pyOff = ((p * 23 + phase * 4) % Math.max(12, th - 12)) + 4;
            ctx.fillRect(tx + pxOff, ty + pyOff, 10, 8);
          }
        }
      }

      // Interactive Opening Deployment Zone Highlight & Hover Preview
      if (state.phase === 'deployment') {
        ctx.save();
        const deployer = state.deployingSide ?? 'player';
        const dzY = deployer === 'player' ? 26 * PX_PER_INCH : 0;
        const dzH = 4 * PX_PER_INCH;
        const pulse = 0.14 + 0.05 * Math.sin(now / 320);

        ctx.fillStyle =
          deployer === 'player'
            ? `rgba(65, 155, 255, ${pulse.toFixed(3)})`
            : `rgba(235, 85, 75, ${pulse.toFixed(3)})`;
        ctx.fillRect(0, dzY, CANVAS_W, dzH);

        ctx.strokeStyle = deployer === 'player' ? '#6ec6ff' : '#ff8a80';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(2, dzY + 2, CANVAS_W - 4, dzH - 4);
        ctx.setLineDash([]);

        const dzBanner =
          deployer === 'player'
            ? '蓝方 4" 部署区 · 直接拖拽或点选调整站位'
            : '红方 4" 部署区 · 直接拖拽或点选调整站位';
        const bannerCy =
          deployer === 'player' ? 24.8 * PX_PER_INCH : 5.2 * PX_PER_INCH;
        deferredTopLabels.push(() =>
          drawHdPill(ctx, CANVAS_W / 2, bannerCy, dzBanner, {
            bg: 'rgba(13, 19, 28, 0.95)',
            border: deployer === 'player' ? '#6ec6ff' : '#ff8a80',
            color: '#fff7e0',
            dotColor: deployer === 'player' ? '#4fc3f7' : '#ff6b6b',
            fontSize: 12,
          })
        );

        if (
          curDragMove &&
          curDragMove.active &&
          curDragMove.moved &&
          curDragMove.isDeploymentDrag &&
          curDragMove.dragOpUid &&
          curDragMove.deployPreview
        ) {
          const dragOp = state.operatives.find(
            (o) => o.uid === curDragMove.dragOpUid && o.hp > 0 && !o.inReserve
          );
          if (dragOp) {
            const dp = curDragMove.deployPreview;
            const sx = dragOp.x * PX_PER_INCH;
            const sy = dragOp.y * PX_PER_INCH;
            const dx = dp.x * PX_PER_INCH;
            const dy = dp.y * PX_PER_INCH;
            const { rx: grx, ry: gry } =
              curPieceStyle === 'token'
                ? getTokenBaseRadiiPx(dragOp.template.baseSize, PX_PER_INCH)
                : getBaseEllipsePx(dragOp.template.baseSize);

            // Dashed tether line from old position to new drop spot
            ctx.save();
            ctx.strokeStyle = dp.ok ? '#34d399' : '#ef4444';
            ctx.lineWidth = 2.2;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(dx, dy);
            ctx.stroke();
            ctx.setLineDash([]);

            // Origin marker pin
            ctx.strokeStyle = 'rgba(248, 250, 252, 0.58)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
            ctx.stroke();

            // Crisp ghost base + valid emerald / invalid red ring
            ctx.fillStyle = dp.ok
              ? 'rgba(52, 211, 153, 0.30)'
              : 'rgba(239, 68, 68, 0.28)';
            ctx.beginPath();
            ctx.ellipse(dx, dy, grx, gry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = dp.ok ? '#34d399' : '#ef4444';
            ctx.lineWidth = 2.4;
            ctx.stroke();

            ctx.strokeStyle = dp.ok
              ? 'rgba(110, 231, 183, 0.55)'
              : 'rgba(248, 113, 113, 0.55)';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.ellipse(dx, dy, grx + 3.5, gry + 3.5, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();

            const dragTip = dp.ok
              ? `${dragOp.template.shortName} (${dp.x.toFixed(2)}", ${dp.y.toFixed(2)}")`
              : dp.reason || '请拖入 4" 高亮部署框内';
            deferredTopLabels.push(() =>
              drawHdPill(ctx, dx, dy - gry - 16, dragTip, {
                bg: dp.ok ? 'rgba(6, 46, 34, 0.96)' : 'rgba(42, 12, 16, 0.96)',
                border: dp.ok ? '#34d399' : '#ef4444',
                color: dp.ok ? '#d1fae5' : '#fecaca',
                dotColor: dp.ok ? '#34d399' : '#ef4444',
                fontSize: 11,
              })
            );
          }
        } else if (hoverInches && selectedOp && selectedOp.side === deployer && !hoveredOpId) {
          const inZone =
            deployer === 'player' ? hoverInches.y >= 25.3 : hoverInches.y <= 4.7;
          const hx = hoverInches.x * PX_PER_INCH;
          const hy = hoverInches.y * PX_PER_INCH;
          const { rx: grx, ry: gry } =
            curPieceStyle === 'token'
              ? getTokenBaseRadiiPx(selectedOp.template.baseSize, PX_PER_INCH)
              : getBaseEllipsePx(selectedOp.template.baseSize);
          ctx.fillStyle = inZone
            ? 'rgba(110, 240, 170, 0.34)'
            : 'rgba(255, 95, 85, 0.28)';
          ctx.beginPath();
          ctx.ellipse(hx, hy, grx, gry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = inZone ? '#7cf5a5' : '#ff6b6b';
          ctx.lineWidth = 2;
          ctx.stroke();

          const tip = inZone
            ? `部署【${selectedOp.template.shortName}】至 (${hoverInches.x.toFixed(2)}", ${hoverInches.y.toFixed(2)}")`
            : '请拖拽或点击 4" 高亮部署框内';
          deferredTopLabels.push(() =>
            drawHdPill(ctx, hx, hy - gry - 16, tip, {
              bg: 'rgba(15, 20, 28, 0.95)',
              border: inZone ? '#69f0ae' : '#ff6b6b',
              color: inZone ? '#d0ffd9' : '#ffb8b8',
              dotColor: inZone ? '#69f0ae' : '#ff5252',
              fontSize: 11.5,
            })
          );
        }
        ctx.restore();
      }

      // 3. Render Objectives (A, B, C) BEFORE Zone Rings so Zone Rim Badges sit crisply without clashing!
      for (const obj of kz.objectives) {
        const ox = obj.x * PX_PER_INCH;
        const oy = obj.y * PX_PER_INCH;
        const ctrl = getObjectiveControlInfo(obj, state.operatives, state.critOp.id);
        const ringColor =
          ctrl.controlledBy === 'player'
            ? 'rgba(78, 168, 255, 0.78)'
            : ctrl.controlledBy === 'enemy'
            ? 'rgba(235, 95, 85, 0.78)'
            : 'rgba(242, 205, 105, 0.52)';

        ctx.save();
        // Fine dotted 1.8" Objective ring so it never confuses with Storm or Contagion borders!
        ctx.strokeStyle = ringColor;
        ctx.setLineDash([2, 5]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(ox, oy, 1.8 * PX_PER_INCH, 0, Math.PI * 2);
        ctx.stroke();

        ctx.translate(ox, oy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle =
          ctrl.controlledBy === 'player'
            ? '#2f6ec4'
            : ctrl.controlledBy === 'enemy'
            ? '#b83d35'
            : '#e6c15c';
        ctx.fillRect(-10, -10, 20, 20);
        ctx.strokeStyle = '#181b20';
        ctx.lineWidth = 2;
        ctx.strokeRect(-10, -10, 20, 20);
        ctx.restore();

        ctx.save();
        ctx.fillStyle = ctrl.controlledBy ? '#ffffff' : '#1b1e24';
        ctx.font = `800 12.5px ${HD_UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(obj.id, ox, oy + 0.5);
        ctx.restore();
      }

      // 4. Render Crystal-Clear Anti-Collision Zone Tokens (Rim-Glow Only + Cased Distinct Borders + Deferred HD Vector Rim Pills!)
      const drawPerimeterTag = (
        cx: number,
        cy: number,
        radiusPx: number,
        angleRad: number,
        text: string,
        bgCol: string,
        borderCol: string,
        textCol: string
      ) => {
        const pxX = cx + Math.cos(angleRad) * radiusPx;
        const pxY = cy + Math.sin(angleRad) * radiusPx;
        deferredTopLabels.push(() =>
          drawHdPill(ctx, pxX, pxY, text, {
            bg: bgCol,
            border: borderCol,
            color: textCol,
            dotColor: borderCol,
            fontSize: 11.5,
          })
        );
      };

      const getCachedZoneRadial = (
        cacheKey: string,
        zx: number,
        zy: number,
        r0: number,
        r1: number,
        c0: string,
        c1: string
      ) => {
        const hit = zoneGradCacheRef.current.get(cacheKey);
        if (hit) return hit;
        if (zoneGradCacheRef.current.size > 32) {
          zoneGradCacheRef.current.clear();
        }
        const g = ctx.createRadialGradient(zx, zy, r0, zx, zy, r1);
        g.addColorStop(0, c0);
        g.addColorStop(1, c1);
        zoneGradCacheRef.current.set(cacheKey, g);
        return g;
      };

      state.zoneTokens.forEach((z, zIdx) => {
        const zx = z.x * PX_PER_INCH;
        const zy = z.y * PX_PER_INCH;
        const zr = z.radius * PX_PER_INCH;

        const isDimmed = focusedZoneId !== null && focusedZoneId !== z.id;
        const isSpotlight = focusedZoneId === z.id;

        ctx.save();
        ctx.globalAlpha = isDimmed ? 0.16 : 1.0;

        if (z.type === 'storm') {
          const strokeMain = z.owner === 'player' ? '#5ce1ff' : '#ff8a80';
          const c1 =
            z.owner === 'player'
              ? isSpotlight
                ? 'rgba(92, 225, 255, 0.34)'
                : 'rgba(92, 225, 255, 0.18)'
              : 'rgba(255, 138, 128, 0.18)';
          ctx.fillStyle = getCachedZoneRadial(
            `${z.id}|${zx}|${zy}|${zr}|${isSpotlight}|${z.owner}`,
            zx,
            zy,
            zr * 0.82,
            zr,
            'rgba(92, 225, 255, 0.0)',
            c1
          );
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.fill();

          // Dark outer casing for crisp separation over any terrain/zone
          ctx.strokeStyle = 'rgba(12, 20, 28, 0.82)';
          ctx.lineWidth = isSpotlight ? 5 : 4;
          ctx.setLineDash([12, 6]);
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();

          // Bright icy cyan rune dash
          ctx.strokeStyle = strokeMain;
          ctx.lineWidth = isSpotlight ? 3 : 2.2;
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // 8 Runic inward tick marks on the 6" circle
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4;
            ctx.beginPath();
            ctx.moveTo(zx + Math.cos(a) * (zr - 6), zy + Math.sin(a) * (zr - 6));
            ctx.lineTo(zx + Math.cos(a) * (zr + 2), zy + Math.sin(a) * (zr + 2));
            ctx.stroke();
          }

          // Sparse crisp snow pixels near outer half only
          ctx.fillStyle = '#e8faff';
          const tSec = now / 850;
          for (let s = 0; s < 10; s++) {
            const ang = tSec + (s * Math.PI * 2) / 10;
            const distR = zr * 0.58 + ((s * 23) % Math.max(8, zr * 0.36));
            const sx = Math.round(zx + Math.cos(ang) * distR);
            const sy = Math.round(zy + Math.sin(ang) * distR);
            ctx.fillStyle = '#12202b';
            ctx.fillRect(sx - 1, sy - 1, 4, 4);
            ctx.fillStyle = '#e8faff';
            ctx.fillRect(sx, sy, 2, 2);
          }

          // Perimeter Badge pinned away from Objective B and Deployment Zone banners
          const badgeAngle =
            state.phase === 'deployment'
              ? z.owner === 'player'
                ? -Math.PI / 2
                : Math.PI / 2
              : z.owner === 'player'
              ? Math.PI / 2
              : -Math.PI / 2;
          drawPerimeterTag(
            zx,
            zy,
            zr,
            badgeAngle,
            z.owner === 'player' ? '我方元素风暴 6"' : '敌方元素风暴 6"',
            'rgba(13, 24, 36, 0.95)',
            strokeMain,
            '#e4faff'
          );
        } else if (z.type === 'contagion') {
          ctx.fillStyle = getCachedZoneRadial(
            `${z.id}|${zx}|${zy}|${zr}|${isSpotlight}`,
            zx,
            zy,
            zr * 0.76,
            zr,
            'rgba(166, 235, 84, 0.0)',
            isSpotlight ? 'rgba(166, 235, 84, 0.36)' : 'rgba(166, 235, 84, 0.20)'
          );
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.fill();

          // Dark casing + Tight Biohazard Dotted Ring ([4, 5] — visually distinct from Storm's [12, 6]!)
          ctx.strokeStyle = 'rgba(16, 26, 10, 0.88)';
          ctx.lineWidth = isSpotlight ? 5 : 4.2;
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#b2ff59';
          ctx.lineWidth = isSpotlight ? 3 : 2.2;
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Orbiting dark-outlined toxic spore bubbles near perimeter
          const tSpore = -now / 950;
          for (let s = 0; s < 7; s++) {
            const ang = tSpore + (s * Math.PI * 2) / 7;
            const bx = Math.round(zx + Math.cos(ang) * (zr * 0.86));
            const by = Math.round(zy + Math.sin(ang) * (zr * 0.86));
            ctx.fillStyle = '#18260e';
            ctx.fillRect(bx - 2, by - 2, 5, 5);
            ctx.fillStyle = '#b2ff59';
            ctx.fillRect(bx - 1, by - 1, 3, 3);
          }

          // Perimeter Badge pinned at Top-Right (-38 deg) — completely away from Objective B & Storm label!
          drawPerimeterTag(
            zx,
            zy,
            zr,
            -0.66,
            'DG腐蝇毒云 3.5"',
            'rgba(18, 30, 12, 0.95)',
            '#b2ff59',
            '#e4ffb0'
          );
        } else if (z.type === 'smoke') {
          ctx.fillStyle = getCachedZoneRadial(
            `${z.id}|${zx}|${zy}|${zr}`,
            zx,
            zy,
            zr * 0.65,
            zr,
            'rgba(225, 235, 245, 0.06)',
            'rgba(225, 235, 245, 0.28)'
          );
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(18, 22, 28, 0.85)';
          ctx.lineWidth = 4;
          ctx.setLineDash([7, 4]);
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#f0f6fc';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          drawPerimeterTag(
            zx,
            zy,
            zr,
            -2.45 + zIdx * 0.2,
            '浓烟遮蔽 2.5"',
            'rgba(24, 30, 38, 0.95)',
            '#e2ecf5',
            '#ffffff'
          );
        } else if (z.type === 'haywire_mine') {
          ctx.fillStyle = getCachedZoneRadial(
            `${z.id}|${zx}|${zy}|${zr}`,
            zx,
            zy,
            zr * 0.5,
            zr,
            'rgba(255, 167, 38, 0.04)',
            'rgba(255, 167, 38, 0.28)'
          );
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(20, 16, 10, 0.85)';
          ctx.lineWidth = 3.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#ffa726';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = Math.floor(now / 300) % 2 === 0 ? '#ff9800' : '#ff3d00';
          ctx.fillRect(zx - 5, zy - 5, 10, 10);
          ctx.strokeStyle = '#14171d';
          ctx.strokeRect(zx - 5, zy - 5, 10, 10);

          drawPerimeterTag(
            zx,
            zy,
            zr,
            1.57,
            '电磁诡雷 1.8"',
            'rgba(34, 21, 9, 0.95)',
            '#ffb74d',
            '#ffe699'
          );
        }
        ctx.restore();
      });

      // 5. Render Fallen Operative Markers (Crisp vector casualty token instead of blurry bitmap emoji)
      for (const deadOp of state.operatives.filter((o) => o.hp <= 0)) {
        const dx = Math.round(deadOp.x * PX_PER_INCH);
        const dy = Math.round(deadOp.y * PX_PER_INCH);
        ctx.save();
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = '#171b22';
        ctx.beginPath();
        ctx.arc(dx, dy + 2, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = deadOp.side === 'player' ? '#4f7aa8' : '#a84742';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.strokeStyle = '#d9cfb8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(dx - 4, dy - 2);
        ctx.lineTo(dx + 4, dy + 6);
        ctx.moveTo(dx + 4, dy - 2);
        ctx.lineTo(dx - 4, dy + 6);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Strategy Phase Storm Placement Preview
      if (
        state.phase === 'strategy' &&
        state.actionMode === 'strategy_place_storm' &&
        hoverInches
      ) {
        const hx = hoverInches.x * PX_PER_INCH;
        const hy = hoverInches.y * PX_PER_INCH;
        ctx.save();
        ctx.strokeStyle = '#7ce8ff';
        ctx.fillStyle = 'rgba(124, 232, 255, 0.18)';
        ctx.setLineDash([7, 4]);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(hx, hy, 6 * PX_PER_INCH, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        deferredTopLabels.push(() =>
          drawHdPill(ctx, hx, hy, '点击部署 6" 元素风暴', {
            bg: 'rgba(13, 22, 32, 0.95)',
            border: '#7ce8ff',
            color: '#e8fbff',
            dotColor: '#7ce8ff',
            fontSize: 12,
          })
        );
      }

      // 7. Active Operative Overlays (Free Move / Fall Back / Charge / Shoot / Equipment)
      if (selectedOp && selectedOp.hp > 0 && state.phase === 'firefight') {
        const sx = selectedOp.x * PX_PER_INCH;
        const sy = selectedOp.y * PX_PER_INCH;
        const activeTeam =
          selectedOp.side === 'player' ? state.player : state.enemy;
        const teamEq = activeTeam.equipment;
        const ignoreInjuredPenalty = activeTeam.activePloys.includes(
          'ploy_and_they_shall_know'
        );
        const ignoreHeavyMoveLimit =
          activeTeam.activePloys.includes('ploy_montka') ||
          activeTeam.activePloys.includes('lotd_burning_vanguard');

        // 7.0 Glowing Tactical Magnetic Snap Anchors (Objective / 2F Vantage / Cover+Shot / Stealth Cover / Flank Advance)
        if (
          curPlacementMode !== 'free' &&
          curCanControl &&
          selectedOp.side === state.activeTurnSide &&
          !state.shootingModal &&
          !state.meleeModal &&
          (state.actionMode === 'idle' ||
            state.actionMode === 'move' ||
            state.actionMode === 'dash') &&
          curSnapAnchors.length > 0
        ) {
          const { rx: anchorRx, ry: anchorRy } =
            curPieceStyle === 'token'
              ? getTokenBaseRadiiPx(selectedOp.template.baseSize, PX_PER_INCH)
              : getBaseEllipsePx(selectedOp.template.baseSize);
          const snappedId = curDragMove?.moved ? curDragMove.snappedAnchor?.id ?? null : null;

          curSnapAnchors.forEach((anchor, aIdx) => {
            if (state.actionMode !== 'idle' && anchor.actionKind !== state.actionMode) {
              return;
            }
            const ax = anchor.x * PX_PER_INCH;
            const ay =
              anchor.y * PX_PER_INCH -
              (curPieceStyle === 'chibi' && anchor.elevation === 2 ? 6 : 0);
            const pulse = 0.5 + 0.5 * Math.sin(now / 260 + aIdx * 0.75);
            const isHighlighted = snappedId === anchor.id;

            let ringStroke = 'rgba(125, 211, 252, 0.78)';
            let ringFill = `rgba(125, 211, 252, ${(0.12 + pulse * 0.08).toFixed(2)})`;
            let pillBorder = '#7dd3fc';
            let pillDot = '#7dd3fc';
            let pillBg = 'rgba(12, 22, 34, 0.90)';

            if (anchor.kind === 'cover_shot') {
              ringStroke = '#38bdf8';
              ringFill = `rgba(56, 189, 248, ${(0.15 + pulse * 0.09).toFixed(2)})`;
              pillBorder = '#38bdf8';
              pillDot = '#fbbf24';
              pillBg = 'rgba(10, 24, 38, 0.92)';
            } else if (anchor.kind === 'objective') {
              ringStroke = '#f59e0b';
              ringFill = `rgba(245, 158, 11, ${(0.16 + pulse * 0.1).toFixed(2)})`;
              pillBorder = '#f59e0b';
              pillDot = '#fbbf24';
              pillBg = 'rgba(34, 22, 8, 0.92)';
            } else if (anchor.kind === 'vantage') {
              ringStroke = '#fde047';
              ringFill = `rgba(253, 224, 71, ${(0.16 + pulse * 0.1).toFixed(2)})`;
              pillBorder = '#fde047';
              pillDot = '#fde047';
              pillBg = 'rgba(34, 28, 8, 0.92)';
            } else if (anchor.kind === 'stealth_cover') {
              ringStroke = '#34d399';
              ringFill = `rgba(52, 211, 153, ${(0.15 + pulse * 0.09).toFixed(2)})`;
              pillBorder = '#34d399';
              pillDot = '#34d399';
              pillBg = 'rgba(8, 30, 22, 0.92)';
            }

            ctx.save();
            // Outer pulsing magnetic halo
            ctx.strokeStyle = isHighlighted ? '#fbbf24' : ringStroke;
            ctx.globalAlpha = isHighlighted ? 0.95 : 0.36 + pulse * 0.34;
            ctx.lineWidth = isHighlighted ? 2.6 : 1.5;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.ellipse(
              ax,
              ay,
              anchorRx + 2.5 + pulse * 2.5,
              anchorRy + 2.5 + pulse * 2.5,
              0,
              0,
              Math.PI * 2
            );
            ctx.stroke();
            ctx.setLineDash([]);

            // True-base translucent magnetic landing ring
            ctx.globalAlpha = 1;
            ctx.fillStyle = ringFill;
            ctx.strokeStyle = isHighlighted ? '#fbbf24' : ringStroke;
            ctx.lineWidth = isHighlighted ? 2.8 : 2;
            ctx.beginPath();
            ctx.ellipse(ax, ay, anchorRx, anchorRy, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Cover + Firing Lane anchor gold inner ticks (#fbbf24)
            if (anchor.kind === 'cover_shot') {
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 1.6;
              const inRx = Math.max(4, anchorRx - 4);
              const inRy = Math.max(4, anchorRy - 4);
              ctx.beginPath();
              ctx.moveTo(ax - inRx, ay);
              ctx.lineTo(ax - inRx + 4, ay);
              ctx.moveTo(ax + inRx - 4, ay);
              ctx.lineTo(ax + inRx, ay);
              ctx.moveTo(ax, ay - inRy);
              ctx.lineTo(ax, ay - inRy + 4);
              ctx.moveTo(ax, ay + inRy - 4);
              ctx.lineTo(ax, ay + inRy);
              ctx.stroke();
              ctx.fillStyle = '#fbbf24';
              ctx.beginPath();
              ctx.arc(ax, ay, 2.2, 0, Math.PI * 2);
              ctx.fill();
            } else {
              // Subtle magnetic center pin
              ctx.fillStyle = ringStroke;
              ctx.beginPath();
              ctx.arc(ax, ay, 2, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();

            const tagText = formatSnapAnchorTag(anchor, curPieceStyle);
            const tagY = ay + anchorRy + 9;
            deferredTopLabels.push(() =>
              drawHdPill(ctx, ax, tagY, tagText, {
                bg: pillBg,
                border: isHighlighted ? '#fbbf24' : pillBorder,
                color: '#f8fafc',
                dotColor: pillDot,
                fontSize: 9.2,
              })
            );
          });
        }

        // 7A. Direct 1-Thumb Spatial Manipulation Affordances (Active right in actionMode === 'idle'!)
        if (
          state.actionMode === 'idle' &&
          curCanControl &&
          selectedOp.side === state.activeTurnSide &&
          !state.shootingModal &&
          !state.meleeModal
        ) {
          const shooterVis = getOperativeVisualCenterPx(selectedOp, kz, curPieceStyle);
          const pulse = 0.5 + 0.5 * Math.sin(now / 180);

          // 1) Subtle glowing reachable Move / Dash aura ring around selected operative
          if (curAffordances.canDirectMove || curAffordances.canDirectDash) {
            const directMode: 'move' | 'dash' = curAffordances.canDirectMove
              ? 'move'
              : 'dash';
            const extraDirect = getExtraMoveInchesForMode(
              selectedOp,
              state,
              directMode
            );
            const effMove = getEffectiveMoveStat(selectedOp, ignoreInjuredPenalty);
            const maxDirectDist = selectedOp.isCounteracting
              ? 2.0
              : directMode === 'dash'
              ? 3 + extraDirect
              : effMove + extraDirect;

            ctx.save();
            ctx.strokeStyle =
              directMode === 'dash'
                ? 'rgba(92, 225, 255, 0.44)'
                : 'rgba(110, 240, 175, 0.44)';
            ctx.fillStyle =
              directMode === 'dash'
                ? 'rgba(92, 225, 255, 0.04)'
                : 'rgba(110, 240, 175, 0.045)';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([7, 5]);
            ctx.beginPath();
            ctx.arc(
              shooterVis.x,
              shooterVis.y,
              maxDirectDist * PX_PER_INCH,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }

          // 2) Diegetic world-space enemy target reticles (Melee Fight / Ranged Shoot / Charge)
          for (const en of state.operatives) {
            if (en.hp <= 0 || en.inReserve || en.side === selectedOp.side) continue;
            const isFight = curAffordances.fightTargetIds.has(en.uid);
            const shootInfo = curAffordances.shootTargets.get(en.uid);
            const chargeInfo = curAffordances.chargeTargets.get(en.uid);
            if (!isFight && !shootInfo && !chargeInfo) continue;

            const enVis = getOperativeVisualCenterPx(en, kz, curPieceStyle);
            const { rx: enRx, ry: enRy } =
              curPieceStyle === 'token'
                ? getTokenBaseRadiiPx(en.template.baseSize, PX_PER_INCH)
                : getBaseEllipsePx(en.template.baseSize);
            const ringPad = 6 + pulse * 3;
            const ringRx = enRx + ringPad;
            const ringRy = enRy + ringPad;

            ctx.save();
            if (isFight) {
              if (curPieceStyle !== 'token') {
                ctx.strokeStyle = `rgba(255, 82, 82, ${(0.72 + pulse * 0.28).toFixed(2)})`;
                ctx.lineWidth = 2.8;
                ctx.beginPath();
                ctx.ellipse(enVis.x, enVis.y, ringRx, ringRy, 0, 0, Math.PI * 2);
                ctx.stroke();
              }
              const fightBadge = curPieceStyle === 'token' ? '拼刀' : '⚔️拼刀';
              deferredTopLabels.push(() =>
                drawHdPill(ctx, enVis.x, enVis.y - enRy - 22, fightBadge, {
                  bg: 'rgba(60, 12, 16, 0.94)',
                  border: '#ff5252',
                  color: '#ffe4e6',
                  dotColor: '#ff5252',
                  fontSize: 10.2,
                })
              );
            } else {
              if (shootInfo) {
                if (curPieceStyle !== 'token') {
                  const lockCol = shootInfo.requiresFlipToEngage ? '#fbbf24' : '#4ef59c';
                  ctx.strokeStyle = lockCol;
                  ctx.lineWidth = hoveredOpId === en.uid ? 2.8 : 2.1;
                  ctx.beginPath();
                  ctx.ellipse(enVis.x, enVis.y, ringRx, ringRy, 0, 0, Math.PI * 2);
                  ctx.stroke();

                  // Crisp 4-point tactical crosshair ticks
                  const tickLen = 5;
                  ctx.beginPath();
                  ctx.moveTo(enVis.x - ringRx - tickLen, enVis.y);
                  ctx.lineTo(enVis.x - ringRx + 2, enVis.y);
                  ctx.moveTo(enVis.x + ringRx - 2, enVis.y);
                  ctx.lineTo(enVis.x + ringRx + tickLen, enVis.y);
                  ctx.moveTo(enVis.x, enVis.y - ringRy - tickLen);
                  ctx.lineTo(enVis.x, enVis.y - ringRy + 2);
                  ctx.moveTo(enVis.x, enVis.y + ringRy - 2);
                  ctx.lineTo(enVis.x, enVis.y + ringRy + tickLen);
                  ctx.stroke();
                }

                if (hoveredOpId === en.uid) {
                  ctx.strokeStyle = '#38bdf8';
                  ctx.lineWidth = 1.6;
                  ctx.setLineDash([]);
                  ctx.beginPath();
                  ctx.moveTo(shooterVis.x, shooterVis.y);
                  ctx.lineTo(enVis.x, enVis.y);
                  ctx.stroke();
                }
              }

              if (chargeInfo && curPieceStyle !== 'token') {
                ctx.strokeStyle = `rgba(251, 191, 36, ${(0.68 + pulse * 0.3).toFixed(2)})`;
                ctx.lineWidth = 2.2;
                ctx.setLineDash([5, 3]);
                ctx.beginPath();
                ctx.ellipse(
                  enVis.x,
                  enVis.y,
                  ringRx + (shootInfo ? 4 : 0),
                  ringRy + (shootInfo ? 4 : 0),
                  0,
                  0,
                  Math.PI * 2
                );
                ctx.stroke();
                ctx.setLineDash([]);
              }

              const badgeText =
                curPieceStyle === 'token'
                  ? shootInfo && chargeInfo
                    ? shootInfo.requiresFlipToEngage
                      ? '转交战射 / 冲锋'
                      : '可射 / 冲锋'
                    : shootInfo
                    ? shootInfo.requiresFlipToEngage
                      ? '转交战射'
                      : '可射'
                    : '可冲锋'
                  : shootInfo && chargeInfo
                  ? shootInfo.requiresFlipToEngage
                    ? '🎯转交战开火 / ⚡冲锋'
                    : '🎯开火 / ⚡冲锋'
                  : shootInfo
                  ? shootInfo.requiresFlipToEngage
                    ? '🎯转交战开火'
                    : '🎯开火'
                  : '⚡冲锋';
              const badgeBorder =
                shootInfo && !chargeInfo
                  ? shootInfo.requiresFlipToEngage
                    ? '#fbbf24'
                    : '#4ef59c'
                  : '#fbbf24';
              deferredTopLabels.push(() =>
                drawHdPill(ctx, enVis.x, enVis.y - enRy - 22, badgeText, {
                  bg: 'rgba(14, 20, 30, 0.94)',
                  border: badgeBorder,
                  color: '#f8fafc',
                  dotColor: badgeBorder,
                  fontSize: 10,
                })
              );
            }
            ctx.restore();
          }

          // 2.5) Desktop Hover Friendly Operative Real-Time Threat & Sightline Telemetry
          if (
            hoveredOpId &&
            !curDragMove?.moved &&
            !curPendingTouch &&
            lastPointerTypeRef.current !== 'touch'
          ) {
            const hoveredFriendly = state.operatives.find(
              (o) =>
                o.uid === hoveredOpId &&
                o.hp > 0 &&
                !o.inReserve &&
                o.side === state.activeTurnSide
            );
            if (hoveredFriendly) {
              const hFloor = getOperativeFloor(hoveredFriendly, kz);
              const hKey = `${state.stateVersion}|${hoveredFriendly.uid}|${state.selectedWeaponId ?? ''}`;
              let cachedHover = hoverTelemetryCacheRef.current;
              if (!cachedHover || cachedHover.key !== hKey) {
                cachedHover = {
                  key: hKey,
                  telemetry: computeSpotThreatTelemetry(
                    hoveredFriendly,
                    hoveredFriendly.x,
                    hoveredFriendly.y,
                    hFloor,
                    state
                  ),
                };
                hoverTelemetryCacheRef.current = cachedHover;
              }
              const hOrigin = getOperativeVisualCenterPx(
                hoveredFriendly,
                kz,
                curPieceStyle
              );
              const { ry: hry } =
                curPieceStyle === 'token'
                  ? getTokenBaseRadiiPx(hoveredFriendly.template.baseSize, PX_PER_INCH)
                  : getBaseEllipsePx(hoveredFriendly.template.baseSize);
              drawSpotThreatTelemetryLines(
                ctx,
                cachedHover.telemetry,
                kz,
                state.operatives,
                curPieceStyle,
                hOrigin
              );
              const hoverReadout = formatTelemetryReadout(null, cachedHover.telemetry);
              const hasThreat = cachedHover.telemetry.incomingThreats.length > 0;
              deferredTopLabels.push(() =>
                drawHdPill(ctx, hOrigin.x, hOrigin.y - hry - 20, hoverReadout, {
                  bg: 'rgba(11, 17, 29, 0.95)',
                  border: hasThreat ? '#f43f5e' : '#38bdf8',
                  color: '#f1f5f9',
                  dotColor: hasThreat ? '#f43f5e' : '#38bdf8',
                  fontSize: 10.2,
                })
              );
            }
          }

          // 3) Staged Touch 2-Tap Confirmation Ghost OR Live Hover / Precision Drag Spatial Move Preview
          const activePreviewSource =
            curPendingTouch && !curDragMove?.moved
              ? (() => {
                  const stagedPrev = curPendingTouch.preview;
                  const stagedKey = `staged|${state.stateVersion}|${selectedOp.uid}|${stagedPrev.destX}|${stagedPrev.destY}|${stagedPrev.destElevation ?? 1}`;
                  let cached = movePreviewCacheRef.current;
                  if (!cached || cached.key !== stagedKey) {
                    const telemetry = stagedPrev.valid
                      ? computeSpotThreatTelemetry(
                          selectedOp,
                          stagedPrev.destX,
                          stagedPrev.destY,
                          stagedPrev.destElevation ?? 1,
                          state
                        )
                      : null;
                    cached = {
                      key: stagedKey,
                      actionKind: curPendingTouch.actionKind,
                      preview: stagedPrev,
                      sightTargets: [],
                      telemetry,
                    };
                    movePreviewCacheRef.current = cached;
                  }
                  return {
                    actionKind: curPendingTouch.actionKind,
                    preview: stagedPrev,
                    telemetry: cached.telemetry,
                    isTouchStaged: true,
                  };
                })()
              : hoverInches &&
                (!hoveredOpId || Boolean(curDragMove?.moved)) &&
                (curAffordances.canDirectMove || curAffordances.canDirectDash)
              ? (() => {
                  const idleMpKey = `idle|${state.stateVersion}|${selectedOp.uid}|${desiredMoveFloor}|${hoverInches.x}|${hoverInches.y}|${state.selectedWeaponId ?? ''}|${curPlacementMode}`;
                  let cached = movePreviewCacheRef.current;
                  if (!cached || cached.key !== idleMpKey) {
                    const res = resolveSpatialMovePreview(
                      state,
                      selectedOp,
                      hoverInches.x,
                      hoverInches.y,
                      desiredMoveFloor,
                      curPlacementMode === 'free' ? [] : curSnapAnchors,
                      curPlacementMode
                    );
                    if (!res) return null;
                    const telemetry = res.preview.valid
                      ? computeSpotThreatTelemetry(
                          selectedOp,
                          res.preview.destX,
                          res.preview.destY,
                          res.preview.destElevation ?? 1,
                          state
                        )
                      : null;
                    const sightTargets = telemetry
                      ? telemetry.outgoingShots.map((s) => ({
                          x: s.enemyX * PX_PER_INCH,
                          y: s.enemyY * PX_PER_INCH,
                        }))
                      : [];
                    cached = {
                      key: idleMpKey,
                      actionKind: res.actionKind,
                      preview: res.preview,
                      sightTargets,
                      telemetry,
                    };
                    movePreviewCacheRef.current = cached;
                  }
                  return {
                    actionKind: cached.actionKind,
                    preview: cached.preview,
                    telemetry: cached.telemetry,
                    isTouchStaged: false,
                  };
                })()
              : null;

          if (activePreviewSource && activePreviewSource.preview.valid) {
            const { preview: prev, telemetry, actionKind, isTouchStaged } =
              activePreviewSource;
            const gx = prev.destX * PX_PER_INCH;
            const gy =
              prev.destY * PX_PER_INCH -
              (curPieceStyle === 'chibi' && prev.destElevation === 2 ? 6 : 0);
            const { rx: grx, ry: gry } =
              curPieceStyle === 'token'
                ? getTokenBaseRadiiPx(selectedOp.template.baseSize, PX_PER_INCH)
                : getBaseEllipsePx(selectedOp.template.baseSize);

            ctx.save();
            ctx.strokeStyle = isTouchStaged
              ? '#34d399'
              : actionKind === 'dash'
              ? '#5ce1ff'
              : '#ffe066';
            ctx.lineWidth = isTouchStaged ? 3.2 : 2.5;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            prev.waypoints.forEach((wp, idx) => {
              const wpY =
                wp.y * PX_PER_INCH -
                (curPieceStyle === 'chibi' &&
                idx === prev.waypoints.length - 1 &&
                prev.destElevation === 2
                  ? 6
                  : 0);
              if (idx === 0) ctx.moveTo(wp.x * PX_PER_INCH, shooterVis.y);
              else ctx.lineTo(wp.x * PX_PER_INCH, wpY);
            });
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = isTouchStaged
              ? `rgba(52, 211, 153, ${(0.24 + pulse * 0.16).toFixed(2)})`
              : prev.destElevation === 2
              ? 'rgba(255, 220, 100, 0.28)'
              : 'rgba(100, 215, 255, 0.24)';
            ctx.beginPath();
            ctx.ellipse(
              gx,
              gy,
              grx + (isTouchStaged ? pulse * 3 : 0),
              gry + (isTouchStaged ? pulse * 3 : 0),
              0,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.strokeStyle = isTouchStaged
              ? '#6ee7b7'
              : prev.destElevation === 2
              ? '#ffd54f'
              : '#7cf5a5';
            ctx.lineWidth = isTouchStaged ? 2.6 : 1.9;
            ctx.stroke();
            ctx.restore();

            if (telemetry) {
              drawSpotThreatTelemetryLines(
                ctx,
                telemetry,
                kz,
                state.operatives,
                curPieceStyle,
                { x: gx, y: gy }
              );
            }

            if (!curDragMove?.moved) {
              const objSuffix =
                prev.contestedObjectives.length > 0
                  ? `占${prev.contestedObjectives.join('')}`
                  : undefined;
              const baseReadout = telemetry
                ? formatTelemetryReadout(prev.totalInches, telemetry, objSuffix)
                : `${prev.totalInches}"`;
              const pillText = isTouchStaged
                ? `点击落子 · ${baseReadout}`
                : baseReadout;
              const hasIncoming = (telemetry?.incomingThreats.length ?? 0) > 0;
              deferredTopLabels.push(() =>
                drawHdPill(ctx, gx, gy - gry - 18, pillText, {
                  bg: isTouchStaged
                    ? 'rgba(6, 46, 34, 0.96)'
                    : 'rgba(11, 17, 29, 0.95)',
                  border: isTouchStaged
                    ? '#34d399'
                    : hasIncoming
                    ? '#f43f5e'
                    : '#38bdf8',
                  color: isTouchStaged ? '#d1fae5' : '#f1f5f9',
                  dotColor: isTouchStaged
                    ? '#34d399'
                    : hasIncoming
                    ? '#f43f5e'
                    : '#38bdf8',
                  fontSize: 10.8,
                })
              );
            }
          }
        }

        if (
          state.actionMode === 'move' ||
          state.actionMode === 'dash' ||
          state.actionMode === 'fall_back' ||
          state.actionMode === 'charge'
        ) {
          const extra = getExtraMoveInches(selectedOp, state);
          const effMove = getEffectiveMoveStat(selectedOp, ignoreInjuredPenalty);
          const maxDist = selectedOp.isCounteracting
            ? 2.0
            : state.actionMode === 'dash'
            ? 3 + extra
            : state.actionMode === 'charge'
            ? effMove + 2 + extra
            : effMove + extra;
          const shooterVis = getOperativeVisualCenterPx(selectedOp, kz, curPieceStyle);

          ctx.save();
          ctx.strokeStyle =
            state.actionMode === 'charge'
              ? 'rgba(255, 95, 82, 0.85)'
              : state.actionMode === 'fall_back'
              ? 'rgba(255, 195, 75, 0.85)'
              : 'rgba(130, 240, 175, 0.85)';
          ctx.fillStyle =
            state.actionMode === 'charge'
              ? 'rgba(235, 75, 65, 0.08)'
              : 'rgba(115, 225, 165, 0.09)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(shooterVis.x, shooterVis.y, maxDist * PX_PER_INCH, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          for (const en of state.operatives) {
            if (en.hp <= 0 || en.inReserve || en.side === selectedOp.side) continue;
            const enVis = getOperativeVisualCenterPx(en, kz, curPieceStyle);
            const er = (getBaseRadiusInches(en.template.baseSize) + 1.0) * PX_PER_INCH;
            ctx.strokeStyle =
              state.actionMode === 'charge'
                ? 'rgba(255, 195, 75, 0.65)'
                : 'rgba(255, 80, 80, 0.45)';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(enVis.x, enVis.y, er, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          if (hoverInches) {
            const mpCacheKey = `${state.stateVersion}|${selectedOp.uid}|${state.actionMode}|${desiredMoveFloor}|${hoverInches.x}|${hoverInches.y}|${extra}|${state.selectedWeaponId ?? ''}|${curPlacementMode}`;
            let cachedMp = movePreviewCacheRef.current;
            if (!cachedMp || cachedMp.key !== mpCacheKey) {
              const spatialRes =
                state.actionMode !== 'charge'
                  ? resolveSpatialMovePreview(
                      state,
                      selectedOp,
                      hoverInches.x,
                      hoverInches.y,
                      desiredMoveFloor,
                      curPlacementMode === 'free' ? [] : curSnapAnchors,
                      curPlacementMode
                    )
                  : null;
              const prev =
                spatialRes?.preview ??
                resolveErgonomicMovePreview(
                  selectedOp,
                  hoverInches.x,
                  hoverInches.y,
                  state.actionMode,
                  kz,
                  state.operatives,
                  state.zoneTokens,
                  extra,
                  teamEq,
                  desiredMoveFloor,
                  ignoreInjuredPenalty
                );
              const telemetry =
                prev.valid && state.actionMode !== 'charge'
                  ? computeSpotThreatTelemetry(
                      selectedOp,
                      prev.destX,
                      prev.destY,
                      prev.destElevation ?? 1,
                      state
                    )
                  : null;
              const sightTargets = telemetry
                ? telemetry.outgoingShots.map((s) => ({
                    x: s.enemyX * PX_PER_INCH,
                    y: s.enemyY * PX_PER_INCH,
                  }))
                : [];
              cachedMp = {
                key: mpCacheKey,
                actionKind: state.actionMode,
                preview: prev,
                sightTargets,
                telemetry,
              };
              movePreviewCacheRef.current = cachedMp;
            }
            const prev = cachedMp.preview;
            const mpTelemetry = cachedMp.telemetry;

            ctx.save();
            ctx.strokeStyle = prev.valid ? '#ffe066' : '#ff5252';
            ctx.lineWidth = 3;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            prev.waypoints.forEach((wp, idx) => {
              const wpY =
                wp.y * PX_PER_INCH -
                (curPieceStyle === 'chibi' &&
                idx === prev.waypoints.length - 1 &&
                prev.destElevation === 2
                  ? 6
                  : 0);
              if (idx === 0) ctx.moveTo(wp.x * PX_PER_INCH, shooterVis.y);
              else ctx.lineTo(wp.x * PX_PER_INCH, wpY);
            });
            ctx.stroke();
            ctx.setLineDash([]);

            const gx = prev.destX * PX_PER_INCH;
            const gy =
              prev.destY * PX_PER_INCH -
              (curPieceStyle === 'chibi' && prev.destElevation === 2 ? 6 : 0);
            const { rx: grx, ry: gry } =
              curPieceStyle === 'token'
                ? getTokenBaseRadiiPx(selectedOp.template.baseSize, PX_PER_INCH)
                : getBaseEllipsePx(selectedOp.template.baseSize);
            ctx.fillStyle = prev.valid
              ? prev.destElevation === 2
                ? 'rgba(255, 220, 100, 0.34)'
                : 'rgba(100, 215, 255, 0.30)'
              : 'rgba(255, 82, 82, 0.32)';
            ctx.beginPath();
            ctx.ellipse(gx, gy, grx, gry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = prev.valid
              ? prev.destElevation === 2
                ? '#ffd54f'
                : '#7cf5a5'
              : '#ff5252';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();

            if (mpTelemetry) {
              drawSpotThreatTelemetryLines(
                ctx,
                mpTelemetry,
                kz,
                state.operatives,
                curPieceStyle,
                { x: gx, y: gy }
              );
            }

            const objSuffix =
              prev.contestedObjectives.length > 0
                ? `占${prev.contestedObjectives.join('')}`
                : undefined;
            const labelText = prev.valid
              ? mpTelemetry
                ? formatTelemetryReadout(prev.totalInches, mpTelemetry, objSuffix)
                : `${prev.totalInches}"/${prev.maxInches}"${objSuffix ? ` · ${objSuffix}` : ''}`
              : prev.reasonIfInvalid || `${prev.totalInches}" 超距`;

            const hasIncoming = (mpTelemetry?.incomingThreats.length ?? 0) > 0;
            deferredTopLabels.push(() =>
              drawHdPill(ctx, gx, gy - gry - 18, labelText, {
                bg: 'rgba(11, 17, 29, 0.96)',
                border: !prev.valid
                  ? '#ff5252'
                  : hasIncoming
                  ? '#f43f5e'
                  : '#38bdf8',
                color: prev.valid ? '#f1f5f9' : '#ffb8b8',
                dotColor: !prev.valid
                  ? '#ff5252'
                  : hasIncoming
                  ? '#f43f5e'
                  : '#38bdf8',
                fontSize: 11,
              })
            );
          }
        }

        if (state.actionMode === 'shoot') {
          const wep =
            selectedOp.template.weapons.find((w) => w.id === state.selectedWeaponId) ||
            selectedOp.template.weapons.find((w) => w.type === 'ranged');

          if (wep) {
            const shooterVis = getOperativeVisualCenterPx(selectedOp, kz);
            if (wep.range !== undefined) {
              ctx.save();
              ctx.strokeStyle = 'rgba(92, 225, 255, 0.5)';
              ctx.setLineDash([5, 5]);
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(
                shooterVis.x,
                shooterVis.y,
                (wep.range + getBaseRadiusInches(selectedOp.template.baseSize)) * PX_PER_INCH,
                0,
                Math.PI * 2
              );
              ctx.stroke();
              ctx.restore();
            }

            const cachedTargets = precomputedShootTargetsRef.current;
            for (const en of state.operatives) {
              if (en.hp <= 0 || en.inReserve || en.side === selectedOp.side) continue;
              const entry = cachedTargets.get(en.uid);
              const tp =
                entry?.tp ??
                evaluateShootingTarget(
                  selectedOp,
                  en,
                  wep,
                  kz,
                  state.operatives,
                  state.zoneTokens,
                  { ignoreHeavyMoveLimit }
                );
              const enVis = getOperativeVisualCenterPx(en, kz);
              const ex = enVis.x;
              const ey = enVis.y;
              const { rx: enRx, ry: enRy } = getBaseEllipsePx(en.template.baseSize);
              const er = enRy + 6;

              ctx.save();
              ctx.strokeStyle = tp.valid ? '#4ef59c' : 'rgba(255, 90, 90, 0.65)';
              ctx.lineWidth = tp.valid ? 2.5 : 1.5;
              ctx.beginPath();
              ctx.ellipse(ex, ey, enRx + 6, enRy + 6, 0, 0, Math.PI * 2);
              ctx.stroke();

              if (hoveredOpId === en.uid || tp.valid) {
                ctx.strokeStyle = tp.valid
                  ? hoveredOpId === en.uid
                    ? '#5ce1ff'
                    : 'rgba(92, 225, 255, 0.45)'
                  : 'rgba(255, 82, 82, 0.55)';
                ctx.lineWidth = hoveredOpId === en.uid ? 2.5 : 1.5;
                ctx.setLineDash(tp.valid ? [] : [4, 4]);
                ctx.beginPath();
                ctx.moveTo(shooterVis.x, shooterVis.y);
                ctx.lineTo(ex, ey);
                ctx.stroke();
              }
              ctx.restore();

              if (hoveredOpId === en.uid) {
                const msg = tp.valid
                  ? `射程 ${tp.distanceInches}" · ${tp.coachTip}`
                  : `受阻：${tp.blockedReason}`;
                deferredTopLabels.push(() =>
                  drawHdPill(ctx, ex, ey - er - 18, msg, {
                    bg: 'rgba(14, 19, 27, 0.96)',
                    border: tp.valid ? '#5ce1ff' : '#ff6b6b',
                    color: tp.valid ? '#e2f9ff' : '#ffc2c2',
                    dotColor: tp.valid ? '#5ce1ff' : '#ff6b6b',
                    fontSize: 11.5,
                  })
                );
              }
            }
          }
        }

        if (state.actionMode === 'fight') {
          const engaged = getEnemiesInControlRange(selectedOp, state.operatives);
          for (const en of engaged) {
            const enVis = getOperativeVisualCenterPx(en, kz);
            ctx.save();
            ctx.strokeStyle = '#ff5252';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(enVis.x, enVis.y, 24, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Cast-Range Ring & Live Rule Preview for Unique Actions OR Equipment (Smoke / Frag / Barricade / Traps)
        if (
          state.actionMode === 'unique_action' ||
          state.actionMode === 'throw_smoke' ||
          state.actionMode === 'throw_eq_frag' ||
          state.actionMode === 'place_eq_barricade'
        ) {
          const uaDef =
            state.actionMode === 'unique_action' && state.selectedUniqueActionId
              ? selectedOp.template.uniqueActions.find(
                  (u) => u.id === state.selectedUniqueActionId
                )
              : undefined;

          const castRangeInches =
            state.actionMode === 'place_eq_barricade'
              ? 2.0
              : state.actionMode === 'throw_smoke' ||
                state.actionMode === 'throw_eq_frag'
              ? 6.0
              : uaDef?.range;

          ctx.save();
          if (castRangeInches !== undefined) {
            ctx.strokeStyle = 'rgba(110, 225, 255, 0.8)';
            ctx.fillStyle = 'rgba(92, 225, 255, 0.06)';
            ctx.setLineDash([6, 4]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sx, sy, castRangeInches * PX_PER_INCH, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Highlight valid ally/enemy targets for targeted specialist skills
          if (
            uaDef?.effectType === 'heal_ally' ||
            uaDef?.effectType === 'buff_ally'
          ) {
            for (const al of state.operatives) {
              if (al.hp <= 0 || al.side !== selectedOp.side) continue;
              if (
                castRangeInches &&
                distPoints(selectedOp.x, selectedOp.y, al.x, al.y) >
                  castRangeInches + 0.6
              ) {
                continue;
              }
              ctx.strokeStyle = '#69f0ae';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(al.x * PX_PER_INCH, al.y * PX_PER_INCH, 22, 0, Math.PI * 2);
              ctx.stroke();
            }
          } else if (
            uaDef?.effectType === 'scan_enemy' ||
            uaDef?.effectType === 'markerlight'
          ) {
            for (const en of state.operatives) {
              if (en.hp <= 0 || en.side === selectedOp.side) continue;
              if (
                castRangeInches &&
                distPoints(selectedOp.x, selectedOp.y, en.x, en.y) >
                  castRangeInches + 0.6
              ) {
                continue;
              }
              ctx.strokeStyle = '#4be8ff';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(en.x * PX_PER_INCH, en.y * PX_PER_INCH, 22, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          if (hoverInches) {
            const clamped = clampCastTarget(
              selectedOp.x,
              selectedOp.y,
              hoverInches.x,
              hoverInches.y,
              castRangeInches
            );
            const hx = clamped.x * PX_PER_INCH;
            const hy = clamped.y * PX_PER_INCH;

            // Ruler line from caster to drop point
            ctx.strokeStyle = 'rgba(255, 224, 102, 0.78)';
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.setLineDash([]);

            let previewLabel = '';
            let badgeCol = '#ffd54f';
            if (state.actionMode === 'place_eq_barricade') {
              ctx.fillStyle = 'rgba(255, 224, 130, 0.45)';
              ctx.strokeStyle = '#ffd54f';
              ctx.lineWidth = 2;
              ctx.fillRect(hx - 21, hy - 8, 42, 16);
              ctx.strokeRect(hx - 21, hy - 8, 42, 16);
              badgeCol = '#ffd54f';
              previewLabel = `防弹路障盾 (永久轻掩体) · ${clamped.dist.toFixed(1)}"/2"`;
            } else {
              let previewR = 2.3 * PX_PER_INCH;
              let ringCol = '#7ce8ff';
              if (state.actionMode === 'throw_smoke') {
                previewR = 2.5 * PX_PER_INCH;
                ringCol = '#e2ecf5';
                previewLabel = `烟雾雷 R2.5" (穿过遮蔽防暴击) · ${clamped.dist.toFixed(1)}"/6"`;
              } else if (state.actionMode === 'throw_eq_frag') {
                previewR = 2.3 * PX_PER_INCH;
                ringCol = '#ff9800';
                previewLabel = `破片手雷 R2.3" (3~5范围伤) · ${clamped.dist.toFixed(1)}"/6"`;
              } else if (uaDef) {
                if (uaDef.effectType === 'place_mine') {
                  previewR = 1.8 * PX_PER_INCH;
                  ringCol = '#ffb74d';
                  previewLabel = `电磁诡雷 R1.8" (敌入4~6伤 & -1AP) · ${clamped.dist.toFixed(1)}"/${castRangeInches ?? 4}"`;
                } else if (uaDef.effectType === 'move_storm') {
                  previewR = 6 * PX_PER_INCH;
                  ringCol = '#7ce8ff';
                  previewLabel = `元素风暴 R6" (隐蔽冲锋+致命5+) · ${clamped.dist.toFixed(1)}"/${castRangeInches ?? 18}"`;
                } else if (uaDef.effectType === 'place_contagion') {
                  previewR = 3.5 * PX_PER_INCH;
                  ringCol = '#b2ff59';
                  previewLabel = `腐蝇毒云 R3.5" (+3HP & 毒雾遮蔽)`;
                } else if (uaDef.effectType === 'aoe_attack') {
                  previewR = 2.4 * PX_PER_INCH;
                  ringCol = '#ff9800';
                  previewLabel = `${uaDef.name} R2.4" (3~5爆破伤) · ${clamped.dist.toFixed(1)}"/${castRangeInches ?? 6}"`;
                } else {
                  previewR = 1.2 * PX_PER_INCH;
                  ringCol = '#69f0ae';
                  previewLabel = `${uaDef.name} · 点击目标释放`;
                }
              }
              badgeCol = ringCol;

              ctx.fillStyle = 'rgba(124, 232, 255, 0.1)';
              ctx.strokeStyle = ringCol;
              ctx.setLineDash([6, 4]);
              ctx.lineWidth = 2.2;
              ctx.beginPath();
              ctx.arc(hx, hy, previewR, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);
            }

            if (previewLabel) {
              const finalLabel = previewLabel;
              const finalBadgeCol = badgeCol;
              deferredTopLabels.push(() =>
                drawHdPill(ctx, hx, hy - 24, finalLabel, {
                  bg: 'rgba(14, 19, 27, 0.96)',
                  border: finalBadgeCol,
                  color: '#fff8de',
                  dotColor: finalBadgeCol,
                  fontSize: 11.5,
                })
              );
            }
          }
          ctx.restore();
        }
      }

      // 7.5 Chess/Go-style Last Move Trace (上一手起止脚印与箭头标记)
      if (state.lastMoveTrace && state.phase === 'firefight') {
        const tr = state.lastMoveTrace;
        const fx = tr.fromX * PX_PER_INCH;
        const fy = tr.fromY * PX_PER_INCH - (tr.fromFloor === 2 ? 6 : 0);
        const tx = tr.toX * PX_PER_INCH;
        const ty = tr.toY * PX_PER_INCH - (tr.toFloor === 2 ? 6 : 0);
        const traceCol = tr.side === 'enemy' ? '#ff9f43' : '#64d2ff';

        ctx.save();
        // Origin footprint dashed ring
        ctx.strokeStyle = traceCol;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(fx, fy + 4, 13, 0, Math.PI * 2);
        ctx.stroke();

        // Dashed path line + arrowhead
        ctx.beginPath();
        ctx.moveTo(fx, fy + 4);
        ctx.lineTo(tx, ty + 4);
        ctx.stroke();
        ctx.setLineDash([]);

        const ang = Math.atan2(ty - fy, tx - fx);
        ctx.fillStyle = traceCol;
        ctx.beginPath();
        ctx.moveTo(tx, ty + 4);
        ctx.lineTo(
          tx - Math.cos(ang - 0.45) * 10,
          ty + 4 - Math.sin(ang - 0.45) * 10
        );
        ctx.lineTo(
          tx - Math.cos(ang + 0.45) * 10,
          ty + 4 - Math.sin(ang + 0.45) * 10
        );
        ctx.closePath();
        ctx.fill();

        // Destination corner brackets (like Chinese Chess last-move corner ticks!)
        const bSize = 20;
        const tick = 6;
        ctx.lineWidth = 2.4;
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const cx = tx + sx * bSize;
          const cy = ty + 2 + sy * bSize;
          ctx.beginPath();
          ctx.moveTo(cx, cy - sy * tick);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx - sx * tick, cy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7.8 Camera2D Duel Spotlight Vignette & Live Clash Link (brightens Attacker & Defender during OnBoardDuelDock)
      if (cam.duelSpotlight.alpha > 0.02) {
        const sp = cam.duelSpotlight;
        const ax = sp.ax * PX_PER_INCH;
        const ay = sp.ay * PX_PER_INCH;
        const dx = sp.dx * PX_PER_INCH;
        const dy = sp.dy * PX_PER_INCH;
        ctx.save();
        ctx.fillStyle = `rgba(5, 9, 16, ${(0.4 * sp.alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.rect(-CANVAS_W, -CANVAS_H, CANVAS_W * 3, CANVAS_H * 3);
        ctx.arc(ax, ay, 48, 0, Math.PI * 2, true);
        ctx.arc(dx, dy, 48, 0, Math.PI * 2, true);
        ctx.fill('evenodd');

        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.75 * sp.alpha).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([7, 4]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(dx, dy);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = `rgba(92, 225, 255, ${(0.85 * sp.alpha).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(ax, ay, 30, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 107, 107, ${(0.85 * sp.alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(dx, dy, 30, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 8. Render All Alive Operatives (1:1 Top-Down Tactical Tokens OR 2.5D Translucent Pedestals + Chibi Standees)
      const wallNow = Date.now();
      const aliveOps = state.operatives
        .filter((o) => o.hp > 0 && !o.inReserve)
        .sort((a, b) => {
          const fa = getOperativeFloor(a, kz);
          const fb = getOperativeFloor(b, kz);
          if (fa !== fb) return fa - fb;
          return a.y - b.y;
        });

      const animFrame: 0 | 1 = Math.floor(now / 520) % 2 === 0 ? 0 : 1;
      const counteractEligibleIds =
        state.phase === 'firefight'
          ? new Set(
              getEligibleCounteractOperatives(state, state.activeTurnSide).map(
                (o) => o.uid
              )
            )
          : new Set<string>();
      const engagedFightIds =
        curPieceStyle === 'token' &&
        selectedOp &&
        selectedOp.hp > 0 &&
        state.phase === 'firefight' &&
        state.actionMode === 'fight'
          ? new Set(getEnemiesInControlRange(selectedOp, state.operatives).map((e) => e.uid))
          : null;

      for (const op of aliveOps) {
        const opFloor = getOperativeFloor(op, kz);
        const inTwoStory = Boolean(getVantageBuildingAt(op.x, op.y, kz));

        // 60fps Choreographed Locomotion + Walk-Hop + Knockback Recoil via BattleDirector
        const opPose = getInterpolatedOperativePose(director, op);
        const worldPosX = opPose.x + opPose.recoilX;
        const worldPosY = opPose.y + opPose.recoilY;
        const ox = Math.round(worldPosX * PX_PER_INCH);
        const trueGroundY = Math.round(worldPosY * PX_PER_INCH);
        // 2F operatives sit slightly elevated (-6px) on the 2.5D upper platform in chibi mode
        const oy = curPieceStyle === 'chibi' && opFloor === 2 ? trueGroundY - 6 : trueGroundY;
        const { rx, ry } = getBaseEllipsePx(op.template.baseSize);
        const isSelected = op.uid === state.selectedOperativeId;
        const isHovered = op.uid === hoveredOpId;
        const opSkinId =
          op.side === 'player'
            ? state.cosmetics?.playerSkinId
            : state.cosmetics?.enemySkinId;
        const canCounteract = counteractEligibleIds.has(op.uid);
        const isActiveTurnSide = op.side === state.activeTurnSide;

        // Layer View Mode Dimming (1F Cutaway ghosts 2F units; 2F View dims 1F units)
        const layerDimAlpha =
          viewMode === 'floor_1' && opFloor === 2
            ? 0.28
            : viewMode === 'floor_2' && opFloor === 1
            ? 0.42
            : 1.0;

        ctx.save();
        ctx.globalAlpha = layerDimAlpha;

        let tagY: number;

        if (curPieceStyle === 'token') {
          const isTargetableEnemy =
            curCanControl &&
            state.phase === 'firefight' &&
            selectedOp !== null &&
            selectedOp.hp > 0 &&
            selectedOp.side === state.activeTurnSide &&
            op.side !== selectedOp.side &&
            !state.shootingModal &&
            !state.meleeModal;

          const shootableReticle = Boolean(
            isTargetableEnemy &&
              ((state.actionMode === 'idle' && curAffordances.shootTargets.has(op.uid)) ||
                (state.actionMode === 'shoot' &&
                  precomputedShootTargetsRef.current.get(op.uid)?.tp.valid))
          );
          const chargeableReticle = Boolean(
            isTargetableEnemy &&
              state.actionMode === 'idle' &&
              curAffordances.chargeTargets.has(op.uid)
          );
          const fightableReticle = Boolean(
            isTargetableEnemy &&
              ((state.actionMode === 'idle' && curAffordances.fightTargetIds.has(op.uid)) ||
                (state.actionMode === 'fight' && engagedFightIds?.has(op.uid)))
          );

          drawTacticalTokenOperative(ctx, op, kz, PX_PER_INCH, {
            isSelected,
            isHovered,
            skinId: opSkinId,
            posOverride: { x: worldPosX, y: worldPosY },
            shootableReticle,
            chargeableReticle,
            fightableReticle,
            canCounteract,
            isActiveTurnSide,
          });

          const { ry: tokRy } = getTokenBaseRadiiPx(op.template.baseSize, PX_PER_INCH);
          tagY = Math.round(trueGroundY - tokRy - 14);
        } else {
          // 8A. True-Scale Non-Occluding Translucent Base Ring (see terrain & objectives right underneath!)
          const isSpent = op.activatedThisTurn && !op.isCounteracting;
          const isReactive = Boolean(op.isCounteracting || canCounteract || op.onGuard);

          // If on 2F, draw golden 2.5D pedestal rim shadow underneath
          if (opFloor === 2) {
            ctx.fillStyle = 'rgba(15, 18, 24, 0.55)';
            ctx.beginPath();
            ctx.ellipse(ox, oy + 4, rx + 2, Math.round(ry * 0.82), 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 213, 79, 0.88)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }

          // Whole-piece Activation Readiness Outer Halo (emerald green, matching token mode)
          if (!isSpent && !op.isCounteracting) {
            const activeBoost = isActiveTurnSide ? 1.0 : 0.72;
            ctx.save();
            ctx.strokeStyle = `rgba(34, 197, 94, ${(0.32 * activeBoost).toFixed(2)})`;
            ctx.lineWidth = 3.2;
            ctx.beginPath();
            ctx.ellipse(ox, oy, rx + 3.2, ry + 3.2, 0, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = isActiveTurnSide ? '#4ade80' : '#22c55e';
            ctx.globalAlpha *= 0.9 * activeBoost;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.ellipse(ox, oy, rx + 1.8, ry + 1.8, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Reactive Outer Ring (Active Counteract / Counteract Eligible / Guard Overwatch)
          if (isReactive) {
            ctx.save();
            ctx.globalAlpha = layerDimAlpha;
            if (op.isCounteracting) {
              ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
              ctx.lineWidth = 3.6;
              ctx.beginPath();
              ctx.ellipse(ox, oy, rx + 3.4, ry + 3.4, 0, 0, Math.PI * 2);
              ctx.stroke();

              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 2.0;
              ctx.setLineDash([6, 3]);
              ctx.beginPath();
              ctx.ellipse(ox, oy, rx + 2.1, ry + 2.1, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
            } else if (canCounteract) {
              ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
              ctx.lineWidth = 3.0;
              ctx.beginPath();
              ctx.ellipse(ox, oy, rx + 3.1, ry + 3.1, 0, 0, Math.PI * 2);
              ctx.stroke();

              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 1.9;
              ctx.setLineDash([5, 3]);
              ctx.beginPath();
              ctx.ellipse(ox, oy, rx + 2.6, ry + 2.6, 0, 0, Math.PI * 2);
              ctx.stroke();

              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 1.2;
              ctx.setLineDash([3, 5]);
              ctx.lineDashOffset = 4;
              ctx.beginPath();
              ctx.ellipse(ox, oy, rx + 1.5, ry + 1.5, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
            } else if (op.onGuard) {
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 1.8;
              ctx.setLineDash([4.5, 3]);
              ctx.beginPath();
              ctx.ellipse(ox, oy, rx + 2.4, ry + 2.4, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
            }
            ctx.restore();
          }

          // Translucent Glass Base & Stylized Pedestal Rim (INV-11: exact getBaseEllipsePx & centerAlpha <= 0.22)
          const pedestalId =
            op.side === 'player'
              ? state.cosmetics?.playerPedestalId
              : state.cosmetics?.enemyPedestalId;
          const basePrimaryColor = isSelected
            ? op.isCounteracting
              ? '#7ce8ff'
              : '#ffe066'
            : isSpent
            ? '#64748b'
            : op.side === 'player'
            ? '#4fc3f7'
            : '#ff6b63';
          drawStylizedPedestalRim(
            ctx,
            ox,
            oy,
            rx,
            ry,
            pedestalId,
            basePrimaryColor,
            isSelected
          );

          if (isHovered && !isSelected) {
            ctx.strokeStyle = op.side === 'player' ? '#7ce8ff' : '#ff9e96';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          // 8B. Stature-Matched Tight-Cropped Chibi Standee anchored cleanly on upper base rim (with walk-hop bounce)
          const spriteInfo = getOperativeBoardSprite(
            op.template,
            isSpent ? 0 : animFrame,
            RENDER_SCALE,
            opSkinId
          );
          const drawW = spriteInfo.drawWidth;
          const drawH = spriteInfo.drawHeight;
          const footY = oy + Math.round(ry * 0.22) - Math.round(opPose.hopOffsetPx);
          const isHitFlashing = Boolean(op.hitFlashUntil && op.hitFlashUntil > wallNow);

          if (isSpent && !isSelected) {
            ctx.globalAlpha = layerDimAlpha * 0.74;
          }

          const canUseFilter = 'filter' in ctx;
          if (isSpent && canUseFilter) {
            ctx.filter = 'grayscale(100%) brightness(0.7)';
          }
          ctx.imageSmoothingEnabled = false;
          try {
            if (op.facing === 'left') {
              ctx.save();
              ctx.translate(ox, footY);
              ctx.scale(-1, 1);
              ctx.drawImage(spriteInfo.canvas, -drawW / 2, -drawH, drawW, drawH);
              ctx.restore();
            } else {
              ctx.drawImage(
                spriteInfo.canvas,
                ox - drawW / 2,
                footY - drawH,
                drawW,
                drawH
              );
            }
          } finally {
            if (isSpent && canUseFilter) {
              ctx.filter = 'none';
            }
          }

          if (isHitFlashing) {
            ctx.save();
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = '#fff6b0';
            ctx.beginPath();
            ctx.ellipse(
              ox,
              footY - drawH * 0.48,
              Math.max(8, drawW * 0.36),
              Math.max(8, drawH * 0.38),
              0,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.restore();
          }
          ctx.imageSmoothingEnabled = false;
          ctx.globalAlpha = layerDimAlpha;

          // 8C. Compact Base-Proportional HP Bar tucked cleanly BELOW the base ring
          const barW = Math.max(24, Math.min(44, rx * 2));
          const barH = 4.5;
          const barX = ox - barW / 2;
          const barY = oy + ry + 3;
          ctx.fillStyle = '#12161d';
          ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
          const hpRatio = Math.max(0, op.hp / op.maxHp);
          ctx.fillStyle =
            op.side === 'player'
              ? hpRatio > 0.45
                ? '#43d97b'
                : '#ffb74d'
              : '#ef5350';
          ctx.fillRect(barX, barY, Math.round(barW * hpRatio), barH);

          // 8D. Explicit Floor Badge (`▲2F` or `🏠1F` when inside/near two-story building or debug mode)
          if (opFloor === 2 || inTwoStory || viewMode !== 'all_25d') {
            const flTag = opFloor === 2 ? '▲2F' : '1F';
            const flX = ox - rx - 4;
            const flY = oy - 2;
            ctx.fillStyle =
              opFloor === 2 ? 'rgba(34, 26, 10, 0.94)' : 'rgba(13, 25, 36, 0.94)';
            ctx.strokeStyle = opFloor === 2 ? '#ffd54f' : '#64d2ff';
            ctx.lineWidth = 1.3;
            ctx.fillRect(flX - 12, flY - 6, 24, 12);
            ctx.strokeRect(flX - 12, flY - 6, 24, 12);
            ctx.font = `800 8.5px ${HD_UI_FONT}`;
            ctx.fillStyle = opFloor === 2 ? '#ffe899' : '#d6f5ff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(flTag, flX, flY + 0.5);
          }

          // Upper-left Reaction / Counteract / Guard corner badge (Chibi parity with Token mode)
          if (isReactive) {
            const rxBadgeText = op.isCounteracting
              ? '反制'
              : canCounteract
              ? '⚡反制'
              : op.onGuard
              ? '戒备'
              : '';
            if (rxBadgeText) {
              const rxBorder = op.isCounteracting ? '#38bdf8' : '#fbbf24';
              const rxBg = op.isCounteracting ? '#0b1726' : '#1c1406';
              const rxInk = op.isCounteracting ? '#7dd3fc' : '#fde68a';
              ctx.save();
              ctx.globalAlpha = layerDimAlpha;
              ctx.font = `800 7.4px ${HD_UI_FONT}`;
              const tw = ctx.measureText(rxBadgeText).width;
              const badgeW = Math.ceil(tw + 6);
              const badgeH = 11;
              const bx = ox - rx * 0.85 - badgeW * 0.5;
              const by = oy - ry * 0.85 - badgeH / 2 - 4;
              ctx.fillStyle = rxBg;
              ctx.fillRect(bx, by, badgeW, badgeH);
              ctx.strokeStyle = rxBorder;
              ctx.lineWidth = 1.2;
              ctx.strokeRect(bx, by, badgeW, badgeH);
              ctx.fillStyle = rxInk;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(rxBadgeText, bx + badgeW / 2, by + badgeH / 2 + 0.4);
              ctx.restore();
            }
          }

          // KT Order Token Badge on right rim
          const tokX = ox + rx + 4;
          const tokY = oy - 2;
          if (op.order === 'engage') {
            ctx.fillStyle = isSpent ? '#64748b' : '#ff7b29';
            ctx.beginPath();
            ctx.moveTo(tokX, tokY - 6);
            ctx.lineTo(tokX + 6, tokY + 5);
            ctx.lineTo(tokX - 6, tokY + 5);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#14161c';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          } else {
            ctx.fillStyle = '#232832';
            ctx.fillRect(tokX - 6, tokY - 5, 12, 10);
            ctx.strokeStyle = isSpent ? '#64748b' : '#9be0ff';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(tokX - 6, tokY - 5, 12, 10);
            ctx.fillStyle = isSpent ? '#94a3b8' : '#9be0ff';
            ctx.fillRect(tokX - 2, tokY - 2, 4, 4);
          }

          // AP Pips cleanly centered above scaled standee head
          if ((!op.activatedThisTurn || op.isCounteracting) && op.ap > 0) {
            const apTopY = Math.round(footY - drawH - 8);
            const apStartX = ox - (op.ap * 6 - 1.5) / 2;
            for (let p = 0; p < op.ap; p++) {
              ctx.fillStyle = op.isCounteracting
                ? '#7ce8ff'
                : op.side === 'player'
                ? '#5ce1ff'
                : '#ffd54f';
              ctx.fillRect(apStartX + p * 6, apTopY, 4.5, 4.5);
              ctx.strokeStyle = '#12151a';
              ctx.lineWidth = 1;
              ctx.strokeRect(apStartX + p * 6, apTopY, 4.5, 4.5);
            }
          }

          tagY = Math.round(footY - drawH - 18);
        }

        // Overhead Status Tags (Deferred HD Vector Pills - Stacked so Riled is never hidden!)
        const pills: Array<{
          text: string;
          bg: string;
          border: string;
          color: string;
          dotColor: string;
        }> = [];
        if (op.onGuard) {
          pills.push({
            text: '警戒待命',
            bg: 'rgba(20, 18, 14, 0.94)',
            border: '#ffb74d',
            color: '#ffe4ad',
            dotColor: '#ffb74d',
          });
        }
        if (op.markerlights > 0) {
          pills.push({
            text: `标记×${op.markerlights}`,
            bg: 'rgba(24, 22, 12, 0.94)',
            border: '#ffeb3b',
            color: '#fff9b0',
            dotColor: '#ffeb3b',
          });
        }
        if (op.omnispexScanned) {
          pills.push({
            text: '破隐锁定',
            bg: 'rgba(13, 24, 18, 0.94)',
            border: '#69f0ae',
            color: '#d0ffe5',
            dotColor: '#69f0ae',
          });
        }
        if (op.obscuredBuff) {
          pills.push({
            text: '冰霜帷幕',
            bg: 'rgba(13, 22, 32, 0.94)',
            border: '#80d8ff',
            color: '#dff6ff',
            dotColor: '#80d8ff',
          });
        }
        if ((op.riledTokens ?? 0) > 0) {
          pills.push({
            text: op.order === 'engage' ? '激怒1D6' : '激怒',
            bg: 'rgba(54, 14, 10, 0.96)',
            border: '#f59e0b',
            color: '#fde68a',
            dotColor: '#ff5252',
          });
        }
        if (op.template.sprite.startsWith('lotd_') && (op.pyromortisBoost ?? 1) >= 2) {
          pills.push({
            text: `亡火Lv${op.pyromortisBoost ?? 2}`,
            bg: 'rgba(30, 14, 6, 0.94)',
            border: '#ffa726',
            color: '#ffe8b5',
            dotColor: '#ff7043',
          });
        }
        pills.forEach((pill, idx) => {
          const py = tagY - idx * 16;
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, py, pill.text, {
              bg: pill.bg,
              border: pill.border,
              color: pill.color,
              dotColor: pill.dotColor,
              fontSize: 10,
            })
          );
        });

        ctx.restore();
      }

      // 8.5 Multi-Layer Debug Cursor Telemetry Probe
      if (viewMode === 'layer_debug' && hoverInches) {
        const hx = hoverInches.x * PX_PER_INCH;
        const hy = hoverInches.y * PX_PER_INCH;
        const bldg = getVantageBuildingAt(hoverInches.x, hoverInches.y, kz);
        const spot1F = selectedOp
          ? isValidStandingSpot(hoverInches.x, hoverInches.y, selectedOp, kz, state.operatives, false, 1)
          : { ok: true };
        const spot2F =
          bldg && selectedOp
            ? isValidStandingSpot(hoverInches.x, hoverInches.y, selectedOp, kz, state.operatives, false, 2)
            : null;
        const debugMsg = bldg
          ? `🔧 (${hoverInches.x.toFixed(1)}",${hoverInches.y.toFixed(1)}") 双层楼 | 1F:${
              spot1F.ok ? '可进室内' : spot1F.reason
            } | 2F:${spot2F?.ok ? '可登高台' : spot2F?.reason}`
          : `🔧 (${hoverInches.x.toFixed(1)}",${hoverInches.y.toFixed(1)}") 单层地面 | ${
              spot1F.ok ? '✓可通行落脚' : `✗受阻:${spot1F.reason}`
            }`;
        deferredTopLabels.push(() =>
          drawHdPill(ctx, hx, hy + 22, debugMsg, {
            bg: 'rgba(10, 18, 28, 0.96)',
            border: '#64d2ff',
            color: '#e0f7ff',
            fontSize: 10.5,
          })
        );
      }

      // 8.8 Click-on-Blocked Target / Invalid Move Diagnostic Pill
      if (blockedNotice && blockedNotice.expiresAt > wallNow) {
        const bx = blockedNotice.x * PX_PER_INCH;
        const by = blockedNotice.y * PX_PER_INCH - 26;
        const msg = blockedNotice.text;
        deferredTopLabels.push(() =>
          drawHdPill(ctx, bx, by, msg, {
            bg: 'rgba(38, 12, 14, 0.96)',
            border: '#ff5252',
            color: '#ffd6d6',
            dotColor: '#ff5252',
            fontSize: 11.5,
          })
        );
      }

      // 9. Transient Combat Effects (using wallNow so Date.now() timestamps animate reliably!)
      for (const fx of state.effects) {
        const age = wallNow - fx.createdAt;
        if (age < 0 || age > 1150) continue;
        const t = age / 1150;

        ctx.save();
        if (
          fx.type === 'beam' &&
          fx.targetX !== undefined &&
          fx.targetY !== undefined &&
          age < 450
        ) {
          ctx.globalAlpha = 1 - age / 450;
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(fx.x * PX_PER_INCH, fx.y * PX_PER_INCH - 14);
          ctx.lineTo(fx.targetX * PX_PER_INCH, fx.targetY * PX_PER_INCH - 14);
          ctx.stroke();
        } else if (fx.type === 'explosion' && age < 650) {
          ctx.globalAlpha = 1 - age / 650;
          ctx.fillStyle = fx.color;
          ctx.beginPath();
          ctx.arc(fx.x * PX_PER_INCH, fx.y * PX_PER_INCH, 14 + t * 38, 0, Math.PI * 2);
          ctx.fill();
        } else if (fx.type === 'slash' && age < 450) {
          ctx.globalAlpha = 1 - age / 450;
          ctx.strokeStyle = '#fff59d';
          ctx.lineWidth = 4;
          const cx = fx.x * PX_PER_INCH;
          const cy = fx.y * PX_PER_INCH - 14;
          ctx.beginPath();
          ctx.moveTo(cx - 16, cy - 16);
          ctx.lineTo(cx + 16, cy + 16);
          ctx.moveTo(cx + 16, cy - 16);
          ctx.lineTo(cx - 16, cy + 16);
          ctx.stroke();
        }
        ctx.restore();

        if (fx.text) {
          const fxAlpha = Math.max(0, 1 - t * 0.9);
          const fxText = fx.text;
          const fxCol = fx.color;
          const fxX = fx.x * PX_PER_INCH;
          const fxY = fx.y * PX_PER_INCH - 28 - t * 26;
          deferredTopLabels.push(() => {
            ctx.save();
            ctx.globalAlpha = fxAlpha;
            ctx.font = `800 13.5px ${HD_UI_FONT}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#0d1117';
            ctx.lineWidth = 3.4;
            ctx.strokeText(fxText, fxX, fxY);
            ctx.fillStyle = fxCol;
            ctx.fillText(fxText, fxX, fxY);
            ctx.restore();
          });
        }
      }

      // 9B. Zero-GC Combat Burst & Map-Theme Ambient Particle Pool (<= 160 total, <= 24 ambient)
      let particlePool = particlePoolRef.current;
      if (!particlePool) {
        particlePool = new BattleParticlePool();
        particlePoolRef.current = particlePool;
      }
      const activeVfxId =
        state.activeTurnSide === 'enemy'
          ? state.cosmetics?.enemyVfxId
          : state.cosmetics?.playerVfxId;
      particlePool.ingestFloatingEffects(
        state.effects,
        PX_PER_INCH,
        wallNow,
        activeVfxId
      );
      particlePool.updateAmbientTheme(
        state.cosmetics?.mapThemeId,
        CANVAS_W,
        CANVAS_H,
        dtSec
      );
      particlePool.update(dtSec);
      particlePool.render(ctx);

      // 9C. BattleDirector Choreographed Weapon Tracers, Plasma Beams, Flame Streams & Melee Crescent Slashes
      for (const clip of director.projectileClips) {
        const t = Math.max(0, Math.min(1, clip.elapsedSec / Math.max(0.01, clip.durationSec)));
        const fx = clip.fromX * PX_PER_INCH;
        const fy = clip.fromY * PX_PER_INCH - 12;
        const tx = clip.toX * PX_PER_INCH;
        const ty = clip.toY * PX_PER_INCH - 12;
        const dx = tx - fx;
        const dy = ty - fy;
        const ang = Math.atan2(dy, dx);

        ctx.save();
        if (clip.style === 'slash') {
          const arcR = clip.isCrit ? 26 : 21;
          const sweepStart = ang - 1.25 + t * 0.45;
          const sweepEnd = sweepStart + 1.85;
          ctx.globalAlpha = Math.max(0, 1 - t * 0.85);
          ctx.strokeStyle = clip.isCrit ? '#fde047' : '#f8fafc';
          ctx.lineWidth = clip.isCrit ? 5.5 : 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(tx, ty, arcR, sweepStart, sweepEnd);
          ctx.stroke();

          ctx.strokeStyle = clip.isCrit ? '#fb923c' : '#93c5fd';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(tx, ty, arcR - 5, sweepStart + 0.15, sweepEnd - 0.15);
          ctx.stroke();
        } else if (clip.style === 'plasma' || clip.style === 'melta') {
          const headT = Math.min(1, t * 1.45);
          const tailT = Math.max(0, t * 1.15 - 0.45);
          const hx = fx + dx * headT;
          const hy = fy + dy * headT;
          const lx = fx + dx * tailT;
          const ly = fy + dy * tailT;
          ctx.globalAlpha = Math.max(0, 1 - t * 0.72);
          ctx.lineCap = 'round';
          ctx.strokeStyle = clip.style === 'melta' ? '#fb923c' : '#38bdf8';
          ctx.lineWidth = clip.isCrit ? 7.5 : 5.5;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(hx, hy);
          ctx.stroke();
          ctx.strokeStyle = clip.style === 'melta' ? '#fef08a' : '#e0faff';
          ctx.lineWidth = clip.isCrit ? 3.2 : 2.2;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(hx, hy);
          ctx.stroke();
          if (headT > 0.85) {
            ctx.fillStyle = clip.style === 'melta' ? '#fde047' : '#7dd3fc';
            ctx.beginPath();
            ctx.arc(tx, ty, 6 + (1 - t) * 10, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (clip.style === 'flame') {
          for (let puff = 0; puff < 6; puff++) {
            const pt = Math.max(0, Math.min(1, t * 1.3 - puff * 0.08));
            const px = fx + dx * pt + Math.sin(ang + Math.PI / 2) * ((puff - 2.5) * 3.5 * pt);
            const py = fy + dy * pt + Math.cos(ang + Math.PI / 2) * ((puff - 2.5) * 3.5 * pt);
            ctx.globalAlpha = Math.max(0, (1 - pt * 0.75) * 0.85);
            ctx.fillStyle = puff % 2 === 0 ? '#f97316' : '#fde047';
            ctx.beginPath();
            ctx.arc(px, py, 4 + pt * 7, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Bolter: staggered high-speed 3-round burst tracers + muzzle flash
          for (let r = 0; r < 3; r++) {
            const rt = Math.max(0, Math.min(1, t * 1.35 - r * 0.14));
            const rTail = Math.max(0, rt - 0.24);
            if (rt <= 0 || rTail >= 1) continue;
            const perpX = -Math.sin(ang) * (r - 1) * 2.2;
            const perpY = Math.cos(ang) * (r - 1) * 2.2;
            ctx.globalAlpha = Math.max(0, 1 - rt * 0.55);
            ctx.strokeStyle = clip.isCrit ? '#fde047' : '#f59e0b';
            ctx.lineWidth = clip.isCrit ? 3.2 : 2.3;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(fx + dx * rTail + perpX, fy + dy * rTail + perpY);
            ctx.lineTo(fx + dx * rt + perpX, fy + dy * rt + perpY);
            ctx.stroke();
          }
          if (t < 0.28) {
            ctx.globalAlpha = 1 - t / 0.28;
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.arc(fx, fy, 6.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 9D. BattleDirector Floating Damage / Kill / Parry Popups
      for (const pop of director.popups) {
        const t = Math.max(0, Math.min(1, pop.elapsedSec / Math.max(0.01, pop.durationSec)));
        const px = pop.x * PX_PER_INCH;
        const py = pop.y * PX_PER_INCH - 24 - t * 30;
        const alpha = t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1;
        const fontPx = pop.isCrit ? 15.5 : 13;
        const popText = pop.text;
        const popCol = pop.color;
        deferredTopLabels.push(() => {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = `900 ${fontPx}px ${HD_UI_FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#090d14';
          ctx.lineWidth = 3.8;
          ctx.strokeText(popText, px, py);
          ctx.fillStyle = popCol;
          ctx.fillText(popText, px, py);
          ctx.restore();
        });
      }

      // 10. Top-Most HD Vector UI Pass (World-space pills & popups, never occluded by miniatures!)
      for (const drawFn of deferredTopLabels) {
        drawFn();
      }

      // Close world-space Camera2D transform so screen-space banners & magnifier loupe stay crisp
      ctx.restore();

      // 10.8 Above-Thumb 2.4x Tactical Magnifier Loupe during 1-Thumb Precision Move / Deployment Drag
      const loupeOp = curDragMove?.isDeploymentDrag && curDragMove.dragOpUid
        ? state.operatives.find(
            (o) => o.uid === curDragMove.dragOpUid && o.hp > 0 && !o.inReserve
          ) ?? null
        : selectedOp;
      if (
        curDragMove &&
        curDragMove.active &&
        curDragMove.moved &&
        loupeOp &&
        staticTerrainCacheRef.current &&
        (!curDragMove.isDeploymentDrag || lastPointerTypeRef.current === 'touch' || curDragMove.moved)
      ) {
        const isDeployLoupe = Boolean(curDragMove.isDeploymentDrag);
        const deployPrev = curDragMove.deployPreview ?? null;
        const loupeRadius = 52;
        const LOUPE_ZOOM = 2.4;
        const fingerCanvasX =
          ((curDragMove.worldX - camPose.x) * camPose.zoom + kz.boardWidth * 0.5) *
          PX_PER_INCH;
        const fingerCanvasY =
          ((curDragMove.worldY - camPose.y) * camPose.zoom + kz.boardHeight * 0.5) *
          PX_PER_INCH;
        const placeBelow = fingerCanvasY < 95;
        const rawLoupeY = placeBelow ? fingerCanvasY + 76 : fingerCanvasY - 76;
        const loupeCx = Math.max(
          loupeRadius + 8,
          Math.min(CANVAS_W - loupeRadius - 8, fingerCanvasX)
        );
        const loupeCy = Math.max(
          loupeRadius + 24,
          Math.min(CANVAS_H - loupeRadius - 10, rawLoupeY)
        );

        const loupePrev = isDeployLoupe ? null : curDragMove.preview;
        const focusInchX = isDeployLoupe
          ? deployPrev
            ? deployPrev.x
            : curDragMove.worldX
          : loupePrev
          ? loupePrev.destX
          : curDragMove.worldX;
        const focusInchY = isDeployLoupe
          ? deployPrev
            ? deployPrev.y
            : curDragMove.worldY
          : loupePrev
          ? loupePrev.destY
          : curDragMove.worldY;
        const focusElev: FloorLevel = isDeployLoupe ? 1 : loupePrev?.destElevation ?? 1;
        const focusPxX = focusInchX * PX_PER_INCH;
        const focusPxY =
          focusInchY * PX_PER_INCH -
          (curPieceStyle === 'chibi' && focusElev === 2 ? 6 : 0);

        const isValid = isDeployLoupe ? Boolean(deployPrev?.ok) : Boolean(loupePrev?.valid);
        const isSnapped = !isDeployLoupe && Boolean(curDragMove.snappedAnchor);
        const loupeTelemetry =
          !isDeployLoupe && isValid && loupePrev
            ? (() => {
                const cachedTel = movePreviewCacheRef.current?.telemetry;
                if (
                  cachedTel &&
                  cachedTel.destX === loupePrev.destX &&
                  cachedTel.destY === loupePrev.destY &&
                  cachedTel.destFloor === focusElev
                ) {
                  return cachedTel;
                }
                return computeSpotThreatTelemetry(
                  loupeOp,
                  loupePrev.destX,
                  loupePrev.destY,
                  focusElev,
                  state
                );
              })()
            : null;
        const hasLoupeThreat = (loupeTelemetry?.incomingThreats.length ?? 0) > 0;
        const ringColor = !isValid
          ? '#ef4444'
          : isDeployLoupe
          ? '#34d399'
          : isSnapped
          ? '#fbbf24'
          : hasLoupeThreat
          ? '#f43f5e'
          : '#38bdf8';

        // Subtle pointer connector stem from loupe rim toward finger contact point
        ctx.save();
        ctx.strokeStyle = ringColor;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(loupeCx, loupeCy + (placeBelow ? -loupeRadius : loupeRadius));
        ctx.lineTo(fingerCanvasX, fingerCanvasY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Circular clipped 2.4x zoomed world render
        ctx.save();
        ctx.beginPath();
        ctx.arc(loupeCx, loupeCy, loupeRadius, 0, Math.PI * 2);
        ctx.clip();

        ctx.fillStyle = '#0c1118';
        ctx.fillRect(
          loupeCx - loupeRadius,
          loupeCy - loupeRadius,
          loupeRadius * 2,
          loupeRadius * 2
        );

        ctx.translate(loupeCx, loupeCy);
        ctx.scale(LOUPE_ZOOM, LOUPE_ZOOM);
        ctx.translate(-focusPxX, -focusPxY);

        ctx.imageSmoothingEnabled = curPieceStyle === 'token';
        const offCanvas = staticTerrainCacheRef.current.canvas;
        const halfLogical = loupeRadius / LOUPE_ZOOM + 2;
        const cropX0 = Math.max(0, Math.floor(focusPxX - halfLogical));
        const cropY0 = Math.max(0, Math.floor(focusPxY - halfLogical));
        const cropX1 = Math.min(CANVAS_W, Math.ceil(focusPxX + halfLogical));
        const cropY1 = Math.min(CANVAS_H, Math.ceil(focusPxY + halfLogical));
        const cropW = cropX1 - cropX0;
        const cropH = cropY1 - cropY0;
        if (cropW > 0 && cropH > 0) {
          const sx = Math.max(0, Math.min(offCanvas.width, cropX0 * RENDER_SCALE));
          const sy = Math.max(0, Math.min(offCanvas.height, cropY0 * RENDER_SCALE));
          const sw = Math.max(
            0,
            Math.min(offCanvas.width - sx, cropW * RENDER_SCALE)
          );
          const sh = Math.max(
            0,
            Math.min(offCanvas.height - sy, cropH * RENDER_SCALE)
          );
          if (sw > 0 && sh > 0) {
            ctx.drawImage(
              offCanvas,
              sx,
              sy,
              sw,
              sh,
              cropX0,
              cropY0,
              sw / RENDER_SCALE,
              sh / RENDER_SCALE
            );
          }
        }

        // Nearby objectives inside loupe
        for (const obj of kz.objectives) {
          const ox = obj.x * PX_PER_INCH;
          const oy = obj.y * PX_PER_INCH;
          if (Math.abs(ox - focusPxX) > 68 || Math.abs(oy - focusPxY) > 68) continue;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#e6c15c';
          ctx.fillRect(-8, -8, 16, 16);
          ctx.strokeStyle = '#181b20';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(-8, -8, 16, 16);
          ctx.restore();
        }

        // Nearby other operatives' true-scale bases inside loupe
        for (const other of aliveOps) {
          if (other.uid === loupeOp.uid) continue;
          const ov = getOperativeVisualCenterPx(other, kz, curPieceStyle);
          if (Math.abs(ov.x - focusPxX) > 68 || Math.abs(ov.y - focusPxY) > 68) continue;
          const { rx: orx, ry: ory } =
            curPieceStyle === 'token'
              ? getTokenBaseRadiiPx(other.template.baseSize, PX_PER_INCH)
              : getBaseEllipsePx(other.template.baseSize);
          ctx.fillStyle =
            other.side === 'player'
              ? 'rgba(56, 189, 248, 0.32)'
              : 'rgba(244, 63, 94, 0.36)';
          ctx.strokeStyle = other.side === 'player' ? '#38bdf8' : '#f43f5e';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(ov.x, ov.y, orx, ory, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Destination real-scale base ellipse
        const { rx: lrx, ry: lry } =
          curPieceStyle === 'token'
            ? getTokenBaseRadiiPx(loupeOp.template.baseSize, PX_PER_INCH)
            : getBaseEllipsePx(loupeOp.template.baseSize);
        ctx.fillStyle = !isValid
          ? 'rgba(239, 68, 68, 0.32)'
          : isDeployLoupe
          ? 'rgba(52, 211, 153, 0.30)'
          : isSnapped
          ? 'rgba(251, 191, 36, 0.30)'
          : 'rgba(56, 189, 248, 0.28)';
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(focusPxX, focusPxY, lrx, lry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Cover halo & real-time outgoing/incoming threat sightlines inside loupe
        if (!isDeployLoupe && isValid && loupePrev) {
          if (loupePrev.inCoverFromEnemies > 0 || curDragMove.dockedToCover) {
            ctx.strokeStyle = '#34d399';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            ctx.beginPath();
            ctx.ellipse(focusPxX, focusPxY, lrx + 3.5, lry + 3.5, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          if (loupeTelemetry) {
            drawSpotThreatTelemetryLines(
              ctx,
              loupeTelemetry,
              kz,
              state.operatives,
              curPieceStyle,
              { x: focusPxX, y: focusPxY }
            );
          }
        }
        ctx.restore();

        // Unscaled crosshair reticle + outer bezel ring
        ctx.save();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.78)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(loupeCx - 16, loupeCy);
        ctx.lineTo(loupeCx - 5, loupeCy);
        ctx.moveTo(loupeCx + 5, loupeCy);
        ctx.lineTo(loupeCx + 16, loupeCy);
        ctx.moveTo(loupeCx, loupeCy - 16);
        ctx.lineTo(loupeCx, loupeCy - 5);
        ctx.moveTo(loupeCx, loupeCy + 5);
        ctx.lineTo(loupeCx, loupeCy + 16);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(loupeCx, loupeCy, loupeRadius + 1, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(loupeCx, loupeCy, loupeRadius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(loupeCx, loupeCy, loupeRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        const loupeHeaderText = isDeployLoupe
          ? isValid
            ? `${loupeOp.template.shortName} (${focusInchX.toFixed(2)}", ${focusInchY.toFixed(2)}")`
            : deployPrev?.reason || '超出 4" 部署区'
          : !isValid
          ? '不可落脚'
          : loupeTelemetry
          ? formatTelemetryReadout(loupePrev!.totalInches, loupeTelemetry)
          : `${loupePrev!.totalInches}" · 可落位`;

        drawHdPill(ctx, loupeCx, loupeCy - loupeRadius - 12, loupeHeaderText, {
          bg: !isValid
            ? 'rgba(42, 12, 16, 0.96)'
            : isDeployLoupe
            ? 'rgba(6, 46, 34, 0.96)'
            : isSnapped
            ? 'rgba(34, 24, 8, 0.96)'
            : 'rgba(11, 17, 29, 0.96)',
          border: ringColor,
          color: !isValid
            ? '#fecaca'
            : isDeployLoupe
            ? '#d1fae5'
            : isSnapped
            ? '#fef3c7'
            : '#e0f2fe',
          dotColor: ringColor,
          fontSize: 10.6,
        });
      }

      // 11. Screen-Space BattleDirector Phase Sweep Banner (tap canvas to skip)
      if (director.phaseBanner) {
        const pb = director.phaseBanner;
        const t = Math.max(0, Math.min(1, pb.elapsedSec / Math.max(0.01, pb.durationSec)));
        const alpha =
          t < 0.14 ? t / 0.14 : t > 0.8 ? Math.max(0, (1 - t) / 0.2) : 1;
        const slideY = t < 0.14 ? (1 - t / 0.14) * -14 : 0;
        const accent =
          pb.tone === 'blue' ? '#38bdf8' : pb.tone === 'red' ? '#f87171' : '#fbbf24';
        const bannerW = Math.min(CANVAS_W - 28, 360);
        const bannerH = 54;
        const bx = (CANVAS_W - bannerW) / 2;
        const by = CANVAS_H * 0.22 + slideY;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(10, 15, 24, 0.92)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(bx, by, bannerW, bannerH, 10);
        } else {
          ctx.rect(bx, by, bannerW, bannerH);
        }
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = `900 15px ${HD_UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pb.title, CANVAS_W / 2, by + 20, bannerW - 20);

        ctx.fillStyle = accent;
        ctx.font = `700 11.5px ${HD_UI_FONT}`;
        ctx.fillText(pb.subtitle, CANVAS_W / 2, by + 39, bannerW - 20);
        ctx.restore();
      }

      // Smart Frame Pacing: 60fps during live camera/director/particles/flashes; ~10fps idle ambient/breath
      const hasLiveEffects = state.effects.some((fx) => {
        const age = wallNow - fx.createdAt;
        return age >= 0 && age <= 1150;
      });
      const hasActiveCombatParticles = particlePool.hasActiveCombatParticles();
      const hasMoveSlide = Boolean(
        state.lastMoveTrace?.movedAt && wallNow - state.lastMoveTrace.movedAt < 250
      );
      const hasHitFlash = state.operatives.some(
        (o) => o.hp > 0 && o.hitFlashUntil && o.hitFlashUntil > wallNow
      );
      const hasBlockedNotice = Boolean(blockedNotice && blockedNotice.expiresAt > wallNow);
      const hasCameraMotion =
        Math.abs(cam.x - cam.targetX) > 0.015 ||
        Math.abs(cam.y - cam.targetY) > 0.015 ||
        Math.abs(cam.zoom - cam.targetZoom) > 0.004 ||
        cam.trauma > 0.004 ||
        cam.hitStopRemainingSec > 0 ||
        Math.abs(cam.duelSpotlight.alpha - (cam.duelSpotlight.active ? 1 : 0)) > 0.01;
      const hasDirectorActivity =
        hasBlockingDirectorAnimation(director) ||
        director.popups.length > 0 ||
        director.phaseBanner !== null ||
        Object.keys(director.recoilsByOp).length > 0;
      const needsFastRaf =
        state.phase === 'deployment' ||
        hasLiveEffects ||
        hasActiveCombatParticles ||
        hasMoveSlide ||
        hasHitFlash ||
        hasBlockedNotice ||
        hasCameraMotion ||
        hasDirectorActivity ||
        Boolean(curPendingTouch) ||
        Boolean(curDragMove?.moved);

      if (needsFastRaf) {
        animId = requestAnimationFrame(render);
      } else {
        idleTimerId = globalThis.setTimeout(() => {
          idleTimerId = undefined;
          if (!destroyed && animId === 0) {
            animId = requestAnimationFrame(render);
          }
        }, 100);
      }
    };

    const scheduleDraw = () => {
      if (destroyed) return;
      if (idleTimerId !== undefined) {
        globalThis.clearTimeout(idleTimerId);
        idleTimerId = undefined;
      }
      if (animId === 0) {
        animId = requestAnimationFrame(render);
      }
    };

    scheduleDrawRef.current = scheduleDraw;
    scheduleDraw();

    return () => {
      destroyed = true;
      if (animId) cancelAnimationFrame(animId);
      if (idleTimerId !== undefined) globalThis.clearTimeout(idleTimerId);
      scheduleDrawRef.current = () => {};
    };
  }, [canvasRef]);

  const hoveredOp = hoveredOpId
    ? state.operatives.find((o) => o.uid === hoveredOpId && o.hp > 0) ?? null
    : null;
  const focusUnderfootOp = hoveredOp ?? selectedOp;
  const hasNearbyVantage = Boolean(
    selectedOp &&
      selectedOp.hp > 0 &&
      (() => {
        const team = selectedOp.side === 'player' ? state.player : state.enemy;
        const ignoreInjured = team.activePloys.includes('ploy_and_they_shall_know');
        const reachLimit = getEffectiveMoveStat(selectedOp, ignoreInjured) + 2;
        return state.killzone.terrains.some(
          (t) =>
            t.trait === 'vantage' &&
            pointToRectDist(selectedOp.x, selectedOp.y, t.x, t.y, t.width, t.height) <=
              reachLimit
        );
      })()
  );
  const canClimbFloorAction =
    state.phase === 'firefight' &&
    hasNearbyVantage &&
    (state.actionMode === 'move' ||
      state.actionMode === 'fall_back' ||
      state.actionMode === 'charge' ||
      (state.actionMode === 'idle' && spatialAffordances.canDirectMove));
  const selectedOpInTwoStory =
    selectedOp && selectedOp.hp > 0
      ? getVantageBuildingAt(selectedOp.x, selectedOp.y, state.killzone)
      : undefined;
  const selectedOpFloor: FloorLevel =
    selectedOp && selectedOp.hp > 0
      ? getOperativeFloor(selectedOp, state.killzone)
      : 1;

  const isZoomedIn = zoomScale > 1.01;
  const isCustomZoom = Math.abs(zoomScale - 1.0) > 0.01;
  const isMobileOverview = !mobileFollowCam || zoomScale <= 1.12;

  return (
    <div ref={wrapRef} className="killzone-canvas-wrap">
      <style>{MOBILE_CANVAS_SCOPED_CSS}</style>
      {/* Floating Corner Multi-Layer View & Zoom Micro-Pills (0px layout height) */}
      <div className="floor-layer-toolbar">
        <div className="floor-toolbar-left">
          <button
            id="toggle-piece-style-btn"
            type="button"
            className={`piece-style-toggle-btn ${
              activePieceStyle === 'token' ? 'is-token' : 'is-chibi'
            }`}
            onClick={(ev) => {
              ev.stopPropagation();
              handleTogglePieceStyle();
            }}
            aria-label={
              activePieceStyle === 'token'
                ? '当前为战术圆盘视图，点击切换Q版立绘视图'
                : '当前为Q版立绘视图，点击切换战术圆盘视图'
            }
            title="切换 1:1 战术圆盘图例与 2.5D Q版立绘视图"
          >
            <span
              className={`piece-style-opt ${
                activePieceStyle === 'token' ? 'active' : ''
              }`}
            >
              圆盘
            </span>
            <span className="piece-style-sep">/</span>
            <span
              className={`piece-style-opt ${
                activePieceStyle === 'chibi' ? 'active' : ''
              }`}
            >
              立绘
            </span>
          </button>

          <button
            id="toggle-placement-mode-btn"
            type="button"
            className={`piece-style-toggle-btn placement-mode-toggle-btn ${
              placementMode === 'free' ? 'is-free' : 'is-snap'
            }`}
            onClick={(ev) => {
              ev.stopPropagation();
              handleTogglePlacementMode();
            }}
            aria-label={
              placementMode === 'free'
                ? '当前为自由落位模式，点击切换推荐点位吸附'
                : '当前为推荐点位吸附模式，点击切换自由落位'
            }
            title='切换移动落位模式：推荐点位（轻吸附） / 自由落位（0.05"精确微调）'
          >
            <span
              className={`piece-style-opt ${
                placementMode === 'snap' ? 'active' : ''
              }`}
            >
              推荐
            </span>
            <span className="piece-style-sep">/</span>
            <span
              className={`piece-style-opt ${
                placementMode === 'free' ? 'active' : ''
              }`}
            >
              自由
            </span>
          </button>

          <div className="floor-view-group" title="切换双层建筑视角或开启多层碰撞与坐标调试">
            {(
              [
                { id: 'all_25d', label: '2.5D', short: '2.5D' },
                { id: 'floor_1', label: '1F', short: '1F' },
                { id: 'floor_2', label: '2F', short: '2F' },
                { id: 'layer_debug', label: '🔧', short: '🔧' },
              ] as Array<{ id: FloorViewMode; label: string; short: string }>
            ).map((m) => (
              <button
                key={m.id}
                aria-label={m.id === 'layer_debug' ? '调试网格' : `${m.label}视角`}
                type="button"
                className={`floor-view-chip ${viewMode === m.id ? 'active' : ''}`}
                onClick={() => onToggleFloorViewMode?.(m.id)}
              >
                <span className="floor-full">{m.label}</span>
                <span className="floor-short">{m.short}</span>
              </button>
            ))}
          </div>

          {/* Active Floor Target Selector when Moving / Charging into Two-Story Buildings (Dash cannot climb 2F) */}
          {canClimbFloorAction && onChangeTargetMoveFloor && (
            <div className="move-floor-selector" title="移动进入双层建筑时，选择进入1F室内或攀登2F高台">
              <button
                type="button"
                className={`move-floor-btn ${desiredMoveFloor === 1 ? 'active f1' : ''}`}
                onClick={() => onChangeTargetMoveFloor(1)}
              >
                🏠1F
              </button>
              <button
                type="button"
                className={`move-floor-btn ${desiredMoveFloor === 2 ? 'active f2' : ''}`}
                onClick={() => onChangeTargetMoveFloor(2)}
              >
                ▲2F
              </button>
            </div>
          )}

          {/* In-Place 1F <-> 2F Stairs/Ladder Switch Button when standing inside a 2-story building */}
          {canControlActiveSide &&
            state.phase === 'firefight' &&
            selectedOp &&
            selectedOp.side === state.activeTurnSide &&
            selectedOpInTwoStory &&
            selectedOp.ap >= 1 &&
            onSwitchBuildingFloorInPlace && (
              <button
                type="button"
                className="switch-floor-inplace-btn"
                onClick={onSwitchBuildingFloorInPlace}
                title="消耗 1 AP 沿建筑内梯口在 1F 室内与 2F 二层高台之间直接上下楼"
              >
                🪜{selectedOpFloor === 2 ? '下1F' : '上2F'}
              </button>
            )}
        </div>

        {/* Top-Right Compact Zoom Micro-Pill */}
        <div className="canvas-zoom-controls" title="双指或滚轮缩放，拖动平移，点击比例复位">
          <button
            type="button"
            className="zoom-ctrl-btn"
            onClick={() => changeZoom(-0.2)}
            disabled={zoomScale <= MIN_ZOOM}
            aria-label="缩小战场"
          >
            −
          </button>
          <button
            type="button"
            className={`zoom-ctrl-btn read ${isCustomZoom ? 'active' : ''}`}
            onClick={resetZoom}
            title="点击重置为 100% 适应窗口"
          >
            {Math.round(zoomScale * 100)}%
          </button>
          <button
            type="button"
            className="zoom-ctrl-btn"
            onClick={() => changeZoom(0.2)}
            disabled={zoomScale >= MAX_ZOOM}
            aria-label="放大战场"
          >
            +
          </button>
          {isCustomZoom && (
            <button
              type="button"
              className="zoom-ctrl-btn reset"
              onClick={resetZoom}
              aria-label="重置缩放"
            >
              ↺
            </button>
          )}
        </div>
      </div>

      {/* Floating Zone Rule Chips (0px layout height) */}
      {state.zoneTokens.length > 0 && (
        <div
          className="zone-filter-strip"
          title="悬停或点击可查看战场领域/烟雾/诡雷的详细规则与范围"
        >
          <div className="zone-chip-row">
            {state.zoneTokens.length >= 2 && (
              <button
                type="button"
                className={`zone-chip ${focusedZoneId === null ? 'active' : ''}`}
                onClick={() => setFocusedZoneId(null)}
              >
                全部光环
              </button>
            )}
            {state.zoneTokens.map((z) => (
              <button
                key={z.id}
                type="button"
                className={`zone-chip z-${z.type} ${
                  focusedZoneId === z.id ? 'active' : ''
                }`}
                onMouseEnter={() => setFocusedZoneId(z.id)}
                onMouseLeave={() => setFocusedZoneId(null)}
                onClick={() =>
                  setFocusedZoneId((prev) => (prev === z.id ? null : z.id))
                }
              >
                {z.type === 'storm'
                  ? z.owner === 'player'
                    ? '● 我方风暴 ⓘ'
                    : '● 敌方风暴 ⓘ'
                  : z.type === 'contagion'
                  ? '● DG毒云 ⓘ'
                  : z.type === 'smoke'
                  ? '● 战术浓烟 ⓘ'
                  : z.type === 'manifestation'
                  ? z.owner === 'player'
                    ? '● 蓝方显现信标 ⓘ'
                    : '● 红方显现信标 ⓘ'
                  : '● 电磁诡雷 ⓘ'}
              </button>
            ))}
          </div>
          {focusedZoneId &&
            (() => {
              const fz = state.zoneTokens.find((t) => t.id === focusedZoneId);
              if (!fz) return null;
              const info = getZoneTokenRuleInfo(fz);
              return (
                <div className="zone-rule-callout">
                  <div className="zone-rule-head">
                    <strong>{info.title}</strong>
                    <span>{info.badge}</span>
                  </div>
                  <div className="zone-rule-desc">{info.desc}</div>
                </div>
              );
            })()}
        </div>
      )}

      {/* Dedicated Scrollable & Zoomable Battlefield Viewport */}
      <div
        ref={viewportRef}
        className={`canvas-scroll-viewport ${isZoomedIn ? 'is-zoomed' : ''}`}
        {...handlers}
      >
        <canvas
          ref={canvasRef}
          id="killzone-canvas"
          width={CANVAS_W * RENDER_SCALE}
          height={CANVAS_H * RENDER_SCALE}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={() => {
            if (dragMoveRef.current?.active) return;
            hoverInchesRef.current = null;
            if (hoveredOpIdRef.current !== null) {
              hoveredOpIdRef.current = null;
              setHoveredOpId(null);
              callbacksRef.current.onHoverOperativeChange?.(null);
            }
            scheduleDrawRef.current();
          }}
          onClick={handleClick}
          onContextMenu={handleContextMenu}
          className="killzone-canvas"
        />
      </div>

      {/* Sleek Mobile-Only Bottom-Right Camera Toggle Pill (1.6x Close-Up <-> 1.0x Full Overview) */}
      <button
        type="button"
        className={`mobile-cam-toggle-btn ${isMobileOverview ? 'is-overview' : ''}`}
        onClick={(ev) => {
          ev.stopPropagation();
          handleToggleMobileCam();
        }}
        aria-label={isMobileOverview ? '切回 1.6x 近景跟随' : '切换 1.0x 全景总览'}
      >
        {isMobileOverview ? '🎯 1.6x近景' : '🗺️ 1.0x全景'}
      </button>

      {/* Diegetic Radial Enemy Action Choice Pill when target is both Shootable AND Chargeable */}
      {activeEnemyChoicePopup && (
        <div
          className="spatial-enemy-choice-pill"
          style={{
            left: `${activeEnemyChoicePopup.leftPx}px`,
            top: `${activeEnemyChoicePopup.topPx}px`,
          }}
          role="dialog"
          aria-label={`对${activeEnemyChoicePopup.enemyName}选择直接攻击方式`}
        >
          <button
            type="button"
            className="spatial-choice-btn shoot"
            onClick={(ev) => {
              ev.stopPropagation();
              const choice = activeEnemyChoicePopup;
              setEnemyChoicePopup(null);
              if (callbacksRef.current.onDirectShootEnemy) {
                callbacksRef.current.onDirectShootEnemy(
                  choice.targetUid,
                  choice.shootOption.weaponId,
                  choice.shootOption.preview,
                  choice.shootOption.flipToEngage
                );
              } else {
                callbacksRef.current.onSelectShootTarget(
                  choice.targetUid,
                  choice.shootOption.preview
                );
              }
            }}
          >
            🎯 远程开火
          </button>
          <button
            type="button"
            className="spatial-choice-btn charge"
            onClick={(ev) => {
              ev.stopPropagation();
              const choice = activeEnemyChoicePopup;
              setEnemyChoicePopup(null);
              if (callbacksRef.current.onDirectChargeEnemy) {
                callbacksRef.current.onDirectChargeEnemy(
                  choice.targetUid,
                  choice.chargeOption.landingPreview,
                  choice.chargeOption.flipToEngage
                );
              } else {
                callbacksRef.current.onCommitMove(choice.chargeOption.landingPreview);
              }
            }}
          >
            ⚡ 冲锋贴脸
          </button>
          <button
            type="button"
            className="spatial-choice-close"
            aria-label="关闭选项"
            onClick={(ev) => {
              ev.stopPropagation();
              setEnemyChoicePopup(null);
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Floating Under-Foot Terrain & Elevation Micro-Pill (0px layout height; hidden when idle) */}
      {focusUnderfootOp ? (
        <div className="underfoot-inspector-bar has-focus">
          <span className="underfoot-op-tag">
            <span
              aria-hidden="true"
              style={{
                color: focusUnderfootOp.side === 'player' ? '#38bdf8' : '#fb7185',
                marginRight: 4,
              }}
            >
              ●
            </span>
            {focusUnderfootOp.template.shortName}
          </span>
          <span className="underfoot-detail-text">
            {describeUnderfootSpot(
              focusUnderfootOp.x,
              focusUnderfootOp.y,
              getOperativeFloor(focusUnderfootOp, state.killzone),
              focusUnderfootOp.template.baseSize,
              state.killzone
            )}
          </span>
        </div>
      ) : (
        <div className="underfoot-inspector-bar is-idle" aria-hidden="true" />
      )}
    </div>
  );
};

export const BattlefieldCanvas = React.memo(
  BattlefieldCanvasInner,
  (prev, next) =>
    prev.state === next.state &&
    prev.canControlActiveSide === next.canControlActiveSide &&
    prev.combatBurstSignal === next.combatBurstSignal &&
    prev.pieceStyle === next.pieceStyle
);
