import type { FloorViewMode, KillzoneMap } from '../types/game';
import { DEFAULT_MAP_THEME_ID } from '../data/cosmetics';

export interface StaticTerrainCacheKeyInput {
  killzoneId: string;
  mapThemeId?: string;
  floorViewMode: FloorViewMode;
  canvasWidthPx: number;
  canvasHeightPx: number;
  dpr: number;
  openDoorIds: readonly string[];
  terrainIds?: readonly string[];
}

/**
 * Pure deterministic cache key for the 3x Retina static terrain offscreen canvas.
 *
 * Isolates killzone layout, stylized map theme, floor viewer mode, backing pixel
 * dimensions / DPR, and open hatchway door IDs (order-independent), while remaining
 * 100% invariant across camera pan/zoom, hover cursor updates, move previews, and
 * operative animations so the full-board static cache is never spuriously redrawn.
 */
export function buildStaticTerrainCacheKey(input: StaticTerrainCacheKeyInput): string {
  const theme =
    input.mapThemeId && input.mapThemeId.trim()
      ? input.mapThemeId.trim()
      : DEFAULT_MAP_THEME_ID;
  const safeW = Number.isFinite(input.canvasWidthPx) ? Math.round(input.canvasWidthPx) : 0;
  const safeH = Number.isFinite(input.canvasHeightPx) ? Math.round(input.canvasHeightPx) : 0;
  const safeDpr = Number.isFinite(input.dpr) ? Number(input.dpr.toFixed(3)) : 1;
  const openDoorsKey =
    input.openDoorIds.length > 0 ? [...input.openDoorIds].sort().join(',') : '';
  const terrainSig =
    input.terrainIds && input.terrainIds.length > 0 ? input.terrainIds.join(',') : '';

  return `${input.killzoneId}|${theme}|${input.floorViewMode}|${safeW}x${safeH}@${safeDpr}|doors:${openDoorsKey}|terrains:${terrainSig}`;
}

/**
 * Convenience helper extracting sorted open-door IDs & terrain IDs from a KillzoneMap.
 */
export function buildStaticTerrainCacheKeyFromKillzone(
  killzone: KillzoneMap,
  mapThemeId: string | undefined,
  floorViewMode: FloorViewMode,
  canvasWidthPx: number,
  canvasHeightPx: number,
  dpr: number
): string {
  const openDoorIds = killzone.terrains
    .filter((t) => t.trait === 'door' && Boolean(t.isOpen))
    .map((t) => t.id);
  const terrainIds = killzone.terrains.map((t) => t.id);
  return buildStaticTerrainCacheKey({
    killzoneId: killzone.id,
    mapThemeId,
    floorViewMode,
    canvasWidthPx,
    canvasHeightPx,
    dpr,
    openDoorIds,
    terrainIds,
  });
}
