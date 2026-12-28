/**
 * 1:1 True-Scale Top-Down Tactical Token Renderer & Clean Geometric Legend Map.
 *
 * Inspired by clean tabletop schematic conventions (killteam.cn map-legend aesthetic):
 * - Zero vertical standee protrusion so back-row operatives are never occluded.
 * - Exact millimeter base footprint (25mm / 28mm / 32mm / 40mm / 60x35mm oval).
 * - Crisp vector HP arc gauge, Engage/Conceal stance rim, 2F floor badge, callsign,
 *   AP pips, and target brackets — with zero decorative emoji clutter.
 *
 * Compliant with WX-01 (platformStorage) and WX-06 (no raw document.createElement('canvas')).
 */

import type {
  BaseSize,
  FloorViewMode,
  KillzoneMap,
  OperativeInstance,
} from '../types/game';
import { getBaseRadiusInches, getOperativeFloor } from '../engine/geometry';
import { platformStorage } from '../platform';
import { getOperativeBoardSprite } from './pixelSprites';

export type PieceRenderStyle = 'token' | 'chibi';

export const PIECE_RENDER_STYLE_STORAGE_KEY = 'kt_piece_style_v4';

const TACTICAL_UI_FONT =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", system-ui, -apple-system, sans-serif';

export interface TacticalTokenDrawOptions {
  isSelected: boolean;
  isHovered: boolean;
  skinId?: string;
  posOverride?: { x: number; y: number };
  shootableReticle?: boolean;
  chargeableReticle?: boolean;
  fightableReticle?: boolean;
}

export function readSavedPieceRenderStyle(): PieceRenderStyle {
  try {
    const saved = platformStorage.getItem(PIECE_RENDER_STYLE_STORAGE_KEY);
    if (saved === 'chibi') return 'chibi';
    return 'token';
  } catch {
    return 'token';
  }
}

export function savePieceRenderStyle(style: PieceRenderStyle): void {
  try {
    platformStorage.setItem(
      PIECE_RENDER_STYLE_STORAGE_KEY,
      style === 'chibi' ? 'chibi' : 'token'
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getTokenBaseRadiiPx(
  baseSize: BaseSize,
  pxPerInch: number
): { rx: number; ry: number } {
  if (baseSize === '60x35mm') {
    return {
      rx: 1.18 * pxPerInch,
      ry: 0.69 * pxPerInch,
    };
  }
  const r = getBaseRadiusInches(baseSize) * pxPerInch;
  return { rx: r, ry: r };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }
}

function drawCornerStencilTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  textColor: string,
  borderColor: string,
  fontSize = 8.5
): void {
  ctx.save();
  ctx.font = `700 ${fontSize}px ${TACTICAL_UI_FONT}`;
  const tw = ctx.measureText(text).width;
  const padX = 4;
  const boxW = Math.ceil(tw + padX * 2);
  const boxH = Math.ceil(fontSize + 4.5);

  ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
  ctx.fillRect(x, y, boxW, boxH);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, boxW - 1, boxH - 1);

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + boxW / 2, y + boxH / 2 + 0.5);
  ctx.restore();
}

