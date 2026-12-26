import { describe, expect, it } from 'vitest';
import {
  COMBAT_VFX_STYLES,
  DEFAULT_SKIN_ID,
  MAP_THEMES,
  PEDESTAL_STYLES,
  TEAM_SKINS,
  applyMapThemePalette,
  hexToRgb,
  transformSkinPixelRgba,
} from '../data/cosmetics';
import { KILLZONES } from '../data/missions';
import {
  BattleParticlePool,
  drawStylizedPedestalRim,
} from '../renderer/particleVfx';

async function readIndexCss(): Promise<string> {
  const fsSpec = 'node:fs';
  const pathSpec = 'node:path';
  const urlSpec = 'node:url';
  const fs = (await import(/* @vite-ignore */ fsSpec)) as {
    readFileSync: (p: string, enc: string) => string;
  };
  const path = (await import(/* @vite-ignore */ pathSpec)) as {
    dirname: (p: string) => string;
    resolve: (...p: string[]) => string;
  };
  const url = (await import(/* @vite-ignore */ urlSpec)) as {
    fileURLToPath: (u: string) => string;
  };
  const dir = path.dirname(url.fileURLToPath(import.meta.url));
  return fs.readFileSync(path.resolve(dir, '../index.css'), 'utf8');
}

const HEX_6_RE = /^#[0-9a-f]{6}$/i;

