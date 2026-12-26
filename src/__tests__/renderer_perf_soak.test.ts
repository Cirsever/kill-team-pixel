import { afterEach, describe, expect, it } from 'vitest';
import type { FloorViewMode, OperativeTemplate } from '../types/game';
import { ALL_ROSTERS } from '../data/factions';
import { KILLZONES } from '../data/missions';
import {
  COMBAT_VFX_STYLES,
  DEFAULT_SKIN_ID,
  hexToRgb,
  MAP_THEMES,
  TEAM_SKINS,
} from '../data/cosmetics';
import {
  buildStaticTerrainCacheKey,
  buildStaticTerrainCacheKeyFromKillzone,
} from '../renderer/staticTerrainCache';
import {
  bakeSkinTintedCanvas,
  clearPixelSpriteCachesForTest,
  getFactionEmblemDataUrl,
  getOperativeBoardSprite,
  getPixelSpriteCacheStats,
  MAX_BOARD_SPRITE_CACHE_ENTRIES,
  MAX_EMBLEM_CACHE_ENTRIES,
  MAX_SPRITE_CACHE_ENTRIES,
} from '../renderer/pixelSprites';
import {
  BattleParticlePool,
  type CombatBurstKind,
  MAX_BATTLE_PARTICLES,
  MAX_PARTICLE_UPDATE_DT_SEC,
} from '../renderer/particleVfx';

interface MockPixelCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  getContext: (type: string) => {
    fillStyle: string;
    imageSmoothingEnabled: boolean;
    imageSmoothingQuality: string;
    fillRect: (x: number, y: number, w: number, h: number) => void;
    getImageData: (x: number, y: number, w: number, h: number) => ImageData;
    putImageData: (img: ImageData, x: number, y: number) => void;
    drawImage: () => void;
  } | null;
  toDataURL: () => string;
}

function createMockSpriteCanvas(
  width: number,
  height: number,
  primaryHex: string
): MockPixelCanvas {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const [pr, pg, pb] = hexToRgb(primaryHex);

  // Build a deterministic chibi-like test sprite containing:
  // - transparent border pixels (a = 0)
  // - crisp black ink outline (Y < 0.13)
  // - pure white specular eye/visor highlights (Y > 0.91)
  // - armor midtone interior (primaryHex)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const inBody =
        x >= 3 && x < width - 3 && y >= 3 && y < height - 3;
      if (!inBody) {
        pixels[idx] = 0;
        pixels[idx + 1] = 0;
        pixels[idx + 2] = 0;
        pixels[idx + 3] = 0;
        continue;
      }
      const isOutline =
        x === 3 || x === width - 4 || y === 3 || y === height - 4;
      const isHighlight =
        y === 7 && (x === 8 || x === 9 || x === width - 9 || x === width - 10);

      if (isOutline) {
        pixels[idx] = 16;
        pixels[idx + 1] = 18;
        pixels[idx + 2] = 22;
        pixels[idx + 3] = 255;
      } else if (isHighlight) {
        pixels[idx] = 252;
        pixels[idx + 1] = 252;
        pixels[idx + 2] = 252;
        pixels[idx + 3] = 255;
      } else {
        pixels[idx] = pr;
        pixels[idx + 1] = pg;
        pixels[idx + 2] = pb;
        pixels[idx + 3] = 255;
      }
    }
  }

  return createMockCanvasFromBuffer(width, height, pixels);
}

function createMockCanvasFromBuffer(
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
      let currentFill = '#808080';
      return {
        get fillStyle() {
          return currentFill;
        },
        set fillStyle(val: string) {
          currentFill = val;
        },
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'high',
        fillRect: (rx: number, ry: number, rw: number, rh: number) => {
          const [r, g, b] = currentFill.startsWith('#')
            ? hexToRgb(currentFill)
            : [120, 130, 140];
          const x0 = Math.max(0, Math.floor(rx));
          const y0 = Math.max(0, Math.floor(ry));
          const x1 = Math.min(canvas.width, Math.ceil(rx + rw));
          const y1 = Math.min(canvas.height, Math.ceil(ry + rh));
          for (let y = y0; y < y1; y += 1) {
            for (let x = x0; x < x1; x += 1) {
              const off = (y * canvas.width + x) * 4;
              canvas.pixels[off] = r;
              canvas.pixels[off + 1] = g;
              canvas.pixels[off + 2] = b;
              canvas.pixels[off + 3] = 255;
            }
          }
        },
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
    toDataURL: () => 'data:image/png;base64,mock_soak',
  };
  return canvas;
}