export function drawLegendKillzoneTerrain(
  sCtx: CanvasRenderingContext2D,
  kz: KillzoneMap,
  curViewMode: FloorViewMode,
  canvasW: number,
  canvasH: number,
  pxPerInch: number,
  renderScale: number
): void {
  sCtx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  sCtx.imageSmoothingEnabled = true;

  // 1. Dark sci-fi tactical terminal board background
  sCtx.fillStyle = '#0d1522';
  sCtx.fillRect(0, 0, canvasW, canvasH);

  // Subtle deployment zone washes (North enemy 0..4", South player 26..30")
  const dzDepthPx = 4 * pxPerInch;
  sCtx.fillStyle = 'rgba(244, 63, 94, 0.045)';
  sCtx.fillRect(0, 0, canvasW, dzDepthPx);
  sCtx.fillStyle = 'rgba(56, 189, 248, 0.045)';
  sCtx.fillRect(0, canvasH - dzDepthPx, canvasW, dzDepthPx);

  // 2. Subtle 1" tactical coordinate grid
  sCtx.save();
  sCtx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
  sCtx.lineWidth = 1;
  for (let gx = 1; gx < kz.boardWidth; gx += 1) {
    const x = Math.round(gx * pxPerInch) + 0.5;
    sCtx.beginPath();
    sCtx.moveTo(x, 0);
    sCtx.lineTo(x, canvasH);
    sCtx.stroke();
  }
  for (let gy = 1; gy < kz.boardHeight; gy += 1) {
    const y = Math.round(gy * pxPerInch) + 0.5;
    sCtx.beginPath();
    sCtx.moveTo(0, y);
    sCtx.lineTo(canvasW, y);
    sCtx.stroke();
  }
  sCtx.restore();

  // 3. Deployment 4" zone dashed lines & center midline
  sCtx.save();
  sCtx.setLineDash([6, 5]);
  sCtx.lineWidth = 1.4;

  // North enemy 4" line
  sCtx.strokeStyle = 'rgba(244, 63, 94, 0.22)';
  sCtx.beginPath();
  sCtx.moveTo(0, dzDepthPx);
  sCtx.lineTo(canvasW, dzDepthPx);
  sCtx.stroke();

  // South player 4" line
  sCtx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  sCtx.beginPath();
  sCtx.moveTo(0, canvasH - dzDepthPx);
  sCtx.lineTo(canvasW, canvasH - dzDepthPx);
  sCtx.stroke();

  // Center midline (15")
  sCtx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  sCtx.setLineDash([4, 6]);
  sCtx.beginPath();
  sCtx.moveTo(0, canvasH / 2);
  sCtx.lineTo(canvasW, canvasH / 2);
  sCtx.stroke();
  sCtx.restore();

  // 4. 2" perimeter ruler tick marks & clean major coordinate ticks
  sCtx.save();
  sCtx.font = `700 8.5px ${TACTICAL_UI_FONT}`;
  sCtx.textBaseline = 'middle';
  for (let inch = 2; inch < kz.boardHeight; inch += 2) {
    const py = Math.round(inch * pxPerInch) + 0.5;
    const isMajor = inch % 4 === 0;
    const tickLen = isMajor ? 6 : 3.5;
    sCtx.fillStyle = isMajor
      ? 'rgba(148, 163, 184, 0.55)'
      : 'rgba(148, 163, 184, 0.28)';
    sCtx.fillRect(0, py - 0.5, tickLen, 1);
    sCtx.fillRect(canvasW - tickLen, py - 0.5, tickLen, 1);
    if (isMajor) {
      sCtx.fillStyle = 'rgba(148, 163, 184, 0.62)';
      sCtx.textAlign = 'left';
      sCtx.fillText(`${inch}"`, 8, py + 0.5);
    }
  }
  for (let inch = 2; inch < kz.boardWidth; inch += 2) {
    const px = Math.round(inch * pxPerInch) + 0.5;
    const isMajor = inch % 4 === 0;
    const tickLen = isMajor ? 5 : 3;
    sCtx.fillStyle = isMajor
      ? 'rgba(148, 163, 184, 0.48)'
      : 'rgba(148, 163, 184, 0.24)';
    sCtx.fillRect(px - 0.5, 0, 1, tickLen);
    sCtx.fillRect(px - 0.5, canvasH - tickLen, 1, tickLen);
    if (curViewMode === 'layer_debug' && isMajor) {
      sCtx.fillStyle = 'rgba(56, 189, 248, 0.72)';
      sCtx.textAlign = 'center';
      sCtx.fillText(`${inch}"`, px, 11);
    }
  }
  sCtx.restore();

  // Optional debug grid highlight
  if (curViewMode === 'layer_debug') {
    sCtx.save();
    sCtx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    sCtx.lineWidth = 1;
    for (let gx = 2; gx < kz.boardWidth; gx += 2) {
      sCtx.beginPath();
      sCtx.moveTo(gx * pxPerInch, 0);
      sCtx.lineTo(gx * pxPerInch, canvasH);
      sCtx.stroke();
    }
    for (let gy = 2; gy < kz.boardHeight; gy += 2) {
      sCtx.beginPath();
      sCtx.moveTo(0, gy * pxPerInch);
      sCtx.lineTo(canvasW, gy * pxPerInch);
      sCtx.stroke();
    }
    sCtx.restore();
  }

  // 5. Render Clean Geometric Legend Terrains (vantage -> obscuring -> light -> heavy/wall -> door)
  const sortedTerrains = [...kz.terrains].sort((a, b) => {
    const rank = (trait: string) =>
      trait === 'vantage'
        ? 0
        : trait === 'obscuring'
        ? 1
        : trait === 'light'
        ? 2
        : trait === 'heavy' || trait === 'wall'
        ? 3
        : 4;
    return rank(a.trait) - rank(b.trait);
  });

  for (const t of sortedTerrains) {
    const tx = Math.round(t.x * pxPerInch);
    const ty = Math.round(t.y * pxPerInch);
    const tw = Math.max(4, Math.round(t.width * pxPerInch));
    const th = Math.max(4, Math.round(t.height * pxPerInch));

    if (t.trait === 'vantage') {
      sCtx.save();
      if (curViewMode === 'floor_1') {
        sCtx.fillStyle = '#131d2d';
        sCtx.fillRect(tx, ty, tw, th);
        sCtx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
        sCtx.lineWidth = 1.6;
        sCtx.setLineDash([5, 4]);
        sCtx.strokeRect(tx + 0.8, ty + 0.8, tw - 1.6, th - 1.6);
        sCtx.setLineDash([]);
        drawCornerStencilTag(sCtx, tx + 4, ty + 4, '1F室内', '#7dd3fc', 'rgba(56, 189, 248, 0.55)');
      } else {
        // Deck fill
        sCtx.fillStyle = '#192536';
        sCtx.fillRect(tx, ty, tw, th);

        // Subtle tactical deck decking lines
        sCtx.strokeStyle = 'rgba(245, 158, 11, 0.1)';
        sCtx.lineWidth = 1;
        for (let gx = tx + 10; gx < tx + tw - 4; gx += 12) {
          sCtx.beginPath();
          sCtx.moveTo(gx, ty + 4);
          sCtx.lineTo(gx, ty + th - 4);
          sCtx.stroke();
        }

        // Outer border + stepped inner contour border (#f59e0b, 1.6px)
        sCtx.strokeStyle = curViewMode === 'floor_2' ? '#fbbf24' : '#f59e0b';
        sCtx.lineWidth = curViewMode === 'floor_2' ? 2.2 : 1.6;
        sCtx.strokeRect(tx + 0.8, ty + 0.8, tw - 1.6, th - 1.6);

        if (tw >= 18 && th >= 18) {
          sCtx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
          sCtx.lineWidth = 1;
          sCtx.strokeRect(tx + 4.5, ty + 4.5, tw - 9, th - 9);
        }

        // Crisp ladder rungs on t.ladderSide
        const side = t.ladderSide ?? 'left';
        sCtx.strokeStyle = '#fbbf24';
        sCtx.fillStyle = '#0b111d';
        sCtx.lineWidth = 1.4;
        if (side === 'left' || side === 'right') {
          const lx = side === 'right' ? tx + tw - 9 : tx + 2;
          const lh = Math.min(th - 8, 28);
          const ly = ty + Math.round((th - lh) / 2);
          sCtx.fillRect(lx, ly, 7, lh);
          sCtx.beginPath();
          sCtx.moveTo(lx + 0.8, ly);
          sCtx.lineTo(lx + 0.8, ly + lh);
          sCtx.moveTo(lx + 6.2, ly);
          sCtx.lineTo(lx + 6.2, ly + lh);
          for (let ry = ly + 3; ry <= ly + lh - 3; ry += 5) {
            sCtx.moveTo(lx + 0.8, ry);
            sCtx.lineTo(lx + 6.2, ry);
          }
          sCtx.stroke();
        } else {
          const lw = Math.min(tw - 8, 28);
          const lx = tx + Math.round((tw - lw) / 2);
          const ly = side === 'south' ? ty + th - 9 : ty + 2;
          sCtx.fillRect(lx, ly, lw, 7);
          sCtx.beginPath();
          sCtx.moveTo(lx, ly + 0.8);
          sCtx.lineTo(lx + lw, ly + 0.8);
          sCtx.moveTo(lx, ly + 6.2);
          sCtx.lineTo(lx + lw, ly + 6.2);
          for (let rx = lx + 3; rx <= lx + lw - 3; rx += 5) {
            sCtx.moveTo(rx, ly + 0.8);
            sCtx.lineTo(rx, ly + 6.2);
          }
          sCtx.stroke();
        }

        // Clean typographic corner tag: 1F/2F高台 (zero emojis)
        drawCornerStencilTag(
          sCtx,
          tx + 4,
          ty + 4,
          '1F/2F高台',
          '#fde68a',
          'rgba(245, 158, 11, 0.72)',
          8.2
        );
      }
      sCtx.restore();
    } else if (t.trait === 'obscuring') {
      sCtx.save();
      sCtx.fillStyle = 'rgba(56, 189, 248, 0.11)';
      sCtx.fillRect(tx, ty, tw, th);
      sCtx.strokeStyle = '#38bdf8';
      sCtx.lineWidth = 1.4;
      sCtx.setLineDash([5, 4]);
      sCtx.strokeRect(tx + 0.7, ty + 0.7, tw - 1.4, th - 1.4);
      sCtx.setLineDash([]);
      if (tw >= 32 && th >= 16) {
        drawCornerStencilTag(sCtx, tx + 4, ty + 4, '遮蔽区', '#7dd3fc', 'rgba(56, 189, 248, 0.6)', 8);
      }
      sCtx.restore();
    } else if (t.trait === 'light') {
      sCtx.save();
      sCtx.fillStyle = '#162334';
      sCtx.fillRect(tx, ty, tw, th);

      // Base slate border
      sCtx.strokeStyle = '#64748b';
      sCtx.lineWidth = 1.5;
      sCtx.strokeRect(tx + 0.75, ty + 0.75, tw - 1.5, th - 1.5);

      // Crisp #38bdf8 tactical corner brackets
      const br = Math.min(6, Math.floor(Math.min(tw, th) * 0.4));
      sCtx.strokeStyle = '#38bdf8';
      sCtx.lineWidth = 1.5;
      sCtx.beginPath();
      // Top-left
      sCtx.moveTo(tx + 0.75, ty + br);
      sCtx.lineTo(tx + 0.75, ty + 0.75);
      sCtx.lineTo(tx + br, ty + 0.75);
      // Top-right
      sCtx.moveTo(tx + tw - br, ty + 0.75);
      sCtx.lineTo(tx + tw - 0.75, ty + 0.75);
      sCtx.lineTo(tx + tw - 0.75, ty + br);
      // Bottom-left
      sCtx.moveTo(tx + 0.75, ty + th - br);
      sCtx.lineTo(tx + 0.75, ty + th - 0.75);
      sCtx.lineTo(tx + br, ty + th - 0.75);
      // Bottom-right
      sCtx.moveTo(tx + tw - br, ty + th - 0.75);
      sCtx.lineTo(tx + tw - 0.75, ty + th - 0.75);
      sCtx.lineTo(tx + tw - 0.75, ty + th - br);
      sCtx.stroke();

      // Compact stencil '轻'
      if (tw >= 14 && th >= 12) {
        sCtx.font = `800 8.5px ${TACTICAL_UI_FONT}`;
        sCtx.fillStyle = '#7dd3fc';
        sCtx.textAlign = 'center';
        sCtx.textBaseline = 'middle';
        sCtx.fillText('轻', tx + Math.min(tw / 2, 10), ty + Math.min(th / 2, 9));
      }
      sCtx.restore();
    } else if (t.trait === 'heavy' || t.trait === 'wall') {
      sCtx.save();
      sCtx.fillStyle = '#1b2638';
      sCtx.fillRect(tx, ty, tw, th);

      // Clipped 45-degree diagonal tactical hatch lines
      sCtx.save();
      sCtx.beginPath();
      sCtx.rect(tx + 1, ty + 1, Math.max(0, tw - 2), Math.max(0, th - 2));
      sCtx.clip();
      sCtx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      sCtx.lineWidth = 1;
      const diagSpan = tw + th;
      for (let d = -th; d <= diagSpan; d += 7) {
        sCtx.beginPath();
        sCtx.moveTo(tx + d, ty);
        sCtx.lineTo(tx + d - th, ty + th);
        sCtx.stroke();
      }
      sCtx.restore();

      // 2px crisp #94a3b8 armor border
      sCtx.strokeStyle = '#94a3b8';
      sCtx.lineWidth = 2;
      sCtx.strokeRect(tx + 1, ty + 1, Math.max(1, tw - 2), Math.max(1, th - 2));

      // Subtle inner bulkhead line for impassable walls
      if (t.trait === 'wall' && tw >= 10 && th >= 10) {
        sCtx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
        sCtx.lineWidth = 1;
        sCtx.strokeRect(tx + 3.5, ty + 3.5, Math.max(1, tw - 7), Math.max(1, th - 7));
      }

      // Compact corner stencil '重'
      if (tw >= 14 && th >= 12) {
        sCtx.font = `800 8.5px ${TACTICAL_UI_FONT}`;
        sCtx.fillStyle = '#e2e8f0';
        sCtx.textAlign = 'center';
        sCtx.textBaseline = 'middle';
        sCtx.fillText('重', tx + Math.min(tw / 2, 10), ty + Math.min(th / 2, 9));
      }
      sCtx.restore();
    } else if (t.trait === 'door') {
      sCtx.save();
      if (t.isOpen) {
        sCtx.fillStyle = 'rgba(16, 185, 129, 0.14)';
        sCtx.fillRect(tx, ty, tw, th);
        sCtx.strokeStyle = '#10b981';
        sCtx.lineWidth = 1.6;
        sCtx.setLineDash([4, 3]);
        sCtx.strokeRect(tx + 0.8, ty + 0.8, tw - 1.6, th - 1.6);
        sCtx.setLineDash([]);
      } else {
        sCtx.fillStyle = '#be123c';
        sCtx.fillRect(tx, ty, tw, th);
        sCtx.strokeStyle = '#fda4af';
        sCtx.lineWidth = 1.4;
        sCtx.strokeRect(tx + 0.7, ty + 0.7, tw - 1.4, th - 1.4);
        // Center armored bulkhead latch line
        sCtx.strokeStyle = '#0b111d';
        sCtx.lineWidth = 1.6;
        sCtx.beginPath();
        if (tw >= th) {
          sCtx.moveTo(tx + 3, ty + th / 2);
          sCtx.lineTo(tx + tw - 3, ty + th / 2);
        } else {
          sCtx.moveTo(tx + tw / 2, ty + 3);
          sCtx.lineTo(tx + tw / 2, ty + th - 3);
        }
        sCtx.stroke();
      }
      sCtx.restore();
    }
  }
}

