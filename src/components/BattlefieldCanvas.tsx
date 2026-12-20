import React, { useEffect, useRef, useState } from 'react';
import type {
  FloorLevel,
  FloorViewMode,
  GameState,
  MovePreview,
  OperativeInstance,
  TargetingPreview,
} from '../types/game';
import {
  computeFreeMovePreview,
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
} from '../engine/geometry';
import { getZoneTokenRuleInfo } from '../data/equipment';
import { getOperativePixelCanvas } from '../renderer/pixelSprites';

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
  onSelectOperative: (uid: string) => void;
  onInspectOperative: (uid: string) => void;
  onCommitMove: (preview: MovePreview) => void;
  onSelectShootTarget: (targetUid: string, preview: TargetingPreview) => void;
  onSelectFightTarget: (targetUid: string) => void;
  onCommitUniqueActionAt: (x: number, y: number, targetUid?: string) => void;
  onCommitEquipmentAt: (x: number, y: number) => void;
  onCommitStrategyStormAt: (x: number, y: number) => void;
  onRepositionDeploymentAt: (x: number, y: number) => void;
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
  ctx.save();
  ctx.font = `700 ${fontSize}px ${HD_UI_FONT}`;
  const dotSpace = opts.dotColor ? 13 : 0;
  const rawW = ctx.measureText(text).width + 16 + dotSpace;
  const maxW = opts.maxWidth ?? CANVAS_W - 12;
  const w = Math.min(maxW, rawW);
  const h = Math.round(fontSize + 9);
  const left = Math.max(6, Math.min(CANVAS_W - w - 6, cx - w / 2));
  const top = Math.max(6, Math.min(CANVAS_H - h - 6, cy - h / 2));

  // Crisp HD drop shadow + smooth rounded capsule
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = opts.bg ?? 'rgba(15, 20, 28, 0.94)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(left, top, w, h, 5);
  } else {
    ctx.rect(left, top, w, h);
  }
  ctx.fill();

  ctx.shadowColor = 'transparent';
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

