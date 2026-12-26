/**
 * Kill Team: Chibi Ops — Zero-GC Combat Particle VFX Pool & Procedural Pedestal Renderer.
 *
 * Particle envelope, trail-vector, and additive blending design adapted from
 * KilledByAPixel/LittleJS (`src/engineParticles.js`, MIT License).
 * Zero DOM globals (`document`/`window`) so this module stays pure Canvas2D-compatible
 * across Web, Standalone HTML, WeChat Mini-Program WebView, and WeChat Mini-Game.
 */

import type { FloatingEffect } from '../types/game';
import {
  getCombatVfxStyleById,
  getMapThemeById,
  getPedestalStyleById,
  hexToRgb,
} from '../data/cosmetics';

export const MAX_BATTLE_PARTICLES = 160;
export const MAX_AMBIENT_PARTICLES = 24;
export const MAX_PARTICLE_UPDATE_DT_SEC = 0.1;

export type ParticleShape = 'dot' | 'spark' | 'ring' | 'star' | 'rain';

export type CombatBurstKind =
  | 'beam'
  | 'slash'
  | 'explosion'
  | 'damage'
  | 'crit'
  | 'heal';

export interface BattleParticle {
  active: boolean;
  isAmbient: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxAge: number;
  sizeStart: number;
  sizeEnd: number;
  rStart: number;
  gStart: number;
  bStart: number;
  rEnd: number;
  gEnd: number;
  bEnd: number;
  alpha: number;
  damping: number;
  gravity: number;
  fadeRate: number;
  trailScale: number;
  additive: boolean;
  shape: ParticleShape;
}

export interface SpawnParticleOptions {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  maxAge?: number;
  sizeStart?: number;
  sizeEnd?: number;
  colorStartHex?: string;
  colorEndHex?: string;
  alpha?: number;
  damping?: number;
  gravity?: number;
  fadeRate?: number;
  trailScale?: number;
  additive?: boolean;
  shape?: ParticleShape;
  isAmbient?: boolean;
}