function drawTargetReticleBrackets(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  extraPad = 4
): void {
  const bx = rx + extraPad;
  const by = ry + extraPad;
  const arm = Math.max(4, Math.min(7, Math.min(rx, ry) * 0.42));

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const px = cx + sx * bx;
    const py = cy + sy * by;
    ctx.beginPath();
    ctx.moveTo(px - sx * arm, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py - sy * arm);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawTacticalTokenOperative(
  ctx: CanvasRenderingContext2D,
  op: OperativeInstance,
  killzone: KillzoneMap,
  pxPerInch: number,
  opts: TacticalTokenDrawOptions
): void {
  const worldX = opts.posOverride ? opts.posOverride.x : op.x;
  const worldY = opts.posOverride ? opts.posOverride.y : op.y;
  const cx = Math.round(worldX * pxPerInch);
  const cy = Math.round(worldY * pxPerInch);
  const { rx, ry } = getTokenBaseRadiiPx(op.template.baseSize, pxPerInch);
  const opFloor = getOperativeFloor(op, killzone);
  const teamColor = op.side === 'player' ? '#38bdf8' : '#f43f5e';
  const isDone = op.activatedThisTurn && !op.isCounteracting;
  const baseAlpha = isDone && !opts.isSelected ? 0.62 : 1.0;

  ctx.save();
  ctx.globalAlpha *= baseAlpha;

  // 1. Target reticles (clean vector brackets around disc)
  if (opts.fightableReticle) {
    drawTargetReticleBrackets(ctx, cx, cy, rx, ry, '#f43f5e', 5);
  } else {
    if (opts.shootableReticle) {
      drawTargetReticleBrackets(ctx, cx, cy, rx, ry, '#34d399', 4.5);
    }
    if (opts.chargeableReticle) {
      drawTargetReticleBrackets(
        ctx,
        cx,
        cy,
        rx,
        ry,
        '#f59e0b',
        opts.shootableReticle ? 7.5 : 4.5
      );
    }
  }

  // 2. Selection / Hover outer ring
  if (opts.isSelected) {
    ctx.save();
    ctx.strokeStyle = op.isCounteracting ? '#38bdf8' : '#fbbf24';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 3.2, ry + 3.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (opts.isHovered) {
    ctx.save();
    ctx.strokeStyle = op.side === 'player' ? '#7dd3fc' : '#fda4af';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 2.4, ry + 2.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Dark obsidian disc interior (#0b111d)
  ctx.fillStyle = '#0b111d';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4. Circular/oval-clipped head/bust portrait inside 76% of the disc diameter
  const clipRx = rx * 0.76;
  const clipRy = ry * 0.76;
  try {
    const spriteInfo = getOperativeBoardSprite(op.template, 0, 3, opts.skinId);
    const sCanvas = spriteInfo.canvas;
    if (sCanvas && sCanvas.width > 0 && sCanvas.height > 0) {
      const sw = sCanvas.width;
      const sh = sCanvas.height;
      // Crop upper head/bust region (top 68% of sprite height) centered horizontally
      const cropH = Math.max(1, Math.round(sh * 0.68));
      const cropW = Math.min(sw, Math.max(1, Math.round(cropH * (clipRx / Math.max(1, clipRy)))));
      const cropX = Math.max(0, Math.round((sw - cropW) / 2));
      const cropY = 0;

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, clipRx, clipRy, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;

      const destW = clipRx * 2.04;
      const destH = clipRy * 2.04;
      if (op.facing === 'left') {
        ctx.translate(cx, cy);
        ctx.scale(-1, 1);
        ctx.drawImage(
          sCanvas,
          cropX,
          cropY,
          cropW,
          cropH,
          -destW / 2,
          -destH / 2,
          destW,
          destH
        );
      } else {
        ctx.drawImage(
          sCanvas,
          cropX,
          cropY,
          cropW,
          cropH,
          cx - destW / 2,
          cy - destH / 2,
          destW,
          destH
        );
      }

      // Subtle dark bottom scrim for crisp lower-rim typography
      ctx.fillStyle = 'rgba(11, 17, 29, 0.36)';
      ctx.fillRect(cx - clipRx, cy + clipRy * 0.25, clipRx * 2, clipRy * 0.8);
      ctx.restore();
    }
  } catch {
    // Fallback to clean colored core pip if offscreen sprite cannot be read
    ctx.fillStyle = op.template.primaryColor || teamColor;
    ctx.beginPath();
    ctx.ellipse(cx, cy, clipRx * 0.65, clipRy * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hit flash inside disc
  if (op.hitFlashUntil && op.hitFlashUntil > Date.now()) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 5. Crisp 2.5px HP Arc Gauge around inner perimeter
  const hpRx = Math.max(4, rx - 3);
  const hpRy = Math.max(4, ry - 3);
  const hpRatio = Math.max(0, Math.min(1, op.hp / Math.max(1, op.maxHp)));
  const hpColor =
    hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#f59e0b' : '#ef4444';

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(cx, cy, hpRx, hpRy, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (hpRatio > 0) {
    ctx.strokeStyle = hpColor;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(
      cx,
      cy,
      hpRx,
      hpRy,
      0,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * hpRatio
    );
    ctx.stroke();
  }
  ctx.restore();

  // 6. Team & Order Stance Rim (Engage solid + 4 crosshair ticks + 12 o'clock amber pip; Conceal [5,3] dashed + stealth bar)
  ctx.save();
  ctx.strokeStyle = teamColor;
  if (op.order === 'engage') {
    ctx.lineWidth = 2.2;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 4 sharp tactical crosshair ticks
    const tick = 3.2;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - rx - tick, cy);
    ctx.lineTo(cx - rx + 1.5, cy);
    ctx.moveTo(cx + rx - 1.5, cy);
    ctx.lineTo(cx + rx + tick, cy);
    ctx.moveTo(cx, cy - ry - tick);
    ctx.lineTo(cx, cy - ry + 1.5);
    ctx.moveTo(cx, cy + ry - 1.5);
    ctx.lineTo(cx, cy + ry + tick);
    ctx.stroke();

    // Amber accent pip at 12 o'clock (#f59e0b)
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry - 4.2);
    ctx.lineTo(cx + 3.4, cy - ry + 1.4);
    ctx.lineTo(cx - 3.4, cy - ry + 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Conceal segmented [5, 3] stealth dashed outer ring
    ctx.lineWidth = 2.0;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Slate-cyan stealth bar at 12 o'clock
    ctx.fillStyle = '#090d16';
    ctx.fillRect(cx - 5.5, cy - ry - 2.6, 11, 4.4);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - 4.5, cy - ry - 1.6, 9, 2.4);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(cx - 5.5, cy - ry - 2.6, 11, 4.4);
  }
  ctx.restore();

  // 7. Crisp ✓ done pip on upper-left rim when activatedThisTurn
  if (isDone) {
    const doneX = cx - rx * 0.76;
    const doneY = cy - ry * 0.74;
    ctx.save();
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(doneX, doneY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = `800 7.5px ${TACTICAL_UI_FONT}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✓', doneX, doneY + 0.5);
    ctx.restore();
  }

  // 8. Crisp tiny 2F corner badge on upper-right rim (#f59e0b border, #090d16 fill)
  if (opFloor === 2) {
    const badgeW = 15;
    const badgeH = 10;
    const bx = cx + rx * 0.76 - badgeW / 2;
    const by = cy - ry * 0.76 - badgeH / 2;
    ctx.save();
    drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, 2.5);
    ctx.fillStyle = '#090d16';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.font = `800 7.5px ${TACTICAL_UI_FONT}`;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('2F', bx + badgeW / 2, by + badgeH / 2 + 0.4);
    ctx.restore();
  }

  // 9. AP Pips tucked neatly right above lower callsign rim
  if ((!op.activatedThisTurn || op.isCounteracting) && op.ap > 0) {
    const pipSize = 3.2;
    const pipGap = 1.8;
    const totalW = op.ap * pipSize + (op.ap - 1) * pipGap;
    const startX = cx - totalW / 2;
    const pipY = cy + ry - 8.5;
    ctx.save();
    for (let i = 0; i < op.ap; i += 1) {
      const px = startX + i * (pipSize + pipGap);
      ctx.fillStyle = op.isCounteracting
        ? '#38bdf8'
        : op.side === 'player'
        ? '#38bdf8'
        : '#fbbf24';
      ctx.fillRect(px, pipY, pipSize, pipSize);
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(px, pipY, pipSize, pipSize);
    }
    ctx.restore();
  }

  // 10. Compact typographic callsign right on lower rim
  const callsign = op.template.shortName.slice(0, 4);
  ctx.save();
  ctx.font = `800 7.5px ${TACTICAL_UI_FONT}`;
  const textW = ctx.measureText(callsign).width;
  const tagW = Math.max(18, Math.min(rx * 2.25, textW + 7));
  const tagH = 10.5;
  const tagX = cx - tagW / 2;
  const tagY = cy + ry - tagH * 0.46;

  drawRoundedRectPath(ctx, tagX, tagY, tagW, tagH, 3);
  ctx.fillStyle = 'rgba(9, 13, 22, 0.94)';
  ctx.fill();
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(callsign, cx, tagY + tagH / 2 + 0.4, tagW - 4);
  ctx.restore();

  ctx.restore();
}