export const BattlefieldCanvas: React.FC<BattlefieldCanvasProps> = ({
  state,
  canControlActiveSide,
  onSelectOperative,
  onInspectOperative,
  onCommitMove,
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });
  const [hoverInches, setHoverInches] = useState<{ x: number; y: number } | null>(null);
  const [hoveredOpId, setHoveredOpId] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1.0);
  const [focusedZoneId, setFocusedZoneId] = useState<string | null>(null);

  const clampZoom = (val: number): number =>
    Math.round(Math.max(0.7, Math.min(2.4, val)) * 100) / 100;

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      // Allow plain mouse wheel over the locked battlefield stage to smoothly zoom
      if (Math.abs(e.deltaY) < 0.5) return;
      e.preventDefault();
      const step = e.ctrlKey || e.metaKey ? 0.14 : 0.12;
      const dir = e.deltaY < 0 ? 1 : -1;
      setZoomScale((prev) => clampZoom(prev + dir * step));
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, []);
  const [blockedNotice, setBlockedNotice] = useState<{
    x: number;
    y: number;
    text: string;
    expiresAt: number;
  } | null>(null);

  const selectedOp =
    state.operatives.find((o) => o.uid === state.selectedOperativeId) ?? null;
  const viewMode: FloorViewMode = state.floorViewMode ?? 'all_25d';
  const desiredMoveFloor: FloorLevel = state.targetMoveFloor ?? 2;

  const eventToInches = (
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const nx = ((clientX - rect.left) / rect.width) * state.killzone.boardWidth;
    const ny = ((clientY - rect.top) / rect.height) * state.killzone.boardHeight;
    return {
      x: Math.max(0.2, Math.min(state.killzone.boardWidth - 0.2, nx)),
      y: Math.max(0.2, Math.min(state.killzone.boardHeight - 0.2, ny)),
    };
  };

  const findOperativeAt = (ix: number, iy: number): OperativeInstance | null => {
    let best: OperativeInstance | null = null;
    let bestScore = Infinity;
    for (const op of state.operatives) {
      if (op.hp <= 0) continue;
      const opFloor = getOperativeFloor(op, state.killzone);
      const r = getBaseRadiusInches(op.template.baseSize) + 0.4;
      // Account for slight visual upward shift on 2F
      const effY = opFloor === 2 ? op.y - 0.22 : op.y;
      const d = Math.min(distPoints(ix, iy, op.x, op.y), distPoints(ix, iy, op.x, effY));
      if (d <= r) {
        const floorPenalty =
          viewMode === 'floor_1' && opFloor === 2
            ? 0.5
            : viewMode === 'floor_2' && opFloor === 1
            ? 0.5
            : 0;
        const score = d + floorPenalty;
        if (score < bestScore) {
          best = op;
          bestScore = score;
        }
      }
    }
    return best;
  };

  const getExtraMoveInches = (op: OperativeInstance): number => {
    const team = op.side === 'player' ? state.player : state.enemy;
    let extra = 0;
    if (state.actionMode === 'dash' && team.activePloys.includes('ploy_montka')) extra += 1;
    if (
      state.actionMode === 'dash' &&
      team.selectedSubOptionId === 'montka_strike'
    ) {
      extra += 0.5;
    }
    if (
      (state.actionMode === 'move' || state.actionMode === 'dash') &&
      team.activePloys.includes('ploy_univ_flank_march')
    ) {
      extra += 1;
    }
    if (state.actionMode === 'charge' && team.selectedSubOptionId === 'conqueror') {
      extra += 0.5;
    }
    if (
      state.actionMode === 'charge' &&
      (team.activePloys.includes('ploy_savage_fury') ||
        team.activePloys.includes('ploy_nobz_riled_up'))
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
  };

  const showCanvasFeedback = (x: number, y: number, text: string) => {
    setBlockedNotice({
      x,
      y,
      text,
      expiresAt: Date.now() + 2500,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;
    setHoverInches(pt);
    const hitOp = findOperativeAt(pt.x, pt.y);
    setHoveredOpId(hitOp?.uid ?? null);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;

    const clickedOp = findOperativeAt(pt.x, pt.y);

    // Opening Deployment Phase: click friendly operative to select, or click inside 4" Drop Zone to reposition!
    if (state.phase === 'deployment') {
      const deployer = state.deployingSide ?? 'player';
      if (clickedOp) {
        if (clickedOp.side === deployer) {
          onSelectOperative(clickedOp.uid);
        } else {
          onInspectOperative(clickedOp.uid);
        }
        return;
      }
      if (canControlActiveSide && selectedOp && selectedOp.side === deployer) {
        onRepositionDeploymentAt(pt.x, pt.y);
      }
      return;
    }

    // Strategy Phase Storm Placement!
    if (state.phase === 'strategy' && state.actionMode === 'strategy_place_storm') {
      onCommitStrategyStormAt(pt.x, pt.y);
      return;
    }

    // 1. Move / Dash / Fall Back / Charge commit
    if (
      canControlActiveSide &&
      selectedOp &&
      selectedOp.side === state.activeTurnSide &&
      (state.actionMode === 'move' ||
        state.actionMode === 'dash' ||
        state.actionMode === 'fall_back' ||
        state.actionMode === 'charge')
    ) {
      if (
        clickedOp &&
        clickedOp.side === selectedOp.side &&
        clickedOp.uid !== selectedOp.uid &&
        !selectedOp.hasMovedThisActivation &&
        selectedOp.shootCountThisActivation === 0 &&
        !state.isCounteractWindow
      ) {
        onSelectOperative(clickedOp.uid);
        return;
      }

      let targetX = pt.x;
      let targetY = pt.y;
      let moveTargetFloor: FloorLevel = desiredMoveFloor;
      if (
        state.actionMode === 'charge' &&
        clickedOp &&
        clickedOp.side !== selectedOp.side
      ) {
        const ang = Math.atan2(selectedOp.y - clickedOp.y, selectedOp.x - clickedOp.x);
        const contactDist =
          getBaseRadiusInches(selectedOp.template.baseSize) +
          getBaseRadiusInches(clickedOp.template.baseSize) +
          0.45;
        targetX = clickedOp.x + Math.cos(ang) * contactDist;
        targetY = clickedOp.y + Math.sin(ang) * contactDist;
        moveTargetFloor = getOperativeFloor(clickedOp, state.killzone);
      }

      const activeTeam =
        selectedOp.side === 'player' ? state.player : state.enemy;
      const teamEq = activeTeam.equipment;
      const ignoreInjuredPenalty = activeTeam.activePloys.includes(
        'ploy_and_they_shall_know'
      );

      const preview = computeFreeMovePreview(
        selectedOp,
        targetX,
        targetY,
        state.actionMode,
        state.killzone,
        state.operatives,
        state.zoneTokens,
        getExtraMoveInches(selectedOp),
        teamEq,
        moveTargetFloor,
        ignoreInjuredPenalty
      );
      if (preview.valid) {
        onCommitMove(preview);
      } else {
        showCanvasFeedback(
          targetX,
          targetY,
          `⚠️ 无法落脚：${preview.reasonIfInvalid || `${preview.totalInches}" 超出移动上限`}`
        );
      }
      return;
    }

    // 2. Shoot target click
    if (canControlActiveSide && selectedOp && state.actionMode === 'shoot' && clickedOp) {
      if (clickedOp.side !== selectedOp.side) {
        const wep =
          selectedOp.template.weapons.find((w) => w.id === state.selectedWeaponId) ||
          selectedOp.template.weapons.find((w) => w.type === 'ranged');
        if (wep) {
          const activeTeam =
            selectedOp.side === 'player' ? state.player : state.enemy;
          const ignoreHeavyMoveLimit =
            activeTeam.activePloys.includes('ploy_montka') ||
            activeTeam.activePloys.includes('lotd_burning_vanguard');
          const prev = evaluateShootingTarget(
            selectedOp,
            clickedOp,
            wep,
            state.killzone,
            state.operatives,
            state.zoneTokens,
            { ignoreHeavyMoveLimit }
          );
          if (prev.valid) {
            onSelectShootTarget(clickedOp.uid, prev);
          } else {
            showCanvasFeedback(
              clickedOp.x,
              clickedOp.y,
              `🔒 无法射击【${clickedOp.template.shortName}】：${prev.blockedReason || '无合法视线'}`
            );
          }
        }
        return;
      }
    }

    // 3. Melee Fight target click
    if (canControlActiveSide && selectedOp && state.actionMode === 'fight' && clickedOp) {
      if (clickedOp.side !== selectedOp.side) {
        const opFloor = getOperativeFloor(selectedOp, state.killzone);
        const enemyFloor = getOperativeFloor(clickedOp, state.killzone);
        if (opFloor !== enemyFloor) {
          showCanvasFeedback(
            clickedOp.x,
            clickedOp.y,
            `🔒 楼层不同无法近战：我方在 ${opFloor}F，敌方在 ${enemyFloor}F！`
          );
        } else if (edgeDistance(selectedOp, clickedOp) <= 1.05) {
          onSelectFightTarget(clickedOp.uid);
        } else {
          showCanvasFeedback(
            clickedOp.x,
            clickedOp.y,
            `🔒 距离超过 1" 近战控制区，请先【冲锋】贴近！`
          );
        }
        return;
      }
    }

    // 4. Unique Action target click (clamped to specialist action range)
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
      onCommitUniqueActionAt(clamped.x, clamped.y, hitTarget);
      return;
    }

    // 5. Equipment placement click (Smoke 6" / Frag 6" / Portable Barricade 2")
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
      onCommitEquipmentAt(clamped.x, clamped.y);
      return;
    }

    // 6. Default selection / inspection
    if (clickedOp) {
      onSelectOperative(clickedOp.uid);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const pt = eventToInches(e.clientX, e.clientY);
    if (!pt) return;
    const hit = findOperativeAt(pt.x, pt.y);
    if (hit) onInspectOperative(hit.uid);
  };

  useEffect(() => {
    let animId = 0;

    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Steam HD-2D Hybrid Render Stack: 3x Super-Sampled Vector UI/Text + Nearest-Neighbor Pixel Sprites
      ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const deferredTopLabels: Array<() => void> = [];

      const kz = state.killzone;
      const pal = kz.groundPalette;

      // 1. Pixel Ground Texture
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      if (kz.id === 'volkus') {
        ctx.fillStyle = pal.mid;
        ctx.fillRect(3.2 * PX_PER_INCH, 0, 15.6 * PX_PER_INCH, CANVAS_H);
        ctx.fillStyle = pal.road;
        ctx.fillRect(8.4 * PX_PER_INCH, 0, 5.2 * PX_PER_INCH, CANVAS_H);
        // Side curbs in pixel stone
        ctx.fillStyle = '#5c584c';
        ctx.fillRect(8.4 * PX_PER_INCH - 4, 0, 4, CANVAS_H);
        ctx.fillRect(13.6 * PX_PER_INCH, 0, 4, CANVAS_H);
        ctx.fillStyle = '#b9bfba';
        for (let y = 16; y < CANVAS_H; y += 36) {
          ctx.fillRect(11 * PX_PER_INCH - 2, y, 4, 16);
        }
      } else if (kz.id === 'gallowdark') {
        ctx.fillStyle = pal.road;
        for (let y = 0; y < CANVAS_H; y += 72) {
          ctx.fillRect(0, y, CANVAS_W, 2);
        }
        for (let x = 0; x < CANVAS_W; x += 88) {
          ctx.fillRect(x, 0, 2, CANVAS_H);
        }
        // Subtle deck rivets
        ctx.fillStyle = '#434f5e';
        for (let y = 8; y < CANVAS_H; y += 72) {
          for (let x = 8; x < CANVAS_W; x += 88) {
            ctx.fillRect(x, y, 3, 3);
          }
        }
      } else {
        ctx.fillStyle = pal.road;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Animated Arctic ice floes on outer water
        ctx.fillStyle = 'rgba(180, 220, 245, 0.18)';
        for (let i = 0; i < 12; i++) {
          const wy = ((i * 64 + Math.floor(now / 180)) % CANVAS_H);
          ctx.fillRect(8 + (i % 2) * (CANVAS_W - 36), wy, 22, 10);
        }
        ctx.fillStyle = pal.bg;
        ctx.fillRect(2.2 * PX_PER_INCH, 3.6 * PX_PER_INCH, 17.6 * PX_PER_INCH, 22.8 * PX_PER_INCH);
        ctx.fillStyle = pal.mid;
        ctx.fillRect(8.2 * PX_PER_INCH, 0, 5.6 * PX_PER_INCH, CANVAS_H);
      }

      ctx.fillStyle = pal.accent;
      for (let i = 0; i < 65; i++) {
        const rx = ((i * 97 + 31) % 250) * 2;
        const ry = ((i * 151 + 19) % 350) * 2;
        ctx.fillRect(rx, ry, 4, 4);
      }

      // Drop Zone & Midline dashed guides (+ Interactive Opening Deployment Zone Highlight!)
      ctx.save();
      if (state.phase === 'deployment') {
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
            ? '蓝方 4" 部署区 · 点击空地摆放选中特工'
            : '红方 4" 部署区 · 点击空地摆放选中特工';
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

        if (hoverInches && selectedOp && selectedOp.side === deployer && !hoveredOpId) {
          const inZone =
            deployer === 'player' ? hoverInches.y >= 25.3 : hoverInches.y <= 4.7;
          const hx = hoverInches.x * PX_PER_INCH;
          const hy = hoverInches.y * PX_PER_INCH;
          const gr = getBaseRadiusInches(selectedOp.template.baseSize) * PX_PER_INCH;
          ctx.fillStyle = inZone
            ? 'rgba(110, 240, 170, 0.34)'
            : 'rgba(255, 95, 85, 0.28)';
          ctx.beginPath();
          ctx.arc(hx, hy, gr, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = inZone ? '#7cf5a5' : '#ff6b6b';
          ctx.lineWidth = 2;
          ctx.stroke();

          const tip = inZone
            ? `部署【${selectedOp.template.shortName}】至 (${hoverInches.x.toFixed(1)}", ${hoverInches.y.toFixed(1)}")`
            : '请点击 4" 高亮部署框内';
          deferredTopLabels.push(() =>
            drawHdPill(ctx, hx, hy - gr - 16, tip, {
              bg: 'rgba(15, 20, 28, 0.95)',
              border: inZone ? '#69f0ae' : '#ff6b6b',
              color: inZone ? '#d0ffd9' : '#ffb8b8',
              dotColor: inZone ? '#69f0ae' : '#ff5252',
              fontSize: 11.5,
            })
          );
        }
      }

      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(220, 90, 80, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, 4 * PX_PER_INCH);
      ctx.lineTo(CANVAS_W, 4 * PX_PER_INCH);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(90, 165, 255, 0.38)';
      ctx.beginPath();
      ctx.moveTo(0, 26 * PX_PER_INCH);
      ctx.lineTo(CANVAS_W, 26 * PX_PER_INCH);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(245, 235, 210, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, 15 * PX_PER_INCH);
      ctx.lineTo(CANVAS_W, 15 * PX_PER_INCH);
      ctx.stroke();
      ctx.restore();

      // Tabletop Inch Scale Ticks (Crisp HD Vector Scale Numerals!)
      ctx.save();
      ctx.font = `700 10px ${HD_UI_FONT}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      for (let inch = 2; inch < 30; inch += 2) {
        const py = inch * PX_PER_INCH;
        const isMajor = inch % 4 === 0;
        ctx.fillStyle = isMajor
          ? 'rgba(248, 240, 216, 0.72)'
          : 'rgba(240, 228, 200, 0.38)';
        ctx.fillRect(0, py - 0.75, isMajor ? 7 : 4, 1.5);
        ctx.fillRect(CANVAS_W - (isMajor ? 7 : 4), py - 0.75, isMajor ? 7 : 4, 1.5);
        if (isMajor) {
          ctx.strokeStyle = 'rgba(15, 19, 26, 0.85)';
          ctx.lineWidth = 2.6;
          ctx.strokeText(`${inch}"`, 9, py + 0.5);
          ctx.fillStyle = 'rgba(248, 242, 224, 0.88)';
          ctx.fillText(`${inch}"`, 9, py + 0.5);
        }
      }
      ctx.restore();

      // Optional Multi-Layer Debug Coordinate Grid (2" x 2")
      if (viewMode === 'layer_debug') {
        ctx.save();
        ctx.strokeStyle = 'rgba(110, 225, 255, 0.22)';
        ctx.lineWidth = 1;
        ctx.font = `700 9px ${HD_UI_FONT}`;
        ctx.fillStyle = 'rgba(145, 235, 255, 0.72)';
        for (let gx = 2; gx < 22; gx += 2) {
          ctx.beginPath();
          ctx.moveTo(gx * PX_PER_INCH, 0);
          ctx.lineTo(gx * PX_PER_INCH, CANVAS_H);
          ctx.stroke();
          ctx.fillText(`${gx}"`, gx * PX_PER_INCH + 2, 12);
        }
        for (let gy = 2; gy < 30; gy += 2) {
          ctx.beginPath();
          ctx.moveTo(0, gy * PX_PER_INCH);
          ctx.lineTo(CANVAS_W, gy * PX_PER_INCH);
          ctx.stroke();
        }
        ctx.restore();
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
          ctx.save();
          const wallDepth = 8; // 2.5D vertical extrusion height

          // Step A: Always render 1F Ground Interior Tile Floor & Arched Entrances underneath!
          ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
          ctx.fillRect(tx + 4, ty + 5, tw, th + 3);
          ctx.fillStyle = '#252b34';
          ctx.fillRect(tx, ty, tw, th);

          // 1F Checkered Tactical Floor Tiles (makes 1F unmistakably readable!)
          for (let iy = ty + 3; iy < ty + th - 3; iy += 10) {
            for (let ix = tx + 3; ix < tx + tw - 3; ix += 10) {
              if (((ix + iy) / 10) % 2 === 0) {
                ctx.fillStyle = 'rgba(120, 195, 235, 0.12)';
                ctx.fillRect(ix, iy, 8, 8);
              }
            }
          }

          // 1F Threshold Doorways (Top & Bottom entrances)
          const doorW = Math.min(26, Math.max(16, Math.round(tw * 0.24)));
          const doorX = Math.round(tx + tw / 2 - doorW / 2);
          ctx.fillStyle = '#151920';
          ctx.fillRect(doorX, ty, doorW, 5);
          ctx.fillRect(doorX, ty + th - 5, doorW, 5);
          ctx.fillStyle = '#64d2ff';
          ctx.fillRect(doorX + 2, ty + 1, doorW - 4, 2);
          ctx.fillRect(doorX + 2, ty + th - 3, doorW - 4, 2);

          // Step B: Render 2F Upper Platform according to FloorViewMode!
          const opsOn1FInside = state.operatives.filter(
            (o) =>
              o.hp > 0 &&
              getOperativeFloor(o, kz) === 1 &&
              o.x >= t.x - 0.15 &&
              o.x <= t.x + t.width + 0.15 &&
              o.y >= t.y - 0.15 &&
              o.y <= t.y + t.height + 0.15
          );
          const isPreviewing1FHere =
            Boolean(hoverInches) &&
            desiredMoveFloor === 1 &&
            (state.actionMode === 'move' ||
              state.actionMode === 'dash' ||
              state.actionMode === 'fall_back' ||
              state.actionMode === 'charge') &&
            hoverInches!.x >= t.x - 0.2 &&
            hoverInches!.x <= t.x + t.width + 0.2 &&
            hoverInches!.y >= t.y - 0.2 &&
            hoverInches!.y <= t.y + t.height + 0.2;

          if (viewMode === 'floor_1') {
            // 1F Cutaway Mode: Ghost the 2F roof into a clean cyan blueprint wireframe!
            ctx.strokeStyle = 'rgba(100, 210, 255, 0.78)';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 4]);
            ctx.strokeRect(tx + 1, ty + 1, tw - 2, th - 2);
            ctx.setLineDash([]);
            const cleanF1Name = (t.floor1Name || '一层室内掩体')
              .replace(/^1F\s*/i, '')
              .replace(/\s*\(0"攀爬\)\s*/g, '')
              .trim();
            drawHdPill(
              ctx,
              tx + tw / 2,
              ty + th + 10,
              `🏠 1F ${cleanF1Name}`,
              {
                bg: 'rgba(12, 24, 34, 0.94)',
                border: '#64d2ff',
                color: '#dff7ff',
                fontSize: 10,
              }
            );
          } else {
            // 2.5D Stereoscopic Facade Wall along southern edge (shows 1F arched doorway + 2F height!)
            ctx.fillStyle = t.visualStyle === 'rig_gantry' ? '#2c3844' : '#433f36';
            ctx.fillRect(tx, ty + th - wallDepth, tw, wallDepth + 2);
            // 1F Arched Doorway on front 2.5D wall
            ctx.fillStyle = '#12161d';
            ctx.fillRect(doorX, ty + th - wallDepth + 1, doorW, wallDepth + 1);
            ctx.strokeStyle = '#64d2ff';
            ctx.lineWidth = 1.3;
            ctx.strokeRect(doorX, ty + th - wallDepth + 1, doorW, wallDepth);

            // Elevated 2F Upper Deck (shifted up by -5px for unmistakable 2.5D立体高度!)
            const roofY = ty - 5;
            const roofAlpha =
              opsOn1FInside.length > 0 || isPreviewing1FHere ? 0.56 : 0.95;
            ctx.save();
            ctx.globalAlpha = roofAlpha;
            ctx.fillStyle = t.visualStyle === 'rig_gantry' ? '#4f6375' : '#736d5e';
            ctx.fillRect(tx, roofY, tw, th);

            // 2F Steel floor grating
            ctx.fillStyle = 'rgba(18, 22, 28, 0.28)';
            for (let gx = tx + 8; gx < tx + tw - 4; gx += 10) {
              ctx.fillRect(gx, roofY + 4, 2, th - 8);
            }
            ctx.restore();

            // Automatic Circular X-Ray Cutaway Windows around any 1F Operative or 1F Move Cursor!
            const cutawayPoints: Array<{ x: number; y: number; r: number }> = [
              ...opsOn1FInside.map((o) => ({
                x: o.x * PX_PER_INCH,
                y: o.y * PX_PER_INCH,
                r: 22,
              })),
              ...(isPreviewing1FHere && hoverInches
                ? [
                    {
                      x: hoverInches.x * PX_PER_INCH,
                      y: hoverInches.y * PX_PER_INCH,
                      r: 24,
                    },
                  ]
                : []),
            ];
            for (const cp of cutawayPoints) {
              ctx.save();
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, cp.r, 0, Math.PI * 2);
              ctx.clip();
              // Re-expose crisp 1F checkered interior inside the X-Ray lens!
              ctx.fillStyle = '#1f2833';
              ctx.fillRect(tx, ty, tw, th);
              for (let iy = ty + 3; iy < ty + th - 3; iy += 10) {
                for (let ix = tx + 3; ix < tx + tw - 3; ix += 10) {
                  if (((ix + iy) / 10) % 2 === 0) {
                    ctx.fillStyle = 'rgba(100, 210, 255, 0.22)';
                    ctx.fillRect(ix, iy, 8, 8);
                  }
                }
              }
              ctx.restore();

              ctx.save();
              ctx.strokeStyle = '#64d2ff';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, cp.r, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }

            // Prominent Yellow Climb Ladder on configured ladderSide
            const ladderX =
              t.ladderSide === 'right'
                ? tx + tw - 10
                : t.ladderSide === 'north' || t.ladderSide === 'south'
                ? tx + 8
                : tx + 3;
            ctx.fillStyle = '#1b1f26';
            ctx.fillRect(ladderX - 1, roofY + 4, 9, Math.min(th - 4, 34));
            ctx.fillStyle = '#ffd54f';
            for (let ly = roofY + 6; ly < roofY + Math.min(th - 2, 36); ly += 5) {
              ctx.fillRect(ladderX, ly, 7, 2.2);
            }

            // 2F Gold Safety Railing Border
            ctx.strokeStyle = viewMode === 'floor_2' ? '#ffe066' : '#d8b768';
            ctx.lineWidth = viewMode === 'floor_2' ? 2.6 : 2;
            ctx.strokeRect(tx + 1, roofY + 1, tw - 2, th - 2);

            if (viewMode === 'layer_debug') {
              drawHdPill(
                ctx,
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
                ctx,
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
          }
          ctx.restore();
        } else if (t.trait === 'obscuring') {
          ctx.save();
          ctx.fillStyle = 'rgba(185, 230, 250, 0.22)';
          ctx.fillRect(tx, ty, tw, th);
          ctx.strokeStyle = 'rgba(160, 225, 255, 0.65)';
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(tx, ty, tw, th);
          const phase = Math.floor(now / 260);
          ctx.fillStyle = 'rgba(225, 248, 255, 0.45)';
          for (let p = 0; p < 6; p++) {
            const pxOff = ((p * 19 + phase * 3) % Math.max(12, tw - 12)) + 4;
            const pyOff = ((p * 23 + phase * 4) % Math.max(12, th - 12)) + 4;
            ctx.fillRect(tx + pxOff, ty + pyOff, 10, 8);
          }
          ctx.restore();
          drawHdPill(ctx, tx + 32, ty + 12, '遮蔽雾区', {
            bg: 'rgba(16, 24, 34, 0.9)',
            border: '#8be0ff',
            color: '#e0f7ff',
            dotColor: '#7ce8ff',
            fontSize: 10,
          });
        } else if (t.trait === 'light') {
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(tx + 3, ty + 3, tw, th);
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
          ctx.fillStyle = bodyCol;
          ctx.fillRect(tx, ty, tw, th);
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          for (let sx = tx + 10; sx < tx + tw - 4; sx += 12) {
            ctx.fillRect(sx, ty + 2, 2, th - 4);
          }
          ctx.strokeStyle = '#1e2229';
          ctx.lineWidth = 2;
          ctx.strokeRect(tx, ty, tw, th);
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(tx + 2, ty + 2, tw - 4, 3);
          if (t.visualStyle === 'ammo_crate') {
            ctx.fillStyle = '#e8c455';
            ctx.fillRect(tx + tw / 2 - 3, ty + th / 2 - 2, 6, 4);
          } else if (t.visualStyle === 'vox_mast' || t.visualStyle === 'plasma_pillar') {
            ctx.fillStyle = '#63ebff';
            ctx.fillRect(tx + tw / 2 - 4, ty + th / 2 - 3, 8, 6);
          }
        } else if (t.trait === 'heavy' || t.trait === 'wall') {
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.fillRect(tx + 4, ty + 5, tw, th);
          ctx.fillStyle = t.trait === 'wall' ? '#1c2128' : '#4e5256';
          ctx.fillRect(tx, ty, tw, th);
          ctx.fillStyle = t.trait === 'wall' ? '#3a4554' : '#8e928f';
          ctx.fillRect(tx + 2, ty + 2, tw - 4, Math.max(4, th - 6));
          ctx.fillStyle = '#20242a';
          if (tw > th) {
            for (let wx = tx + 8; wx < tx + tw - 8; wx += 14) {
              ctx.fillRect(wx, ty + 4, 6, Math.max(4, th - 8));
            }
            if (t.trait === 'heavy' && tw >= 40) {
              ctx.fillStyle = '#d9b44a';
              ctx.fillRect(tx + Math.floor(tw / 2) - 2, ty + 4, 4, 4);
            }
          } else {
            for (let wy = ty + 8; wy < ty + th - 8; wy += 14) {
              ctx.fillRect(tx + 4, wy, Math.max(4, tw - 8), 6);
            }
          }
          ctx.strokeStyle = '#12151a';
          ctx.lineWidth = 2;
          ctx.strokeRect(tx, ty, tw, th);
        } else if (t.trait === 'door') {
          if (t.isOpen) {
            ctx.save();
            ctx.strokeStyle = '#52f296';
            ctx.setLineDash([4, 3]);
            ctx.lineWidth = 2;
            ctx.strokeRect(tx + 1, ty + 1, tw - 2, th - 2);
            ctx.fillStyle = 'rgba(82, 242, 150, 0.16)';
            ctx.fillRect(tx, ty, tw, th);
            ctx.restore();
          } else {
            ctx.fillStyle = '#73362c';
            ctx.fillRect(tx, ty, tw, th);
            ctx.fillStyle = '#d99b38';
            ctx.fillRect(tx + 3, ty + 3, 4, 4);
            ctx.fillRect(tx + tw - 7, ty + th - 7, 4, 4);
            ctx.strokeStyle = '#15181e';
            ctx.lineWidth = 2;
            ctx.strokeRect(tx, ty, tw, th);
            ctx.fillStyle = '#ff4d4d';
            ctx.fillRect(tx + tw / 2 - 4, ty + th / 2 - 4, 8, 8);
          }
        }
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
          // Pure Rim-Glow Only (0% center opacity so overlapping Poison Cloud / Objective B stays 100% clear!)
          const rimGrad = ctx.createRadialGradient(zx, zy, zr * 0.82, zx, zy, zr);
          rimGrad.addColorStop(0, 'rgba(92, 225, 255, 0.0)');
          rimGrad.addColorStop(
            1,
            z.owner === 'player'
              ? isSpotlight
                ? 'rgba(92, 225, 255, 0.34)'
                : 'rgba(92, 225, 255, 0.18)'
              : 'rgba(255, 138, 128, 0.18)'
          );
          ctx.fillStyle = rimGrad;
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

          // Perimeter Badge pinned at 6 o'clock (player) or 12 o'clock (enemy) — NEVER covers Objective B!
          const badgeAngle = z.owner === 'player' ? Math.PI / 2 : -Math.PI / 2;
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
          // Rim-Glow Only (0% center haze!)
          const rimGrad = ctx.createRadialGradient(zx, zy, zr * 0.76, zx, zy, zr);
          rimGrad.addColorStop(0, 'rgba(166, 235, 84, 0.0)');
          rimGrad.addColorStop(
            1,
            isSpotlight ? 'rgba(166, 235, 84, 0.36)' : 'rgba(166, 235, 84, 0.20)'
          );
          ctx.fillStyle = rimGrad;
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
          const rimGrad = ctx.createRadialGradient(zx, zy, zr * 0.65, zx, zy, zr);
          rimGrad.addColorStop(0, 'rgba(225, 235, 245, 0.06)');
          rimGrad.addColorStop(1, 'rgba(225, 235, 245, 0.28)');
          ctx.fillStyle = rimGrad;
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
          const rimGrad = ctx.createRadialGradient(zx, zy, zr * 0.5, zx, zy, zr);
          rimGrad.addColorStop(0, 'rgba(255, 167, 38, 0.04)');
          rimGrad.addColorStop(1, 'rgba(255, 167, 38, 0.28)');
          ctx.fillStyle = rimGrad;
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

        if (
          state.actionMode === 'move' ||
          state.actionMode === 'dash' ||
          state.actionMode === 'fall_back' ||
          state.actionMode === 'charge'
        ) {
          const extra = getExtraMoveInches(selectedOp);
          const effMove = getEffectiveMoveStat(selectedOp, ignoreInjuredPenalty);
          const maxDist = selectedOp.isCounteracting
            ? 2.0
            : state.actionMode === 'dash'
            ? 3 + extra
            : state.actionMode === 'charge'
            ? effMove + 2 + extra
            : effMove + extra;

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
          ctx.arc(sx, sy, maxDist * PX_PER_INCH, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          for (const en of state.operatives) {
            if (en.hp <= 0 || en.side === selectedOp.side) continue;
            const er = (getBaseRadiusInches(en.template.baseSize) + 1.0) * PX_PER_INCH;
            ctx.strokeStyle =
              state.actionMode === 'charge'
                ? 'rgba(255, 195, 75, 0.65)'
                : 'rgba(255, 80, 80, 0.45)';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(en.x * PX_PER_INCH, en.y * PX_PER_INCH, er, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          if (hoverInches) {
            const prev = computeFreeMovePreview(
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

            ctx.save();
            ctx.strokeStyle = prev.valid ? '#ffe066' : '#ff5252';
            ctx.lineWidth = 3;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            prev.waypoints.forEach((wp, idx) => {
              if (idx === 0) ctx.moveTo(wp.x * PX_PER_INCH, wp.y * PX_PER_INCH);
              else ctx.lineTo(wp.x * PX_PER_INCH, wp.y * PX_PER_INCH);
            });
            ctx.stroke();
            ctx.setLineDash([]);

            const gx = prev.destX * PX_PER_INCH;
            const gy =
              prev.destY * PX_PER_INCH - (prev.destElevation === 2 ? 5 : 0);
            const gr = getBaseRadiusInches(selectedOp.template.baseSize) * PX_PER_INCH;
            ctx.fillStyle = prev.valid
              ? prev.destElevation === 2
                ? 'rgba(255, 220, 100, 0.34)'
                : 'rgba(100, 215, 255, 0.30)'
              : 'rgba(255, 82, 82, 0.32)';
            ctx.beginPath();
            ctx.arc(gx, gy, gr, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = prev.valid
              ? prev.destElevation === 2
                ? '#ffd54f'
                : '#7cf5a5'
              : '#ff5252';
            ctx.lineWidth = 2;
            ctx.stroke();

            if (prev.valid && state.actionMode !== 'charge') {
              const firstRanged = selectedOp.template.weapons.find((w) => w.type === 'ranged');
              if (firstRanged) {
                const ghostShooter: OperativeInstance = {
                  ...selectedOp,
                  x: prev.destX,
                  y: prev.destY,
                  elevation: prev.destElevation,
                  order: firstRanged.rules.includes('silent') ? selectedOp.order : 'engage',
                  hasMovedThisActivation: state.actionMode === 'move',
                };
                for (const en of state.operatives) {
                  if (en.hp <= 0 || en.side === selectedOp.side) continue;
                  const sp = evaluateShootingTarget(
                    ghostShooter,
                    en,
                    firstRanged,
                    kz,
                    state.operatives,
                    state.zoneTokens,
                    { ignoreHeavyMoveLimit }
                  );
                  if (sp.valid) {
                    ctx.strokeStyle = 'rgba(92, 225, 255, 0.45)';
                    ctx.lineWidth = 1.5;
                    ctx.setLineDash([3, 4]);
                    ctx.beginPath();
                    ctx.moveTo(gx, gy);
                    ctx.lineTo(en.x * PX_PER_INCH, en.y * PX_PER_INCH);
                    ctx.stroke();
                  }
                }
                ctx.setLineDash([]);
              }
            }

            const tags: string[] = [`${prev.totalInches}"/${prev.maxInches}"`];
            if (prev.isTwoStoryBuildingAtDest) {
              if (prev.destElevation === 2) {
                tags.push(
                  prev.climbPenaltyInches > 0
                    ? `▲登2F高台(含攀爬${prev.climbPenaltyInches}")`
                    : '▲2F二层高台'
                );
              } else {
                tags.push('🏠进1F一层室内(0"攀爬)');
              }
            } else if (prev.climbPenaltyInches > 0) {
              tags.push(`含攀爬${prev.climbPenaltyInches}"`);
            }
            if (prev.inCoverFromEnemies > 0) tags.push('🛡️掩体');
            if (prev.inStorm) tags.push('❄️风暴内');
            if (prev.contestedObjectives.length > 0)
              tags.push(`🚩夺点${prev.contestedObjectives.join('')}`);

            const labelText = prev.valid
              ? tags.join(' · ')
              : prev.reasonIfInvalid || `${prev.totalInches}" 超距`;

            ctx.restore();
            deferredTopLabels.push(() =>
              drawHdPill(ctx, gx, gy - gr - 18, labelText, {
                bg: 'rgba(14, 19, 27, 0.96)',
                border: prev.valid ? '#ffe066' : '#ff5252',
                color: prev.valid ? '#fff6d6' : '#ffb8b8',
                dotColor: prev.valid ? '#ffe066' : '#ff5252',
                fontSize: 11.5,
              })
            );
          }
        }

        if (state.actionMode === 'shoot') {
          const wep =
            selectedOp.template.weapons.find((w) => w.id === state.selectedWeaponId) ||
            selectedOp.template.weapons.find((w) => w.type === 'ranged');

          if (wep) {
            if (wep.range !== undefined) {
              ctx.save();
              ctx.strokeStyle = 'rgba(92, 225, 255, 0.5)';
              ctx.setLineDash([5, 5]);
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(
                sx,
                sy,
                (wep.range + getBaseRadiusInches(selectedOp.template.baseSize)) * PX_PER_INCH,
                0,
                Math.PI * 2
              );
              ctx.stroke();
              ctx.restore();
            }

            for (const en of state.operatives) {
              if (en.hp <= 0 || en.side === selectedOp.side) continue;
              const tp = evaluateShootingTarget(
                selectedOp,
                en,
                wep,
                kz,
                state.operatives,
                state.zoneTokens,
                { ignoreHeavyMoveLimit }
              );
              const ex = en.x * PX_PER_INCH;
              const ey = en.y * PX_PER_INCH;
              const er = getBaseRadiusInches(en.template.baseSize) * PX_PER_INCH + 6;

              ctx.save();
              ctx.strokeStyle = tp.valid ? '#4ef59c' : 'rgba(255, 90, 90, 0.65)';
              ctx.lineWidth = tp.valid ? 2.5 : 1.5;
              ctx.beginPath();
              ctx.arc(ex, ey, er, 0, Math.PI * 2);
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
                ctx.moveTo(sx, sy);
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
            ctx.save();
            ctx.strokeStyle = '#ff5252';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(en.x * PX_PER_INCH, en.y * PX_PER_INCH, 24, 0, Math.PI * 2);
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
        const fy = tr.fromY * PX_PER_INCH;
        const tx = tr.toX * PX_PER_INCH;
        const ty = tr.toY * PX_PER_INCH;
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

      // 8. Render All Alive Operatives (Non-Occluding 2.5D Translucent Pedestals + Lifted Chibi Standees + 1F/2F Floor Tags)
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

      for (const op of aliveOps) {
        const opFloor = getOperativeFloor(op, kz);
        const inTwoStory = Boolean(getVantageBuildingAt(op.x, op.y, kz));

        // Smooth 220ms Ease-Out Movement Interpolation along lastMoveTrace!
        let interpX = op.x;
        let interpY = op.y;
        if (
          state.lastMoveTrace &&
          state.lastMoveTrace.opUid === op.uid &&
          state.lastMoveTrace.movedAt
        ) {
          const elapsed = wallNow - state.lastMoveTrace.movedAt;
          if (elapsed >= 0 && elapsed < 230) {
            const tRaw = elapsed / 230;
            const ease = 1 - Math.pow(1 - tRaw, 3);
            interpX =
              state.lastMoveTrace.fromX +
              (op.x - state.lastMoveTrace.fromX) * ease;
            interpY =
              state.lastMoveTrace.fromY +
              (op.y - state.lastMoveTrace.fromY) * ease;
          }
        }

        const ox = Math.round(interpX * PX_PER_INCH);
        const trueGroundY = Math.round(interpY * PX_PER_INCH);
        // 2F operatives sit slightly elevated (-6px) on the 2.5D upper platform!
        const oy = opFloor === 2 ? trueGroundY - 6 : trueGroundY;
        const baseR = Math.round(getBaseRadiusInches(op.template.baseSize) * PX_PER_INCH);
        const isSelected = op.uid === state.selectedOperativeId;
        const isHovered = op.uid === hoveredOpId;

        // Layer View Mode Dimming (1F Cutaway ghosts 2F units; 2F View dims 1F units)
        const layerDimAlpha =
          viewMode === 'floor_1' && opFloor === 2
            ? 0.28
            : viewMode === 'floor_2' && opFloor === 1
            ? 0.42
            : 1.0;

        ctx.save();
        ctx.globalAlpha = layerDimAlpha;

        // 8A. True-Scale Non-Occluding Translucent Base Ring (see terrain & objectives right underneath!)
        const rx = op.template.baseSize === '60x35mm' ? baseR + 3 : baseR;
        const ry = op.template.baseSize === '60x35mm' ? Math.round(baseR * 0.72) : baseR;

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

        // Translucent Glass Base Center (0.14 alpha so floor tiles / Objective A-B-C / cover stay crystal clear!)
        ctx.fillStyle = isSelected
          ? op.isCounteracting
            ? 'rgba(124, 232, 255, 0.22)'
            : 'rgba(255, 224, 102, 0.20)'
          : op.side === 'player'
          ? 'rgba(65, 160, 255, 0.14)'
          : 'rgba(255, 95, 85, 0.14)';
        ctx.beginPath();
        ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp Team Outer Rim + Selection Halo
        ctx.strokeStyle = isSelected
          ? op.isCounteracting
            ? '#7ce8ff'
            : '#ffe066'
          : op.side === 'player'
          ? op.activatedThisTurn
            ? 'rgba(95, 165, 245, 0.62)'
            : '#4fc3f7'
          : op.activatedThisTurn
          ? 'rgba(235, 110, 100, 0.62)'
          : '#ff6b63';
        ctx.lineWidth = isSelected || isHovered ? 2.8 : 2.1;
        ctx.stroke();

        // Exact Ground Center Crosshair Dot (shows exact standing coordinate without covering terrain!)
        ctx.fillStyle = isSelected ? '#ffe066' : 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(ox, oy, 2.2, 0, Math.PI * 2);
        ctx.fill();

        // 8B. Lifted Q-Version Chibi Standee (shifted up to oy - 22 so boots rest near upper rim, leaving base center 100% visible!)
        const spriteCanvas = getOperativePixelCanvas(
          op.template,
          false,
          op.activatedThisTurn && !op.isCounteracting ? 0 : animFrame
        );
        const drawSize = 48;
        const standeeCenterY = oy - 21;

        if (op.activatedThisTurn && !isSelected && !op.isCounteracting) {
          ctx.globalAlpha = layerDimAlpha * 0.75;
        }
        if (op.hitFlashUntil && op.hitFlashUntil > wallNow) {
          ctx.filter = 'brightness(2.2)';
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        if (op.facing === 'left') {
          ctx.save();
          ctx.translate(ox, standeeCenterY);
          ctx.scale(-1, 1);
          ctx.drawImage(spriteCanvas, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          ctx.restore();
        } else {
          ctx.drawImage(
            spriteCanvas,
            ox - drawSize / 2,
            standeeCenterY - drawSize / 2,
            drawSize,
            drawSize
          );
        }
        ctx.filter = 'none';
        ctx.globalAlpha = layerDimAlpha;

        // 8C. Compact HP Bar tucked cleanly BELOW the base ring (never covers underfoot area!)
        const barW = 34;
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

        // KT Order Token Badge on right rim
        const tokX = ox + rx + 4;
        const tokY = oy - 2;
        if (op.order === 'engage') {
          ctx.fillStyle = '#ff7b29';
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
          ctx.strokeStyle = '#9be0ff';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(tokX - 6, tokY - 5, 12, 10);
          ctx.fillStyle = '#9be0ff';
          ctx.fillRect(tokX - 2, tokY - 2, 4, 4);
        }

        // AP Pips above standee
        if ((!op.activatedThisTurn || op.isCounteracting) && op.ap > 0) {
          for (let p = 0; p < op.ap; p++) {
            ctx.fillStyle = op.isCounteracting
              ? '#7ce8ff'
              : op.side === 'player'
              ? '#5ce1ff'
              : '#ffd54f';
            ctx.fillRect(ox - 14 + p * 6, standeeCenterY - 27, 4.5, 4.5);
            ctx.strokeStyle = '#12151a';
            ctx.lineWidth = 1;
            ctx.strokeRect(ox - 14 + p * 6, standeeCenterY - 27, 4.5, 4.5);
          }
        }

        // Overhead Status Tags (Deferred HD Vector Pills)
        const tagY = standeeCenterY - 35;
        if (op.onGuard) {
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, tagY, '警戒待命', {
              bg: 'rgba(20, 18, 14, 0.94)',
              border: '#ffb74d',
              color: '#ffe4ad',
              dotColor: '#ffb74d',
              fontSize: 10,
            })
          );
        } else if (op.markerlights > 0) {
          const mlCount = op.markerlights;
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, tagY, `标记×${mlCount}`, {
              bg: 'rgba(24, 22, 12, 0.94)',
              border: '#ffeb3b',
              color: '#fff9b0',
              dotColor: '#ffeb3b',
              fontSize: 10,
            })
          );
        } else if (op.omnispexScanned) {
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, tagY, '破隐锁定', {
              bg: 'rgba(13, 24, 18, 0.94)',
              border: '#69f0ae',
              color: '#d0ffe5',
              dotColor: '#69f0ae',
              fontSize: 10,
            })
          );
        } else if (op.obscuredBuff) {
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, tagY, '冰霜帷幕', {
              bg: 'rgba(13, 22, 32, 0.94)',
              border: '#80d8ff',
              color: '#dff6ff',
              dotColor: '#80d8ff',
              fontSize: 10,
            })
          );
        } else if ((op.riledTokens ?? 0) > 0) {
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, tagY, '激怒+1战', {
              bg: 'rgba(34, 15, 10, 0.94)',
              border: '#ff7043',
              color: '#ffd8cc',
              dotColor: '#ff7043',
              fontSize: 10,
            })
          );
        } else if (op.template.sprite.startsWith('lotd_') && (op.pyromortisBoost ?? 1) >= 2) {
          const pyroLv = op.pyromortisBoost ?? 2;
          deferredTopLabels.push(() =>
            drawHdPill(ctx, ox, tagY, `亡火Lv${pyroLv}`, {
              bg: 'rgba(30, 14, 6, 0.94)',
              border: '#ffa726',
              color: '#ffe8b5',
              dotColor: '#ff7043',
              fontSize: 10,
            })
          );
        }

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

      // 10. Top-Most HD Vector UI Pass (Never occluded by miniatures or pixelated!)
      for (const drawFn of deferredTopLabels) {
        drawFn();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  });

  const hoveredOp = hoveredOpId
    ? state.operatives.find((o) => o.uid === hoveredOpId && o.hp > 0) ?? null
    : null;
  const focusUnderfootOp = hoveredOp ?? selectedOp;
  const isMovingAction =
    state.phase === 'firefight' &&
    (state.actionMode === 'move' ||
      state.actionMode === 'dash' ||
      state.actionMode === 'fall_back' ||
      state.actionMode === 'charge');
  const selectedOpInTwoStory =
    selectedOp && selectedOp.hp > 0
      ? getVantageBuildingAt(selectedOp.x, selectedOp.y, state.killzone)
      : undefined;
  const selectedOpFloor: FloorLevel =
    selectedOp && selectedOp.hp > 0
      ? getOperativeFloor(selectedOp, state.killzone)
      : 1;

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (!vp) return;
    // Middle-click drag or Alt+left-drag pans smoothly at any zoom level
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      panStateRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
      };
      vp.setPointerCapture?.(e.pointerId);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ps = panStateRef.current;
    const vp = viewportRef.current;
    if (!ps.active || !vp) return;
    vp.scrollLeft = ps.scrollLeft - (e.clientX - ps.startX);
    vp.scrollTop = ps.scrollTop - (e.clientY - ps.startY);
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panStateRef.current.active) return;
    panStateRef.current.active = false;
    viewportRef.current?.releasePointerCapture?.(e.pointerId);
  };

  const isZoomedIn = zoomScale > 1.01;
  const isCustomZoom = Math.abs(zoomScale - 1.0) > 0.01;

  return (
    <div className={`killzone-canvas-wrap ${isZoomedIn ? 'zoomed-stage' : ''}`}>
      {/* Top Multi-Layer Building View, Debugger & Zoom Controls Bar */}
      <div className="floor-layer-toolbar">
        <div className="floor-view-group" title="切换双层建筑视角或开启多层碰撞与坐标调试">
          {(
            [
              { id: 'all_25d', label: '🏢 2.5D' },
              { id: 'floor_1', label: '🏠 1F剖面' },
              { id: 'floor_2', label: '▲ 2F高台' },
              { id: 'layer_debug', label: '🔧 调试' },
            ] as Array<{ id: FloorViewMode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`floor-view-chip ${viewMode === m.id ? 'active' : ''}`}
              onClick={() => onToggleFloorViewMode?.(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Inline Zoom Controls (mouse wheel or buttons, Alt+drag / middle-drag to pan) */}
        <div className="canvas-zoom-controls" title="滚轮缩放画布，放大后可用滚轮/滚动条或 Alt+左键 / 中键拖动视角">
          <button
            type="button"
            className="zoom-ctrl-btn"
            onClick={() => setZoomScale((z) => clampZoom(z - 0.2))}
            disabled={zoomScale <= 0.7}
            aria-label="缩小战场"
          >
            −
          </button>
          <button
            type="button"
            className={`zoom-ctrl-btn read ${isCustomZoom ? 'active' : ''}`}
            onClick={() => setZoomScale(1.0)}
            title="点击重置为 100% 适应窗口"
          >
            {Math.round(zoomScale * 100)}%
          </button>
          <button
            type="button"
            className="zoom-ctrl-btn"
            onClick={() => setZoomScale((z) => clampZoom(z + 0.2))}
            disabled={zoomScale >= 2.4}
            aria-label="放大战场"
          >
            +
          </button>
          {isCustomZoom && (
            <button
              type="button"
              className="zoom-ctrl-btn reset"
              onClick={() => setZoomScale(1.0)}
            >
              适应
            </button>
          )}
        </div>

        {/* Active Floor Target Selector when Moving / Charging into Two-Story Buildings */}
        {isMovingAction && onChangeTargetMoveFloor && (
          <div className="move-floor-selector" title="移动进入双层建筑时，主动选择进入1F一层室内或攀登2F二层高台">
            <span className="move-floor-label">落脚层:</span>
            <button
              type="button"
              className={`move-floor-btn ${desiredMoveFloor === 1 ? 'active f1' : ''}`}
              onClick={() => onChangeTargetMoveFloor(1)}
            >
              🏠 1F(0")
            </button>
            <button
              type="button"
              className={`move-floor-btn ${desiredMoveFloor === 2 ? 'active f2' : ''}`}
              onClick={() => onChangeTargetMoveFloor(2)}
            >
              ▲ 2F(+1.5")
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
              🪜 原地{selectedOpFloor === 2 ? '下至1F' : '上▲2F'}(1AP)
            </button>
          )}
      </div>

      {/* Pinned Zone Rule Chips (never overlap the top toolbar or canvas zoom buttons) */}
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
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
      >
        <canvas
          ref={canvasRef}
          id="killzone-canvas"
          width={CANVAS_W * RENDER_SCALE}
          height={CANVAS_H * RENDER_SCALE}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => {
            setHoverInches(null);
            setHoveredOpId(null);
          }}
          onClick={handleClick}
          onContextMenu={handleContextMenu}
          className="killzone-canvas"
          style={
            isCustomZoom
              ? {
                  height: `${Math.round(zoomScale * 100)}%`,
                  width: 'auto',
                  maxHeight: 'none',
                  maxWidth: 'none',
                }
              : undefined
          }
        />
      </div>

      {/* Bottom Under-Foot Terrain & Elevation Inspector Bar (Eliminates any ambiguity under chess pieces!) */}
      {focusUnderfootOp && (
        <div className="underfoot-inspector-bar">
          <span className="underfoot-op-tag">
            📍 {focusUnderfootOp.side === 'player' ? '🔵' : '🔴'}【
            {focusUnderfootOp.template.shortName}】脚下区域：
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
      )}
    </div>
  );
};
