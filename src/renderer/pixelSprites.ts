import type {
  FactionGroup,
  FactionId,
  OperativeTemplate,
  SpriteArchetype,
} from '../types/game';
import {
  HD_FACTION_HERO_URLS,
  HD_OPERATIVE_SPRITE_URLS,
} from '../assets/hdPixelSprites';
import {
  DEFAULT_SKIN_ID,
  getTeamSkinById,
  hexToRgb,
  transformSkinPixelRgba,
} from '../data/cosmetics';
import {
  canCreateRendererCanvas,
  createRendererCanvas,
  createRendererImage,
} from './canvasFactory';

export const MAX_SPRITE_CACHE_ENTRIES = 256;
export const MAX_BOARD_SPRITE_CACHE_ENTRIES = 512;
export const MAX_TINTED_URL_CACHE_ENTRIES = 512;
export const MAX_EMBLEM_CACHE_ENTRIES = 64;
export const MAX_SKIN_BAKE_VARIANTS_PER_CANVAS = 32;

const spriteCache = new Map<string, HTMLCanvasElement>();
const boardSpriteCache = new Map<string, OperativeBoardSpriteInfo>();
const tintedDataUrlCache = new Map<string, string>();
const hdImageCache = new Map<SpriteArchetype, HTMLImageElement>();
const skinBakedCanvasCache = new WeakMap<
  HTMLCanvasElement,
  Map<string, HTMLCanvasElement>
>();

function setBoundedMapEntry<K, V>(
  cache: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number
): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

export interface PixelSpriteCacheStats {
  spriteCacheSize: number;
  boardSpriteCacheSize: number;
  tintedDataUrlCacheSize: number;
  hdImageCacheSize: number;
  emblemCacheSize: number;
}

export interface OperativeBoardSpriteInfo {
  canvas: HTMLCanvasElement;
  drawWidth: number;
  drawHeight: number;
}

export function getOperativeRenderMetrics(tmpl: OperativeTemplate): {
  targetH: number;
  maxW: number;
} {
  const s = tmpl.sprite;
  // 1. Tiny 25mm Grots (clearly smaller than Ork Nobz & Marines!)
  if (s === 'nob_bomb_grot' || s === 'nob_gun_grot' || s === 'nob_knife_grot') {
    return { targetH: 22, maxW: 24 };
  }
  // 2. Compact 25mm Beasts / Shield Drones
  if (s === 'ork_squig' || s === 'tau_shield_drone') {
    return { targetH: 24, maxW: 26 };
  }
  // 3. Quadruped Wolves on 60x35mm Oval Bases
  if (s === 'fenrisian_wolf' || s === 'cyber_wolf') {
    return { targetH: 32, maxW: 48 };
  }
  // 4. Light 25mm/28mm Operatives (AdMech Skitarii, T'au Pathfinders, Stealth Drone/Marksman)
  if (tmpl.baseSize === '25mm' || tmpl.baseSize === '28mm') {
    return { targetH: 32, maxW: 34 };
  }
  // 5. Towering 40mm Bosses & Heavy Specialists (Nobz Bosses, Captains, Heavy Int, Snipers, Sicarians)
  if (tmpl.baseSize === '40mm') {
    if (s === 'nob_dakka_boss') {
      // Wide twin-shoota pose must keep tall Boss stature without width clamping shrinking height
      return { targetH: 44, maxW: 58 };
    }
    if (s === 'nob_killa_boss' || s === 'nob_klobber_boss' || s === 'sm_heavy') {
      return { targetH: 48, maxW: 50 };
    }
    return { targetH: 46, maxW: 48 };
  }
  // 6. Standard 32mm Marines / Wolves / Kommandos / LotD / Recon Drone
  if (s === 'pm_icon' || s === 'lotd_ancient') {
    return { targetH: 44, maxW: 38 };
  }
  if (s === 'sw_frosteye' || s === 'ork_snipa' || s === 'ork_dakka' || s === 'ork_breacha') {
    return { targetH: 38, maxW: 44 };
  }
  return { targetH: 38, maxW: 38 };
}

function getDecodedHdSpriteImage(
  archetype: SpriteArchetype
): HTMLImageElement | null {
  const url = HD_OPERATIVE_SPRITE_URLS[archetype];
  if (!url) return null;
  let img = hdImageCache.get(archetype);
  if (!img) {
    const created = createRendererImage();
    if (!created) return null;
    img = created;
    img.src = url;
    hdImageCache.set(archetype, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function preloadOperativeHdSprites(
  templates: OperativeTemplate[],
  onAnyLoaded: () => void
): () => void {
  let active = true;
  const cleanups: Array<() => void> = [];
  const seen = new Set<SpriteArchetype>();

  for (const tmpl of templates) {
    if (seen.has(tmpl.sprite)) continue;
    seen.add(tmpl.sprite);
    const url = HD_OPERATIVE_SPRITE_URLS[tmpl.sprite];
    if (!url) continue;
    let img = hdImageCache.get(tmpl.sprite);
    if (!img) {
      const created = createRendererImage();
      if (!created) return () => {};
      img = created;
      img.src = url;
      hdImageCache.set(tmpl.sprite, img);
    }
    if (!(img.complete && img.naturalWidth > 0)) {
      const handler = () => {
        if (active) onAnyLoaded();
      };
      if (typeof img.addEventListener === 'function') {
        img.addEventListener('load', handler);
        cleanups.push(() => img?.removeEventListener('load', handler));
      } else {
        const prevOnload = img.onload;
        img.onload = (ev) => {
          if (typeof prevOnload === 'function') prevOnload.call(img, ev);
          handler();
        };
      }
    }
  }
  return () => {
    active = false;
    for (const c of cleanups) c();
  };
}

/**
 * Luminance-preserving offscreen palette-swap baker adapted from LittleJS `tintImageData` (MIT).
 * Keeps transparent background (a < 16), crisp black outlines (Y < 0.13), and bright white
 * highlights (Y > 0.91) untouched while recoloring midtones once per cached sprite.
 */
export function bakeSkinTintedCanvas(
  srcCanvas: HTMLCanvasElement,
  skinId?: string
): HTMLCanvasElement {
  const skin = getTeamSkinById(skinId);
  if (
    skin.isDefault ||
    skin.id === DEFAULT_SKIN_ID ||
    (skin.tintStrength <= 0 && skin.hueShiftDeg === 0 && skin.satScale === 1)
  ) {
    return srcCanvas;
  }

  const w = srcCanvas.width;
  const h = srcCanvas.height;
  if (w <= 0 || h <= 0) return srcCanvas;

  let perCanvasVariants = skinBakedCanvasCache.get(srcCanvas);
  const cached = perCanvasVariants?.get(skin.id);
  if (cached && cached.width === w && cached.height === h) {
    return cached;
  }

  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return srcCanvas;

  const outCanvas = createRendererCanvas(w, h);
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) return srcCanvas;

  const imgData = sCtx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const tintRgb = hexToRgb(skin.tintHex);
  const additiveRgb = skin.additiveHex ? hexToRgb(skin.additiveHex) : undefined;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 16) continue;
    const [nr, ng, nb, na] = transformSkinPixelRgba(
      data[i],
      data[i + 1],
      data[i + 2],
      a,
      skin,
      tintRgb,
      additiveRgb
    );
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
    data[i + 3] = na;
  }

  oCtx.putImageData(imgData, 0, 0);
  if (!perCanvasVariants) {
    perCanvasVariants = new Map<string, HTMLCanvasElement>();
    skinBakedCanvasCache.set(srcCanvas, perCanvasVariants);
  }
  setBoundedMapEntry(
    perCanvasVariants,
    skin.id,
    outCanvas,
    MAX_SKIN_BAKE_VARIANTS_PER_CANVAS
  );
  return outCanvas;
}

