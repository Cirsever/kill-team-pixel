import React, { useEffect, useRef } from 'react';
import type {
  BaseSize,
  OperativeTemplate,
  RosterDefinition,
} from '../../types/game';
import {
  applyMapThemePalette,
  getMapThemeById,
  hexToRgb,
} from '../../data/cosmetics';
import {
  BattleParticlePool,
  drawStylizedPedestalRim,
} from '../../renderer/particleVfx';
import {
  getOperativeBoardSprite,
  preloadOperativeHdSprites,
} from '../../renderer/pixelSprites';
import { sfx } from '../../engine/sfx';
import { platformViewport } from '../../platform';

export interface CampDioramaCanvasProps {
  roster: RosterDefinition;
  skinId?: string;
  pedestalId?: string;
  mapThemeId?: string;
  uiTheme?: 'arcade' | 'glass';
  selectedTemplateId?: string | null;
  onSelectOperative?: (template: OperativeTemplate) => void;
  onCycleRoster?: (dir: -1 | 1) => void;
}

interface PlacedMini {
  template: OperativeTemplate;
  index: number;
  isLeader: boolean;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  facing: 'left' | 'right';
  drawW: number;
  drawH: number;
}

interface TapRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  color: string;
}

const RENDER_SPRITE_SCALE = 3;
const SWIPE_THRESHOLD_PX = 48;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getDioramaPedestalRadii(
  baseSize: BaseSize,
  unitScale: number
): { rx: number; ry: number } {
  switch (baseSize) {
    case '25mm':
      return { rx: Math.round(14 * unitScale), ry: Math.round(8 * unitScale) };
    case '28mm':
      return { rx: Math.round(16 * unitScale), ry: Math.round(9 * unitScale) };
    case '40mm':
      return { rx: Math.round(22 * unitScale), ry: Math.round(12.5 * unitScale) };
    case '60x35mm':
      return { rx: Math.round(28 * unitScale), ry: Math.round(13.5 * unitScale) };
    case '32mm':
    default:
      return { rx: Math.round(18 * unitScale), ry: Math.round(10 * unitScale) };
  }
}

function isLeaderOperative(op: OperativeTemplate, idx: number): boolean {
  if (idx === 0) return true;
  if (op.roleTag.includes('领袖')) return true;
  const en = op.nameEn.toLowerCase();
  return (
    en.includes('leader') ||
    en.includes('captain') ||
    en.includes('champion') ||
    en.includes('boss') ||
    en.includes('sergeant')
  );
}

/**
 * Computes heroic V-wedge / semi-circular squad formation slots on the 2.5D sandtable.
 * Always keeps leader front-and-center, flanks arranged symmetrically, and guarantees
 * readable separation for squads of 5..10 miniatures across mobile & desktop aspect ratios.
 */