function safeNum(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function createEmptyParticle(): BattleParticle {
  return {
    active: false,
    isAmbient: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    maxAge: 0.5,
    sizeStart: 3,
    sizeEnd: 0.5,
    rStart: 255,
    gStart: 255,
    bStart: 255,
    rEnd: 255,
    gEnd: 255,
    bEnd: 255,
    alpha: 1,
    damping: 0.94,
    gravity: 0,
    fadeRate: 0.25,
    trailScale: 0,
    additive: false,
    shape: 'dot',
  };
}

export class BattleParticlePool {
  readonly capacity: number;
  private readonly particles: BattleParticle[];
  private ringCursor = 0;
  private ambientAccumulator = 0;
  private lastAmbientThemeId: string | null = null;
  private readonly seenEffectIds = new Set<string>();
  private readonly rng: () => number;

  constructor(capacity = MAX_BATTLE_PARTICLES, rng: () => number = Math.random) {
    this.capacity = clamp(Math.floor(capacity), 1, MAX_BATTLE_PARTICLES);
    this.rng = rng;
    this.particles = Array.from({ length: this.capacity }, createEmptyParticle);
  }

  private rand(min: number, max: number): number {
    const r = this.rng();
    const safeR = Number.isFinite(r) ? clamp(r, 0, 1) : 0.5;
    return min + (max - min) * safeR;
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.particles[i].active = false;
      this.particles[i].isAmbient = false;
    }
    this.ringCursor = 0;
    this.ambientAccumulator = 0;
    this.seenEffectIds.clear();
  }

  getActiveCount(): number {
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.particles[i].active) count++;
    }
    return count;
  }

  getAmbientCount(): number {
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.particles[i].active && this.particles[i].isAmbient) count++;
    }
    return count;
  }

  hasActiveCombatParticles(): boolean {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (p.active && !p.isAmbient) return true;
    }
    return false;
  }

  getParticlesSnapshot(): readonly BattleParticle[] {
    return this.particles;
  }

  private acquireSlot(isAmbient: boolean): BattleParticle {
    // 1. Prefer an inactive slot starting from ringCursor
    for (let offset = 0; offset < this.capacity; offset++) {
      const idx = (this.ringCursor + offset) % this.capacity;
      if (!this.particles[idx].active) {
        this.ringCursor = (idx + 1) % this.capacity;
        return this.particles[idx];
      }
    }

    // 2. If full and spawning a combat particle, evict an ambient slot first
    if (!isAmbient) {
      for (let offset = 0; offset < this.capacity; offset++) {
        const idx = (this.ringCursor + offset) % this.capacity;
        if (this.particles[idx].isAmbient) {
          this.ringCursor = (idx + 1) % this.capacity;
          return this.particles[idx];
        }
      }
    }

    // 3. Otherwise ring-buffer overwrite oldest cursor slot (zero allocations)
    const slot = this.particles[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.capacity;
    return slot;
  }

  spawnParticle(opts: SpawnParticleOptions): boolean {
    if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y)) {
      return false;
    }
    const isAmbient = Boolean(opts.isAmbient);
    const slot = this.acquireSlot(isAmbient);
    const [rStart, gStart, bStart] = hexToRgb(opts.colorStartHex ?? '#fff59d');
    const [rEnd, gEnd, bEnd] = hexToRgb(
      opts.colorEndHex ?? opts.colorStartHex ?? '#ff8a65'
    );

    slot.active = true;
    slot.isAmbient = isAmbient;
    slot.x = opts.x;
    slot.y = opts.y;
    slot.vx = safeNum(opts.vx, 0);
    slot.vy = safeNum(opts.vy, 0);
    slot.age = 0;
    slot.maxAge = clamp(safeNum(opts.maxAge, 0.45), 0.05, 12);
    slot.sizeStart = clamp(safeNum(opts.sizeStart, 3.2), 0.5, 96);
    slot.sizeEnd = clamp(safeNum(opts.sizeEnd, 0.6), 0, 120);
    slot.rStart = rStart;
    slot.gStart = gStart;
    slot.bStart = bStart;
    slot.rEnd = rEnd;
    slot.gEnd = gEnd;
    slot.bEnd = bEnd;
    slot.alpha = clamp(safeNum(opts.alpha, 0.95), 0.05, 1);
    slot.damping = clamp(safeNum(opts.damping, 0.94), 0.5, 1);
    slot.gravity = clamp(safeNum(opts.gravity, 0), -600, 600);
    slot.fadeRate = clamp(safeNum(opts.fadeRate, 0.25), 0.05, 0.5);
    slot.trailScale = clamp(safeNum(opts.trailScale, 0), 0, 0.3);
    slot.additive = Boolean(opts.additive);
    slot.shape = opts.shape ?? 'dot';
    return true;
  }

  spawnCombatBurst(
    kind: CombatBurstKind,
    xPx: number,
    yPx: number,
    vfxId?: string,
    targetXPx?: number,
    targetYPx?: number
  ): number {
    if (!Number.isFinite(xPx) || !Number.isFinite(yPx)) return 0;
    const style = getCombatVfxStyleById(vfxId);
    let spawned = 0;

    if (kind === 'heal') {
      for (let i = 0; i < 8; i++) {
        if (
          this.spawnParticle({
            x: xPx + this.rand(-10, 10),
            y: yPx + this.rand(-6, 6),
            vx: this.rand(-12, 12),
            vy: this.rand(-48, -22),
            maxAge: this.rand(0.45, 0.72),
            sizeStart: this.rand(2.4, 3.8),
            sizeEnd: 0.6,
            colorStartHex: '#69f0ae',
            colorEndHex: '#b9f6ca',
            alpha: 0.9,
            damping: 0.96,
            additive: true,
            shape: 'star',
          })
        ) {
          spawned++;
        }
      }
      return spawned;
    }

    if (
      kind === 'beam' &&
      typeof targetXPx === 'number' &&
      typeof targetYPx === 'number' &&
      Number.isFinite(targetXPx) &&
      Number.isFinite(targetYPx)
    ) {
      const dx = targetXPx - xPx;
      const dy = targetYPx - yPx;
      const trailCount =
        style.id === 'vfx_plasma_arc' || style.id === 'vfx_warp_soulfire' ? 12 : 7;
      for (let i = 0; i < trailCount; i++) {
        const frac = (i + 0.5) / trailCount;
        const px = xPx + dx * frac + this.rand(-3, 3);
        const py = yPx + dy * frac + this.rand(-3, 3);
        const driftAngle = this.rand(0, Math.PI * 2);
        const speed =
          style.id === 'vfx_plasma_arc'
            ? this.rand(35, 95)
            : style.id === 'vfx_warp_soulfire'
            ? this.rand(18, 46)
            : this.rand(22, 65);
        if (
          this.spawnParticle({
            x: px,
            y: py,
            vx: Math.cos(driftAngle) * speed,
            vy:
              Math.sin(driftAngle) * speed +
              (style.id === 'vfx_warp_soulfire' ? -24 : 0),
            maxAge: this.rand(0.24, 0.48),
            sizeStart: style.id === 'vfx_plasma_arc' ? this.rand(2.6, 4.2) : this.rand(2, 3.4),
            sizeEnd: 0.4,
            colorStartHex:
              i % 2 === 0 ? style.particlePrimaryHex : style.particleSecondaryHex,
            colorEndHex: style.particleEndHex,
            alpha: 0.92,
            damping: 0.92,
            trailScale: style.id === 'vfx_plasma_arc' ? 0.06 : 0.03,
            additive: style.additive,
            shape:
              style.id === 'vfx_imperial_sanctified'
                ? 'star'
                : style.id === 'vfx_plasma_arc'
                ? 'spark'
                : 'dot',
          })
        ) {
          spawned++;
        }
      }
      // Impact splash at beam destination
      spawned += this.spawnImpactSparks(targetXPx, targetYPx, style, 8, false);
      return spawned;
    }

    if (kind === 'explosion') {
      // Shockwave ring for explosions & WAAAGH! VFX
      if (
        this.spawnParticle({
          x: xPx,
          y: yPx,
          vx: 0,
          vy: 0,
          maxAge: 0.42,
          sizeStart: 8,
          sizeEnd: style.shockwaveRing ? 56 : 44,
          colorStartHex: style.particleSecondaryHex,
          colorEndHex: style.particleEndHex,
          alpha: style.shockwaveRing ? 0.92 : 0.72,
          damping: 1,
          fadeRate: 0.35,
          additive: style.additive,
          shape: 'ring',
        })
      ) {
        spawned++;
      }
      spawned += this.spawnImpactSparks(xPx, yPx, style, 18, true);
      return spawned;
    }

    if (kind === 'slash') {
      if (style.shockwaveRing) {
        if (
          this.spawnParticle({
            x: xPx,
            y: yPx,
            maxAge: 0.32,
            sizeStart: 6,
            sizeEnd: 34,
            colorStartHex: style.particlePrimaryHex,
            colorEndHex: style.particleEndHex,
            alpha: 0.85,
            shape: 'ring',
          })
        ) {
          spawned++;
        }
      }
      spawned += this.spawnImpactSparks(xPx, yPx, style, 10, false);
      return spawned;
    }

    if (kind === 'crit') {
      if (
        this.spawnParticle({
          x: xPx,
          y: yPx,
          maxAge: 0.38,
          sizeStart: 6,
          sizeEnd: style.shockwaveRing ? 42 : 34,
          colorStartHex: style.particlePrimaryHex,
          colorEndHex: style.particleEndHex,
          alpha: 0.88,
          additive: style.additive,
          shape: 'ring',
        })
      ) {
        spawned++;
      }
      spawned += this.spawnImpactSparks(xPx, yPx, style, 14, true);
      return spawned;
    }

    // Default 'damage' hit burst
    spawned += this.spawnImpactSparks(xPx, yPx, style, 9, false);
    return spawned;
  }

  private spawnImpactSparks(
    xPx: number,
    yPx: number,
    style: ReturnType<typeof getCombatVfxStyleById>,
    count: number,
    isHeavy: boolean
  ): number {
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const angle = this.rand(0, Math.PI * 2);
      const speed = isHeavy ? this.rand(55, 165) : this.rand(35, 115);
      const useStar =
        style.id === 'vfx_imperial_sanctified' && (isHeavy || i % 2 === 0);
      const useSpark =
        style.id === 'vfx_plasma_arc' || style.id === 'vfx_waaagh_shockwave';
      const shape: ParticleShape = useStar
        ? 'star'
        : useSpark
        ? 'spark'
        : 'dot';
      if (
        this.spawnParticle({
          x: xPx + this.rand(-4, 4),
          y: yPx + this.rand(-4, 4),
          vx: Math.cos(angle) * speed,
          vy:
            Math.sin(angle) * speed +
            (style.id === 'vfx_warp_soulfire' ? -30 : 0),
          maxAge: isHeavy ? this.rand(0.32, 0.62) : this.rand(0.22, 0.45),
          sizeStart: isHeavy ? this.rand(3.0, 5.2) : this.rand(2.2, 3.8),
          sizeEnd: 0.4,
          colorStartHex:
            i % 3 === 0 ? style.particleSecondaryHex : style.particlePrimaryHex,
          colorEndHex: style.particleEndHex,
          alpha: 0.95,
          damping: style.id === 'vfx_warp_soulfire' ? 0.95 : 0.91,
          gravity:
            style.id === 'vfx_waaagh_shockwave'
              ? 120
              : style.id === 'vfx_warp_soulfire'
              ? -45
              : 30,
          trailScale:
            style.id === 'vfx_plasma_arc'
              ? 0.07
              : style.id === 'vfx_waaagh_shockwave'
              ? 0.045
              : 0.025,
          additive: style.additive,
          shape,
        })
      ) {
        spawned++;
      }
    }
    return spawned;
  }

  ingestFloatingEffects(
    effects: readonly FloatingEffect[],
    pxPerInch: number,
    wallNow: number,
    vfxId?: string
  ): number {
    if (!Number.isFinite(pxPerInch) || pxPerInch <= 0) return 0;
    let totalSpawned = 0;

    if (this.seenEffectIds.size > 160) {
      const liveIds = new Set(effects.map((e) => e.id));
      for (const id of this.seenEffectIds) {
        if (!liveIds.has(id)) this.seenEffectIds.delete(id);
      }
    }

    for (const fx of effects) {
      if (!fx || !fx.id || this.seenEffectIds.has(fx.id)) continue;
      const age = wallNow - fx.createdAt;
      if (age < -100 || age > 550) continue;
      this.seenEffectIds.add(fx.id);

      const cx = fx.x * pxPerInch;
      const cy = fx.y * pxPerInch - 12;
      if (fx.type === 'beam' && fx.targetX !== undefined && fx.targetY !== undefined) {
        totalSpawned += this.spawnCombatBurst(
          'beam',
          cx,
          cy,
          vfxId,
          fx.targetX * pxPerInch,
          fx.targetY * pxPerInch - 12
        );
      } else if (fx.type === 'explosion') {
        totalSpawned += this.spawnCombatBurst('explosion', cx, cy + 12, vfxId);
      } else if (fx.type === 'slash') {
        totalSpawned += this.spawnCombatBurst('slash', cx, cy, vfxId);
      } else if (fx.type === 'heal') {
        totalSpawned += this.spawnCombatBurst('heal', cx, cy, vfxId);
      } else if (fx.type === 'damage') {
        const isCrit = Boolean(
          fx.text && (fx.text.includes('暴击') || fx.text.includes('💥'))
        );
        totalSpawned += this.spawnCombatBurst(
          isCrit ? 'crit' : 'damage',
          cx,
          cy,
          vfxId
        );
      }
    }
    return totalSpawned;
  }

  updateAmbientTheme(
    mapThemeId: string | undefined,
    boardWidthPx: number,
    boardHeightPx: number,
    dtSec: number
  ): void {
    const theme = getMapThemeById(mapThemeId);

    // If theme changed, gently retire old ambient particles
    if (this.lastAmbientThemeId !== theme.id) {
      for (let i = 0; i < this.capacity; i++) {
        if (this.particles[i].isAmbient) {
          this.particles[i].active = false;
        }
      }
      this.lastAmbientThemeId = theme.id;
      this.ambientAccumulator = 0;
    }

    if (
      theme.ambientParticleKind === 'none' ||
      theme.ambientMaxParticles <= 0 ||
      !Number.isFinite(boardWidthPx) ||
      !Number.isFinite(boardHeightPx) ||
      boardWidthPx <= 0 ||
      boardHeightPx <= 0
    ) {
      return;
    }

    const cap = Math.min(MAX_AMBIENT_PARTICLES, theme.ambientMaxParticles);
    const activeAmbient = this.getAmbientCount();
    if (activeAmbient >= cap) return;

    const safeDt = clamp(safeNum(dtSec, 0.016), 0, 0.1);
    // Rate scaled so ambient particles stay subtle & never flood the pool
    const ratePerSec = theme.ambientParticleKind === 'acid_rain' ? 14 : 7;
    this.ambientAccumulator += safeDt * ratePerSec;

    // Seed an initial gentle handful on first frame of a themed map
    const toSpawn =
      activeAmbient === 0
        ? Math.min(cap, Math.max(4, Math.floor(cap * 0.45)))
        : Math.min(cap - activeAmbient, Math.floor(this.ambientAccumulator));

    if (toSpawn <= 0) return;
    if (activeAmbient > 0) {
      this.ambientAccumulator = Math.max(0, this.ambientAccumulator - toSpawn);
    }

    for (let i = 0; i < toSpawn; i++) {
      if (theme.ambientParticleKind === 'ash_embers') {
        this.spawnParticle({
          x: this.rand(0, boardWidthPx),
          y: this.rand(0, boardHeightPx),
          vx: this.rand(12, 28),
          vy: this.rand(-24, -10),
          maxAge: this.rand(2.4, 4.2),
          sizeStart: this.rand(1.6, 3.0),
          sizeEnd: 0.7,
          colorStartHex: theme.ambientColorA,
          colorEndHex: theme.ambientColorB,
          alpha: 0.68,
          damping: 0.995,
          fadeRate: 0.3,
          additive: true,
          shape: 'dot',
          isAmbient: true,
        });
      } else if (theme.ambientParticleKind === 'polar_snow') {
        this.spawnParticle({
          x: this.rand(0, boardWidthPx),
          y: this.rand(0, boardHeightPx * 0.75),
          vx: this.rand(-14, 10),
          vy: this.rand(14, 28),
          maxAge: this.rand(2.8, 4.6),
          sizeStart: this.rand(1.6, 2.8),
          sizeEnd: 1.0,
          colorStartHex: theme.ambientColorA,
          colorEndHex: theme.ambientColorB,
          alpha: 0.62,
          damping: 0.998,
          fadeRate: 0.32,
          additive: false,
          shape: 'dot',
          isAmbient: true,
        });
      } else if (theme.ambientParticleKind === 'acid_rain') {
        this.spawnParticle({
          x: this.rand(0, boardWidthPx),
          y: this.rand(0, boardHeightPx * 0.65),
          vx: this.rand(-26, -16),
          vy: this.rand(125, 185),
          maxAge: this.rand(0.85, 1.55),
          sizeStart: this.rand(1.1, 1.8),
          sizeEnd: 0.8,
          colorStartHex: theme.ambientColorA,
          colorEndHex: theme.ambientColorB,
          alpha: 0.5,
          damping: 1,
          fadeRate: 0.25,
          trailScale: 0.055,
          additive: true,
          shape: 'rain',
          isAmbient: true,
        });
      }
    }
  }

  update(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return;
    const dt = clamp(dtSec, 0, MAX_PARTICLE_UPDATE_DT_SEC);
    const frameScale = dt * 60;

    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.age += dt;
      if (!Number.isFinite(p.age) || p.age >= p.maxAge) {
        p.active = false;
        p.isAmbient = false;
        continue;
      }

      const dampFactor = p.damping === 1 ? 1 : Math.pow(p.damping, frameScale);
      p.vx *= dampFactor;
      p.vy = p.vy * dampFactor + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        !Number.isFinite(p.vx) ||
        !Number.isFinite(p.vy)
      ) {
        p.active = false;
        p.isAmbient = false;
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    let currentAdditive = false;

    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      const t = clamp(p.age / p.maxAge, 0, 1);
      // LittleJS-style fade-in & fade-out envelope
      const halfFade = p.fadeRate * 0.5;
      let envelope = 1;
      if (t < halfFade) {
        envelope = t / halfFade;
      } else if (t > 1 - halfFade) {
        envelope = (1 - t) / halfFade;
      }
      const alpha = clamp(p.alpha * envelope, 0, 1);
      if (alpha <= 0.01) continue;

      if (p.additive !== currentAdditive) {
        ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
        currentAdditive = p.additive;
      }

      const r = Math.round(p.rStart + (p.rEnd - p.rStart) * t);
      const g = Math.round(p.gStart + (p.gEnd - p.gStart) * t);
      const b = Math.round(p.bStart + (p.bEnd - p.bStart) * t);
      const colorCss = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      const size = Math.max(0.5, p.sizeStart + (p.sizeEnd - p.sizeStart) * t);

      if (p.shape === 'ring') {
        ctx.strokeStyle = colorCss;
        ctx.lineWidth = Math.max(1.2, 3.2 * (1 - t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'star') {
        ctx.strokeStyle = colorCss;
        ctx.lineWidth = Math.max(1, size * 0.42);
        ctx.beginPath();
        ctx.moveTo(p.x - size * 1.5, p.y);
        ctx.lineTo(p.x + size * 1.5, p.y);
        ctx.moveTo(p.x, p.y - size * 1.5);
        ctx.lineTo(p.x, p.y + size * 1.5);
        ctx.stroke();
      } else if (p.shape === 'rain' || (p.shape === 'spark' && p.trailScale > 0)) {
        const tailScale = p.trailScale > 0 ? p.trailScale : 0.04;
        ctx.strokeStyle = colorCss;
        ctx.lineWidth = Math.max(1, size * 0.72);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * tailScale, p.y - p.vy * tailScale);
        ctx.stroke();
      } else {
        ctx.fillStyle = colorCss;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

// ============================================================================
// Procedural Translucent Pedestal Canvas Drawer (All 6 PEDESTAL_STYLES)
// ============================================================================

/**
 * Draws the translucent glass base fill & stylized outer rim for an operative miniature.
 *
 * Strictly obeys INV-11:
 *  - Uses exact geometric radii `(rx, ry)` passed from `getBaseEllipsePx(op.template.baseSize)`
 *  - Enforces glass center alpha <= 0.22 so terrain, objectives, and underfoot strips remain readable.
 */
export function drawStylizedPedestalRim(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  pedestalId: string | undefined,
  primaryColor: string,
  isSelected: boolean
): void {
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(rx) ||
    !Number.isFinite(ry) ||
    rx <= 0 ||
    ry <= 0
  ) {
    return;
  }

  const style = getPedestalStyleById(pedestalId);
  const centerAlpha = Math.min(
    0.22,
    isSelected ? style.centerAlpha + 0.05 : style.centerAlpha
  );
  const [fillR, fillG, fillB] = hexToRgb(
    isSelected ? '#ffe066' : primaryColor || style.rimPrimaryHex
  );

  ctx.save();

  // 1. Translucent Glass Center Fill (strictly <= 0.22 alpha)
  ctx.fillStyle = `rgba(${fillR}, ${fillG}, ${fillB}, ${centerAlpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Base Team Outer Ring (preserves crisp friend-or-foe silhouette)
  const outerStroke = isSelected ? '#ffe066' : primaryColor || style.rimPrimaryHex;
  ctx.strokeStyle = outerStroke;
  ctx.lineWidth = isSelected ? 2.8 : 2.1;
  ctx.stroke();

  // 3. Pattern-Specific Procedural Rim Embellishments (strictly within/along rx, ry)
  if (style.pattern === 'aquila_gold') {
    // Double gilded inner ring + 4 cardinal micro-engraved Aquila wing ticks
    ctx.strokeStyle = isSelected ? '#fff59d' : style.rimPrimaryHex;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, rx - 2.6), Math.max(2, ry - 2.0), 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = style.rimAccentHex;
    ctx.lineWidth = 1.5;
    const cardinals = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    ctx.beginPath();
    for (const a of cardinals) {
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      ctx.moveTo(cx + cosA * (rx - 4.2), cy + sinA * (ry - 3.2));
      ctx.lineTo(cx + cosA * rx, cy + sinA * ry);
    }
    ctx.stroke();
  } else if (style.pattern === 'warp_balefire') {
    // Soft outer balefire rim accent + arcane dashed cyan-violet inner ellipse
    ctx.strokeStyle = style.rimPrimaryHex;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = style.rimAccentHex;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3.5, 3]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, rx - 3), Math.max(2, ry - 2.2), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (style.pattern === 'ork_scrap_saw') {
    // Hazard yellow/black dashed overlay + 8 riveted bolt dots along rim
    ctx.strokeStyle = style.rimPrimaryHex;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, rx - 1.4), Math.max(2, ry - 1.1), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = style.rimPrimaryHex;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = cx + Math.cos(a) * (rx - 1.5);
      const py = cy + Math.sin(a) * (ry - 1.2);
      ctx.beginPath();
      ctx.arc(px, py, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style.pattern === 'fenris_rune') {
    // Crisp icy inner ellipse + 6 crystal diamond runes
    ctx.strokeStyle = style.rimAccentHex;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, rx - 3), Math.max(2, ry - 2.3), 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = style.rimPrimaryHex;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = cx + Math.cos(a) * (rx - 1.5);
      const py = cy + Math.sin(a) * (ry - 1.2);
      ctx.beginPath();
      ctx.moveTo(px, py - 2.1);
      ctx.lineTo(px + 1.8, py);
      ctx.lineTo(px, py + 2.1);
      ctx.lineTo(px - 1.8, py);
      ctx.closePath();
      ctx.fill();
    }
  } else if (style.pattern === 'mechanicus_cog') {
    // Brass inner ring + 12 Mechanicus gear-tooth notches along perimeter
    ctx.strokeStyle = style.rimPrimaryHex;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, rx - 3.2), Math.max(2, ry - 2.5), 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = style.rimPrimaryHex;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      ctx.moveTo(cx + cosA * (rx - 3.4), cy + sinA * (ry - 2.6));
      ctx.lineTo(cx + cosA * rx, cy + sinA * ry);
    }
    ctx.stroke();
  }

  // 4. Exact Ground Center Crosshair Dot (shows exact standing coordinate without covering terrain)
  ctx.fillStyle = isSelected ? '#ffe066' : 'rgba(255, 255, 255, 0.78)';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