function measureOpaqueBounds(
  canvas: HTMLCanvasElement
): { minX: number; minY: number; w: number; h: number } {
  const cw = canvas.width;
  const ch = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { minX: 0, minY: 0, w: cw, h: ch };
  const data = ctx.getImageData(0, 0, cw, ch).data;
  let minX = cw;
  let minY = ch;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < ch; y++) {
    const rowOff = y * cw * 4;
    for (let x = 0; x < cw; x++) {
      if (data[rowOff + x * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { minX: 0, minY: 0, w: cw, h: ch };
  }
  return {
    minX,
    minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}

export function getOperativeBoardSprite(
  tmpl: OperativeTemplate,
  frame: 0 | 1 = 0,
  renderScale = 3,
  skinId?: string
): OperativeBoardSpriteInfo {
  const hdImg = getDecodedHdSpriteImage(tmpl.sprite);
  const resolvedSkinId = skinId && skinId.trim() ? skinId : DEFAULT_SKIN_ID;
  const key = `${tmpl.templateId}_${resolvedSkinId}_${hdImg ? 'hd' : 'proc'}_${frame}_s${renderScale}`;
  const cached = boardSpriteCache.get(key);
  if (cached) return cached;

  const { targetH, maxW } = getOperativeRenderMetrics(tmpl);
  let srcCanvas: HTMLCanvasElement;
  let isHd = false;

  if (hdImg) {
    isHd = true;
    const rawC = createRendererCanvas(hdImg.naturalWidth, hdImg.naturalHeight);
    const rCtx = rawC.getContext('2d')!;
    rCtx.drawImage(hdImg, 0, 0);
    srcCanvas = rawC;
  } else {
    srcCanvas = getOperativePixelCanvas(tmpl, false, frame, false);
  }

  const bounds = measureOpaqueBounds(srcCanvas);
  const scale = Math.min(maxW / bounds.w, targetH / bounds.h);
  const drawWidth = Math.max(12, Math.round(bounds.w * scale));
  const drawHeight = Math.max(12, Math.round(bounds.h * scale));

  // Pre-bake directly at final 3x Retina pixel size for crispness & zero per-frame scaling cost
  const out = createRendererCanvas(
    Math.max(1, Math.round(drawWidth * renderScale)),
    Math.max(1, Math.round(drawHeight * renderScale))
  );
  const oCtx = out.getContext('2d')!;
  oCtx.imageSmoothingEnabled = isHd;
  if (isHd) {
    oCtx.imageSmoothingQuality = 'high';
  }
  const bobShiftY = isHd && frame === 1 ? Math.round(-1.2 * renderScale) : 0;
  oCtx.drawImage(
    srcCanvas,
    bounds.minX,
    bounds.minY,
    bounds.w,
    bounds.h,
    0,
    Math.max(0, bobShiftY),
    out.width,
    out.height - Math.abs(bobShiftY)
  );

  const finalCanvas =
    resolvedSkinId !== DEFAULT_SKIN_ID
      ? bakeSkinTintedCanvas(out, resolvedSkinId)
      : out;

  const info: OperativeBoardSpriteInfo = {
    canvas: finalCanvas,
    drawWidth,
    drawHeight,
  };
  setBoundedMapEntry(
    boardSpriteCache,
    key,
    info,
    MAX_BOARD_SPRITE_CACHE_ENTRIES
  );
  return info;
}

function shadeColor(hex: string, percent: number): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + percent));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + percent));
  const b = Math.min(255, Math.max(0, (num & 0xff) + percent));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// Helper to draw integer pixels on tiny pixel canvas
function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

// Adds a crisp 1px dark pixel-art outline around all opaque pixels, plus optional sticker highlight
function applyPixelOutline(
  srcCanvas: HTMLCanvasElement,
  outlineColor = '#14161c',
  outerStickerColor?: string
): HTMLCanvasElement {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const sCtx = srcCanvas.getContext('2d')!;
  const img = sCtx.getImageData(0, 0, w, h);
  const data = img.data;

  const outCanvas = createRendererCanvas(w, h);
  const oCtx = outCanvas.getContext('2d')!;

  const isOpaque = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return false;
    return data[(y * w + x) * 4 + 3] > 20;
  };

  // First pass: dark outline
  oCtx.fillStyle = outlineColor;
  const outlinedMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (isOpaque(x, y)) {
        outlinedMask[y * w + x] = 1;
        continue;
      }
      if (
        isOpaque(x - 1, y) ||
        isOpaque(x + 1, y) ||
        isOpaque(x, y - 1) ||
        isOpaque(x, y + 1)
      ) {
        oCtx.fillRect(x, y, 1, 1);
        outlinedMask[y * w + x] = 1;
      }
    }
  }

  // Optional crisp cream/white tabletop cutout sticker border (like reference image.png!)
  if (outerStickerColor) {
    const finalCanvas = createRendererCanvas(w, h);
    const fCtx = finalCanvas.getContext('2d')!;
    fCtx.fillStyle = outerStickerColor;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (outlinedMask[y * w + x]) continue;
        if (
          (x > 0 && outlinedMask[y * w + (x - 1)]) ||
          (x < w - 1 && outlinedMask[y * w + (x + 1)]) ||
          (y > 0 && outlinedMask[(y - 1) * w + x]) ||
          (y < h - 1 && outlinedMask[(y + 1) * w + x])
        ) {
          fCtx.fillRect(x, y, 1, 1);
        }
      }
    }
    fCtx.drawImage(outCanvas, 0, 0);
    fCtx.drawImage(srcCanvas, 0, 0);
    return finalCanvas;
  }

  oCtx.drawImage(srcCanvas, 0, 0);
  return outCanvas;
}

