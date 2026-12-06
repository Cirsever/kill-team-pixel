import React, { useEffect, useRef, useState } from 'react';
import type {
  GameState,
  MovePreview,
  OperativeInstance,
  TargetingPreview,
} from '../types/game';
import {
  computeFreeMovePreview,
  distPoints,
  edgeDistance,
  evaluateShootingTarget,
  getBaseRadiusInches,
  getEnemiesInControlRange,
  getObjectiveControlInfo,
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
}

const PX_PER_INCH = 24;
const CANVAS_W = 22 * PX_PER_INCH; // 528
const CANVAS_H = 30 * PX_PER_INCH; // 720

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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverInches, setHoverInches] = useState<{ x: number; y: number } | null>(null);
  const [hoveredOpId, setHoveredOpId] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [focusedZoneId, setFocusedZoneId] = useState<string | null>(null);

  const selectedOp =
    state.operatives.find((o) => o.uid === state.selectedOperativeId) ?? null;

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
    let bestD = Infinity;
    for (const op of state.operatives) {
      if (op.hp <= 0) continue;
      const r = getBaseRadiusInches(op.template.baseSize) + 0.35;
      const d = distPoints(ix, iy, op.x, op.y);
      if (d <= r && d < bestD) {
        best = op;
        bestD = d;
      }
    }
    return best;
  };

  const getExtraMoveInches = (op: OperativeInstance): number => {
    const team = op.side === 'player' ? state.player : state.enemy;
    let extra = 0;
    if (state.actionMode === 'dash' && team.activePloys.includes('ploy_montka')) extra += 1;
    if (state.actionMode === 'charge' && team.selectedSubOptionId === 'conqueror') {
      extra += 0.5;
    }
    if (
      team.activePloys.includes('ploy_accelerant') &&
      (op.template.sprite === 'adm_ruststalker' || op.template.sprite === 'adm_infiltrator')
    ) {
      extra += 1;
    }
    return extra;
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
      }

      const teamEq =
        selectedOp.side === 'player'
          ? state.player.equipment
          : state.enemy.equipment;

      const preview = computeFreeMovePreview(
        selectedOp,
        targetX,
        targetY,
        state.actionMode,
        state.killzone,
        state.operatives,
        state.zoneTokens,
        getExtraMoveInches(selectedOp),
        teamEq
      );
      if (preview.valid) {
        onCommitMove(preview);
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
          const prev = evaluateShootingTarget(
            selectedOp,
            clickedOp,
            wep,
            state.killzone,
            state.operatives,
            state.zoneTokens
          );
          if (prev.valid) {
            onSelectShootTarget(clickedOp.uid, prev);
          }
        }
        return;
      }
    }

    // 3. Melee Fight target click
    if (canControlActiveSide && selectedOp && state.actionMode === 'fight' && clickedOp) {
      if (clickedOp.side !== selectedOp.side && edgeDistance(selectedOp, clickedOp) <= 1.05) {
        onSelectFightTarget(clickedOp.uid);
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

      ctx.imageSmoothingEnabled = false;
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
            ? '📍 蓝方 4" 部署区 · 点击空地摆放选中特工'
            : '📍 红方 4" 部署区 · 点击空地摆放选中特工';
        ctx.font = 'bold 11px sans-serif';
        const bw = ctx.measureText(dzBanner).width + 16;
        const bx = CANVAS_W / 2 - bw / 2;
        const by = deployer === 'player' ? 26 * PX_PER_INCH - 11 : 4 * PX_PER_INCH - 11;
        ctx.fillStyle = 'rgba(14, 19, 27, 0.92)';
        ctx.fillRect(bx, by, bw, 20);
        ctx.strokeStyle = deployer === 'player' ? '#6ec6ff' : '#ff8a80';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, by, bw, 20);
        ctx.fillStyle = '#fff5d6';
        ctx.textAlign = 'center';
        ctx.fillText(dzBanner, CANVAS_W / 2, by + 14);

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
            ? `📍 部署【${selectedOp.template.shortName}】`
            : '⚠️ 请点击 4" 部署区框内';
          const tw = ctx.measureText(tip).width + 12;
          const tx = Math.max(6, Math.min(CANVAS_W - tw - 6, hx - tw / 2));
          const ty = Math.max(22, hy - gr - 12);
          ctx.fillStyle = 'rgba(16, 20, 28, 0.92)';
          ctx.fillRect(tx, ty - 16, tw, 19);
          ctx.fillStyle = inZone ? '#b9f6ca' : '#ff9e9e';
          ctx.textAlign = 'left';
          ctx.fillText(tip, tx + 6, ty - 3);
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

      // Tabletop Inch Scale Ticks
      ctx.fillStyle = 'rgba(240, 228, 200, 0.45)';
      ctx.font = 'bold 9px monospace';
      for (let inch = 2; inch < 30; inch += 2) {
        const py = inch * PX_PER_INCH;
        ctx.fillRect(0, py, 6, 2);
        ctx.fillRect(CANVAS_W - 6, py, 6, 2);
        ctx.fillText(`${inch}"`, 8, py + 3);
      }

      // 2. Render Rich Pixel Terrain Features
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
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(tx + 4, ty + 4, tw, th);
          ctx.fillStyle = t.visualStyle === 'rig_gantry' ? '#4a5c6b' : '#6e695c';
          ctx.fillRect(tx, ty, tw, th);
          // Steel floor grating & corner rivets
          ctx.fillStyle = 'rgba(20, 24, 30, 0.25)';
          for (let gx = tx + 8; gx < tx + tw - 4; gx += 10) {
            ctx.fillRect(gx, ty + 4, 2, th - 8);
          }
          // Yellow-black climb ladder rungs on side
          ctx.fillStyle = '#f2c835';
          for (let ly = ty + 6; ly < ty + Math.min(th - 4, 30); ly += 5) {
            ctx.fillRect(tx + 2, ly, 6, 2);
          }
          ctx.strokeStyle = '#d4b46a';
          ctx.lineWidth = 2;
          ctx.strokeRect(tx + 1, ty + 1, tw - 2, th - 2);
          // Tucked bottom-right dark pill badge so miniatures never clash with text
          const vTagW = 54;
          ctx.fillStyle = 'rgba(18, 22, 28, 0.82)';
          ctx.fillRect(tx + tw - vTagW - 3, ty + th - 16, vTagW, 13);
          ctx.fillStyle = '#ffe599';
          ctx.font = 'bold 9.5px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText('▲2F制高点', tx + tw - vTagW, ty + th - 6);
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
          ctx.fillStyle = 'rgba(18, 24, 32, 0.8)';
          ctx.fillRect(tx + 4, ty + 4, 52, 13);
          ctx.fillStyle = '#d8f5ff';
          ctx.font = 'bold 9.5px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText('🌫️遮蔽雾', tx + 6, ty + 14);
          ctx.restore();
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

        ctx.fillStyle = ctrl.controlledBy ? '#ffffff' : '#1b1e24';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(obj.id, ox, oy + 4);
      }

      // 4. Render Crystal-Clear Anti-Collision Zone Tokens (Rim-Glow Only + Cased Distinct Borders + Clock-Angle Rim Pills!)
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
        ctx.save();
        ctx.font = 'bold 10.5px sans-serif';
        const w = ctx.measureText(text).width + 12;
        const h = 17;
        const pxX = Math.max(
          w / 2 + 6,
          Math.min(CANVAS_W - w / 2 - 6, cx + Math.cos(angleRad) * radiusPx)
        );
        const pxY = Math.max(
          h / 2 + 6,
          Math.min(CANVAS_H - h / 2 - 6, cy + Math.sin(angleRad) * radiusPx)
        );
        ctx.fillStyle = bgCol;
        ctx.fillRect(Math.round(pxX - w / 2), Math.round(pxY - h / 2), Math.round(w), h);
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(Math.round(pxX - w / 2), Math.round(pxY - h / 2), Math.round(w), h);
        ctx.fillStyle = textCol;
        ctx.textAlign = 'center';
        ctx.fillText(text, Math.round(pxX), Math.round(pxY + 4));
        ctx.restore();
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
            z.owner === 'player' ? '❄️我方元素风暴 6"' : '❄️敌方元素风暴 6"',
            'rgba(15, 28, 40, 0.94)',
            strokeMain,
            '#d9f8ff'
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
            '☣️DG腐蝇毒云 3.5"',
            'rgba(22, 34, 14, 0.94)',
            '#b2ff59',
            '#dcff99'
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
            '💨浓烟遮蔽 2.5"',
            'rgba(28, 34, 42, 0.94)',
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
            '⚡电磁诡雷 1.8"',
            'rgba(38, 24, 10, 0.94)',
            '#ffb74d',
            '#ffe082'
          );
        }
        ctx.restore();
      });

      // 5. Render Fallen Operative Skull Markers (battlefield storytelling!)
      for (const deadOp of state.operatives.filter((o) => o.hp <= 0)) {
        const dx = Math.round(deadOp.x * PX_PER_INCH);
        const dy = Math.round(deadOp.y * PX_PER_INCH);
        ctx.save();
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = '#1b1f26';
        ctx.beginPath();
        ctx.arc(dx, dy + 2, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('💀', dx, dy + 6);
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
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('点击部署 6" 元素风暴', hx, hy);
        ctx.restore();
      }

      // 7. Active Operative Overlays (Free Move / Fall Back / Charge / Shoot / Equipment)
      if (selectedOp && selectedOp.hp > 0 && state.phase === 'firefight') {
        const sx = selectedOp.x * PX_PER_INCH;
        const sy = selectedOp.y * PX_PER_INCH;
        const teamEq =
          selectedOp.side === 'player'
            ? state.player.equipment
            : state.enemy.equipment;

        if (
          state.actionMode === 'move' ||
          state.actionMode === 'dash' ||
          state.actionMode === 'fall_back' ||
          state.actionMode === 'charge'
        ) {
          const extra = getExtraMoveInches(selectedOp);
          const maxDist = selectedOp.isCounteracting
            ? 2.0
            : state.actionMode === 'dash'
            ? 3 + extra
            : state.actionMode === 'charge'
            ? selectedOp.template.move + 2 + extra
            : selectedOp.template.move + extra;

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
              teamEq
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
            const gy = prev.destY * PX_PER_INCH;
            const gr = getBaseRadiusInches(selectedOp.template.baseSize) * PX_PER_INCH;
            ctx.fillStyle = prev.valid
              ? 'rgba(120, 245, 165, 0.34)'
              : 'rgba(255, 82, 82, 0.32)';
            ctx.beginPath();
            ctx.arc(gx, gy, gr, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = prev.valid ? '#7cf5a5' : '#ff5252';
            ctx.lineWidth = 2;
            ctx.stroke();

            if (prev.valid && state.actionMode !== 'charge') {
              const firstRanged = selectedOp.template.weapons.find((w) => w.type === 'ranged');
              if (firstRanged) {
                const ghostShooter: OperativeInstance = {
                  ...selectedOp,
                  x: prev.destX,
                  y: prev.destY,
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
                    state.zoneTokens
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
            if (prev.climbPenaltyInches > 0) tags.push(`含攀爬${prev.climbPenaltyInches}"`);
            if (prev.onVantage) tags.push('▲制高点');
            if (prev.inCoverFromEnemies > 0) tags.push('🛡️掩体');
            if (prev.inStorm) tags.push('❄️风暴内');
            if (prev.contestedObjectives.length > 0)
              tags.push(`🚩点${prev.contestedObjectives.join('')}`);

            const labelText = prev.valid
              ? tags.join(' · ')
              : prev.reasonIfInvalid || `${prev.totalInches}" 超距`;

            ctx.font = 'bold 11px sans-serif';
            const tw = ctx.measureText(labelText).width + 14;
            const bx = Math.max(6, Math.min(CANVAS_W - tw - 6, gx - tw / 2));
            const by = Math.max(22, gy - gr - 12);

            ctx.fillStyle = 'rgba(20, 24, 30, 0.92)';
            ctx.fillRect(bx, by - 16, tw, 20);
            ctx.strokeStyle = prev.valid ? '#ffe066' : '#ff5252';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(bx, by - 16, tw, 20);
            ctx.fillStyle = prev.valid ? '#fff3c4' : '#ff9e9e';
            ctx.textAlign = 'left';
            ctx.fillText(labelText, bx + 7, by - 2);
            ctx.restore();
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
                state.zoneTokens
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

              if (hoveredOpId === en.uid) {
                const msg = tp.valid
                  ? `🎯 ${tp.distanceInches}" · ${tp.coachTip}`
                  : `🔒 ${tp.blockedReason}`;
                ctx.font = 'bold 11px sans-serif';
                const mw = Math.min(CANVAS_W - 16, ctx.measureText(msg).width + 16);
                const mx = Math.max(8, Math.min(CANVAS_W - mw - 8, ex - mw / 2));
                const my = Math.max(26, ey - er - 14);
                ctx.fillStyle = 'rgba(18, 22, 28, 0.94)';
                ctx.fillRect(mx, my - 18, mw, 22);
                ctx.strokeStyle = tp.valid ? '#5ce1ff' : '#ff6b6b';
                ctx.lineWidth = 1.5;
                ctx.strokeRect(mx, my - 18, mw, 22);
                ctx.fillStyle = tp.valid ? '#d9f8ff' : '#ffb8b8';
                ctx.textAlign = 'left';
                ctx.fillText(msg, mx + 8, my - 3, mw - 16);
              }
              ctx.restore();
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
            if (state.actionMode === 'place_eq_barricade') {
              ctx.fillStyle = 'rgba(255, 224, 130, 0.45)';
              ctx.strokeStyle = '#ffd54f';
              ctx.lineWidth = 2;
              ctx.fillRect(hx - 21, hy - 8, 42, 16);
              ctx.strokeRect(hx - 21, hy - 8, 42, 16);
              previewLabel = `🛡️防弹路障盾 (永久轻掩体) · ${clamped.dist.toFixed(1)}"/2"`;
            } else {
              let previewR = 2.3 * PX_PER_INCH;
              let ringCol = '#7ce8ff';
              if (state.actionMode === 'throw_smoke') {
                previewR = 2.5 * PX_PER_INCH;
                ringCol = '#e2ecf5';
                previewLabel = `💨烟雾雷 R2.5" (穿过遮蔽防暴击) · ${clamped.dist.toFixed(1)}"/6"`;
              } else if (state.actionMode === 'throw_eq_frag') {
                previewR = 2.3 * PX_PER_INCH;
                ringCol = '#ff9800';
                previewLabel = `💣破片手雷 R2.3" (3~5范围伤) · ${clamped.dist.toFixed(1)}"/6"`;
              } else if (uaDef) {
                if (uaDef.effectType === 'place_mine') {
                  previewR = 1.8 * PX_PER_INCH;
                  ringCol = '#ffb74d';
                  previewLabel = `⚡电磁诡雷 R1.8" (敌入4~6伤 & -1AP) · ${clamped.dist.toFixed(1)}"/${castRangeInches ?? 4}"`;
                } else if (uaDef.effectType === 'move_storm') {
                  previewR = 6 * PX_PER_INCH;
                  ringCol = '#7ce8ff';
                  previewLabel = `❄️元素风暴 R6" (隐蔽冲锋+致命5+) · ${clamped.dist.toFixed(1)}"/${castRangeInches ?? 18}"`;
                } else if (uaDef.effectType === 'place_contagion') {
                  previewR = 3.5 * PX_PER_INCH;
                  ringCol = '#b2ff59';
                  previewLabel = `☣️腐蝇毒云 R3.5" (+3HP & 毒雾遮蔽)`;
                } else if (uaDef.effectType === 'aoe_attack') {
                  previewR = 2.4 * PX_PER_INCH;
                  ringCol = '#ff9800';
                  previewLabel = `💣${uaDef.name} R2.4" (3~5爆破伤) · ${clamped.dist.toFixed(1)}"/${castRangeInches ?? 6}"`;
                } else {
                  previewR = 1.2 * PX_PER_INCH;
                  ringCol = '#69f0ae';
                  previewLabel = `⚡${uaDef.name} · 点击目标释放`;
                }
              }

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
              ctx.font = 'bold 11px sans-serif';
              const lw = Math.min(CANVAS_W - 14, ctx.measureText(previewLabel).width + 14);
              const lx = Math.max(7, Math.min(CANVAS_W - lw - 7, hx - lw / 2));
              const ly = Math.max(24, hy - 22);
              ctx.fillStyle = 'rgba(18, 22, 30, 0.94)';
              ctx.fillRect(lx, ly - 17, lw, 20);
              ctx.strokeStyle = '#ffd54f';
              ctx.lineWidth = 1.4;
              ctx.strokeRect(lx, ly - 17, lw, 20);
              ctx.fillStyle = '#fff5cc';
              ctx.textAlign = 'left';
              ctx.fillText(previewLabel, lx + 7, ly - 3, lw - 14);
            }
          }
          ctx.restore();
        }
      }

      // 8. Render All Alive Operatives
      const aliveOps = state.operatives
        .filter((o) => o.hp > 0)
        .sort((a, b) => a.y - b.y);

      const animFrame: 0 | 1 = Math.floor(now / 520) % 2 === 0 ? 0 : 1;

      for (const op of aliveOps) {
        const ox = Math.round(op.x * PX_PER_INCH);
        const oy = Math.round(op.y * PX_PER_INCH);
        const baseR = Math.round(getBaseRadiusInches(op.template.baseSize) * PX_PER_INCH);
        const isSelected = op.uid === state.selectedOperativeId;

        ctx.save();
        if (isSelected) {
          ctx.fillStyle = op.isCounteracting
            ? 'rgba(124, 232, 255, 0.34)'
            : 'rgba(255, 220, 85, 0.28)';
          ctx.beginPath();
          ctx.arc(ox, oy + 4, baseR + 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = op.isCounteracting ? '#7ce8ff' : '#ffd54f';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else {
          ctx.strokeStyle =
            op.side === 'player'
              ? op.activatedThisTurn
                ? 'rgba(85, 145, 225, 0.45)'
                : '#4da3ff'
              : op.activatedThisTurn
              ? 'rgba(215, 95, 85, 0.45)'
              : '#ff6b63';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(
            ox,
            oy + 5,
            op.template.baseSize === '60x35mm' ? baseR + 4 : baseR + 1,
            Math.round(baseR * 0.65),
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
        }

        const spriteCanvas = getOperativePixelCanvas(
          op.template,
          false,
          op.activatedThisTurn && !op.isCounteracting ? 0 : animFrame
        );
        const drawSize = 44;

        if (op.activatedThisTurn && !isSelected && !op.isCounteracting) {
          ctx.globalAlpha = 0.72;
        }
        if (op.hitFlashUntil && op.hitFlashUntil > now) {
          ctx.filter = 'brightness(2.2)';
        }

        if (op.facing === 'left') {
          ctx.save();
          ctx.translate(ox, oy - 12);
          ctx.scale(-1, 1);
          ctx.drawImage(spriteCanvas, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          ctx.restore();
        } else {
          ctx.drawImage(
            spriteCanvas,
            ox - drawSize / 2,
            oy - 12 - drawSize / 2,
            drawSize,
            drawSize
          );
        }
        ctx.filter = 'none';
        ctx.globalAlpha = 1;

        // HP Bar
        const barW = 34;
        const barH = 5;
        const barX = ox - barW / 2;
        const barY = oy + 11;
        ctx.fillStyle = '#14171d';
        ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
        const hpRatio = Math.max(0, op.hp / op.maxHp);
        ctx.fillStyle =
          op.side === 'player'
            ? hpRatio > 0.45
              ? '#43d97b'
              : '#ffb74d'
            : '#ef5350';
        ctx.fillRect(barX, barY, Math.round(barW * hpRatio), barH);

        // KT Order Token Badge
        const tokX = ox + 17;
        const tokY = oy + 2;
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

        // AP Pips
        if ((!op.activatedThisTurn || op.isCounteracting) && op.ap > 0) {
          for (let p = 0; p < op.ap; p++) {
            ctx.fillStyle = op.isCounteracting
              ? '#7ce8ff'
              : op.side === 'player'
              ? '#5ce1ff'
              : '#ffd54f';
            ctx.fillRect(ox - 16 + p * 6, oy - 34, 4, 4);
            ctx.strokeStyle = '#12151a';
            ctx.lineWidth = 1;
            ctx.strokeRect(ox - 16 + p * 6, oy - 34, 4, 4);
          }
        }

        // Overhead Status Tags
        if (op.onGuard) {
          ctx.fillStyle = '#ffb74d';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('👁️警戒', ox, oy - 38);
        } else if (op.markerlights > 0) {
          ctx.fillStyle = '#ffeb3b';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`🎯×${op.markerlights}`, ox, oy - 38);
        } else if (op.omnispexScanned) {
          ctx.fillStyle = '#69f0ae';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('👁️锁定', ox, oy - 38);
        } else if (op.obscuredBuff) {
          ctx.fillStyle = '#80d8ff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('❄️帷幕', ox, oy - 38);
        }

        ctx.restore();
      }

      // 9. Transient Combat Effects
      for (const fx of state.effects) {
        const age = now - fx.createdAt;
        if (age > 1100) continue;
        const t = age / 1100;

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
          ctx.moveTo(fx.x * PX_PER_INCH, fx.y * PX_PER_INCH - 10);
          ctx.lineTo(fx.targetX * PX_PER_INCH, fx.targetY * PX_PER_INCH - 10);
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
          const cy = fx.y * PX_PER_INCH - 10;
          ctx.beginPath();
          ctx.moveTo(cx - 16, cy - 16);
          ctx.lineTo(cx + 16, cy + 16);
          ctx.moveTo(cx + 16, cy - 16);
          ctx.lineTo(cx - 16, cy + 16);
          ctx.stroke();
        }

        if (fx.text) {
          ctx.globalAlpha = Math.max(0, 1 - t * 0.9);
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          const fxX = fx.x * PX_PER_INCH;
          const fxY = fx.y * PX_PER_INCH - 24 - t * 24;
          ctx.fillStyle = '#12151c';
          ctx.fillText(fx.text, fxX + 1, fxY + 1);
          ctx.fillStyle = fx.color;
          ctx.fillText(fx.text, fxX, fxY);
        }
        ctx.restore();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  });

  return (
    <div className={`killzone-canvas-wrap ${zoomed ? 'zoomed-stage' : ''}`}>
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
                👁️全部光环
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
                    ? '❄️我方风暴 ⓘ'
                    : '❄️敌方风暴 ⓘ'
                  : z.type === 'contagion'
                  ? '☣️DG毒云 ⓘ'
                  : z.type === 'smoke'
                  ? '💨战术浓烟 ⓘ'
                  : '⚡电磁诡雷 ⓘ'}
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

      <button
        type="button"
        className="canvas-zoom-toggle"
        onClick={() => setZoomed((z) => !z)}
        title="切换全局视野与像素细节放大视角"
      >
        {zoomed ? '🔍 1.0x 全局' : '🔍 放大细节'}
      </button>
      <canvas
        ref={canvasRef}
        id="killzone-canvas"
        width={CANVAS_W}
        height={CANVAS_H}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => {
          setHoverInches(null);
          setHoveredOpId(null);
        }}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className="killzone-canvas"
      />
    </div>
  );
};