function computeSquadFormation(
  operatives: OperativeTemplate[],
  width: number,
  height: number,
  unitScale: number
): PlacedMini[] {
  const count = operatives.length;
  if (count === 0) return [];

  const cx = width * 0.5;
  const deckCy = height * 0.53;
  const spreadX = Math.min(width * 0.425, 295 * unitScale);
  const spreadY = Math.min(height * 0.27, 82 * unitScale);
  const edgeMargin = Math.min(44, width * 0.12);

  const placed: PlacedMini[] = [];

  for (let i = 0; i < count; i += 1) {
    const op = operatives[i];
    const leader = isLeaderOperative(op, i);
    const { rx, ry } = getDioramaPedestalRadii(op.baseSize, unitScale);

    let nx = 0;
    let ny = 0;
    let facing: 'left' | 'right' = 'right';

    if (i === 0) {
      // Heroic front-center V-wedge apex
      nx = 0;
      ny = 0.82;
      facing = 'right';
    } else {
      const restCount = count - 1;
      const flankIdx = i - 1; // 0..restCount-1
      const useTwoRows = restCount >= 6;

      if (!useTwoRows) {
        // Symmetric sweeping arc behind leader; odd 6th miniature anchors rear-center apex
        if (restCount % 2 === 1 && flankIdx === restCount - 1) {
          nx = 0;
          ny = -0.78;
          facing = 'right';
        } else {
          const pairCount = Math.floor(restCount / 2);
          const sideSign = flankIdx % 2 === 0 ? -1 : 1;
          const pairRank = Math.floor(flankIdx / 2) + 1; // 1..pairCount
          const t = pairCount <= 1 ? 0.5 : (pairRank - 1) / (pairCount - 1);
          nx = sideSign * (pairCount <= 1 ? 0.62 : 0.46 + t * 0.42);
          ny = pairCount <= 1 ? -0.04 : 0.36 - t * 0.62;
          facing = sideSign < 0 ? 'right' : 'left';
        }
      } else {
        // Two staggered wings: inner front wing (4 slots) + outer/rear command arc
        const frontSlots = 4;
        if (flankIdx < frontSlots) {
          const sideSign = flankIdx % 2 === 0 ? -1 : 1;
          const pairRank = Math.floor(flankIdx / 2) + 1; // 1 or 2
          nx = sideSign * (pairRank === 1 ? 0.44 : 0.86);
          ny = pairRank === 1 ? 0.4 : -0.04;
          facing = sideSign < 0 ? 'right' : 'left';
        } else {
          const rearIdx = flankIdx - frontSlots;
          const rearTotal = restCount - frontSlots;
          const t = rearTotal === 1 ? 0.5 : rearIdx / (rearTotal - 1);
          nx = (t - 0.5) * 1.62;
          ny = -0.66 - Math.cos((t - 0.5) * Math.PI) * 0.24;
          facing = nx < 0 ? 'right' : 'left';
        }
      }
    }

    const px = clamp(cx + nx * spreadX, edgeMargin, width - edgeMargin);
    const py = deckCy + ny * spreadY;
    const spriteScale = 1.06 * unitScale;

    placed.push({
      template: op,
      index: i,
      isLeader: leader,
      cx: px,
      cy: py,
      rx,
      ry,
      facing,
      drawW: Math.round(38 * spriteScale),
      drawH: Math.round(40 * spriteScale),
    });
  }

  // Sort back-to-front by Y for natural 2.5D miniature overlap
  placed.sort((a, b) => a.cy - b.cy);
  return placed;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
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

function drawOctagonalPlatformPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): void {
  const cutX = rx * 0.72;
  const cutY = ry * 0.68;
  ctx.beginPath();
  ctx.moveTo(cx - cutX, cy - ry);
  ctx.lineTo(cx + cutX, cy - ry);
  ctx.lineTo(cx + rx, cy - cutY);
  ctx.lineTo(cx + rx, cy + cutY);
  ctx.lineTo(cx + cutX, cy + ry);
  ctx.lineTo(cx - cutX, cy + ry);
  ctx.lineTo(cx - rx, cy + cutY);
  ctx.lineTo(cx - rx, cy - cutY);
  ctx.closePath();
}

