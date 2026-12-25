import { afterEach, describe, expect, it } from 'vitest';
import type { FactionId, FloatingEffect, RosterVariantId } from '../types/game';
import { ALL_ROSTERS, FACTION_GROUPS } from '../data/factions';
import { KILLZONES } from '../data/missions';
import { HD_OPERATIVE_SPRITE_URLS } from '../assets/hdPixelSprites';
import {
  applyMapThemePalette,
  COMBAT_VFX_STYLES,
  COMMANDER_AVATARS,
  DEFAULT_MAP_THEME_ID,
  DEFAULT_PEDESTAL_ID,
  DEFAULT_SKIN_ID,
  DEFAULT_VFX_ID,
  getCombatVfxStyleById,
  getCommanderAvatarById,
  getCosmeticCategoryById,
  getCosmeticPriceById,
  getDiceSkinClassForVfx,
  getMapThemeById,
  getPedestalStyleById,
  getRosterUnlockMeta,
  getTeamSkinById,
  getTeamSkinsForFaction,
  MAP_THEMES,
  PEDESTAL_STYLES,
  resolveDiceSkinClass,
  ROSTER_UNLOCK_CATALOG,
  STARTER_FREE_ROSTER_IDS,
  TEAM_SKINS,
  TOTAL_COLLECTIBLE_COSMETICS,
  transformSkinPixelRgba,
} from '../data/cosmetics';
import {
  BattleParticlePool,
  drawStylizedPedestalRim,
  MAX_AMBIENT_PARTICLES,
  MAX_BATTLE_PARTICLES,
} from '../renderer/particleVfx';
import { bakeSkinTintedCanvas } from '../renderer/pixelSprites';
import { createRendererCanvas } from '../renderer/canvasFactory';
import { AnimatedDiceRow, PixelD6Cube, PixelDiceTray } from '../components/PixelDiceRoller';

interface MockPixelCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  getContext: (type: string) => {
    getImageData: (x: number, y: number, w: number, h: number) => ImageData;
    putImageData: (img: ImageData, x: number, y: number) => void;
    drawImage: () => void;
  } | null;
  toDataURL: () => string;
}

function createMockPixelCanvas(
  width: number,
  height: number,
  initialPixels?: Uint8ClampedArray
): MockPixelCanvas {
  const pixels = initialPixels
    ? new Uint8ClampedArray(initialPixels)
    : new Uint8ClampedArray(width * height * 4);
  const canvas: MockPixelCanvas = {
    width,
    height,
    pixels,
    getContext: (type: string) => {
      if (type !== '2d') return null;
      return {
        getImageData: (_x: number, _y: number, w: number, h: number) =>
          ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(canvas.pixels),
          }) as ImageData,
        putImageData: (img: ImageData) => {
          canvas.pixels.set(img.data);
        },
        drawImage: () => {},
      };
    },
    toDataURL: () => 'data:image/png;base64,mock',
  };
  return canvas;
}

interface RecordedDrawCall {
  op: string;
  args: number[];
  fillStyle?: string;
  strokeStyle?: string;
}