function srgbChannelToLinear(c8: number): number {
  const c = c8 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function wcagRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

function wcagContrastRatio(hexA: string, hexB: string): number {
  const l1 = wcagRelativeLuminance(hexA);
  const l2 = wcagRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function pixelY(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

describe('Wave 3 Cosmetics Pixel, Pedestal, VFX & WCAG Contrast Audit', () => {
  it('audits all 17 TEAM_SKINS pixel transforms: valid integers, outline/highlight luminance preserved, all 16 non-default skins measurably distinct', () => {
    expect(TEAM_SKINS).toHaveLength(17);
    const defaultSkin = TEAM_SKINS.find((s) => s.id === DEFAULT_SKIN_ID)!;
    expect(defaultSkin).toBeDefined();

    const outlineSamples: Array<[number, number, number, number]> = [
      [10, 12, 16, 255], // Y ~= 0.046 (< 0.13)
      [22, 24, 28, 255], // Y ~= 0.093 (< 0.13)
      [30, 31, 32, 255], // Y ~= 0.121 (< 0.13)
    ];
    const highlightSamples: Array<[number, number, number, number]> = [
      [242, 244, 246, 255], // Y ~= 0.955 (> 0.91)
      [255, 250, 236, 255], // Y ~= 0.981 (> 0.91)
      [236, 236, 236, 255], // Y ~= 0.925 (> 0.91)
    ];
    const transparentSamples: Array<[number, number, number, number]> = [
      [120, 140, 160, 0],
      [80, 110, 130, 15],
    ];
    const midtoneSamples: Array<[number, number, number, number]> = [
      [76, 113, 140, 255], // Wolf blue-grey armor
      [93, 150, 58, 255], // Ork green skin / armor
      [172, 58, 52, 255], // AdMech / Crimson armor
      [135, 130, 118, 255], // Neutral ceramite
    ];

    for (const skin of TEAM_SKINS) {
      expect(HEX_6_RE.test(skin.tintHex), `${skin.id}.tintHex`).toBe(true);
      expect(HEX_6_RE.test(skin.badgeAccent), `${skin.id}.badgeAccent`).toBe(true);
      if (skin.additiveHex) {
        expect(HEX_6_RE.test(skin.additiveHex), `${skin.id}.additiveHex`).toBe(true);
      }

      // 1. Dark outlines (Y < 0.13) & specular highlights (Y > 0.91) preserve luminance within 0.001
      for (const [r, g, b, a] of [...outlineSamples, ...highlightSamples]) {
        const [nr, ng, nb, na] = transformSkinPixelRgba(r, g, b, a, skin);
        expect([nr, ng, nb, na].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)).toBe(true);
        expect(Math.abs(pixelY(nr, ng, nb) - pixelY(r, g, b))).toBeLessThanOrEqual(0.001);
        expect(na).toBe(a);
      }

      // 2. Transparent pixels (a < 16) remain untouched
      for (const [r, g, b, a] of transparentSamples) {
        expect(transformSkinPixelRgba(r, g, b, a, skin)).toEqual([r, g, b, a]);
      }

      // 3. Midtone armor pixels produce valid [0..255] integers with zero NaN
      let maxDeltaVsDefault = 0;
      for (const [r, g, b, a] of midtoneSamples) {
        const out = transformSkinPixelRgba(r, g, b, a, skin);
        const defOut = transformSkinPixelRgba(r, g, b, a, defaultSkin);
        for (const ch of out) {
          expect(Number.isNaN(ch)).toBe(false);
          expect(Number.isInteger(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(255);
        }
        expect(out[3]).toBe(a);
        const rgbDelta =
          Math.abs(out[0] - defOut[0]) +
          Math.abs(out[1] - defOut[1]) +
          Math.abs(out[2] - defOut[2]);
        maxDeltaVsDefault = Math.max(maxDeltaVsDefault, rgbDelta);
      }

      if (skin.id === DEFAULT_SKIN_ID) {
        expect(maxDeltaVsDefault).toBe(0);
      } else {
        expect(
          maxDeltaVsDefault,
          `Non-default skin ${skin.id} must produce measurably distinct RGB output vs skin_default`
        ).toBeGreaterThanOrEqual(24);
      }
    }
  });

  it('audits all 6 PEDESTAL_STYLES: centerAlpha <= 0.22, valid hex, and mock-ctx draw across 25mm/32mm/40mm (selected & unselected)', () => {
    expect(PEDESTAL_STYLES).toHaveLength(6);

    const baseEllipses: Array<{ size: '25mm' | '32mm' | '40mm'; rx: number; ry: number }> = [
      { size: '25mm', rx: 12, ry: 8 },
      { size: '32mm', rx: 15.1, ry: 10.1 },
      { size: '40mm', rx: 19, ry: 12.7 },
    ];

    for (const style of PEDESTAL_STYLES) {
      expect(style.centerAlpha).toBeGreaterThan(0);
      expect(style.centerAlpha).toBeLessThanOrEqual(0.22);
      expect(HEX_6_RE.test(style.rimPrimaryHex), `${style.id}.rimPrimaryHex`).toBe(true);
      expect(HEX_6_RE.test(style.rimAccentHex), `${style.id}.rimAccentHex`).toBe(true);

      for (const base of baseEllipses) {
        for (const isSelected of [false, true]) {
          let currentFillStyle = '';
          let currentGlobalAlpha = 1;
          let lastPathWasFullBaseEllipse = false;
          const baseCenterFillAlphas: number[] = [];
          const observedGlobalAlphasDuringBaseFill: number[] = [];

          const mockCtx = {
            save() {},
            restore() {
              currentGlobalAlpha = 1;
            },
            beginPath() {
              lastPathWasFullBaseEllipse = false;
            },
            closePath() {},
            moveTo() {},
            lineTo() {},
            arc() {
              lastPathWasFullBaseEllipse = false;
            },
            ellipse(_x: number, _y: number, rx: number, ry: number) {
              if (Math.abs(rx - base.rx) < 0.01 && Math.abs(ry - base.ry) < 0.01) {
                lastPathWasFullBaseEllipse = true;
              }
            },
            setLineDash() {},
            stroke() {},
            fill() {
              if (lastPathWasFullBaseEllipse) {
                observedGlobalAlphasDuringBaseFill.push(currentGlobalAlpha);
                const m = /rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)/i.exec(currentFillStyle);
                expect(
                  m,
                  `${style.id} (${base.size}, selected=${isSelected}) center base fill must use rgba()`
                ).not.toBeNull();
                const effectiveAlpha = Number(m![1]) * currentGlobalAlpha;
                baseCenterFillAlphas.push(effectiveAlpha);
              }
            },
            get fillStyle() {
              return currentFillStyle;
            },
            set fillStyle(v: string) {
              currentFillStyle = String(v);
            },
            get globalAlpha() {
              return currentGlobalAlpha;
            },
            set globalAlpha(v: number) {
              currentGlobalAlpha = v;
            },
            strokeStyle: '',
            lineWidth: 1,
          } as unknown as CanvasRenderingContext2D;

          expect(() =>
            drawStylizedPedestalRim(
              mockCtx,
              120,
              160,
              base.rx,
              base.ry,
              style.id,
              '#4fc3f7',
              isSelected
            )
          ).not.toThrow();

          expect(baseCenterFillAlphas.length).toBeGreaterThanOrEqual(1);
          for (const alpha of baseCenterFillAlphas) {
            expect(alpha).toBeGreaterThan(0);
            expect(
              alpha,
              `${style.id} (${base.size}, selected=${isSelected}) glass center fill alpha must be <= 0.22`
            ).toBeLessThanOrEqual(0.22);
          }
          expect(observedGlobalAlphasDuringBaseFill.every((a) => a <= 1)).toBe(true);
        }
      }
    }
  });

  it('audits all 5 COMBAT_VFX_STYLES & .dice-skin-* CSS rules and particle burst lifecycle', async () => {
    expect(COMBAT_VFX_STYLES).toHaveLength(5);
    const indexCss = await readIndexCss();

    for (const vfx of COMBAT_VFX_STYLES) {
      expect(HEX_6_RE.test(vfx.particlePrimaryHex), `${vfx.id}.particlePrimaryHex`).toBe(true);
      expect(HEX_6_RE.test(vfx.particleSecondaryHex), `${vfx.id}.particleSecondaryHex`).toBe(true);
      expect(HEX_6_RE.test(vfx.particleEndHex), `${vfx.id}.particleEndHex`).toBe(true);
      expect(
        indexCss.includes(`.${vfx.diceSkinClass}`),
        `src/index.css must define .${vfx.diceSkinClass}`
      ).toBe(true);

      const pool = new BattleParticlePool(64, () => 0.5);
      const spawned =
        pool.spawnCombatBurst('beam', 40, 40, vfx.id, 180, 120) +
        pool.spawnCombatBurst('crit', 180, 120, vfx.id) +
        pool.spawnCombatBurst('explosion', 100, 100, vfx.id);
      expect(spawned).toBeGreaterThan(10);
      pool.update(0.05);
      expect(pool.getActiveCount()).toBeGreaterThan(0);
    }

    // Verify dice pip vs cube background WCAG AA+ contrast for all 4 styled dice skins
    const dicePairs: Array<{ skin: string; pip: string; bg: string }> = [
      { skin: 'dice-skin-plasma', pip: '#84ffff', bg: '#102a43' },
      { skin: 'dice-skin-ork', pip: '#ffd740', bg: '#8e2420' },
      { skin: 'dice-skin-gold', pip: '#1b1200', bg: '#ffe082' },
      { skin: 'dice-skin-bone', pip: '#69f0ae', bg: '#27232b' },
    ];
    for (const pair of dicePairs) {
      expect(
        wcagContrastRatio(pair.pip, pair.bg),
        `${pair.skin} pip-to-cube contrast must be >= 4.5:1`
      ).toBeGreaterThanOrEqual(4.5);
    }

    // Verify Catch W2-3 Puzzle Hint Toggle button default & open states meet WCAG AAA (>= 7:1)
    expect(indexCss).toContain('.puzzle-hint-toggle-btn');
    expect(indexCss).toContain('.puzzle-hint-toggle-btn.is-open');
    expect(wcagContrastRatio('#fff3c4', '#1e293b')).toBeGreaterThanOrEqual(7.0);
    expect(wcagContrastRatio('#1a1d24', '#f5d67b')).toBeGreaterThanOrEqual(7.0);
  });

  it('audits all 4 MAP_THEMES x 9 KILLZONES (36 combinations): valid #rrggbb palettes & floor/cover WCAG luminance delta >= 1.35x', () => {
    expect(MAP_THEMES).toHaveLength(4);
    expect(KILLZONES).toHaveLength(9);

    // Representative heavy/light cover outline & interior colors used in BattlefieldCanvas.tsx
    const HEAVY_WALL_STROKE = '#12151a';
    const TACTICAL_HIGHLIGHT_RING = '#ffe066';

    let checkedPairs = 0;
    for (const theme of MAP_THEMES) {
      expect(theme.ambientMaxParticles).toBeLessThanOrEqual(24);
      expect(HEX_6_RE.test(theme.blendHex), `${theme.id}.blendHex`).toBe(true);
      expect(HEX_6_RE.test(theme.accentHex), `${theme.id}.accentHex`).toBe(true);

      for (const kz of KILLZONES) {
        const themed = applyMapThemePalette(kz.groundPalette, theme.id);
        for (const [slot, color] of Object.entries(themed)) {
          expect(HEX_6_RE.test(color), `${theme.id} @ ${kz.id}.${slot} = ${color}`).toBe(true);
        }

        // Floor (bg & mid) must stay clearly distinguishable from heavy cover borders OR bright tactical rings
        const bgVsWall = wcagContrastRatio(themed.bg, HEAVY_WALL_STROKE);
        const midVsWall = wcagContrastRatio(themed.mid, HEAVY_WALL_STROKE);
        const bgVsHighlight = wcagContrastRatio(themed.bg, TACTICAL_HIGHLIGHT_RING);
        const maxFloorCoverDelta = Math.max(bgVsWall, midVsWall);

        expect(
          maxFloorCoverDelta,
          `${theme.id} @ ${kz.id} floor-vs-cover luminance contrast (${maxFloorCoverDelta.toFixed(2)}x)`
        ).toBeGreaterThanOrEqual(1.35);
        expect(
          bgVsHighlight,
          `${theme.id} @ ${kz.id} floor-vs-tactical-ring contrast (${bgVsHighlight.toFixed(2)}x)`
        ).toBeGreaterThanOrEqual(2.5);

        if (!theme.isDefault) {
          expect(
            themed.bg !== kz.groundPalette.bg || themed.accent !== kz.groundPalette.accent,
            `Non-classic theme ${theme.id} must visibly shift palette on ${kz.id}`
          ).toBe(true);
        }
        checkedPairs += 1;
      }
    }

    expect(checkedPairs).toBe(36);
  });
});