export const CampDioramaCanvas: React.FC<CampDioramaCanvasProps> = ({
  roster,
  skinId,
  pedestalId,
  mapThemeId,
  uiTheme = 'arcade',
  selectedTemplateId = null,
  onSelectOperative,
  onCycleRoster,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 640, height: 280 });
  const particlePoolRef = useRef<BattleParticlePool>(new BattleParticlePool(72));
  const ripplesRef = useRef<TapRipple[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const placedRef = useRef<PlacedMini[]>([]);
  const beaconMoteAccumRef = useRef<number>(0);
  const swipeFlashRef = useRef<{ dir: -1 | 1; alpha: number } | null>(null);

  const propsRef = useRef({
    roster,
    skinId,
    pedestalId,
    mapThemeId,
    uiTheme,
    selectedTemplateId,
    onSelectOperative,
    onCycleRoster,
  });
  useEffect(() => {
    propsRef.current = {
      roster,
      skinId,
      pedestalId,
      mapThemeId,
      uiTheme,
      selectedTemplateId,
      onSelectOperative,
      onCycleRoster,
    };
  }, [
    roster,
    skinId,
    pedestalId,
    mapThemeId,
    uiTheme,
    selectedTemplateId,
    onSelectOperative,
    onCycleRoster,
  ]);

  const pointerRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: number;
    swipeFired: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: 0,
    swipeFired: false,
  });

  // Preload HD Chibi sprites whenever the active roster changes
  useEffect(() => {
    const cancel = preloadOperativeHdSprites(roster.operatives, () => {
      // Live RAF loop picks up newly decoded sprites automatically on next frame
    });
    return cancel;
  }, [roster]);

  // Responsive canvas sizing via platformViewport.observeResize (WX-04 compliant)
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const cssW = Math.max(240, Math.round(rect.width || container.clientWidth || 640));
      const cssH = Math.max(160, Math.round(rect.height || container.clientHeight || 280));
      sizeRef.current = { width: cssW, height: cssH };

      const dpr = clamp(globalThis.devicePixelRatio || 1, 1, 2.5);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncCanvasSize();
    const unobserve = platformViewport.observeResize(container, syncCanvasSize);
    return () => {
      unobserve();
    };
  }, []);

  // Main 60fps animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let lastTs = 0;
    let mounted = true;

    const renderFrame = (ts: number) => {
      if (!mounted) return;
      const dt = lastTs === 0 ? 0.016 : clamp((ts - lastTs) / 1000, 0.001, 0.08);
      lastTs = ts;
      const timeSec = ts * 0.001;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = globalThis.requestAnimationFrame(renderFrame);
        return;
      }

      const { width, height } = sizeRef.current;
      const dpr = clamp(globalThis.devicePixelRatio || 1, 1, 2.5);
      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const {
        roster: curRoster,
        skinId: curSkinId,
        pedestalId: curPedestalId,
        mapThemeId: curMapThemeId,
        uiTheme: curUiTheme,
        selectedTemplateId: curSelectedId,
        onCycleRoster: curCycleFn,
      } = propsRef.current;

      const isGlass = curUiTheme === 'glass';
      const isDaylight = !isGlass;
      const basePalette = isDaylight
        ? {
            bg: '#dde7f2',
            mid: '#c6d6e8',
            road: '#9db4cc',
            accent: curRoster.accentColor || '#0284c7',
          }
        : {
            bg: '#0d1422',
            mid: '#162235',
            road: '#213247',
            accent: curRoster.accentColor || '#38bdf8',
          };
      const palette = applyMapThemePalette(basePalette, curMapThemeId);
      const mapTheme = getMapThemeById(curMapThemeId);
      const [accR, accG, accB] = hexToRgb(palette.accent);
      const [themeR, themeG, themeB] = hexToRgb(curRoster.themeColor || palette.accent);

      // 1. Atmospheric Command Bay / Outpost Sky Backdrop
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.24,
        14,
        width * 0.5,
        height * 0.56,
        Math.max(width, height) * 0.85
      );
      if (isDaylight) {
        bgGrad.addColorStop(0, '#f4f8fc');
        bgGrad.addColorStop(0.5, palette.bg);
        bgGrad.addColorStop(1, palette.mid);
      } else {
        bgGrad.addColorStop(0, `rgba(${themeR}, ${themeG}, ${themeB}, 0.28)`);
        bgGrad.addColorStop(0.45, palette.mid);
        bgGrad.addColorStop(1, '#080c14');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle overhead command spotlight rays
      ctx.save();
      const beamGrad = ctx.createLinearGradient(width * 0.5, 0, width * 0.5, height * 0.82);
      beamGrad.addColorStop(
        0,
        isDaylight
          ? `rgba(${accR}, ${accG}, ${accB}, 0.16)`
          : `rgba(${accR}, ${accG}, ${accB}, 0.24)`
      );
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(width * 0.28, 0);
      ctx.lineTo(width * 0.72, 0);
      ctx.lineTo(width * 0.9, height * 0.82);
      ctx.lineTo(width * 0.1, height * 0.82);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 1B. Subtle Animated Holographic Tactical Reticle / Faction Command Ring in Upper Beam
      const reticleCx = width * 0.5;
      const reticleCy = height * 0.27;
      const reticleR = clamp(Math.min(width * 0.155, height * 0.125), 26, 58);
      const reticlePulse = 0.5 + 0.5 * Math.sin(timeSec * 2.1);
      ctx.save();
      const reticleGlow = ctx.createRadialGradient(
        reticleCx,
        reticleCy,
        2,
        reticleCx,
        reticleCy,
        reticleR * 1.45
      );
      reticleGlow.addColorStop(
        0,
        `rgba(${accR}, ${accG}, ${accB}, ${(isDaylight ? 0.12 : 0.18) + reticlePulse * 0.05})`
      );
      reticleGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = reticleGlow;
      ctx.beginPath();
      ctx.arc(reticleCx, reticleCy, reticleR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Slow-rotating outer dashed command ring
      ctx.save();
      ctx.translate(reticleCx, reticleCy);
      ctx.rotate(timeSec * 0.22);
      ctx.strokeStyle = isDaylight
        ? `rgba(${accR}, ${accG}, ${accB}, 0.28)`
        : `rgba(${accR}, ${accG}, ${accB}, 0.34)`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, reticleR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 4 cardinal tactical ticks
      for (let k = 0; k < 4; k += 1) {
        const ang = (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * (reticleR - 5), Math.sin(ang) * (reticleR - 5));
        ctx.lineTo(Math.cos(ang) * (reticleR + 5), Math.sin(ang) * (reticleR + 5));
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating inner segmented holo arcs
      ctx.save();
      ctx.translate(reticleCx, reticleCy);
      ctx.rotate(-timeSec * 0.36);
      ctx.strokeStyle = isDaylight
        ? `rgba(${themeR}, ${themeG}, ${themeB}, 0.26)`
        : `rgba(${accR}, ${accG}, ${accB}, 0.42)`;
      ctx.lineWidth = 1.4;
      for (let s = 0; s < 3; s += 1) {
        const startA = (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, reticleR * 0.64, startA, startA + 0.82);
        ctx.stroke();
      }
      ctx.restore();

      // Subtle center diamond crosshair
      ctx.strokeStyle = isDaylight
        ? `rgba(${accR}, ${accG}, ${accB}, 0.32)`
        : `rgba(224, 242, 254, ${0.32 + reticlePulse * 0.16})`;
      ctx.lineWidth = 1.1;
      const dSize = Math.max(5, reticleR * 0.18);
      ctx.beginPath();
      ctx.moveTo(reticleCx, reticleCy - dSize);
      ctx.lineTo(reticleCx + dSize, reticleCy);
      ctx.lineTo(reticleCx, reticleCy + dSize);
      ctx.lineTo(reticleCx - dSize, reticleCy);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // 2. Elevated 2.5D Tactical Holo-Sandtable Platform
      const unitScale = clamp(Math.min(width / 440, height / 235), 0.76, 1.48);
      const deckCx = width * 0.5;
      const deckCy = height * 0.54;
      const deckRx = Math.min(width * 0.45, 345 * unitScale);
      const deckRy = Math.min(height * 0.31, 96 * unitScale);
      const plinthDepth = Math.round(13 * unitScale);

      // Ground drop shadow below plinth
      ctx.save();
      ctx.fillStyle = isDaylight ? 'rgba(30, 41, 59, 0.18)' : 'rgba(0, 0, 0, 0.58)';
      ctx.beginPath();
      ctx.ellipse(
        deckCx,
        deckCy + plinthDepth + 6,
        deckRx * 1.03,
        deckRy * 1.04,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      // 3D Extruded Armored Plinth Rim
      ctx.save();
      drawOctagonalPlatformPath(ctx, deckCx, deckCy + plinthDepth, deckRx, deckRy);
      ctx.fillStyle = isDaylight ? '#64748b' : '#0b1220';
      ctx.fill();
      ctx.strokeStyle = isDaylight
        ? 'rgba(51, 65, 85, 0.55)'
        : `rgba(${accR}, ${accG}, ${accB}, 0.52)`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // Main Sandtable Surface + Clipped Perspective Grid & Range Rings
      ctx.save();
      drawOctagonalPlatformPath(ctx, deckCx, deckCy, deckRx, deckRy);
      const deckGrad = ctx.createRadialGradient(
        deckCx,
        deckCy - deckRy * 0.12,
        12,
        deckCx,
        deckCy,
        deckRx
      );
      if (isDaylight) {
        deckGrad.addColorStop(0, '#eef4fb');
        deckGrad.addColorStop(0.65, palette.mid);
        deckGrad.addColorStop(1, palette.road);
      } else {
        deckGrad.addColorStop(0, palette.road);
        deckGrad.addColorStop(0.7, palette.mid);
        deckGrad.addColorStop(1, palette.bg);
      }
      ctx.fillStyle = deckGrad;
      ctx.fill();

      ctx.clip();

      // Perspective / Isometric Floor Tile Grid
      ctx.strokeStyle = isDaylight
        ? 'rgba(30, 64, 102, 0.13)'
        : `rgba(${accR}, ${accG}, ${accB}, 0.17)`;
      ctx.lineWidth = 1;
      const gridRows = 7;
      for (let r = -gridRows; r <= gridRows; r += 1) {
        const yOff = deckCy + (r / gridRows) * deckRy * 1.1;
        ctx.beginPath();
        ctx.moveTo(deckCx - deckRx, yOff);
        ctx.lineTo(deckCx + deckRx, yOff);
        ctx.stroke();
      }
      const gridCols = 10;
      for (let c = -gridCols; c <= gridCols; c += 1) {
        const topX = deckCx + (c / gridCols) * deckRx * 0.85;
        const botX = deckCx + (c / gridCols) * deckRx * 1.24;
        ctx.beginPath();
        ctx.moveTo(topX, deckCy - deckRy);
        ctx.lineTo(botX, deckCy + deckRy);
        ctx.stroke();
      }

      // Rotating Tactical Range Rings (3", 6", 9")
      const beaconX = deckCx;
      const beaconY = deckCy - deckRy * 0.08;
      const ringFracs = [0.32, 0.62, 0.9];
      for (let rIdx = 0; rIdx < ringFracs.length; rIdx += 1) {
        const frac = ringFracs[rIdx];
        ctx.save();
        ctx.strokeStyle = isDaylight
          ? `rgba(${accR}, ${accG}, ${accB}, ${0.34 - rIdx * 0.07})`
          : `rgba(${accR}, ${accG}, ${accB}, ${0.44 - rIdx * 0.1})`;
        ctx.lineWidth = rIdx === 0 ? 1.6 : 1.1;
        ctx.setLineDash(rIdx === 1 ? [6, 5] : [10, 6]);
        ctx.lineDashOffset = (rIdx % 2 === 0 ? -1 : 1) * timeSec * 14;
        ctx.beginPath();
        ctx.ellipse(
          beaconX,
          beaconY,
          deckRx * frac,
          deckRy * frac,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
        ctx.restore();
      }

      // 3. Central Pulsing Holographic Killzone Beacon / War-Brazier
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.1);
      const beaconGlow = ctx.createRadialGradient(
        beaconX,
        beaconY,
        2,
        beaconX,
        beaconY,
        deckRx * (0.34 + pulse * 0.06)
      );
      beaconGlow.addColorStop(0, `rgba(${accR}, ${accG}, ${accB}, ${isDaylight ? 0.34 : 0.48})`);
      beaconGlow.addColorStop(0.5, `rgba(${themeR}, ${themeG}, ${themeB}, ${isDaylight ? 0.14 : 0.22})`);
      beaconGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beaconGlow;
      ctx.beginPath();
      ctx.ellipse(
        beaconX,
        beaconY,
        deckRx * 0.38,
        deckRy * 0.44,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Emitter core ring
      ctx.strokeStyle = isDaylight
        ? `rgba(${accR}, ${accG}, ${accB}, 0.85)`
        : `rgba(255, 236, 153, ${0.55 + pulse * 0.35})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(
        beaconX,
        beaconY,
        14 * unitScale * (0.95 + pulse * 0.12),
        7.5 * unitScale * (0.95 + pulse * 0.12),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();

      // Core warm holo brazier dot
      ctx.fillStyle = isDaylight ? palette.accent : '#fff59d';
      ctx.beginPath();
      ctx.ellipse(beaconX, beaconY, 5 * unitScale, 2.8 * unitScale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore(); // end sandtable clip

      // Crisp Glowing Rim Outline around the Sandtable
      ctx.save();
      drawOctagonalPlatformPath(ctx, deckCx, deckCy, deckRx, deckRy);
      ctx.strokeStyle = isDaylight
        ? `rgba(${accR}, ${accG}, ${accB}, 0.72)`
        : `rgba(${accR}, ${accG}, ${accB}, 0.84)`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();

      // Vertical Holo-Spire beam rising subtly from center beacon
      ctx.save();
      const spireH = Math.min(height * 0.36, 86 * unitScale);
      const spireGrad = ctx.createLinearGradient(beaconX, beaconY, beaconX, beaconY - spireH);
      spireGrad.addColorStop(
        0,
        `rgba(${accR}, ${accG}, ${accB}, ${0.22 + pulse * 0.12})`
      );
      spireGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spireGrad;
      ctx.beginPath();
      ctx.moveTo(beaconX - 11 * unitScale, beaconY);
      ctx.lineTo(beaconX + 11 * unitScale, beaconY);
      ctx.lineTo(beaconX + 3.5 * unitScale, beaconY - spireH);
      ctx.lineTo(beaconX - 3.5 * unitScale, beaconY - spireH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 4. Compute & Render Y-Sorted Squad Miniatures
      const placed = computeSquadFormation(curRoster.operatives, width, height, unitScale);
      const hoveredId = hoveredIdRef.current;

      for (let i = 0; i < placed.length; i += 1) {
        const unit = placed[i];
        const op = unit.template;
        const isSelected = curSelectedId === op.templateId;
        const isHovered = hoveredId === op.templateId;
        const animFrame: 0 | 1 =
          Math.floor((timeSec + unit.index * 0.37) / 0.68) % 2 === 0 ? 0 : 1;

        const spriteInfo = getOperativeBoardSprite(
          op,
          animFrame,
          RENDER_SPRITE_SCALE,
          curSkinId
        );
        const spriteScale = 1.08 * unitScale;
        const drawW = Math.round(spriteInfo.drawWidth * spriteScale);
        const drawH = Math.round(spriteInfo.drawHeight * spriteScale);
        unit.drawW = drawW;
        unit.drawH = drawH;

        const breathBob = Math.sin(timeSec * 2.7 + unit.index * 0.95) * 1.6;
        const hoverLift = isSelected ? -3.5 : isHovered ? -2.2 : 0;

        // 4A. Selected / Hovered Vertical Spotlight Beam from Above
        if (isSelected || isHovered) {
          ctx.save();
          const spotH = Math.min(height * 0.62, 130 * unitScale);
          const spotGrad = ctx.createLinearGradient(
            unit.cx,
            unit.cy - spotH,
            unit.cx,
            unit.cy + unit.ry
          );
          const beamColor = isSelected
            ? '255, 224, 102'
            : `${accR}, ${accG}, ${accB}`;
          spotGrad.addColorStop(0, `rgba(${beamColor}, 0)`);
          spotGrad.addColorStop(0.65, `rgba(${beamColor}, ${isSelected ? 0.24 : 0.16})`);
          spotGrad.addColorStop(1, `rgba(${beamColor}, ${isSelected ? 0.36 : 0.22})`);
          ctx.fillStyle = spotGrad;
          ctx.beginPath();
          ctx.moveTo(unit.cx - unit.rx * 0.55, unit.cy - spotH);
          ctx.lineTo(unit.cx + unit.rx * 0.55, unit.cy - spotH);
          ctx.lineTo(unit.cx + unit.rx * 1.32, unit.cy + unit.ry * 0.5);
          ctx.lineTo(unit.cx - unit.rx * 1.32, unit.cy + unit.ry * 0.5);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // 4B. Soft Ground Ambient Shadow
        ctx.save();
        ctx.fillStyle = isDaylight ? 'rgba(15, 23, 42, 0.24)' : 'rgba(0, 0, 0, 0.54)';
        ctx.beginPath();
        ctx.ellipse(
          unit.cx,
          unit.cy + 3,
          unit.rx * 1.08,
          unit.ry * 1.05,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.restore();

        // 4C. True Translucent Glass Pedestal Rim (INV-11: centerAlpha <= 0.22)
        const basePrimaryColor = isSelected
          ? '#ffe066'
          : isHovered
          ? '#7ce8ff'
          : curRoster.accentColor || op.primaryColor || '#4fc3f7';
        drawStylizedPedestalRim(
          ctx,
          unit.cx,
          unit.cy,
          unit.rx,
          unit.ry,
          curPedestalId,
          basePrimaryColor,
          isSelected
        );

        // Extra pulsing selection ring outside pedestal
        if (isSelected || isHovered) {
          ctx.save();
          const haloGrow = 2.5 + Math.sin(timeSec * 5.2) * 1.5;
          ctx.strokeStyle = isSelected
            ? 'rgba(255, 224, 102, 0.88)'
            : 'rgba(124, 232, 255, 0.78)';
          ctx.lineWidth = isSelected ? 2 : 1.5;
          ctx.beginPath();
          ctx.ellipse(
            unit.cx,
            unit.cy,
            unit.rx + haloGrow,
            unit.ry + haloGrow * 0.6,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }

        // 4D. Crisp Pixel Chibi Standee (imageSmoothingEnabled = false)
        const footY = Math.round(unit.cy + unit.ry * 0.22 + breathBob + hoverLift);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        if (unit.facing === 'left') {
          ctx.translate(Math.round(unit.cx), footY);
          ctx.scale(-1, 1);
          ctx.drawImage(spriteInfo.canvas, -drawW / 2, -drawH, drawW, drawH);
        } else {
          ctx.drawImage(
            spriteInfo.canvas,
            Math.round(unit.cx - drawW / 2),
            Math.round(footY - drawH),
            drawW,
            drawH
          );
        }
        ctx.restore();

        // 4E. Crisp Vector Nameplate Pill Below Pedestal (Leader crowned with ★)
        const label = unit.isLeader ? `★ ${op.shortName}` : op.shortName;
        const fontSize = clamp(Math.round(9.5 * unitScale), 9, 12);
        ctx.save();
        ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
        const textW = Math.min(ctx.measureText(label).width, 84 * unitScale);
        const pillW = Math.ceil(textW + 12);
        const pillH = Math.ceil(fontSize + 6);
        const pillX = Math.round(unit.cx - pillW * 0.5);
        const pillY = Math.round(unit.cy + unit.ry + 3);

        drawRoundedPill(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
        ctx.fillStyle = isSelected
          ? 'rgba(38, 28, 8, 0.92)'
          : isDaylight
          ? 'rgba(255, 255, 255, 0.9)'
          : 'rgba(10, 16, 26, 0.88)';
        ctx.fill();
        ctx.strokeStyle = isSelected
          ? '#ffd54f'
          : isHovered
          ? '#7ce8ff'
          : unit.isLeader
          ? 'rgba(251, 191, 36, 0.85)'
          : isDaylight
          ? 'rgba(51, 65, 85, 0.45)'
          : 'rgba(148, 163, 184, 0.46)';
        ctx.lineWidth = isSelected || isHovered ? 1.5 : 1;
        ctx.stroke();

        ctx.fillStyle = isSelected
          ? '#fde68a'
          : unit.isLeader
          ? isDaylight
            ? '#b45309'
            : '#fcd34d'
          : isDaylight
          ? '#1e293b'
          : '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, unit.cx, pillY + pillH * 0.52, pillW - 8);
        ctx.restore();
      }

      placedRef.current = placed;

      // 5. Click Ripple Rings
      const ripples = ripplesRef.current;
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rp = ripples[i];
        rp.age += dt;
        if (rp.age >= rp.maxAge) {
          ripples.splice(i, 1);
          continue;
        }
        const progress = rp.age / rp.maxAge;
        const alpha = (1 - progress) * 0.85;
        const rX = (16 + progress * 34) * unitScale;
        const rY = rX * 0.54;
        const [rr, rg, rb] = hexToRgb(rp.color);
        ctx.save();
        ctx.strokeStyle = `rgba(${rr}, ${rg}, ${rb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(1, 2.6 * (1 - progress));
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rX, rY, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Live Ambient Particles via BattleParticlePool
      const pool = particlePoolRef.current;
      pool.updateAmbientTheme(curMapThemeId, width, height, dt);

      // Gentle rising holo-motes from central beacon so default classic theme also breathes alive
      if (mapTheme.ambientParticleKind === 'none') {
        beaconMoteAccumRef.current += dt * 3.2;
        while (beaconMoteAccumRef.current >= 1) {
          beaconMoteAccumRef.current -= 1;
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.random() * deckRx * 0.55;
          pool.spawnParticle({
            x: beaconX + Math.cos(angle) * dist,
            y: beaconY + Math.sin(angle) * deckRy * 0.45,
            vx: (Math.random() - 0.5) * 10,
            vy: -14 - Math.random() * 18,
            maxAge: 1.8 + Math.random() * 1.4,
            sizeStart: 1.8 + Math.random() * 1.4,
            sizeEnd: 0.4,
            colorStartHex: palette.accent,
            colorEndHex: isDaylight ? '#ffffff' : '#fde68a',
            alpha: isDaylight ? 0.52 : 0.68,
            damping: 0.99,
            fadeRate: 0.35,
            additive: isGlass,
            shape: 'dot',
            isAmbient: true,
          });
        }
      }

      pool.update(dt);
      pool.render(ctx);

      // 7. Swipe Direction Flash Feedback
      if (swipeFlashRef.current) {
        const sf = swipeFlashRef.current;
        sf.alpha = Math.max(0, sf.alpha - dt * 2.8);
        if (sf.alpha <= 0.01) {
          swipeFlashRef.current = null;
        } else {
          ctx.save();
          const edgeX = sf.dir > 0 ? width : 0;
          const g = ctx.createLinearGradient(
            edgeX,
            0,
            sf.dir > 0 ? width * 0.6 : width * 0.4,
            0
          );
          g.addColorStop(0, `rgba(${accR}, ${accG}, ${accB}, ${(sf.alpha * 0.35).toFixed(3)})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }
      }

      // 8. Subtle Edge Swipe Chevrons (only when onCycleRoster is wired)
      if (curCycleFn) {
        const chevAlpha = 0.28 + 0.14 * Math.sin(timeSec * 2.2);
        ctx.save();
        ctx.strokeStyle = isDaylight
          ? `rgba(30, 41, 59, ${chevAlpha.toFixed(3)})`
          : `rgba(226, 232, 240, ${chevAlpha.toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const midY = height * 0.52;
        // Left chevron
        ctx.beginPath();
        ctx.moveTo(18, midY - 8);
        ctx.lineTo(11, midY);
        ctx.lineTo(18, midY + 8);
        ctx.stroke();
        // Right chevron
        ctx.beginPath();
        ctx.moveTo(width - 18, midY - 8);
        ctx.lineTo(width - 11, midY);
        ctx.lineTo(width - 18, midY + 8);
        ctx.stroke();
        ctx.restore();
      }

      rafId = globalThis.requestAnimationFrame(renderFrame);
    };

    rafId = globalThis.requestAnimationFrame(renderFrame);
    return () => {
      mounted = false;
      globalThis.cancelAnimationFrame(rafId);
    };
  }, []);

  const hitTestOperative = (x: number, y: number): PlacedMini | null => {
    const units = placedRef.current;
    // Reverse order (front-to-back) so foreground miniature wins overlapping clicks
    for (let i = units.length - 1; i >= 0; i -= 1) {
      const u = units[i];
      const halfW = Math.max(u.rx + 6, u.drawW * 0.56);
      const topY = u.cy - u.drawH - 6;
      const botY = u.cy + u.ry + 18;
      if (
        x >= u.cx - halfW &&
        x <= u.cx + halfW &&
        y >= topY &&
        y <= botY
      ) {
        return u;
      }
    }
    return null;
  };

  const getLocalCoords = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocalCoords(e);
    pointerRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: x,
      startY: y,
      lastX: x,
      lastY: y,
      moved: 0,
      swipeFired: false,
    };
    platformViewport.trySetPointerCapture(e.currentTarget, e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocalCoords(e);
    const pt = pointerRef.current;

    if (pt.active && pt.pointerId === e.pointerId) {
      const dx = x - pt.startX;
      const dy = y - pt.startY;
      pt.moved = Math.max(pt.moved, Math.hypot(dx, dy));
      pt.lastX = x;
      pt.lastY = y;

      if (
        !pt.swipeFired &&
        propsRef.current.onCycleRoster &&
        Math.abs(dx) > SWIPE_THRESHOLD_PX &&
        Math.abs(dx) > Math.abs(dy) * 1.15
      ) {
        const dir: -1 | 1 = dx > 0 ? -1 : 1;
        pt.swipeFired = true;
        swipeFlashRef.current = { dir, alpha: 1 };
        sfx.playMove();
        propsRef.current.onCycleRoster(dir);
      }
      e.currentTarget.style.cursor = 'grabbing';
      return;
    }

    const hit = hitTestOperative(x, y);
    hoveredIdRef.current = hit ? hit.template.templateId : null;
    e.currentTarget.style.cursor = hit
      ? 'pointer'
      : propsRef.current.onCycleRoster
      ? 'grab'
      : 'default';
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = pointerRef.current;
    if (!pt.active || pt.pointerId !== e.pointerId) return;
    const { x, y } = getLocalCoords(e);
    const wasTap = !pt.swipeFired && pt.moved < 14;
    pt.active = false;
    pt.pointerId = -1;

    if (!wasTap) return;

    const hit = hitTestOperative(x, y);
    if (hit) {
      sfx.playClick();
      ripplesRef.current.push({
        x: hit.cx,
        y: hit.cy,
        age: 0,
        maxAge: 0.48,
        color: propsRef.current.roster.accentColor || '#ffe066',
      });
      particlePoolRef.current.spawnCombatBurst(
        'heal',
        hit.cx,
        hit.cy - hit.drawH * 0.35
      );
      propsRef.current.onSelectOperative?.(hit.template);
      return;
    }

    // Optional edge-tap fallback for cycling roster on desktop clicks near edge chevrons
    if (propsRef.current.onCycleRoster) {
      const { width } = sizeRef.current;
      if (x <= 32) {
        swipeFlashRef.current = { dir: -1, alpha: 0.9 };
        sfx.playClick();
        propsRef.current.onCycleRoster(-1);
      } else if (x >= width - 32) {
        swipeFlashRef.current = { dir: 1, alpha: 0.9 };
        sfx.playClick();
        propsRef.current.onCycleRoster(1);
      }
    }
  };

  const handlePointerCancelOrLeave = () => {
    pointerRef.current.active = false;
    pointerRef.current.pointerId = -1;
    hoveredIdRef.current = null;
  };

  return (
    <div
      ref={containerRef}
      className="camp-diorama-stage"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        touchAction: 'pan-y',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        aria-label={`${roster.name} 战术全息沙盘小队展示`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancelOrLeave}
        onPointerLeave={handlePointerCancelOrLeave}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />
    </div>
  );
};