export function getOperativePixelCanvas(
  tmpl: OperativeTemplate,
  withStickerBorder = false,
  frame: 0 | 1 = 0,
  includeProceduralBase = true
): HTMLCanvasElement {
  const hdImg = getDecodedHdSpriteImage(tmpl.sprite);
  const key = `${tmpl.templateId}_${hdImg ? 'hd' : 'proc'}_${
    withStickerBorder ? 'stk' : 'raw'
  }_${frame}_${includeProceduralBase ? 'b1' : 'b0'}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  if (hdImg) {
    const BOX = 160;
    const hdCanvas = createRendererCanvas(BOX, BOX);
    const hCtx = hdCanvas.getContext('2d')!;
    hCtx.imageSmoothingEnabled = true;
    hCtx.imageSmoothingQuality = 'high';
    const scale = Math.min(
      (BOX - 4) / hdImg.naturalWidth,
      (BOX - 6) / hdImg.naturalHeight
    );
    const dw = Math.max(1, Math.round(hdImg.naturalWidth * scale));
    const dh = Math.max(1, Math.round(hdImg.naturalHeight * scale));
    const dx = Math.round((BOX - dw) / 2);
    const dy = Math.round(BOX - dh - 2 - (frame === 1 ? 3 : 0));
    hCtx.drawImage(hdImg, dx, dy, dw, dh);
    setBoundedMapEntry(spriteCache, key, hdCanvas, MAX_SPRITE_CACHE_ENTRIES);
    return hdCanvas;
  }

  const W = 32;
  const H = 32;
  const raw = createRendererCanvas(W, H);
  const ctx = raw.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const cMain = tmpl.primaryColor;
  const cDark = shadeColor(cMain, -38);
  const cLight = shadeColor(cMain, 34);
  const cSec = tmpl.secondaryColor;
  const cTrim = tmpl.trimColor;
  const bob = frame === 1 ? 1 : 0;

  // 1. Draw Scenic Citadel Miniature Base at bottom (only for portraits/cards, NOT duplicate base on battlefield!)
  if (includeProceduralBase) {
    const isOvalWolf = tmpl.baseSize === '60x35mm';
    const baseW = isOvalWolf ? 24 : tmpl.baseSize === '40mm' ? 20 : tmpl.baseSize === '25mm' ? 14 : 17;
    const bx = Math.floor((W - baseW) / 2);
    px(ctx, bx + 1, 28, baseW - 2, 2, '#1f2328'); // dark bevel rim
    px(ctx, bx, 27, baseW, 2, '#3c434d');
    px(ctx, bx + 2, 26, baseW - 4, 2, '#69727a'); // slate stone top
    if (tmpl.sprite.startsWith('sw_') || tmpl.sprite === 'fenrisian_wolf') {
      px(ctx, bx + 3, 26, 4, 1, '#dceff7'); // Fenrisian snow patch
      px(ctx, bx + baseW - 6, 26, 3, 1, '#dceff7');
    } else if (tmpl.sprite.startsWith('pm_')) {
      px(ctx, bx + 4, 26, 5, 1, '#9be846'); // Nurgle slime pool
    } else if (tmpl.sprite.startsWith('lotd_')) {
      px(ctx, bx + 3, 26, 4, 1, '#ff6b24'); // Armageddon glowing embers
      px(ctx, bx + baseW - 6, 26, 3, 1, '#ffbe3d');
    } else if (tmpl.sprite.startsWith('nob_')) {
      px(ctx, bx + 3, 26, 5, 1, '#b34b2a'); // Armageddon rust-ash dirt
      px(ctx, bx + baseW - 5, 26, 3, 1, '#5e5852');
    } else {
      px(ctx, bx + 4, 26, 3, 1, '#859663'); // grass/rubble
    }
  }

  // Special Case A: Fenrisian Wolf / Cyberwolf (4-legged snarling beast!)
  if (tmpl.sprite === 'fenrisian_wolf') {
    const fur = cMain;
    const furDark = shadeColor(fur, -35);
    const furLight = cSec;
    const y0 = 13 + bob;
    // Tail
    px(ctx, 4, y0 + 2, 4, 2, furDark);
    px(ctx, 3, y0 + 3, 3, 2, fur);
    // Hind & torso
    px(ctx, 8, y0 + 2, 13, 6, fur);
    px(ctx, 13, y0 + 1, 8, 6, furLight); // thick shoulder mane
    px(ctx, 10, y0 + 6, 10, 2, furDark);
    // 4 Legs
    px(ctx, 8, 21, 2, 6, furDark);
    px(ctx, 11, 22, 2, 5, fur);
    px(ctx, 17, 22, 2, 5, furDark);
    px(ctx, 20, 21, 2, 6, furLight);
    // Snarling Wolf Head
    px(ctx, 20, y0 - 1, 6, 5, fur);
    px(ctx, 21, y0 - 3, 2, 2, furDark); // pointed ears
    px(ctx, 24, y0 - 3, 2, 2, fur);
    px(ctx, 25, y0 + 1, 4, 3, furLight); // snout
    px(ctx, 26, y0 + 3, 3, 1, '#ffffff'); // bared white fangs!
    px(ctx, 24, y0, 2, 1, cTrim); // glowing ice-blue or cyber-red eye!
    const finished = applyPixelOutline(raw, '#14161c', withStickerBorder ? '#f5eedc' : undefined);
    setBoundedMapEntry(spriteCache, key, finished, MAX_SPRITE_CACHE_ENTRIES);
    return finished;
  }

  // Special Case B: Ork Bomb Squig!
  if (tmpl.sprite === 'ork_squig') {
    const y0 = 14 + bob;
    // Chubby red squig body + huge jaws
    px(ctx, 10, y0 + 1, 12, 9, cMain);
    px(ctx, 11, y0, 10, 3, shadeColor(cMain, 28));
    // Giant teeth mouth
    px(ctx, 14, y0 + 5, 8, 3, '#2b1111');
    px(ctx, 15, y0 + 5, 1, 2, '#ffffff');
    px(ctx, 17, y0 + 6, 1, 2, '#ffffff');
    px(ctx, 19, y0 + 5, 1, 2, '#ffffff');
    // Angry yellow eye
    px(ctx, 17, y0 + 2, 2, 2, '#ffe14d');
    // Strapped dynamite / tank mine on back!
    px(ctx, 9, y0 - 2, 6, 4, '#5a626a');
    px(ctx, 11, y0 - 3, 2, 2, '#ff3b30'); // blinking detonator!
    // Two stubby legs
    px(ctx, 12, 23, 2, 4, shadeColor(cMain, -30));
    px(ctx, 17, 23, 2, 4, shadeColor(cMain, -30));
    const finished = applyPixelOutline(raw, '#14161c', withStickerBorder ? '#f5eedc' : undefined);
    setBoundedMapEntry(spriteCache, key, finished, MAX_SPRITE_CACHE_ENTRIES);
    return finished;
  }

  // Special Case C: T'au Hovering Drones!
  if (tmpl.sprite === 'tau_recon_drone' || tmpl.sprite === 'tau_shield_drone') {
    const isRecon = tmpl.sprite === 'tau_recon_drone';
    const y0 = 9 + bob;
    // Disc saucer dome
    px(ctx, 8, y0 + 2, 16, 3, cMain);
    px(ctx, 10, y0, 12, 2, shadeColor(cMain, 30));
    px(ctx, 6, y0 + 3, 20, 2, cSec);
    // Rim antenna
    px(ctx, 9, y0 - 3, 1, 3, cSec);
    px(ctx, 21, y0 - 2, 1, 2, cSec);
    // Glowing blue sensor lens
    px(ctx, 18, y0 + 3, 3, 2, '#4be8ff');
    // Underslung burst cannon or force shield emitter
    if (isRecon) {
      px(ctx, 12, y0 + 5, 11, 4, '#444c56');
      px(ctx, 22, y0 + 6, 5, 2, '#6d7885');
      px(ctx, 26, y0 + 6, 2, 2, '#4be8ff');
    } else {
      px(ctx, 12, y0 + 5, 8, 3, '#4be8ff');
      // Flight stand transparent stem
      px(ctx, 15, y0 + 8, 2, 8, '#9fd9e8');
    }
    px(ctx, 15, y0 + 9, 2, 7, '#7c8b99');
    const finished = applyPixelOutline(raw, '#14161c', withStickerBorder ? '#f5eedc' : undefined);
    setBoundedMapEntry(spriteCache, key, finished, MAX_SPRITE_CACHE_ENTRIES);
    return finished;
  }

  // Special Case D: Tiny Armageddon Grots (Bomb / Gun / Knife Grot)
  if (
    tmpl.sprite === 'nob_bomb_grot' ||
    tmpl.sprite === 'nob_gun_grot' ||
    tmpl.sprite === 'nob_knife_grot'
  ) {
    const y0 = 17 + bob;
    // Little hunched body
    px(ctx, 13, y0 + 4, 6, 5, cSec);
    px(ctx, 14, y0 + 8, 2, 3, '#47782a');
    px(ctx, 17, y0 + 8, 2, 3, '#47782a');
    // Compact pointy-eared green Grot head
    px(ctx, 12, y0, 8, 4, '#6bb347');
    px(ctx, 10, y0 + 1, 2, 2, '#5a9c39'); // left ear
    px(ctx, 20, y0 + 1, 2, 2, '#5a9c39'); // right ear
    px(ctx, 16, y0 + 2, 1, 1, '#ffe04d'); // mischievous yellow eye
    px(ctx, 18, y0 + 2, 1, 1, '#ffe04d');
    if (tmpl.sprite === 'nob_bomb_grot') {
      // Dynamite sack
      px(ctx, 10, y0 + 3, 4, 5, '#a63826');
      px(ctx, 11, y0 + 2, 2, 1, '#ffbe3d'); // lit fuse spark
    } else if (tmpl.sprite === 'nob_gun_grot') {
      px(ctx, 17, y0 + 5, 7, 2, '#3a414a'); // sneaky shoota
      px(ctx, 23, y0 + 5, 2, 1, '#919da8');
    } else {
      px(ctx, 19, y0 + 4, 4, 2, '#cfd6de'); // rusty shiv
      px(ctx, 22, y0 + 3, 1, 1, '#d9534f');
    }
    const finished = applyPixelOutline(raw, '#14161c', withStickerBorder ? '#f5eedc' : undefined);
    setBoundedMapEntry(spriteCache, key, finished, MAX_SPRITE_CACHE_ENTRIES);
    return finished;
  }

  // ==================== HUMANOID / ASTARTES MINIATURE BUILDER ====================
  const isDamned = tmpl.sprite.startsWith('lotd_');
  const isNob = tmpl.sprite.startsWith('nob_');
  const isBulky =
    tmpl.sprite.startsWith('sm_') ||
    tmpl.sprite.startsWith('pm_') ||
    isDamned ||
    isNob ||
    tmpl.sprite === 'sw_wg_leader' ||
    tmpl.sprite === 'sw_rune_priest' ||
    tmpl.sprite === 'sw_headtaker' ||
    tmpl.sprite === 'sw_grey_hunter' ||
    tmpl.sprite === 'sw_blood_claw' ||
    tmpl.sprite === 'ork_nob' ||
    tmpl.sprite === 'tau_stealth';

  const isOrk = tmpl.sprite.startsWith('ork_') || isNob;
  const isAdmech = tmpl.sprite.startsWith('adm_');
  const isTau = tmpl.sprite.startsWith('tau_');
  const isSpaceWolf = tmpl.sprite.startsWith('sw_');
  const isPlague = tmpl.sprite.startsWith('pm_');

  const hy = 6 + bob; // head top Y
  const ty = 12 + bob; // torso top Y

  // Back Cape / Cloak / Banner / Iron Halo / Backpack
  if (tmpl.sprite === 'sm_captain' || tmpl.sprite === 'sw_wg_leader') {
    // Flowing Crimson Cape + Golden Iron Halo / Wolf Totem!
    px(ctx, 7, ty + 1, 14, 12, '#9e2424');
    px(ctx, 8, ty + 3, 12, 10, '#c43131');
    // Iron Halo / Wolf Totem above backpack
    px(ctx, 13, hy - 4, 6, 3, '#f2c14e');
    px(ctx, 15, hy - 5, 2, 2, '#fff099');
  } else if (tmpl.sprite === 'sm_sniper' || tmpl.sprite === 'sw_frosteye') {
    // Camo / Wolf-pelt Sniper Cloak
    const cloakCol = isSpaceWolf ? '#7a7062' : '#5e7352';
    px(ctx, 7, ty, 13, 12, cloakCol);
  } else if (tmpl.sprite === 'pm_icon') {
    // Tall Nurgle Trio-orb Icon Banner!
    px(ctx, 10, 1, 2, 13, '#8c6d3f');
    px(ctx, 8, 2, 6, 5, '#b89448');
    px(ctx, 9, 3, 2, 2, '#a2f054');
    px(ctx, 12, 3, 2, 2, '#a2f054');
    px(ctx, 10, 1, 2, 2, '#a2f054');
  } else if (tmpl.sprite === 'lotd_ancient') {
    // Flaming Vexilla Mortis Skeletal Standard!
    px(ctx, 9, 1, 2, 14, '#7a6852');
    px(ctx, 7, 1, 6, 6, '#e6dcc5'); // bone banner
    px(ctx, 8, 2, 4, 3, '#ff6b24'); // burning emblem
    px(ctx, 9, 3, 2, 2, '#ffe066');
    px(ctx, 8, 0, 4, 1, '#ff9933'); // flame crown
  } else if (tmpl.sprite === 'lotd_sergeant') {
    // Bone Iron Halo + Wreathed Hellfire Mantle!
    px(ctx, 12, hy - 4, 7, 3, '#ff6b24');
    px(ctx, 14, hy - 5, 3, 2, '#ffe066');
    px(ctx, 7, ty + 1, 16, 10, '#2c2329');
  } else if (tmpl.sprite === 'nob_killa_boss') {
    // Giant Spiked Iron Bosspole!
    px(ctx, 10, 1, 2, 13, '#525962');
    px(ctx, 8, 2, 6, 4, '#b33329');
    px(ctx, 9, 3, 4, 2, '#f6c343');
    px(ctx, 10, 0, 2, 2, '#dce3ea');
  }

  // Power Pack (Astartes / Plague / AdMech / Damned)
  if (isBulky || isSpaceWolf || isAdmech) {
    if (!isOrk) {
      px(ctx, 9, ty - 2, 12, 6, cDark);
      px(ctx, 8, ty - 2, 3, 3, cMain);
      px(ctx, 19, ty - 2, 3, 3, cMain);
    }
    if (isDamned) {
      // Hellfire jets rising from Legion of the Damned power pack vents!
      px(ctx, 8, ty - 5, 3, 3, '#ff6b24');
      px(ctx, 9, ty - 6, 1, 2, '#ffe066');
      px(ctx, 19, ty - 5, 3, 3, '#ff6b24');
      px(ctx, 20, ty - 6, 1, 2, '#ffe066');
    }
  }

  // Wolf Pelt Shoulder Mantle for Space Wolves!
  if (isSpaceWolf) {
    px(ctx, 8, ty - 1, 14, 4, '#8c7a65');
    px(ctx, 9, ty, 12, 2, '#bda98e');
  }

  // Legs & Boots (y = 20..26)
  const legW = isBulky ? 4 : 3;
  px(ctx, 10, 19, legW, 7, cDark);
  px(ctx, 16, 19, legW, 7, cMain);
  px(ctx, 10, 24, legW + 1, 2, shadeColor(cDark, -15));
  px(ctx, 16, 24, legW + 1, 2, cDark);

  // AdMech Skitarii Red Coat Flaps
  if (isAdmech) {
    px(ctx, 9, 18, 12, 5, cMain);
    px(ctx, 11, 19, 8, 4, cSec);
  }

  // Torso & Pauldrons
  const torsoW = isBulky ? 12 : 9;
  const tx = isBulky ? 9 : 11;
  px(ctx, tx, ty, torsoW, 8, cMain);
  px(ctx, tx + 1, ty + 1, torsoW - 2, 4, cLight);
  // Chest Aquila / Wolf Skull / Nurgle Belly / Tau Sept
  if (isPlague) {
    px(ctx, 12, ty + 3, 6, 4, '#b5547d'); // fleshy belly Maw
    px(ctx, 14, ty + 4, 2, 2, '#a6db5c');
  } else if (!isOrk) {
    px(ctx, 13, ty + 2, 5, 2, cSec);
  }

  // Oversized Pauldrons
  if (isBulky || isSpaceWolf) {
    px(ctx, 7, ty, 4, 5, cMain);
    px(ctx, 7, ty + 4, 4, 1, cSec);
    px(ctx, 19, ty, 4, 5, isSpaceWolf ? '#d9a838' : cMain); // Space Wolves iconic yellow/pack pauldron!
    px(ctx, 19, ty + 4, 4, 1, cTrim);
  }

  // Head / Helmet
  if (isOrk) {
    // Green Ork jaw + goggles/beanie!
    px(ctx, 12, hy + 1, 7, 6, '#5d963a');
    px(ctx, 13, hy + 5, 6, 2, '#47782a');
    px(ctx, 14, hy + 5, 1, 1, '#ffffff'); // Ork tusks!
    px(ctx, 18, hy + 5, 1, 1, '#ffffff');
    px(ctx, 12, hy, 7, 2, cSec); // bandana / helmet
    px(ctx, 15, hy + 2, 4, 2, '#ff453a'); // red tactical goggles
  } else if (isSpaceWolf && (tmpl.sprite === 'sw_scout_leader' || tmpl.sprite === 'sw_blood_claw' || tmpl.sprite === 'sw_skjald')) {
    // Bare Fenrisian bearded/topknot warrior head!
    px(ctx, 12, hy + 1, 6, 5, '#e0ac84');
    const hairCol = tmpl.sprite === 'sw_blood_claw' ? '#d95b2b' : tmpl.sprite === 'sw_skjald' ? '#d8e6f0' : '#8c6239';
    px(ctx, 12, hy - 1, 6, 3, hairCol);
    px(ctx, 13, hy + 4, 5, 3, hairCol); // braided beard!
    px(ctx, 15, hy + 2, 3, 1, tmpl.sprite === 'sw_skjald' ? '#6be3ff' : '#1f242b');
  } else if (isAdmech) {
    // Crimson hood + glowing cyan bionic eyes
    px(ctx, 12, hy, 7, 6, cMain);
    px(ctx, 13, hy + 2, 5, 4, '#8d99a6');
    px(ctx, 14, hy + 3, 4, 2, '#5ce1ff');
  } else if (isTau) {
    // Sleek elongated T'au helmet + blue lens
    px(ctx, 12, hy, 8, 6, cMain);
    px(ctx, 16, hy + 2, 3, 2, '#4be8ff');
    px(ctx, 11, hy - 2, 1, 3, cSec); // helmet antenna
  } else if (isDamned) {
    // Iconic Legion of the Damned black helmet with painted bone skull mask & fiery eyes!
    px(ctx, 12, hy, 7, 6, '#1c1a21');
    px(ctx, 13, hy + 1, 5, 4, '#e6dcc5'); // bone skull face
    px(ctx, 13, hy + 2, 2, 1, '#ff6b24'); // burning eye socket
    px(ctx, 16, hy + 2, 2, 1, '#ff6b24');
    px(ctx, 14, hy + 4, 3, 1, '#1c1a21'); // teeth slits
    px(ctx, 13, hy - 1, 5, 1, '#ff7b2e'); // faint fire glow on brow
  } else {
    // Space Marine / Wolf Helmet / Plague Helmet
    px(ctx, 12, hy, 7, 6, cMain);
    px(ctx, 13, hy + 1, 5, 2, cLight);
    // Glowing Eye Visor
    const visorCol = isPlague ? '#ff5252' : isSpaceWolf ? '#6be3ff' : '#ff3b30';
    px(ctx, 14, hy + 3, 4, 1, visorCol);
    if (isPlague) {
      // Single Nurgle Horn!
      px(ctx, 15, hy - 3, 2, 3, '#d4c39a');
    }
  }

  // ==================== DISTINCTIVE WEAPONS & SPECIALIST GEAR ====================
  const wy = ty + 2;

  switch (tmpl.sprite) {
    case 'sw_skjald':
    case 'sw_rune_priest':
    case 'pm_caster': {
      // Glowing Psychic Staff / Rune Staff + Lightning Orb!
      const glow = isPlague ? '#a2f054' : '#63e8ff';
      px(ctx, 23, 5 + bob, 2, 21, '#8c6d46');
      px(ctx, 22, 3 + bob, 4, 4, glow);
      px(ctx, 23, 4 + bob, 2, 2, '#ffffff');
      px(ctx, 6, wy, 3, 3, glow); // offhand psychic spell!
      break;
    }
    case 'sw_wg_leader': {
      // Round Fenrisian Storm Shield (left) + Massive Thunder Hammer (right)!
      px(ctx, 5, ty + 1, 6, 8, '#d9a838');
      px(ctx, 6, ty + 2, 4, 6, '#4c718c');
      px(ctx, 7, ty + 4, 2, 2, '#7ce8ff');
      // Raised Thunder Hammer
      px(ctx, 22, 7 + bob, 2, 12, '#8c6d46');
      px(ctx, 20, 5 + bob, 6, 4, '#9fb1bf');
      px(ctx, 21, 6 + bob, 4, 2, '#7ce8ff');
      break;
    }
    case 'sm_captain': {
      // Glowing Plasma Pistol (left) + Giant Golden Power Fist (right) just like image.png!
      px(ctx, 5, wy + 2, 5, 3, '#39424e');
      px(ctx, 5, wy + 1, 3, 2, '#5ce1ff'); // plasma coil!
      px(ctx, 21, wy - 1, 6, 6, '#2b5597');
      px(ctx, 22, wy, 5, 4, '#f0c24b'); // golden power fist!
      break;
    }
    case 'sw_headtaker':
    case 'adm_ruststalker': {
      // Twin Glowing Frost Claws / Transonic Blades!
      const bladeCol = isSpaceWolf ? '#7ce8ff' : '#e0f7ff';
      px(ctx, 3, wy + 1, 6, 2, bladeCol);
      px(ctx, 4, wy + 3, 5, 1, '#ffffff');
      px(ctx, 21, wy, 7, 2, bladeCol);
      px(ctx, 22, wy + 2, 6, 1, '#ffffff');
      break;
    }
    case 'sw_frosteye':
    case 'sm_sniper':
    case 'ork_snipa':
    case 'adm_arquebus':
    case 'tau_rail': {
      // Long Precision Sniper / Rail Rifle with Scope & Silencer!
      const gunCol = tmpl.sprite === 'tau_rail' ? '#d98829' : '#3a414a';
      px(ctx, 13, wy + 2, 16, 3, gunCol);
      px(ctx, 17, wy, 4, 2, '#6c7a89'); // scope
      px(ctx, 27, wy + 2, 3, 2, tmpl.sprite === 'tau_rail' ? '#4be8ff' : '#7b8794');
      if (tmpl.sprite === 'tau_rail') {
        px(ctx, 19, wy + 3, 8, 1, '#4be8ff'); // glowing rail capacitor!
      }
      break;
    }
    case 'sw_grey_hunter':
    case 'adm_plasma':
    case 'tau_ion':
    case 'sw_trapmaster':
    case 'lotd_plasma': {
      // Glowing Cyan Plasma Gun / Haywire Mine!
      px(ctx, 14, wy + 2, 12, 4, '#363d47');
      px(ctx, 17, wy + 1, 6, 2, '#5ce1ff'); // bright plasma coils!
      px(ctx, 18, wy + 1, 4, 1, '#ffffff');
      if (tmpl.sprite === 'sw_trapmaster') {
        // Orange Haywire Mine held in offhand!
        px(ctx, 5, wy + 2, 4, 4, '#ff9642');
        px(ctx, 6, wy + 3, 2, 2, '#fff59d');
      }
      break;
    }
    case 'lotd_melta': {
      // Infernal Meltagun with glowing orange barrel!
      px(ctx, 14, wy + 2, 13, 4, '#3a414a');
      px(ctx, 24, wy + 2, 4, 3, '#ff6b24');
      px(ctx, 26, wy + 3, 2, 2, '#ffe066');
      break;
    }
    case 'lotd_incinerator':
    case 'nob_skorcha_boss': {
      // Heavy Flamer / Skorcha with burning pilot light!
      px(ctx, 13, wy + 2, 14, 4, '#444c56');
      px(ctx, 16, wy + 5, 4, 3, '#b8421f'); // fuel tank
      px(ctx, 26, wy + 1, 3, 3, '#ff6b24');
      px(ctx, 27, wy, 2, 2, '#ffe066');
      break;
    }
    case 'lotd_sergeant': {
      // Blazing Hellfire Blade + Damnation Bolt Pistol!
      px(ctx, 22, 6 + bob, 3, 12, '#ff6b24');
      px(ctx, 23, 7 + bob, 1, 9, '#ffe066');
      px(ctx, 5, wy + 2, 5, 3, '#2b2833');
      break;
    }
    case 'ork_breacha': {
      // Huge Industrial Breaching Ram!
      px(ctx, 11, wy + 2, 17, 5, '#5b636b');
      px(ctx, 24, wy + 1, 5, 7, '#e89d38'); // hazard striped ram head!
      px(ctx, 26, wy + 2, 2, 5, '#2b2b2b');
      break;
    }
    case 'ork_nob':
    case 'nob_killa_boss': {
      // Massive Hydraulic Power Klaw!
      px(ctx, 20, wy - 1, 8, 7, '#c93c2e');
      px(ctx, 25, wy - 1, 4, 2, '#dce3ea');
      px(ctx, 25, wy + 4, 4, 2, '#dce3ea');
      break;
    }
    case 'nob_hacka_boss': {
      // Huge Big Choppa Axe!
      px(ctx, 21, wy - 2, 2, 13, '#6e5236');
      px(ctx, 23, wy - 2, 5, 6, '#cfd6de');
      px(ctx, 27, wy - 1, 2, 4, '#f6c343');
      break;
    }
    case 'nob_klobber_boss': {
      // Giant Gobsmakka Maul!
      px(ctx, 21, wy - 1, 2, 12, '#5c6670');
      px(ctx, 19, wy - 3, 7, 5, '#9ea8b2');
      px(ctx, 24, wy - 2, 2, 3, '#ffd166');
      break;
    }
    case 'nob_dakka_boss': {
      // Oversized Twin Kustom Shoota Deck!
      px(ctx, 13, wy + 1, 15, 5, '#3a414a');
      px(ctx, 16, wy + 5, 5, 3, '#f6c343'); // golden ammo drum
      px(ctx, 26, wy + 2, 3, 3, '#ff922e'); // muzzle flash
      break;
    }
    case 'pm_fighter': {
      // Spiked Nurgle Flail of Corruption!
      px(ctx, 21, wy - 3, 2, 9, '#7a5c3c');
      px(ctx, 23, wy + 2, 5, 5, '#8c996b');
      px(ctx, 25, wy + 3, 2, 2, '#a6db5c');
      break;
    }
    case 'sw_blood_claw':
    case 'sm_grenadier':
    case 'sw_scout_leader': {
      // Chainsword / Frost Power Sword + Pistol!
      const swordCol = tmpl.sprite === 'sw_scout_leader' ? '#7ce8ff' : '#d9483b';
      px(ctx, 22, 7 + bob, 3, 11, swordCol);
      px(ctx, 24, 8 + bob, 1, 9, '#f2f5f7'); // saw teeth / edge!
      px(ctx, 6, wy + 2, 4, 3, '#3b424c');
      break;
    }
    default: {
      // Bolter / Blight Launcher / Shoota / Carbine
      px(ctx, 13, wy + 2, 12, 4, '#363d47');
      px(ctx, 16, wy + 5, 3, 3, '#586270'); // sickle/box magazine
      px(ctx, 23, wy + 2, 3, 2, '#788494');
      break;
    }
  }

  const finished = applyPixelOutline(raw, '#14161c', withStickerBorder ? '#f5eedc' : undefined);
  setBoundedMapEntry(spriteCache, key, finished, MAX_SPRITE_CACHE_ENTRIES);
  return finished;
}

export function getOperativeDataUrl(
  tmpl: OperativeTemplate,
  withStickerBorder = true,
  skinId?: string
): string {
  const resolvedSkinId = skinId && skinId.trim() ? skinId : DEFAULT_SKIN_ID;
  const isDefaultSkin = resolvedSkinId === DEFAULT_SKIN_ID;
  const hdUrl = HD_OPERATIVE_SPRITE_URLS[tmpl.sprite];

  if (isDefaultSkin) {
    if (hdUrl) {
      // Also trigger background Image decode so canvas battles have it ready immediately
      getDecodedHdSpriteImage(tmpl.sprite);
      return hdUrl;
    }
    const c = getOperativePixelCanvas(tmpl, withStickerBorder, 0);
    return c.toDataURL();
  }

  const hdImg = getDecodedHdSpriteImage(tmpl.sprite);
  const cacheKey = `${tmpl.templateId}_${resolvedSkinId}_${
    withStickerBorder ? 'stk' : 'raw'
  }_${hdImg ? 'hd' : 'proc'}`;
  const cached = tintedDataUrlCache.get(cacheKey);
  if (cached) return cached;

  if (!canCreateRendererCanvas()) {
    return hdUrl || '';
  }

  const baseCanvas = getOperativePixelCanvas(tmpl, withStickerBorder, 0, !hdImg);
  const tinted = bakeSkinTintedCanvas(baseCanvas, resolvedSkinId);
  const url = typeof tinted.toDataURL === 'function' ? tinted.toDataURL() : hdUrl || '';
  if (url) {
    setBoundedMapEntry(
      tintedDataUrlCache,
      cacheKey,
      url,
      MAX_TINTED_URL_CACHE_ENTRIES
    );
  }
  return url;
}

export function getSpriteArchetypeDataUrl(archetype: SpriteArchetype): string {
  return HD_OPERATIVE_SPRITE_URLS[archetype] || '';
}

export function getFactionHeroDataUrl(
  factionId: FactionId,
  fallbackTmpl: OperativeTemplate
): string {
  return HD_FACTION_HERO_URLS[factionId] || getOperativeDataUrl(fallbackTmpl, true);
}

// Smooth Bold-Outlined Vector Cartoon Faction Emblems (matching Q-version card style!)
const emblemCache = new Map<string, string>();
export function getFactionEmblemDataUrl(
  emblem: FactionGroup['emblemType'],
  color: string
): string {
  const key = `${emblem}_${color}`;
  if (emblemCache.has(key)) return emblemCache.get(key)!;

  let innerSvg = '';
  if (emblem === 'wolf') {
    innerSvg = `
      <path d="M12 10 L18 22 L28 18 L38 10 L41 24 L52 30 L42 38 L44 50 L26 48 L14 42 Z" fill="${color}" stroke="#181b22" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="34" cy="27" r="3.2" fill="#7be3ff" stroke="#181b22" stroke-width="1.8"/>
      <path d="M34 38 L38 43 L41 37" fill="#faf4e4" stroke="#181b22" stroke-width="2" stroke-linejoin="round"/>
    `;
  } else if (emblem === 'aquila') {
    // Classic Ultramarines / Angels of Death U-Shield Crest (like reference image.png top card!)
    innerSvg = `
      <path d="M12 12 H52 V32 C52 45 40 54 32 56 C24 54 12 45 12 32 Z" fill="${color}" stroke="#181b22" stroke-width="4" stroke-linejoin="round"/>
      <path d="M21 19 V31 C21 38 26 43 32 43 C38 43 43 38 43 31 V19 H37 V31 C37 34.5 35 37 32 37 C29 37 27 34.5 27 31 V19 Z" fill="#faf4e4" stroke="#181b22" stroke-width="2.2"/>
      <path d="M32 14 V25 M27 19 H37" stroke="#faf4e4" stroke-width="3.2" stroke-linecap="round"/>
    `;
  } else if (emblem === 'nurgle') {
    // Nurgle Tri-Lobe Mark (like reference image.png 2nd card!)
    innerSvg = `
      <circle cx="32" cy="18" r="10" fill="${color}" stroke="#181b22" stroke-width="4"/>
      <circle cx="20" cy="39" r="10" fill="${color}" stroke="#181b22" stroke-width="4"/>
      <circle cx="44" cy="39" r="10" fill="${color}" stroke="#181b22" stroke-width="4"/>
      <circle cx="32" cy="32" r="9" fill="${color}"/>
      <circle cx="32" cy="18" r="4" fill="#d9f0a5" stroke="#181b22" stroke-width="2"/>
      <circle cx="20" cy="39" r="4" fill="#d9f0a5" stroke="#181b22" stroke-width="2"/>
      <circle cx="44" cy="39" r="4" fill="#d9f0a5" stroke="#181b22" stroke-width="2"/>
    `;
  } else if (emblem === 'mechanicus') {
    // Cog Mechanicum (like reference image.png 3rd card!)
    innerSvg = `
      <circle cx="32" cy="32" r="17" fill="#323842" stroke="#181b22" stroke-width="4"/>
      <path d="M32 8 V56 M8 32 H56 M15 15 L49 49 M49 15 L15 49" stroke="#181b22" stroke-width="7" stroke-linecap="round"/>
      <circle cx="32" cy="32" r="16" fill="${color}" stroke="#181b22" stroke-width="3.5"/>
      <circle cx="32" cy="30" r="8.5" fill="#faf4e4" stroke="#181b22" stroke-width="2.5"/>
      <path d="M32 21.5 A8.5 8.5 0 0 0 32 38.5 Z" fill="#232730"/>
      <rect x="27" y="37" width="10" height="6" rx="1.5" fill="#faf4e4" stroke="#181b22" stroke-width="2"/>
    `;
  } else if (emblem === 'ork') {
    // Horned Ork Shield / Skull (like reference image.png 4th card!)
    innerSvg = `
      <path d="M12 14 L22 20 H42 L52 14 L49 38 L38 52 H26 L15 38 Z" fill="#364a2a" stroke="#181b22" stroke-width="4" stroke-linejoin="round"/>
      <polygon points="22,28 29,31 23,34" fill="#faf4e4"/>
      <polygon points="42,28 35,31 41,34" fill="#faf4e4"/>
      <path d="M22 44 L26 37 L30 44 M34 44 L38 37 L42 44" fill="#faf4e4" stroke="#181b22" stroke-width="1.8" stroke-linejoin="round"/>
    `;
  } else if (emblem === 'damned') {
    // Legion of the Damned Burning Skull Crest
    innerSvg = `
      <path d="M32 6 C22 14 14 22 16 36 C18 46 24 52 32 56 C40 52 46 46 48 36 C50 22 42 14 32 6 Z" fill="#ff6b24" stroke="#181b22" stroke-width="4" stroke-linejoin="round"/>
      <path d="M32 14 C25 20 22 28 24 37 C26 42 29 45 32 47 C35 45 38 42 40 37 C42 28 39 20 32 14 Z" fill="#ffe066"/>
      <ellipse cx="32" cy="34" rx="11" ry="12" fill="#e6dcc5" stroke="#181b22" stroke-width="3.2"/>
      <circle cx="28" cy="33" r="3" fill="#ff5226"/>
      <circle cx="36" cy="33" r="3" fill="#ff5226"/>
      <path d="M27 42 V47 M32 42 V48 M37 42 V47" stroke="#181b22" stroke-width="2.4" stroke-linecap="round"/>
    `;
  } else if (emblem === 'nobz') {
    // Armageddon Nobz Mob Spiked Iron-Jaw Boss Skull
    innerSvg = `
      <path d="M10 12 L20 18 L32 8 L44 18 L54 12 L50 38 L40 54 H24 L14 38 Z" fill="${color}" stroke="#181b22" stroke-width="4" stroke-linejoin="round"/>
      <rect x="20" y="34" width="24" height="12" rx="2" fill="#4f5863" stroke="#181b22" stroke-width="2.5"/>
      <path d="M23 34 L25 28 L27 34 M37 34 L39 28 L41 34" fill="#faf4e4" stroke="#181b22" stroke-width="1.6"/>
      <polygon points="21,24 29,27 22,30" fill="#ffe066"/>
      <polygon points="43,24 35,27 42,30" fill="#ffe066"/>
    `;
  } else {
    // T'au Empire Sept Crest
    innerSvg = `
      <circle cx="32" cy="32" r="20" fill="${color}" stroke="#181b22" stroke-width="4"/>
      <circle cx="32" cy="25" r="8" fill="#faf4e4" stroke="#181b22" stroke-width="2.8"/>
      <path d="M20 43 C24 36 40 36 44 43" fill="none" stroke="#faf4e4" stroke-width="4.5" stroke-linecap="round"/>
      <line x1="32" y1="33" x2="32" y2="50" stroke="#faf4e4" stroke-width="4" stroke-linecap="round"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${innerSvg}</svg>`;
  const url = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  setBoundedMapEntry(emblemCache, key, url, MAX_EMBLEM_CACHE_ENTRIES);
  return url;
}

export function getPixelSpriteCacheStats(): PixelSpriteCacheStats {
  return {
    spriteCacheSize: spriteCache.size,
    boardSpriteCacheSize: boardSpriteCache.size,
    tintedDataUrlCacheSize: tintedDataUrlCache.size,
    hdImageCacheSize: hdImageCache.size,
    emblemCacheSize: emblemCache.size,
  };
}

export function clearPixelSpriteCachesForTest(): void {
  spriteCache.clear();
  boardSpriteCache.clear();
  tintedDataUrlCache.clear();
  hdImageCache.clear();
  emblemCache.clear();
}