function createMockRender2dContext(): {
  ctx: CanvasRenderingContext2D;
  calls: RecordedDrawCall[];
} {
  const calls: RecordedDrawCall[] = [];
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(val: string) {
      fillStyle = val;
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(val: string) {
      strokeStyle = val;
    },
    lineWidth: 1,
    lineCap: 'butt',
    globalCompositeOperation: 'source-over',
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    setLineDash: () => {},
    fill: () => {
      calls.push({ op: 'fill', args: [], fillStyle });
    },
    stroke: () => {
      calls.push({ op: 'stroke', args: [], strokeStyle });
    },
    arc: (x: number, y: number, r: number, s: number, e: number) => {
      calls.push({ op: 'arc', args: [x, y, r, s, e] });
    },
    ellipse: (
      x: number,
      y: number,
      rx: number,
      ry: number,
      rot: number,
      s: number,
      e: number
    ) => {
      calls.push({ op: 'ellipse', args: [x, y, rx, ry, rot, s, e] });
    },
    moveTo: (x: number, y: number) => {
      calls.push({ op: 'moveTo', args: [x, y] });
    },
    lineTo: (x: number, y: number) => {
      calls.push({ op: 'lineTo', args: [x, y] });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('Zero-P2W Roster Unlock Catalog & Cosmetics Data (INV-09, INV-11)', () => {
  it('covers all 9 exact RosterVariantIds with 3 free starters and exact Gold prices', () => {
    expect(ROSTER_UNLOCK_CATALOG).toHaveLength(9);
    expect(ALL_ROSTERS).toHaveLength(9);

    const expectedPrices: Record<RosterVariantId, number> = {
      aod_intercession: 0,
      sw_wolf_scouts: 0,
      ork_kommandos: 0,
      sw_strike_pack: 600,
      pm_bubonic: 800,
      admech_clade: 1000,
      tau_pathfinders: 1200,
      lotd_spectral: 1500,
      ork_nobz_mob: 1500,
    };

    const seenIds = new Set<RosterVariantId>();
    for (const roster of ALL_ROSTERS) {
      const meta = getRosterUnlockMeta(roster.id);
      seenIds.add(meta.rosterId);
      expect(meta.rosterId).toBe(roster.id);
      expect(meta.factionId).toBe(roster.factionId);
      expect(meta.priceGold).toBe(expectedPrices[roster.id]);
      expect(meta.isStarterFree).toBe(expectedPrices[roster.id] === 0);
    }

    expect(seenIds.size).toBe(9);
    expect(STARTER_FREE_ROSTER_IDS).toEqual([
      'aod_intercession',
      'sw_wolf_scouts',
      'ork_kommandos',
    ]);
  });

  it('defines all 17 TEAM_SKINS across all 8 FactionIds (1 default + 2 per faction)', () => {
    expect(TEAM_SKINS).toHaveLength(17);
    expect(FACTION_GROUPS).toHaveLength(8);

    const defaultSkin = getTeamSkinById(DEFAULT_SKIN_ID);
    expect(defaultSkin.id).toBe('skin_default');
    expect(defaultSkin.factionId).toBe('all');
    expect(defaultSkin.priceGold).toBe(0);
    expect(defaultSkin.tintStrength).toBe(0);

    for (const fg of FACTION_GROUPS) {
      const factionSkins = getTeamSkinsForFaction(fg.id);
      expect(factionSkins).toHaveLength(3);
      expect(factionSkins[0].id).toBe('skin_default');
      const exclusiveSkins = factionSkins.filter((s) => s.factionId === fg.id);
      expect(exclusiveSkins).toHaveLength(2);
      for (const s of exclusiveSkins) {
        expect(s.priceGold).toBeGreaterThan(0);
        expect(s.tintStrength).toBeGreaterThanOrEqual(0.28);
        expect(s.tintStrength).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('defines all 6 PEDESTAL_STYLES with strict centerAlpha <= 0.22 (INV-11)', () => {
    expect(PEDESTAL_STYLES).toHaveLength(6);
    const defaultPedestal = getPedestalStyleById(DEFAULT_PEDESTAL_ID);
    expect(defaultPedestal.priceGold).toBe(0);

    const uniquePatterns = new Set<string>();
    for (const ped of PEDESTAL_STYLES) {
      expect(ped.centerAlpha).toBeGreaterThan(0);
      expect(ped.centerAlpha).toBeLessThanOrEqual(0.22);
      uniquePatterns.add(ped.pattern);
    }
    expect(uniquePatterns.size).toBe(6);
  });

  it('defines all 5 COMBAT_VFX_STYLES with valid dice skin classes and fallback behavior', () => {
    expect(COMBAT_VFX_STYLES).toHaveLength(5);
    expect(getDiceSkinClassForVfx(DEFAULT_VFX_ID)).toBe('dice-skin-standard');
    expect(getDiceSkinClassForVfx('vfx_plasma_arc')).toBe('dice-skin-plasma');
    expect(getDiceSkinClassForVfx('vfx_waaagh_shockwave')).toBe('dice-skin-ork');
    expect(getDiceSkinClassForVfx('vfx_imperial_sanctified')).toBe('dice-skin-gold');
    expect(getDiceSkinClassForVfx('vfx_warp_soulfire')).toBe('dice-skin-bone');

    // PixelDiceRoller resolver & component export checks
    expect(PixelD6Cube).toBeDefined();
    expect(PixelDiceTray).toBe(AnimatedDiceRow);
    expect(resolveDiceSkinClass(undefined, undefined)).toBe('dice-skin-standard');
    expect(resolveDiceSkinClass(undefined, 'vfx_standard')).toBe('dice-skin-standard');
    expect(resolveDiceSkinClass(undefined, 'vfx_plasma_arc')).toBe('dice-skin-plasma');
    expect(resolveDiceSkinClass(undefined, 'dice-skin-gold')).toBe('dice-skin-gold');
    expect(resolveDiceSkinClass('dice-skin-ork', 'vfx_standard')).toBe('dice-skin-ork');
  });

  it('defines all 4 MAP_THEMES and transforms ground palettes purely via applyMapThemePalette', () => {
    expect(MAP_THEMES).toHaveLength(4);
    const volkusPalette = KILLZONES[0].groundPalette;
    const originalCopy = { ...volkusPalette };

    const classicResult = applyMapThemePalette(volkusPalette, DEFAULT_MAP_THEME_ID);
    expect(classicResult).toEqual(volkusPalette);
    expect(classicResult).not.toBe(volkusPalette);

    const hexRegex = /^#[0-9a-f]{6}$/i;
    for (const theme of MAP_THEMES) {
      expect(theme.ambientMaxParticles).toBeLessThanOrEqual(MAX_AMBIENT_PARTICLES);
      const mapped = applyMapThemePalette(volkusPalette, theme.id);
      expect(mapped.bg).toMatch(hexRegex);
      expect(mapped.mid).toMatch(hexRegex);
      expect(mapped.road).toMatch(hexRegex);
      expect(mapped.accent).toMatch(hexRegex);
      if (!theme.isDefault) {
        expect(mapped.bg).not.toBe(volkusPalette.bg);
      }
    }

    // Input palette must never be mutated
    expect(volkusPalette).toEqual(originalCopy);
  });

  it('defines 8 COMMANDER_AVATARS mapped to valid FactionIds, SpriteArchetypes, and templates', () => {
    expect(COMMANDER_AVATARS).toHaveLength(8);
    const allTemplateIds = new Set(
      ALL_ROSTERS.flatMap((r) => r.operatives.map((o) => o.templateId))
    );
    const seenFactions = new Set<FactionId>();

    for (const av of COMMANDER_AVATARS) {
      seenFactions.add(av.factionId);
      expect(HD_OPERATIVE_SPRITE_URLS[av.sprite]).toBeTruthy();
      expect(allTemplateIds.has(av.templateId)).toBe(true);
    }
    expect(seenFactions.size).toBe(8);
    expect(getCommanderAvatarById('unknown_id').id).toBe('avatar_sw_scout');
  });

  it('exposes accurate price/category lookups and total cosmetic count (32)', () => {
    expect(TOTAL_COLLECTIBLE_COSMETICS).toBe(32);
    expect(getCosmeticPriceById('skin_aod_imperial_gold')).toBe(450);
    expect(getCosmeticPriceById('pedestal_aquila_gold')).toBe(500);
    expect(getCosmeticPriceById('vfx_imperial_sanctified')).toBe(600);
    expect(getCosmeticPriceById('map_theme_hive_acid_neon')).toBe(550);
    expect(getCosmeticPriceById('does_not_exist')).toBeNull();

    expect(getCosmeticCategoryById('skin_sw_frost_13th')).toBe('team_skin');
    expect(getCosmeticCategoryById('pedestal_fenris_rune')).toBe('pedestal');
    expect(getCosmeticCategoryById('vfx_warp_soulfire')).toBe('combat_vfx');
    expect(getCosmeticCategoryById('map_theme_fenris_polar')).toBe('map_theme');
    expect(getCosmeticCategoryById('does_not_exist')).toBeNull();

    // Unknown IDs gracefully fall back to defaults
    expect(getTeamSkinById('unknown').id).toBe(DEFAULT_SKIN_ID);
    expect(getPedestalStyleById('unknown').id).toBe(DEFAULT_PEDESTAL_ID);
    expect(getCombatVfxStyleById('unknown').id).toBe(DEFAULT_VFX_ID);
    expect(getMapThemeById('unknown').id).toBe(DEFAULT_MAP_THEME_ID);
  });
});

describe('Luminance-Preserving Skin Baking (bakeSkinTintedCanvas & canvasFactory)', () => {
  const g = globalThis as unknown as {
    wx?: {
      createOffscreenCanvas?: (opts: {
        type: '2d';
        width: number;
        height: number;
      }) => HTMLCanvasElement;
    };
  };
  const originalWx = g.wx;

  afterEach(() => {
    g.wx = originalWx;
  });

  it('preserves transparent pixels, black ink outlines (Y < 0.13), and white highlights (Y > 0.91) while tinting midtones', () => {
    // 4 test pixels in a 2x2 sprite:
    // (0,0): transparent background
    // (1,0): black outline (Y ~ 0.068 < 0.13)
    // (0,1): white specular highlight (Y ~ 0.98 > 0.91)
    // (1,1): midtone Space Wolf armor blue-grey (Y ~ 0.41)
    const testPixels = new Uint8ClampedArray([
      100, 120, 140, 0,
      15, 18, 22, 255,
      250, 250, 250, 255,
      76, 113, 140, 255,
    ]);

    g.wx = {
      createOffscreenCanvas: ({ width, height }) =>
        createMockPixelCanvas(width, height) as unknown as HTMLCanvasElement,
    };

    // Verify canvasFactory routes cleanly through wx.createOffscreenCanvas
    const created = createRendererCanvas(2, 2);
    expect(created.width).toBe(2);
    expect(created.height).toBe(2);

    const srcCanvas = createMockPixelCanvas(2, 2, testPixels);

    // Default skin short-circuits with zero copy
    const defaultOut = bakeSkinTintedCanvas(
      srcCanvas as unknown as HTMLCanvasElement,
      DEFAULT_SKIN_ID
    );
    expect(defaultOut).toBe(srcCanvas);

    // Verify all 16 non-default skins preserve outline & highlight pixels identically
    for (const skin of TEAM_SKINS) {
      if (skin.isDefault) continue;

      const baked = bakeSkinTintedCanvas(
        srcCanvas as unknown as HTMLCanvasElement,
        skin.id
      ) as unknown as MockPixelCanvas;

      // Pixel 0: transparent untouched
      expect(Array.from(baked.pixels.slice(0, 4))).toEqual([100, 120, 140, 0]);
      // Pixel 1: black ink outline untouched
      expect(Array.from(baked.pixels.slice(4, 8))).toEqual([15, 18, 22, 255]);
      // Pixel 2: white highlight untouched
      expect(Array.from(baked.pixels.slice(8, 12))).toEqual([250, 250, 250, 255]);
      // Pixel 3: midtone armor recolored with valid alpha
      const midtone = Array.from(baked.pixels.slice(12, 16));
      expect(midtone[3]).toBe(255);
      expect(midtone.slice(0, 3)).not.toEqual([76, 113, 140]);

      // Direct pure helper parity check
      expect(transformSkinPixelRgba(15, 18, 22, 255, skin)).toEqual([15, 18, 22, 255]);
      expect(transformSkinPixelRgba(250, 250, 250, 255, skin)).toEqual([250, 250, 250, 255]);
    }
  });
});

describe('BattleParticlePool (160-Cap Zero-GC & Zero-NaN) & Pedestal Renderer', () => {
  it('enforces hard 160-particle cap and completes full spawn -> update -> render -> expire lifecycle with zero NaN', () => {
    let seed = 42;
    const deterministicRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const pool = new BattleParticlePool(MAX_BATTLE_PARTICLES, deterministicRng);
    expect(pool.capacity).toBe(160);

    // Spam bursts across all 5 COMBAT_VFX_STYLES well past capacity
    for (const style of COMBAT_VFX_STYLES) {
      pool.spawnCombatBurst('beam', 40, 40, style.id, 180, 120);
      pool.spawnCombatBurst('slash', 120, 140, style.id);
      pool.spawnCombatBurst('explosion', 200, 200, style.id);
      pool.spawnCombatBurst('crit', 250, 150, style.id);
      pool.spawnCombatBurst('damage', 90, 220, style.id);
      pool.spawnCombatBurst('heal', 110, 110, style.id);
    }

    expect(pool.getActiveCount()).toBeLessThanOrEqual(160);
    expect(pool.getActiveCount()).toBe(160);
    expect(pool.hasActiveCombatParticles()).toBe(true);

    // Reject NaN spawns gracefully
    expect(pool.spawnParticle({ x: Number.NaN, y: 100 })).toBe(false);
    expect(pool.spawnCombatBurst('damage', Number.POSITIVE_INFINITY, 50)).toBe(0);

    // Update with adverse dt values (NaN, negative, massive tab-switch jump)
    pool.update(Number.NaN);
    pool.update(-1);
    pool.update(5.0); // safely clamped to 0.1s

    // Render and verify zero NaN coordinates in every active particle & Canvas2D call
    const { ctx, calls } = createMockRender2dContext();
    pool.render(ctx);
    expect(calls.length).toBeGreaterThan(0);

    for (const p of pool.getParticlesSnapshot()) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Number.isFinite(p.vx)).toBe(true);
      expect(Number.isFinite(p.vy)).toBe(true);
      expect(Number.isFinite(p.age)).toBe(true);
    }
    for (const c of calls) {
      for (const arg of c.args) {
        expect(Number.isFinite(arg)).toBe(true);
      }
    }

    // Step forward until all combat particles expire
    for (let i = 0; i < 30; i++) {
      pool.update(0.05);
    }
    expect(pool.getActiveCount()).toBe(0);
    expect(pool.hasActiveCombatParticles()).toBe(false);
  });

  it('deduplicates FloatingEffect bursts by id and caps ambient map-theme particles <= 24', () => {
    const pool = new BattleParticlePool();
    const now = 10_000;
    const fxList: FloatingEffect[] = [
      {
        id: 'fx_beam_1',
        type: 'beam',
        x: 5,
        y: 10,
        targetX: 12,
        targetY: 14,
        color: '#84ffff',
        createdAt: now - 50,
      },
      {
        id: 'fx_crit_1',
        type: 'damage',
        x: 12,
        y: 14,
        text: '💥 暴击 -6',
        color: '#ffd54f',
        createdAt: now - 30,
      },
    ];

    const firstSpawn = pool.ingestFloatingEffects(fxList, 28, now, 'vfx_plasma_arc');
    expect(firstSpawn).toBeGreaterThan(0);

    // Re-ingesting same effect IDs spawns 0 duplicates
    const secondSpawn = pool.ingestFloatingEffects(fxList, 28, now + 16, 'vfx_plasma_arc');
    expect(secondSpawn).toBe(0);

    // Ambient theme spawning across all 4 MAP_THEMES
    pool.clear();
    for (const theme of MAP_THEMES) {
      for (let step = 0; step < 60; step++) {
        pool.updateAmbientTheme(theme.id, 616, 840, 0.05);
        pool.update(0.05);
      }
      if (theme.id === DEFAULT_MAP_THEME_ID) {
        expect(pool.getAmbientCount()).toBe(0);
      } else {
        expect(pool.getAmbientCount()).toBeGreaterThan(0);
        expect(pool.getAmbientCount()).toBeLessThanOrEqual(MAX_AMBIENT_PARTICLES);
        expect(pool.getAmbientCount()).toBeLessThanOrEqual(theme.ambientMaxParticles);
      }
      expect(pool.hasActiveCombatParticles()).toBe(false);
    }
  });

  it('renders all 6 pedestal styles cleanly via drawStylizedPedestalRim with centerAlpha <= 0.22', () => {
    const rgbaAlphaRegex = /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*([0-9.]+)\s*\)/;

    for (const ped of PEDESTAL_STYLES) {
      for (const isSelected of [false, true]) {
        const { ctx, calls } = createMockRender2dContext();
        drawStylizedPedestalRim(ctx, 120, 180, 16, 12, ped.id, '#4fc3f7', isSelected);

        expect(calls.length).toBeGreaterThan(0);
        // First fill call is the glass base center ellipse
        const firstFill = calls.find((c) => c.op === 'fill');
        expect(firstFill?.fillStyle).toBeTruthy();
        const match = firstFill?.fillStyle?.match(rgbaAlphaRegex);
        expect(match).not.toBeNull();
        const alphaVal = Number(match![1]);
        expect(alphaVal).toBeGreaterThan(0);
        expect(alphaVal).toBeLessThanOrEqual(0.22);

        for (const c of calls) {
          for (const arg of c.args) {
            expect(Number.isFinite(arg)).toBe(true);
          }
        }
      }
    }
  });
});