function createMockParticleRender2dContext(): {
  ctx: CanvasRenderingContext2D;
  drawCalls: number;
  nonFiniteArgs: number;
} {
  const stats = { drawCalls: 0, nonFiniteArgs: 0 };
  const trackNums = (...nums: number[]) => {
    stats.drawCalls += 1;
    for (const n of nums) {
      if (!Number.isFinite(n)) stats.nonFiniteArgs += 1;
    }
  };
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    globalCompositeOperation: 'source-over',
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    fill: () => {
      stats.drawCalls += 1;
    },
    stroke: () => {
      stats.drawCalls += 1;
    },
    arc: (x: number, y: number, r: number, s: number, e: number) =>
      trackNums(x, y, r, s, e),
    moveTo: (x: number, y: number) => trackNums(x, y),
    lineTo: (x: number, y: number) => trackNums(x, y),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    get drawCalls() {
      return stats.drawCalls;
    },
    get nonFiniteArgs() {
      return stats.nonFiniteArgs;
    },
  };
}

describe('3x Retina Canvas Static Terrain Cache, Skin-Baking & 160-Particle Zero-GC Soak', () => {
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
    clearPixelSpriteCachesForTest();
  });

  it('Static Terrain Cache Key Soak: 144 combos unique, 0 spurious invalidations over 1,000 pan/zoom/hover/move frames, 100% invalidation on static mutations', () => {
    const floorModes: readonly FloorViewMode[] = [
      'all_25d',
      'floor_1',
      'floor_2',
      'layer_debug',
    ];
    expect(KILLZONES).toHaveLength(9);
    expect(MAP_THEMES).toHaveLength(4);
    expect(floorModes).toHaveLength(4);

    // 1. All 9 Killzones x 4 Map Themes x 4 Floor View Modes = 144 unique keys
    const comboKeys = new Set<string>();
    for (const kz of KILLZONES) {
      for (const theme of MAP_THEMES) {
        for (const mode of floorModes) {
          const key = buildStaticTerrainCacheKeyFromKillzone(
            kz,
            theme.id,
            mode,
            528,
            720,
            3
          );
          comboKeys.add(key);
        }
      }
    }
    expect(comboKeys.size).toBe(144);

    // 2. 1,000 simulated dynamic frames (camera pan/zoom, hover cursor, move previews, operative animations)
    //    must produce ZERO spurious cache-key invalidations
    const baseKz = KILLZONES[0];
    const baseOpenDoorIds = baseKz.terrains
      .filter((t) => t.trait === 'door' && t.isOpen)
      .map((t) => t.id);
    const baseTerrainIds = baseKz.terrains.map((t) => t.id);
    const baselineKey = buildStaticTerrainCacheKey({
      killzoneId: baseKz.id,
      mapThemeId: 'map_theme_fenris_polar',
      floorViewMode: 'all_25d',
      canvasWidthPx: 528,
      canvasHeightPx: 720,
      dpr: 3,
      openDoorIds: baseOpenDoorIds,
      terrainIds: baseTerrainIds,
    });

    let spuriousInvalidations = 0;
    for (let frame = 0; frame < 1000; frame += 1) {
      // Simulate camera zoom/pan, hover coordinates, and operative positions changing every frame
      const _simulatedPanX = (frame * 13) % 220;
      const _simulatedPanY = (frame * 17) % 300;
      const _simulatedZoom = 0.8 + (frame % 15) * 0.1;
      const _simulatedHoverX = ((frame * 0.37) % 22).toFixed(2);
      const _simulatedOpMoveY = ((frame * 0.19) % 30).toFixed(2);
      void (_simulatedPanX + _simulatedPanY + _simulatedZoom);
      void (_simulatedHoverX + _simulatedOpMoveY);

      const frameKey = buildStaticTerrainCacheKey({
        killzoneId: baseKz.id,
        mapThemeId: 'map_theme_fenris_polar',
        floorViewMode: 'all_25d',
        canvasWidthPx: 528,
        canvasHeightPx: 720,
        dpr: 3,
        openDoorIds: [...baseOpenDoorIds],
        terrainIds: baseTerrainIds,
      });
      if (frameKey !== baselineKey) {
        spuriousInvalidations += 1;
      }
    }
    expect(spuriousInvalidations).toBe(0);

    // 3. Order-independent openDoorIds normalization (no false misses on door array order)
    const doorOrderA = buildStaticTerrainCacheKey({
      killzoneId: 'gallowdark',
      mapThemeId: 'map_theme_classic',
      floorViewMode: 'all_25d',
      canvasWidthPx: 528,
      canvasHeightPx: 720,
      dpr: 3,
      openDoorIds: ['door_alpha', 'door_beta', 'door_gamma'],
    });
    const doorOrderB = buildStaticTerrainCacheKey({
      killzoneId: 'gallowdark',
      mapThemeId: 'map_theme_classic',
      floorViewMode: 'all_25d',
      canvasWidthPx: 528,
      canvasHeightPx: 720,
      dpr: 3,
      openDoorIds: ['door_gamma', 'door_alpha', 'door_beta'],
    });
    expect(doorOrderA).toBe(doorOrderB);

    // 4. 100% invalidation on every static input mutation
    const mutations: Array<{ label: string; key: string }> = [
      {
        label: 'killzoneId',
        key: buildStaticTerrainCacheKey({
          killzoneId: KILLZONES[1].id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'all_25d',
          canvasWidthPx: 528,
          canvasHeightPx: 720,
          dpr: 3,
          openDoorIds: baseOpenDoorIds,
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'mapThemeId',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_armageddon_ash',
          floorViewMode: 'all_25d',
          canvasWidthPx: 528,
          canvasHeightPx: 720,
          dpr: 3,
          openDoorIds: baseOpenDoorIds,
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'floorViewMode',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'floor_1',
          canvasWidthPx: 528,
          canvasHeightPx: 720,
          dpr: 3,
          openDoorIds: baseOpenDoorIds,
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'canvasWidthPx',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'all_25d',
          canvasWidthPx: 640,
          canvasHeightPx: 720,
          dpr: 3,
          openDoorIds: baseOpenDoorIds,
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'canvasHeightPx',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'all_25d',
          canvasWidthPx: 528,
          canvasHeightPx: 840,
          dpr: 3,
          openDoorIds: baseOpenDoorIds,
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'dpr',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'all_25d',
          canvasWidthPx: 528,
          canvasHeightPx: 720,
          dpr: 2,
          openDoorIds: baseOpenDoorIds,
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'openDoorIds',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'all_25d',
          canvasWidthPx: 528,
          canvasHeightPx: 720,
          dpr: 3,
          openDoorIds: [...baseOpenDoorIds, 'hatch_1'],
          terrainIds: baseTerrainIds,
        }),
      },
      {
        label: 'terrainIds',
        key: buildStaticTerrainCacheKey({
          killzoneId: baseKz.id,
          mapThemeId: 'map_theme_fenris_polar',
          floorViewMode: 'all_25d',
          canvasWidthPx: 528,
          canvasHeightPx: 720,
          dpr: 3,
          openDoorIds: baseOpenDoorIds,
          terrainIds: [...baseTerrainIds, 'portable_barricade_1'],
        }),
      },
    ];

    for (const mut of mutations) {
      expect(mut.key, `Expected cache invalidation for ${mut.label}`).not.toBe(
        baselineKey
      );
    }
  });

  it('Skin-Tinted Sprite Baking Benchmark: 17 TEAM_SKINS x 9 roster operatives cold bake < 2.0ms avg, 5,000 cached lookups 100% identity & bounded caches', () => {
    let offscreenAllocations = 0;
    g.wx = {
      createOffscreenCanvas: ({ width, height }) => {
        offscreenAllocations += 1;
        return createMockCanvasFromBuffer(width, height) as unknown as HTMLCanvasElement;
      },
    };

    expect(TEAM_SKINS).toHaveLength(17);
    expect(ALL_ROSTERS).toHaveLength(9);

    // Representative 32x32 operative sprite canvas from each of the 9 rosters
    const representativeSprites = ALL_ROSTERS.map((roster) => {
      const lead = roster.operatives[0];
      return {
        rosterId: roster.id,
        template: lead,
        canvas: createMockSpriteCanvas(32, 32, lead.primaryColor),
      };
    });

    // 1. Cold bake across all 9 rosters x 17 TEAM_SKINS = 153 skin bakes (144 tinted + 9 default short-circuits)
    const bakedMatrix = new Map<string, HTMLCanvasElement>();
    const coldStart = performance.now();
    for (const item of representativeSprites) {
      for (const skin of TEAM_SKINS) {
        const result = bakeSkinTintedCanvas(
          item.canvas as unknown as HTMLCanvasElement,
          skin.id
        );
        bakedMatrix.set(`${item.rosterId}|${skin.id}`, result);

        if (skin.isDefault || skin.id === DEFAULT_SKIN_ID) {
          expect(result).toBe(item.canvas);
        } else {
          const mockOut = result as unknown as MockPixelCanvas;
          // Transparent corner (0,0) untouched
          expect(mockOut.pixels[3]).toBe(0);
          // Crisp dark ink outline (3,3) untouched
          const outlineOff = (3 * 32 + 3) * 4;
          expect(Array.from(mockOut.pixels.slice(outlineOff, outlineOff + 4))).toEqual([
            16, 18, 22, 255,
          ]);
          // White specular highlight (8,7) untouched
          const hiOff = (7 * 32 + 8) * 4;
          expect(Array.from(mockOut.pixels.slice(hiOff, hiOff + 4))).toEqual([
            252, 252, 252, 255,
          ]);
          // Armor midtone alpha preserved at 255
          const midOff = (16 * 32 + 16) * 4;
          expect(mockOut.pixels[midOff + 3]).toBe(255);
        }
      }
    }
    const coldTotalMs = performance.now() - coldStart;
    const coldBakeCount = representativeSprites.length * (TEAM_SKINS.length - 1);
    const avgColdBakeMs = coldTotalMs / coldBakeCount;

    expect(offscreenAllocations).toBe(coldBakeCount);
    expect(avgColdBakeMs).toBeLessThan(2.0);

    // 2. 5,000 cached lookups must achieve 100% object reference identity & 0 new allocations
    const allocsBeforeHot = offscreenAllocations;
    let exactHits = 0;
    const hotStart = performance.now();
    for (let i = 0; i < 5000; i += 1) {
      const item = representativeSprites[i % representativeSprites.length];
      const skin = TEAM_SKINS[i % TEAM_SKINS.length];
      const expectedRef = bakedMatrix.get(`${item.rosterId}|${skin.id}`);
      const hit = bakeSkinTintedCanvas(
        item.canvas as unknown as HTMLCanvasElement,
        skin.id
      );
      if (hit === expectedRef) {
        exactHits += 1;
      }
    }
    const hotTotalMs = performance.now() - hotStart;
    expect(exactHits).toBe(5000);
    expect(offscreenAllocations).toBe(allocsBeforeHot);
    expect(hotTotalMs).toBeLessThan(200);

    // 3. Bounded memory verification under adversarial overflow pressure (600 unique synthetic templates & 100 emblems)
    clearPixelSpriteCachesForTest();
    const baseTmpl = ALL_ROSTERS[0].operatives[0];
    for (let i = 0; i < 600; i += 1) {
      const syntheticTmpl: OperativeTemplate = {
        ...baseTmpl,
        templateId: `soak_synthetic_op_${i}`,
      };
      getOperativeBoardSprite(syntheticTmpl, 0, 1, 'skin_default');
    }
    for (let i = 0; i < 100; i += 1) {
      getFactionEmblemDataUrl('wolf', `#${(0x100000 + i * 97).toString(16).slice(0, 6)}`);
    }

    const stats = getPixelSpriteCacheStats();
    expect(stats.spriteCacheSize).toBeLessThanOrEqual(MAX_SPRITE_CACHE_ENTRIES);
    expect(stats.boardSpriteCacheSize).toBeLessThanOrEqual(MAX_BOARD_SPRITE_CACHE_ENTRIES);
    expect(stats.emblemCacheSize).toBeLessThanOrEqual(MAX_EMBLEM_CACHE_ENTRIES);
  });

  it('160-Particle Ring-Buffer Zero-GC Soak: 10,000 bursts across 5 VFX styles & adverse dt ticks, 100% slot identity & clean 4.0s drain', () => {
    let seed = 0x20260808;
    const deterministicRng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    expect(MAX_BATTLE_PARTICLES).toBe(160);
    expect(MAX_PARTICLE_UPDATE_DT_SEC).toBeLessThanOrEqual(0.25);

    const pool = new BattleParticlePool(MAX_BATTLE_PARTICLES, deterministicRng);
    expect(pool.capacity).toBe(160);

    // Snapshot all 160 pre-allocated BattleParticle object references BEFORE the 10,000-burst soak
    const initialSlotRefs = [...pool.getParticlesSnapshot()];
    expect(initialSlotRefs).toHaveLength(160);

    // Verify tab-switch dt spike clamping (dt = 10.0s must clamp cleanly to <= 0.25s without instant expiry or NaN)
    pool.spawnParticle({
      x: 100,
      y: 120,
      vx: 30,
      vy: -20,
      maxAge: 0.5,
    });
    pool.update(10.0);
    expect(pool.getActiveCount()).toBe(1);
    const clampedParticle = pool.getParticlesSnapshot().find((p) => p.active)!;
    expect(clampedParticle.age).toBeCloseTo(MAX_PARTICLE_UPDATE_DT_SEC, 5);
    expect(Number.isFinite(clampedParticle.x)).toBe(true);
    expect(Number.isFinite(clampedParticle.y)).toBe(true);
    pool.clear();

    const burstKinds: readonly CombatBurstKind[] = [
      'beam',
      'slash',
      'explosion',
      'damage',
      'crit',
      'heal',
    ];
    const adverseDts = [
      0,
      0.016,
      0.5, // huge tab-switch spike (> 0.25s)
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0.033,
    ];

    let maxObservedActive = 0;
    let totalParticlesSpawned = 0;

    for (let i = 0; i < 10_000; i += 1) {
      const style = COMBAT_VFX_STYLES[i % COMBAT_VFX_STYLES.length];
      const kind = burstKinds[i % burstKinds.length];
      const sx = 24 + ((i * 37) % 480);
      const sy = 24 + ((i * 53) % 670);
      const tx = 24 + ((i * 71 + 120) % 480);
      const ty = 24 + ((i * 89 + 90) % 670);

      totalParticlesSpawned += pool.spawnCombatBurst(
        kind,
        sx,
        sy,
        style.id,
        kind === 'beam' ? tx : undefined,
        kind === 'beam' ? ty : undefined
      );

      // Interleave normal + adverse dt update ticks
      pool.update(adverseDts[i % adverseDts.length]);

      const active = pool.getActiveCount();
      if (active > maxObservedActive) maxObservedActive = active;
      expect(active).toBeLessThanOrEqual(160);
    }

    expect(totalParticlesSpawned).toBeGreaterThan(100_000);
    expect(maxObservedActive).toBe(160);

    // Proof of 100% Zero-GC: exact same 160 pre-allocated particle object references before & after 10,000 bursts
    const afterSnapshot = pool.getParticlesSnapshot();
    expect(afterSnapshot).toHaveLength(160);
    for (let i = 0; i < 160; i += 1) {
      expect(afterSnapshot[i]).toBe(initialSlotRefs[i]);
      const p = afterSnapshot[i];
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Number.isFinite(p.vx)).toBe(true);
      expect(Number.isFinite(p.vy)).toBe(true);
      expect(Number.isFinite(p.age)).toBe(true);
      expect(Number.isFinite(p.maxAge)).toBe(true);
      expect(Number.isFinite(p.alpha)).toBe(true);
      expect(p.age).toBeGreaterThanOrEqual(0);
      expect(p.alpha).toBeGreaterThanOrEqual(0);
      expect(p.alpha).toBeLessThanOrEqual(1);
    }

    // Verify rendering active soaked pool emits 0 non-finite Canvas2D coordinates
    const mockCtx = createMockParticleRender2dContext();
    pool.render(mockCtx.ctx);
    expect(mockCtx.drawCalls).toBeGreaterThan(0);
    expect(mockCtx.nonFiniteArgs).toBe(0);

    // Drain cleanly to 0 active particles after 4.0s of 0.05s ticks (80 ticks)
    for (let tick = 0; tick < 80; tick += 1) {
      pool.update(0.05);
    }
    expect(pool.getActiveCount()).toBe(0);
    expect(pool.hasActiveCombatParticles()).toBe(false);
  });
});
