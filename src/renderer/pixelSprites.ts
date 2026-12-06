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

const spriteCache = new Map<string, HTMLCanvasElement>();
const hdImageCache = new Map<SpriteArchetype, HTMLImageElement>();

function getDecodedHdSpriteImage(
  archetype: SpriteArchetype
): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  const url = HD_OPERATIVE_SPRITE_URLS[archetype];
  if (!url) return null;
  let img = hdImageCache.get(archetype);
  if (!img) {
    img = new Image();
    img.src = url;
    hdImageCache.set(archetype, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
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

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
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
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = w;
    finalCanvas.height = h;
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
  frame: 0 | 1 = 0
): HTMLCanvasElement {
  const hdImg = getDecodedHdSpriteImage(tmpl.sprite);
  const key = `${tmpl.templateId}_${hdImg ? 'hd' : 'proc'}_${
    withStickerBorder ? 'stk' : 'raw'
  }_${frame}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  if (hdImg) {
    const BOX = 112;
    const hdCanvas = document.createElement('canvas');
    hdCanvas.width = BOX;
    hdCanvas.height = BOX;
    const hCtx = hdCanvas.getContext('2d')!;
    hCtx.imageSmoothingEnabled = false;
    const scale = Math.min((BOX - 4) / hdImg.naturalWidth, (BOX - 6) / hdImg.naturalHeight);
    const dw = Math.max(1, Math.round(hdImg.naturalWidth * scale));
    const dh = Math.max(1, Math.round(hdImg.naturalHeight * scale));
    const dx = Math.round((BOX - dw) / 2);
    const dy = Math.round(BOX - dh - 2 - (frame === 1 ? 2 : 0));
    hCtx.drawImage(hdImg, dx, dy, dw, dh);
    spriteCache.set(key, hdCanvas);
    return hdCanvas;
  }

  const W = 32;
  const H = 32;
  const raw = document.createElement('canvas');
  raw.width = W;
  raw.height = H;
  const ctx = raw.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const cMain = tmpl.primaryColor;
  const cDark = shadeColor(cMain, -38);
  const cLight = shadeColor(cMain, 34);
  const cSec = tmpl.secondaryColor;
  const cTrim = tmpl.trimColor;
  const bob = frame === 1 ? 1 : 0;

  // 1. Draw Scenic Citadel Miniature Base at bottom (y = 26..29)
  const isOvalWolf = tmpl.baseSize === '60x35mm';
  const baseW = isOvalWolf ? 24 : tmpl.baseSize === '40mm' ? 20 : tmpl.baseSize === '25mm' ? 14 : 17;
  const bx = Math.floor((W - baseW) / 2);
  px(ctx, bx + 1, 28, baseW - 2, 2, '#1f2328'); // dark bevel rim
  px(ctx, bx, 27, baseW, 2, '#3c434d');
  px(ctx, bx + 2, 26, baseW - 4, 2, '#69727a'); // slate stone top
  // Scenic tuft/snow/toxic detail on base
  if (tmpl.sprite.startsWith('sw_') || tmpl.sprite === 'fenrisian_wolf') {
    px(ctx, bx + 3, 26, 4, 1, '#dceff7'); // Fenrisian snow patch
    px(ctx, bx + baseW - 6, 26, 3, 1, '#dceff7');
  } else if (tmpl.sprite.startsWith('pm_')) {
    px(ctx, bx + 4, 26, 5, 1, '#9be846'); // Nurgle slime pool
  } else {
    px(ctx, bx + 4, 26, 3, 1, '#859663'); // grass/rubble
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
    spriteCache.set(key, finished);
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
    spriteCache.set(key, finished);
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
    spriteCache.set(key, finished);
    return finished;
  }

  // ==================== HUMANOID / ASTARTES MINIATURE BUILDER ====================
  const isBulky =
    tmpl.sprite.startsWith('sm_') ||
    tmpl.sprite.startsWith('pm_') ||
    tmpl.sprite === 'sw_wg_leader' ||
    tmpl.sprite === 'sw_rune_priest' ||
    tmpl.sprite === 'sw_headtaker' ||
    tmpl.sprite === 'sw_grey_hunter' ||
    tmpl.sprite === 'sw_blood_claw' ||
    tmpl.sprite === 'ork_nob' ||
    tmpl.sprite === 'tau_stealth';

  const isOrk = tmpl.sprite.startsWith('ork_');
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
  }

  // Power Pack (Astartes / Plague / AdMech)
  if (isBulky || isSpaceWolf || isAdmech) {
    px(ctx, 9, ty - 2, 12, 6, cDark);
    px(ctx, 8, ty - 2, 3, 3, cMain);
    px(ctx, 19, ty - 2, 3, 3, cMain);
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
    case 'sw_trapmaster': {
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
    case 'ork_breacha': {
      // Huge Industrial Breaching Ram!
      px(ctx, 11, wy + 2, 17, 5, '#5b636b');
      px(ctx, 24, wy + 1, 5, 7, '#e89d38'); // hazard striped ram head!
      px(ctx, 26, wy + 2, 2, 5, '#2b2b2b');
      break;
    }
    case 'ork_nob': {
      // Massive Hydraulic Power Klaw!
      px(ctx, 20, wy - 1, 8, 7, '#c93c2e');
      px(ctx, 25, wy - 1, 4, 2, '#dce3ea');
      px(ctx, 25, wy + 4, 4, 2, '#dce3ea');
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
  spriteCache.set(key, finished);
  return finished;
}

export function getOperativeDataUrl(
  tmpl: OperativeTemplate,
  withStickerBorder = true
): string {
  const hdUrl = HD_OPERATIVE_SPRITE_URLS[tmpl.sprite];
  if (hdUrl) {
    // Also trigger background Image decode so canvas battles have it ready immediately
    getDecodedHdSpriteImage(tmpl.sprite);
    return hdUrl;
  }
  const c = getOperativePixelCanvas(tmpl, withStickerBorder, 0);
  return c.toDataURL();
}

export function getFactionHeroDataUrl(
  factionId: FactionId,
  fallbackTmpl: OperativeTemplate
): string {
  return HD_FACTION_HERO_URLS[factionId] || getOperativeDataUrl(fallbackTmpl, true);
}

// Crisp Pixel Faction Emblem generator for Faction Selection Cards
const emblemCache = new Map<string, string>();
export function getFactionEmblemDataUrl(emblem: FactionGroup['emblemType'], color: string): string {
  const key = `${emblem}_${color}`;
  if (emblemCache.has(key)) return emblemCache.get(key)!;

  const c = document.createElement('canvas');
  c.width = 20;
  c.height = 20;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  if (emblem === 'wolf') {
    // Space Wolves Snarling Wolf Head Crest!
    px(ctx, 4, 3, 3, 4, color);
    px(ctx, 11, 3, 3, 4, color);
    px(ctx, 4, 6, 11, 8, color);
    px(ctx, 8, 9, 9, 4, color);
    px(ctx, 6, 13, 8, 4, color);
    px(ctx, 11, 8, 2, 2, '#7fd8ff'); // ice eye
    px(ctx, 13, 13, 3, 1, '#f5eedc'); // fangs
  } else if (emblem === 'aquila') {
    // Angels of Death / Ultramarines Shield Wing Emblem
    px(ctx, 3, 3, 14, 11, color);
    px(ctx, 5, 14, 10, 3, color);
    px(ctx, 8, 17, 4, 2, color);
    px(ctx, 6, 5, 2, 6, '#f5eedc');
    px(ctx, 12, 5, 2, 6, '#f5eedc');
    px(ctx, 7, 10, 6, 2, '#f5eedc');
    px(ctx, 9, 4, 2, 4, '#f5eedc');
  } else if (emblem === 'nurgle') {
    // Nurgle Tri-lobe Biohazard Mark
    px(ctx, 8, 3, 4, 4, color);
    px(ctx, 4, 10, 4, 4, color);
    px(ctx, 12, 10, 4, 4, color);
    px(ctx, 7, 7, 6, 5, color);
    px(ctx, 9, 4, 2, 2, '#d8f0a8');
    px(ctx, 5, 11, 2, 2, '#d8f0a8');
    px(ctx, 13, 11, 2, 2, '#d8f0a8');
  } else if (emblem === 'mechanicus') {
    // Cog Mechanicum + Skull
    px(ctx, 5, 5, 10, 10, '#30363d');
    px(ctx, 9, 2, 2, 16, '#30363d');
    px(ctx, 2, 9, 16, 2, '#30363d');
    px(ctx, 7, 7, 6, 5, '#f5eedc');
    px(ctx, 7, 7, 3, 5, '#24282e');
    px(ctx, 8, 12, 4, 2, '#f5eedc');
  } else if (emblem === 'ork') {
    // Horned Ork Skull
    px(ctx, 4, 4, 3, 4, '#364a2a');
    px(ctx, 13, 4, 3, 4, '#364a2a');
    px(ctx, 5, 6, 10, 9, '#364a2a');
    px(ctx, 7, 9, 2, 2, '#f5eedc');
    px(ctx, 11, 9, 2, 2, '#f5eedc');
    px(ctx, 6, 13, 2, 3, '#f5eedc');
    px(ctx, 12, 13, 2, 3, '#f5eedc');
  } else {
    // T'au Empire Sept Crest
    px(ctx, 4, 4, 12, 12, color);
    px(ctx, 7, 6, 6, 6, '#f5eedc');
    px(ctx, 9, 11, 2, 6, '#f5eedc');
    px(ctx, 9, 7, 2, 2, color);
  }

  const outlined = applyPixelOutline(c, '#1c1f24');
  const url = outlined.toDataURL();
  emblemCache.set(key, url);
  return url;
}
