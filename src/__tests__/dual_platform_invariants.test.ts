import { describe, expect, it } from 'vitest';
import {
  buildQuickPlayBattleState,
  claimDailyChestTier,
  createDefaultCommanderAccount,
  equipCosmeticOnProfile,
  exportOfflineSyncCode,
  importOfflineSyncCode,
  INITIAL_WELCOME_GOLD,
  mergeAccountProfiles,
  purchaseCosmeticWithGold,
  purchaseRosterWithGold,
  ROSTER_UNLOCK_PRICES,
  settleActivityRewards,
  type CommanderAccountProfile,
} from '../data/commanderProgression';
import {
  BOOTCAMP_STAGES,
  buildBootcampStageState,
} from '../data/bootcamp';
import {
  COMBAT_VFX_STYLES,
  MAP_THEMES,
  ROSTER_UNLOCK_CATALOG,
  TEAM_SKINS,
} from '../data/cosmetics';
import { ALL_ROSTERS } from '../data/factions';

interface Violation {
  file: string;
  line: number;
  detail: string;
}

interface RuleResult {
  id: string;
  name: string;
  violations: Violation[];
}

interface InvariantReport {
  ok: boolean;
  totalRules: number;
  passedCount: number;
  failedCount: number;
  totalViolations: number;
  results: RuleResult[];
}

interface LinterModule {
  runAllInvariantChecks: (repoRoot?: string) => InvariantReport;
  checkInv01StanceTerminology: (files: Record<string, string>) => Violation[];
  checkInv02ZoneTokenFallback: (equipmentSrc: string, canvasSrc: string) => Violation[];
  checkInv03SpriteCoverage: (typesSrc: string, spritesSrc: string) => Violation[];
  checkInv04NoStaleCounts: (files: Record<string, string>) => Violation[];
  checkInv05BattlefieldGridLayout: (cssSrc: string) => Violation[];
  checkInv06MeleeModalPloyFilter: (combatModalsSrc: string) => Violation[];
  checkInv07DashHidesClimbSelector: (canvasSrc: string) => Violation[];
  checkInv08NobzGrotFilter: (loadoutsSrc: string) => Violation[];
  checkInv09RosterCatalog: (cosmeticsSrc: string) => Violation[];
  checkInv10ZeroP2wEngineIsolation: (files: Record<string, string>) => Violation[];
  checkInv11PedestalTransparency: (
    cosmeticsSrc: string,
    canvasSrc: string,
    particleVfxSrc: string
  ) => Violation[];
  checkInv12MapThemeCacheKey: (canvasSrc: string) => Violation[];
  checkInv13CatalogParity: (cosmeticsSrc: string, progressionSrc: string) => Violation[];
  checkInv14NoLeakedCodeIdsInUi: (files: Record<string, string>) => Violation[];
  checkInv15TutorialAntiOcclusion: (overlaySrc: string) => Violation[];
  checkInv16DeadOperativeAndHandoverSafety: (gameLogicSrc: string) => Violation[];
  checkInv17CombatTutorialDockAndBootcampVictory: (
    tutorialOverlaySrc: string,
    appSrc: string
  ) => Violation[];
  checkInv18Kt3eCombinationGuards: (
    gameLogicSrc: string,
    geometrySrc: string,
    combatSrc: string
  ) => Violation[];
  checkInv19ProgressionEconomySafety: (
    progressionSrc: string,
    matchmakingSrc: string
  ) => Violation[];
  checkInv20SingleFloatingAiAndCompactCanvasBars: (
    appSrc: string,
    indexCssSrc: string
  ) => Violation[];
  checkInv21PureGameEngineLayers: (files: Record<string, string>) => Violation[];
  checkInv22StandaloneGameClientArchitecture: (
    indexCssSrc: string,
    appSrc: string,
    setupScreenSrc: string,
    campDioramaSrc?: string,
    indexHtmlSrc?: string
  ) => Violation[];
  checkInv23MobileViewportAndAntiClipping: (
    boardViewportSrc: string,
    canvasSrc: string,
    indexCssSrc: string,
    appSrc: string,
    duelDockSrc: string
  ) => Violation[];
  checkInv24CompactDatacardAndZeroIconKeywords: (
    typesSrc: string,
    ktGlossarySrc: string,
    ktDatacardSrc: string,
    operativeDetailSrc: string,
    tacticalLibrarySrc: string,
    wargearGuideSrc: string,
    duelDockSrc: string
  ) => Violation[];
  checkInv25TacticalTerminalAndThreeFormFactorSplit: (
    setupScreenSrc: string,
    tokenRendererSrc: string,
    canvasSrc: string,
    duelDockSrc: string,
    splitPaneSrc: string,
    appSrc: string,
    indexCssSrc: string
  ) => Violation[];
  checkInv26TacticalAudioAndSoundscape: (
    audioManifestJson: string | null,
    audioFilesByteSizes: Record<string, number>,
    platformAudioSrc: string,
    sfxSrc: string,
    appSrc: string
  ) => Violation[];
  checkWx01NoRawStorage: (files: Record<string, string>) => Violation[];
  checkWx02NoRawAudioContext: (files: Record<string, string>) => Violation[];
  checkWx03NoRawApiFetch: (files: Record<string, string>) => Violation[];
  checkWx04NoUnguardedDomApis: (files: Record<string, string>) => Violation[];
  checkWx05CssDvhAndSafeArea: (files: Record<string, string>) => Violation[];
  checkWx06CanvasFactory: (
    files: Record<string, string>,
    canvasFactorySrc: string
  ) => Violation[];
  validateWechatManifests: (manifests: Record<string, string>) => Violation[];
  checkWx08PureEngineAndData: (files: Record<string, string>) => Violation[];
  checkWx09NoNodeLeakInClient: (files: Record<string, string>) => Violation[];
  checkWx10WxTicketIsolation: (
    files: Record<string, string>,
    authSrc: string
  ) => Violation[];
  checkWx11NoWindowTimers: (files: Record<string, string>) => Violation[];
  checkWx12TopbarCapsulePadding: (files: Record<string, string>) => Violation[];
  checkWx13StaticHostPortability: (indexHtmlSrc: string, authSrc: string) => Violation[];
  checkWx14MobilePanelSafeArea: (files: Record<string, string>) => Violation[];
  checkWx15ModalCapsuleClearance: (
    viewportSrc: string,
    files: Record<string, string>
  ) => Violation[];
  checkWx16StandaloneZeroNetworkPolish: (
    bundleSingleSrc: string,
    envSrc: string,
    apiClientSrc: string
  ) => Violation[];
}

interface ServerMergeModule {
  mergeServerProfiles: (
    existing: Record<string, unknown> | undefined,
    incoming: Record<string, unknown> | undefined,
    overrides?: Record<string, unknown>,
    nowMs?: number
  ) => Record<string, unknown>;
}

async function loadLinter(): Promise<LinterModule> {
  const modPath = '../../scripts/lint-game-invariants.mjs';
  return (await import(/* @vite-ignore */ modPath)) as LinterModule;
}

async function loadServerMerge(): Promise<ServerMergeModule> {
  const modPath = '../../server/apiMiddleware.ts';
  return (await import(/* @vite-ignore */ modPath)) as ServerMergeModule;
}

describe('Shift-Left 42-Rule Invariant Linter — Live Repo & Negative "Watch-It-Fail" Suite', () => {
  it('passes all 42 INV-* and WX-* engineering invariants on the live repository', async () => {
    const linter = await loadLinter();
    const report = linter.runAllInvariantChecks();

    expect(report.totalRules).toBe(42);
    expect(report.totalViolations).toBe(0);
    expect(report.passedCount).toBe(42);
    expect(report.ok).toBe(true);

    const ruleIds = report.results.map((r) => r.id);
    expect(ruleIds).toContain('INV-01');
    expect(ruleIds).toContain('INV-14');
    expect(ruleIds).toContain('INV-15');
    expect(ruleIds).toContain('INV-16');
    expect(ruleIds).toContain('INV-17');
    expect(ruleIds).toContain('INV-18');
    expect(ruleIds).toContain('INV-19');
    expect(ruleIds).toContain('INV-20');
    expect(ruleIds).toContain('INV-21');
    expect(ruleIds).toContain('INV-22');
    expect(ruleIds).toContain('INV-23');
    expect(ruleIds).toContain('INV-24');
    expect(ruleIds).toContain('INV-25');
    expect(ruleIds).toContain('INV-26');
    expect(ruleIds).toContain('WX-01');
    expect(ruleIds).toContain('WX-12');
    expect(ruleIds).toContain('WX-13');
    expect(ruleIds).toContain('WX-14');
    expect(ruleIds).toContain('WX-15');
    expect(ruleIds).toContain('WX-16');
  });

  it('catches synthetic INV-01..26 regressions ("watch-it-fail")', async () => {
    const linter = await loadLinter();

    // INV-01: stance terminology
    expect(
      linter.checkInv01StanceTerminology({
        'src/components/Bad.tsx': `const label = '▲ 进攻';\nconst desc = '切换为进攻态';`,
      }).length
    ).toBe(2);
    expect(
      linter.checkInv01StanceTerminology({
        'src/components/Good.tsx': `// old ▲ 进攻 comment ignored\nconst label = '▲ 交战';`,
      }).length
    ).toBe(0);

    // INV-02: ghost haywire_mine fallback
    const badEq = `export function getZoneTokenRuleInfo(z: any) { switch (z.type) { default: return { title: '电磁诡雷' }; } }`;
    const badCv = `if (z.type === 'smoke') {} else { draw('电磁诡雷'); }`;
    expect(linter.checkInv02ZoneTokenFallback(badEq, badCv).length).toBeGreaterThanOrEqual(4);

    // INV-03: missing HD sprite archetype
    const badTypes = `export type SpriteArchetype = 'sw_scout_leader' | 'missing_unit';`;
    const badSprites = `export const HD_OPERATIVE_SPRITE_URLS = {\n  sw_scout_leader: 'data:image/webp;base64,AAA',\n};`;
    expect(linter.checkInv03SpriteCoverage(badTypes, badSprites).length).toBe(1);

    // INV-04: stale hardcoded v1 counts
    expect(
      linter.checkInv04NoStaleCounts({
        'src/components/SetupScreen.tsx': `const hint = '包含 3 张战区地图 与 6 阵营 7 支小队';`,
      }).length
    ).toBe(3);

    // INV-05: grid overflow & non-floating drawer
    expect(
      linter.checkInv05BattlefieldGridLayout(`.battle-main-grid { display: grid; } .interact-tray { position: static; }`).length
    ).toBeGreaterThanOrEqual(2);

    // INV-06: MeleeModal missing suppression ploy exclusion
    expect(
      linter.checkInv06MeleeModalPloyFilter(
        `export const MeleeModal: React.FC = () => { const ploys = allPloys; return null; };`
      ).length
    ).toBe(1);

    // INV-07: Dash mode showing 2F climb selector
    expect(
      linter.checkInv07DashHidesClimbSelector(
        `const canClimbFloorAction = state.actionMode === 'move' || state.actionMode === 'dash';\nreturn canClimbFloorAction && <div className="move-floor-selector" />;`
      ).length
    ).toBe(1);

    // INV-08: Nobz wargear missing Grot guard
    expect(
      linter.checkInv08NobzGrotFilter(`export function filterGear() { return true; }`).length
    ).toBe(2);

    // INV-09: Starter priced > 0 or missing rosters
    expect(
      linter.checkInv09RosterCatalog(
        `export const ROSTER_UNLOCK_CATALOG = [{ rosterId: 'sw_wolf_scouts', priceGold: 500 }];`
      ).length
    ).toBeGreaterThanOrEqual(2);

    // INV-10: Cosmetic leakage into core engine
    expect(
      linter.checkInv10ZeroP2wEngineIsolation({
        'src/engine/combat.ts': `import { TEAM_SKINS } from '../data/cosmetics';\nconst bonus = op.skinId ? 1 : 0;`,
      }).length
    ).toBe(2);

    // INV-11: Pedestal centerAlpha > 0.22 & unclamped drawStylizedPedestalRim
    const badCosmetics = `export const PEDESTAL_STYLES = [{ id: 'p1', centerAlpha: 0.35 }];`;
    const badCanvas = `const rx = 20;`;
    const badVfx = `export function drawStylizedPedestalRim() { const centerAlpha = Math.min(0.45, 0.3); }`;
    expect(
      linter.checkInv11PedestalTransparency(badCosmetics, badCanvas, badVfx).length
    ).toBeGreaterThanOrEqual(3);

    // INV-12: staticCacheKey missing mapThemeId
    expect(
      linter.checkInv12MapThemeCacheKey(
        'const staticCacheKey = `${kz.id}|${viewMode}`;'
      ).length
    ).toBe(1);

    // INV-13: Price drift between cosmetics.ts and commanderProgression.ts
    const driftCosmetics = `
      export const DEFAULT_SKIN_ID = 'skin_default';
      export const STARTER_FREE_ROSTER_IDS = ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos'];
      export const DEFAULT_OWNED_COSMETIC_IDS = [DEFAULT_SKIN_ID];
      export const ROSTER_UNLOCK_CATALOG = [{ rosterId: 'sw_strike_pack', priceGold: 600 }];
      export const PEDESTAL_STYLES = [{ id: 'pedestal_tactical_glass' }];
    `;
    const driftProgression = `
      export const STARTER_FREE_ROSTER_IDS = ['aod_intercession', 'sw_wolf_scouts'];
      export const DEFAULT_OWNED_COSMETIC_IDS = ['skin_default', 'extra_item'];
      export const ROSTER_UNLOCK_PRICES = { sw_strike_pack: 750 };
      export const BOOTCAMP_STAGE_REWARDS = {};
    `;
    const driftViolations = linter.checkInv13CatalogParity(driftCosmetics, driftProgression);
    expect(driftViolations.some((v) => v.detail.includes('Price drift'))).toBe(true);
    expect(driftViolations.some((v) => v.detail.includes('STARTER_FREE_ROSTER_IDS'))).toBe(true);
    expect(driftViolations.some((v) => v.detail.includes('pedestal_aquila_gold'))).toBe(true);

    // INV-14: leaked internal PascalCase React/TS identifiers in Chinese UI copy
    expect(
      linter.checkInv14NoLeakedCodeIdsInUi({
        'src/components/Bad.tsx': [
          `<p>点击查看 <strong>OperativeDetailModal</strong> 完整数据卡</p>`,
          `const tip = '请先返回 SetupScreen 配置 GameState';`,
        ].join('\n'),
      }).length
    ).toBe(3);
    expect(
      linter.checkInv14NoLeakedCodeIdsInUi({
        'src/components/Good.tsx': [
          `<OperativeDetailModal title="特工详情" />`,
          `<p>点击查看完整的特工武器与技能数据卡</p>`,
        ].join('\n'),
      }).length
    ).toBe(0);

    // INV-15: tutorial overlay missing order-declare-bar & battle-bottom-deck anti-occlusion guards
    expect(
      linter.checkInv15TutorialAntiOcclusion(
        `export const GuidedTutorialOverlay = () => { const top = spotRect.top - 12; return null; };`
      ).length
    ).toBe(3);
    expect(
      linter.checkInv15TutorialAntiOcclusion(
        `const orderBar = document.querySelector('#activation-order-declare-bar'); const deck = document.querySelector('.battle-bottom-deck'); const top = Math.max(12, Math.min(maxTop, desiredTop));`
      ).length
    ).toBe(0);

    // INV-16: dead operative cleanup, reserve-safe firefight selection, non-stalling AI handover & TP dead-op AP guard
    const badGameLogic = [
      `export function applyDamageToOperative() { return { hp: newHp, ap: op.ap }; }`,
      `export function finalizeBattle() { return { screen: 'gameover' }; }`,
      `export function commitStrategyPhaseToFirefight() { const firstCandidate = ops.find((o) => o.hp > 0)?.uid ?? null; return firstCandidate; }`,
      `export function executeSingleAiActivation() { if (candidates.length === 0) { return passCounteractWindow(aiState); } }`,
      `export function scoreEndOfTurningPointAndAdvance() { return ops.map((o) => ({ ...o, ap: 3 })); }`,
    ].join('\n');
    expect(linter.checkInv16DeadOperativeAndHandoverSafety(badGameLogic).length).toBe(5);
    const goodGameLogic = [
      `export function applyDamageToOperative() { return { hp: newHp, ap: killed ? 0 : op.ap, isCounteracting: killed ? false : op.isCounteracting, onGuard: killed ? false : op.onGuard }; }`,
      `export function finalizeBattle() { return { screen: 'gameover', operatives: ops.map((o) => ({ ...o, isCounteracting: false })) }; }`,
      `export function commitStrategyPhaseToFirefight() { const firstCandidate = ops.find((o) => o.hp > 0 && !o.inReserve)?.uid ?? null; return firstCandidate; }`,
      `export function executeSingleAiActivation() { if (candidates.length === 0) { if (aiState.isCounteractWindow) return passCounteractWindow(aiState); return scoreEndOfTurningPointAndAdvance(aiState); } }`,
      `export function scoreEndOfTurningPointAndAdvance() { return ops.map((o) => { if (o.hp <= 0) return { ...o, ap: 0 }; return { ...o, ap: 3 }; }); }`,
    ].join('\n');
    expect(linter.checkInv16DeadOperativeAndHandoverSafety(goodGameLogic).length).toBe(0);

    // INV-17: combat modal external docking (.kt-parchment-modal + .underfoot-inspector-bar) & Bootcamp winner CTA
    expect(
      linter.checkInv17CombatTutorialDockAndBootcampVictory(
        `export const GuidedTutorialOverlay = () => { return null; };`,
        `if (gameState.gameOverReason === 'puzzle_solved') return <button id="gameover-next-bootcamp-btn" />;`
      ).length
    ).toBe(3);
    expect(
      linter.checkInv17CombatTutorialDockAndBootcampVictory(
        `const modal = (state.shootingModal || state.meleeModal) ? document.querySelector('.kt-parchment-modal') : null; const underfoot = document.querySelector('.underfoot-inspector-bar');`,
        `if (Boolean(gameState.bootcampStageId && gameState.winner === 'player') && nextStage) return <button id="gameover-next-bootcamp-btn" />;`
      ).length
    ).toBe(0);

    // INV-18: KT3E multi-rule combination guards across gameLogic, geometry, and combat
    const badKt3eGl = [
      `export function collectBlastOrTorrentSecondaryTargets() { return weapon.rules.includes('blast_2'); }`,
      `export function resolveBlastOrTorrentSecondariesImmediate() { return state; }`,
      `export function applyDamageToOperative() { return { onGuard: killed ? false : op.onGuard }; }`,
      `export function getEligibleCounteractOperatives() { return ops.filter((o) => o.order === 'engage' || isWolfScouts); }`,
      `export function toggleHatchwayDoor() { return state; }`,
    ].join('\n');
    const badKt3eGeo = [
      `export function computeFreeMovePreview() { return { valid: true }; }`,
      `export function evaluateShootingTarget() { return { valid: true }; }`,
    ].join('\n');
    const badKt3eCombat = [
      `export function rollWeaponAttackPool() { const hasPunishing = true; if (targeting?.obscured) {} return {}; }`,
      `export function resolveMeleeStep() { const chosen = myPool.splice(idx, 1)[0]; if (oppWeapon.rules.includes('brutal')) {} return duel; }`,
    ].join('\n');
    expect(
      linter.checkInv18Kt3eCombinationGuards(badKt3eGl, badKt3eGeo, badKt3eCombat).length
    ).toBe(8);

    const goodKt3eGl = [
      `export function collectBlastOrTorrentSecondaryTargets() { return weapon.rules.includes('blast_2') || weapon.rules.includes('torrent_2'); }`,
      `export function resolveBlastOrTorrentSecondariesImmediate() { return finalizeBattle(curState); }`,
      `export function applyDamageToOperative() { return { onGuard: killed ? false : applyStun ? false : op.onGuard }; }`,
      `export function getEligibleCounteractOperatives() { return ops.filter((o) => o.order === 'engage' || (isWolfScouts && isPointInStorm(o.x, o.y, side, state.zoneTokens))); }`,
      `export function toggleHatchwayDoor() { const d = pointToRectDist(actor.x, actor.y, door.x, door.y, door.width, door.height); return state; }`,
    ].join('\n');
    const goodKt3eGeo = [
      `export function computeFreeMovePreview() { if (mover.actionsPerformedThisTurn?.includes(mode)) return bad; if (isMoveBlockedByHeavyShot(mover, mode).blocked) return bad; return ok; }`,
      `export function evaluateShootingTarget() { if (shooter.actionsPerformedThisTurn?.includes('shoot')) return bad; if (isHeavyWeaponBlockedByMove(shooter, weapon).blocked) return bad; return ok; }`,
    ].join('\n');
    const goodKt3eCombat = [
      `export function rollWeaponAttackPool() { if (targeting?.obscured) return downgraded; const hasPunishing = true; return {}; }`,
      `export function resolveMeleeStep() { if (choice === 'parry' && oppWeapon.rules.includes('brutal') && myPool[idx].status !== 'crit') return duel; const chosen = myPool.splice(idx, 1)[0]; return duel; }`,
    ].join('\n');
    expect(
      linter.checkInv18Kt3eCombinationGuards(goodKt3eGl, goodKt3eGeo, goodKt3eCombat).length
    ).toBe(0);

    // INV-19: Progression/economy O(1) Lv.30 prestige overflow, NaN-safe settlement/anti-farm/ELO & strict KT2 checksum
    const badProgSrc = [
      `export function applyXpAndLevelProgress() { while (xp >= PRESTIGE_OVERFLOW_XP) { xp -= PRESTIGE_OVERFLOW_XP; } }`,
      `export function formatLocalCalendarDate(nowMs) { const d = new Date(nowMs ?? Date.now()); return d.toISOString(); }`,
      `export function isAntiFarmInstantResign(input) { return (input.turningPoint ?? 1) <= 1; }`,
      `export function settleActivityRewards(raw, input) { const vp = Math.max(0, Math.floor(input.playerVp ?? 0)); return raw; }`,
      `export function importOfflineSyncCode(raw) { const checksum = raw.toLowerCase(); return { ok: false }; }`,
    ].join('\n');
    const badMatchSrc = `export function getRankInfoFromElo(elo) { if (elo < 1080) return { danLabel: '9级' }; return { danLabel: '九段' }; }`;
    expect(
      linter.checkInv19ProgressionEconomySafety(badProgSrc, badMatchSrc).length
    ).toBe(6);

    const goodProgSrc = [
      `function sanitizeNickname(raw) { return Array.from(raw.trim()).slice(0, 24).join(''); }`,
      `export function applyXpAndLevelProgress() { let xp = clampNonNegativeInt(0, 0); if (level >= 30 && xp >= PRESTIGE_OVERFLOW_XP) { prestigeTriggerCount = Math.floor(xp / PRESTIGE_OVERFLOW_XP); xp = xp % PRESTIGE_OVERFLOW_XP; } }`,
      `export function formatLocalCalendarDate(nowMs) { const d = new Date(sanitizeTimestampMs(nowMs)); return ''; }`,
      `export function isAntiFarmInstantResign(input) { const tp = Number.isFinite(input.turningPoint) ? Math.floor(input.turningPoint) : 1; const vp = clampNonNegativeInt(input.playerVp, 0); return tp <= 1 && vp === 0; }`,
      `export function settleActivityRewards(raw, input) { const vp = clampNonNegativeInt(input.playerVp, 0); nextStats.peakElo = Math.max(curPeakElo, nextStats.elo); return raw; }`,
      `export function importOfflineSyncCode(raw) { const checksum = body.slice(dotIdx + 1); return { ok: false }; }`,
    ].join('\n');
    const goodMatchSrc = `export function getRankInfoFromElo(elo) { const safeElo = Number.isFinite(elo) ? Math.max(950, Math.round(elo)) : 950; if (safeElo < 1080) return { danLabel: '9级' }; return { danLabel: '九段' }; }`;
    expect(
      linter.checkInv19ProgressionEconomySafety(goodProgSrc, goodMatchSrc).length
    ).toBe(0);

    // INV-20: Single floating AI toast (no duplicate chatBubble in llmNote) & floating transient message overlays
    const badInv20App = [
      `if (llmNote) { return { ...next, aiBanner: llmNote, chatBubble: { side: 'enemy', speakerName: 'AI', text: llmNote, createdAt: 1 } }; }`,
      `{gameState.aiBanner && <div className="ai-action-toast">{gameState.aiBanner}</div>}`,
    ].join('\n');
    const badInv20Css = `.ai-action-toast { position: static; } .floating-chat-bubble { color: red; }`;
    expect(
      linter.checkInv20SingleFloatingAiAndCompactCanvasBars(badInv20App, badInv20Css).length
    ).toBe(5);

    const goodInv20App = [
      `useEffect(() => { if (!gameState?.aiBanner) return; globalThis.setTimeout(() => setGameState((p) => p ? { ...p, aiBanner: null } : p), 3400); }, [gameState?.aiBanner]);`,
      `if (llmNote) { return { ...next, aiBanner: llmNote, battleLog: [...next.battleLog, llmNote] }; }`,
      `{gameState.aiBanner && !gameState.chatBubble && <div className="ai-action-toast">{gameState.aiBanner}</div>}`,
    ].join('\n');
    const goodInv20Css = `.ai-action-toast { position: absolute; } .floating-chat-bubble { position: absolute; }`;
    expect(
      linter.checkInv20SingleFloatingAiAndCompactCanvasBars(goodInv20App, goodInv20Css).length
    ).toBe(0);

    // INV-21: Pure TypeScript game engine layers (camera2d, director, spatialInput, tacticalSnap, threatTelemetry, smartCombatDice)
    const badGameEngineFiles = {
      'src/game/camera2d.ts': `import React from 'react'; export function focusCameraOnDuel() { return window.innerWidth; }`,
      'src/game/director.ts': `import { TEAM_SKINS } from '../data/cosmetics'; export function stepDirector() { return localStorage.getItem('x'); }`,
      'src/game/spatialInput.ts': `export function computeSpatialAffordances() { return document.body; }`,
      'src/game/tacticalSnap.ts': `export function computeTacticalSnapAnchors() { return navigator.userAgent; }`,
      'src/game/threatTelemetry.ts': `import { platformStorage } from '../platform'; export function helper() { return platformStorage; }`,
      'src/game/smartCombatDice.ts': `export function evaluateShootingDecisionStep() { return window.location; }`,
    };
    const badInv21 = linter.checkInv21PureGameEngineLayers(badGameEngineFiles);
    expect(badInv21.length).toBeGreaterThanOrEqual(14);
    expect(badInv21.some((v) => v.file === 'src/game/threatTelemetry.ts' && v.detail.includes('computeSpotThreatTelemetry'))).toBe(true);
    expect(badInv21.some((v) => v.file === 'src/game/threatTelemetry.ts' && v.detail.includes('../platform'))).toBe(true);
    expect(badInv21.some((v) => v.file === 'src/game/smartCombatDice.ts' && v.detail.includes('evaluateMeleeDecisionStep'))).toBe(true);

    const goodGameEngineFiles = {
      'src/game/camera2d.ts': `// Zero window/document/react/platform/cosmetics\nexport function focusCameraOnDuel() {}\nexport function stepCamera2D() {}`,
      'src/game/director.ts': `export function ingestStateTransition() {}\nexport function stepDirector() {}\nexport function skipActiveDirectorClips() {}`,
      'src/game/spatialInput.ts': `export function computeSpatialAffordances() {}\nexport function resolveSpatialBoardIntent() {}`,
      'src/game/tacticalSnap.ts': `export function computeTacticalSnapAnchors() {}\nexport function quantizeAndSnapMovePoint() {}`,
      'src/game/threatTelemetry.ts': `export function computeSpotThreatTelemetry() {}`,
      'src/game/smartCombatDice.ts': `export function evaluateShootingDecisionStep() {}\nexport function evaluateMeleeDecisionStep() {}`,
    };
    expect(linter.checkInv21PureGameEngineLayers(goodGameEngineFiles).length).toBe(0);

    // INV-22: Standalone game client architecture (locked viewport, OnBoardDuelDock + duel-dock-active bleed guard, SceneTransitionCurtain, CampDioramaCanvas palette parity, inline zero-403 favicon)
    expect(
      linter.checkInv22StandaloneGameClientArchitecture(
        `html, body, #root { min-height: 100vh; }`,
        `export function App() { return <><ShootingModal /><MeleeModal /></>; }`,
        `export function SetupScreen() { return <div />; }`,
        `const basePalette = isGlass ? { bg: '#dde7f2' } : { bg: '#222222' };`,
        `<link rel="icon" type="image/svg+xml" href="./favicon.svg" />`
      ).length
    ).toBe(12);

    expect(
      linter.checkInv22StandaloneGameClientArchitecture(
        `html, body, #root { height: 100vh; height: 100dvh; overflow: hidden; }\n.battle-app-shell.duel-dock-active .battle-action-panels { opacity: 0; pointer-events: none; }`,
        `export function App() { return <div className="duel-dock-active"><OnBoardShootingDock /><OnBoardMeleeDock /><SceneTransitionCurtain /></div>; }`,
        `export function SetupScreen() { return <CampDioramaCanvas />; }`,
        `const isDaylight = !isGlass; const basePalette = isDaylight ? { bg: '#dde7f2' } : { bg: '#0d1422' };`,
        `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" />`
      ).length
    ).toBe(0);

    // INV-23: Mobile smart cover zoom, tactical snap wiring, mobile top/bottom anti-clutter, fixed .interact-tray escape & OnBoardDuelDock anti-squeeze + ranged melee-ploy exclusion
    const badInv23Violations = linter.checkInv23MobileViewportAndAntiClipping(
      `export function boardView() { return null; }`,
      `export const BattlefieldCanvas = () => <canvas />;`,
      `.interact-tray { position: absolute; }\n@media (max-width: 639px) { .topbar-obj-dots { display: none; } }`,
      `<div className="battle-action-panels"><footer className="battle-bottom-deck"><div className="interact-tray" /></footer></div>`,
      [
        `const DOCK_SCOPED_CSS = \``,
        `.onboard-duel-dock { overflow: hidden; }`,
        `.onboard-duel-dock .duel-dice-arena { max-height: 76px; }`,
        `.onboard-duel-dock .duel-tactical-strip { flex-wrap: nowrap; }`,
        `.onboard-duel-dock .pixel-dice-row { flex-wrap: nowrap; }`,
        `\`;`,
        `export const OnBoardShootingDock = () => { const blocked = ['ploy_nobz_duff_up']; return null; };`,
      ].join('\n')
    );
    expect(badInv23Violations.length).toBe(12);
    expect(badInv23Violations.some((v) => v.detail.includes('computeMobileCoverZoom'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('boardViewFocusedAtInches'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('computeTacticalSnapAnchors'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('quantizeAndSnapMovePoint'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('#battle-theme-toggle-btn'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('position: fixed'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('AFTER closing .battle-action-panels'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('overflow-y: auto'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('.duel-tactical-strip'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('.pixel-dice-row'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('max-height: 70px/76px'))).toBe(true);
    expect(badInv23Violations.some((v) => v.detail.includes('ploy_nobz_krump_em'))).toBe(true);

    const goodInv23Violations = linter.checkInv23MobileViewportAndAntiClipping(
      `export function computeMobileCoverZoom() { return 1; }\nexport function boardViewFocusedAtInches() { return null; }`,
      `export const BattlefieldCanvas = () => { const a = computeTacticalSnapAnchors(); const q = quantizeAndSnapMovePoint(); return [a, q]; };`,
      [
        `.interact-tray { position: fixed; }`,
        `@media (max-width: 639px) {`,
        `  .topbar-obj-dots, #battle-theme-toggle-btn { display: none; }`,
        `  #cmd-move-btn, #cmd-dash-btn, #cmd-shoot-btn, #cmd-charge-btn, #cmd-fight-btn { display: none; }`,
        `}`,
      ].join('\n'),
      `<div className="battle-action-panels"><footer className="battle-bottom-deck"></footer></div><div className="contextual-subtray interact-tray" />`,
      [
        `const DOCK_SCOPED_CSS = \``,
        `.onboard-duel-dock { overflow-y: auto; }`,
        `.onboard-duel-dock .duel-dice-arena { min-height: 70px; }`,
        `.onboard-duel-dock .duel-tactical-strip { flex-wrap: wrap; }`,
        `.onboard-duel-dock .pixel-dice-row { flex-wrap: wrap; }`,
        `\`;`,
        `export const OnBoardShootingDock = () => { const blocked = ['ploy_nobz_krump_em']; return blocked; };`,
      ].join('\n')
    );
    expect(goodInv23Violations).toEqual([]);

    // INV-24: Compact killteam.cn datacards, 100% WeaponRuleKey zero-emoji glossary & cross-modal adoption
    const badInv24Violations = linter.checkInv24CompactDatacardAndZeroIconKeywords(
      `export type WeaponRuleKey = 'piercing_1' | 'brutal';`,
      [
        `export const KT_GLOSSARY_ENTRIES = {`,
        `  piercing_1: { id: 'piercing_1', titleZh: '🔥 穿甲 1', summaryZh: '降防' },`,
        `};`,
      ].join('\n'),
      `export const KtOperativeCard = () => <table><thead><tr><th>武器</th></tr></thead></table>;`,
      `import { WingedSkullCrest } from './Ui';\nconst x = WEAPON_RULE_META[k]; return <span>{meta.desc}</span>;`,
      `export const TacticalLibraryModal = () => <div />;`,
      `import { WingedSkullCrest } from './Ui';\nexport const WargearGuideModal = () => <div />;`,
      `export const OnBoardShootingDock = () => <div />;`
    );
    expect(badInv24Violations.length).toBe(17);
    expect(badInv24Violations.some((v) => v.detail.includes('brutal'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('zero decorative emoji'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('.ktcn-stat-strip'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('missing required stat labels'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('4-column weapon table'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('.kt-term-link'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('KtRuleFocusCard'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('WingedSkullCrest'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('WEAPON_RULE_META'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('全收'))).toBe(true);
    expect(badInv24Violations.some((v) => v.detail.includes('我方小队'))).toBe(true);
    expect(badInv24Violations.some((v) => v.file === 'src/game/scenes/OnBoardDuelDock.tsx')).toBe(true);

    const goodInv24Violations = linter.checkInv24CompactDatacardAndZeroIconKeywords(
      `export type WeaponRuleKey = 'piercing_1' | 'brutal';`,
      [
        `export const KT_GLOSSARY_ENTRIES = {`,
        `  piercing_1: { id: 'piercing_1', titleZh: '穿甲 1', summaryZh: '防御方少投 1 颗防御骰。' },`,
        `  brutal: { id: 'brutal', titleZh: '残暴', summaryZh: '仅能用暴击成功格挡。' },`,
        `};`,
        `// Helper outside KT_GLOSSARY_ENTRIES mentioning emoji stripping stays allowed`,
        `export function stripLeadingEmojiNoise(t: string) { return t.replace(/^🔥+/, ''); }`,
      ].join('\n'),
      [
        `export const KtRuleFocusCard = () => <section />;`,
        `export const KtOperativeCard = () => (`,
        `  <div>`,
        `    <dl className="ktcn-stat-strip"><dt>APL</dt><dt>移动</dt><dt>豁免</dt><dt>耐伤</dt><dt>底座</dt></dl>`,
        `    <table><thead><tr><th>武器</th><th>攻击</th><th>命中</th><th>伤害</th></tr></thead></table>`,
        `    <button className="kt-term-link">穿甲 1</button>`,
        `  </div>`,
        `);`,
      ].join('\n'),
      `export const OperativeDetailModal = () => <KtOperativeCard />;`,
      `export const TacticalLibraryModal = () => <div><button>全收</button><button>全展</button><KtOperativeCard /></div>;`,
      `export const WargearGuideModal = () => <div><button>我方小队</button><button>对方小队</button><KtOperativeCard /></div>;`,
      `export const OnBoardShootingDock = () => <div><button className="kt-term-link">穿甲 1</button><KtRuleFocusCard /></div>;`
    );
    expect(goodInv24Violations).toEqual([]);

    // INV-25: v4 Dark Tactical Terminal zero-chest lobby, 1:1 token renderer + threat telemetry + smart dice & 3-form-factor split-screen
    const badInv25Violations = linter.checkInv25TacticalTerminalAndThreeFormFactorSplit(
      `<div id="toggle-daily-chest-btn">每日三胜战备箱</div>`,
      `export function readSavedPieceRenderStyle() { return 'chibi'; }`,
      `export const BattlefieldCanvas = () => <canvas />;`,
      `export const OnBoardShootingDock = () => <div className="onboard-duel-dock" />;`,
      `export const SplitStub = () => <div />;`,
      `export const App = () => <><OnBoardShootingDock state={s} /><OnBoardMeleeDock state={s} /></>;`,
      `@media (max-width: 639px) { .battle-main-grid { display: block; } }`
    );
    expect(badInv25Violations.length).toBe(21);
    expect(badInv25Violations.some((v) => v.detail.includes('每日三胜战备箱'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('toggle-daily-chest-btn'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('开始对战'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('好友 / 自定义对局'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('drawLegendKillzoneTerrain'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('drawTacticalTokenOperative'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('readSavedPieceRenderStyle'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('computeSpotThreatTelemetry'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('evaluateShootingDecisionStep'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('evaluateMeleeDecisionStep'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('is-embedded'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('TacticalSplitLeftPane'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('TacticalSplitRightPane'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('<KtOperativeCard'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('embedded='))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('max-width: 1079px'))).toBe(true);
    expect(badInv25Violations.some((v) => v.detail.includes('min-width: 1080px'))).toBe(true);

    const goodInv25Violations = linter.checkInv25TacticalTerminalAndThreeFormFactorSplit(
      `// 每日三胜战备箱 removed in v4\nexport const SetupScreen = () => <><button>开始对战</button><button>好友 / 自定义对局</button></>;`,
      [
        `export function drawLegendKillzoneTerrain() {}`,
        `export function drawTacticalTokenOperative() {}`,
        `export function readSavedPieceRenderStyle() { const saved = get(); if (saved === 'chibi') return 'chibi'; return 'token'; }`,
      ].join('\n'),
      `export const BattlefieldCanvas = () => { const t = computeSpotThreatTelemetry(); drawTacticalTokenOperative(); return t; };`,
      `export const OnBoardDuelDock = () => { const a = evaluateShootingDecisionStep(); const b = evaluateMeleeDecisionStep(); return <div className="onboard-duel-dock is-embedded">{a}{b}</div>; };`,
      `export const TacticalSplitLeftPane = () => <aside />;\nexport const TacticalSplitRightPane = () => <aside><KtOperativeCard /></aside>;`,
      `export const App = () => <><TacticalSplitLeftPane /><TacticalSplitRightPane /><OnBoardShootingDock embedded={true} /><OnBoardMeleeDock embedded={true} /></>;`,
      `@media (min-width: 640px) and (max-width: 1079px) { .battle-main-grid { display: grid; } }\n@media (min-width: 1080px) { .battle-main-grid { display: grid; } }`
    );
    expect(goodInv25Violations).toEqual([]);

    // INV-26: v4.2 Tactical Audio & Adaptive Soundscape (28 stereo MP3 manifest, zero-404 standalone guard, sfx engine & App cues)
    const badInv26Manifest = JSON.stringify({
      allQaPassed: false,
      assets: [
        { id: 'amb_lobby_terminal', file: 'amb_lobby_terminal.mp3', channels: 1 },
        { id: 'ui_tactical_tap', file: 'ui_tactical_tap.mp3', channels: 2 },
        { id: 'missing_cue', file: 'missing_cue.mp3', channels: 2 },
      ],
    });
    const badInv26Sizes: Record<string, number> = {
      'amb_lobby_terminal.mp3': 3_100_000,
      'ui_tactical_tap.mp3': 512,
    };
    const badInv26Violations = linter.checkInv26TacticalAudioAndSoundscape(
      badInv26Manifest,
      badInv26Sizes,
      `export function getContext() { return null; }`,
      `class SfxEngine { public playClick() {} }`,
      `export function App() { sfx.playClick(); return null; }`
    );
    expect(badInv26Violations.length).toBeGreaterThanOrEqual(24);
    expect(badInv26Violations.some((v) => v.detail.includes('allQaPassed === true'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('exactly 28 assets'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('channels === 2'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('below minimum 1024 bytes'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('Missing stereo MP3 asset file'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('3000000 byte budget'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('canLoadExternalAudio'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('loadAudioBuffer'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('__KT_STANDALONE_SINGLEFILE__'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('setSoundscapeState') && v.file === 'src/engine/sfx.ts')).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('setMapAudioTheme') && v.file === 'src/engine/sfx.ts')).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('bgmMuted'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('setBgmMuted'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('playClockWarningTick'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('kt_audio_prefs_v41'))).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('setMapAudioTheme') && v.file === 'src/App.tsx')).toBe(true);
    expect(badInv26Violations.some((v) => v.detail.includes('playStanceChange') && v.file === 'src/App.tsx')).toBe(true);

    const goodInv26Assets = Array.from({ length: 28 }, (_, i) => ({
      id: `cue_${i}`,
      file: `cue_${i}.mp3`,
      channels: 2,
    }));
    const goodInv26Sizes = Object.fromEntries(
      goodInv26Assets.map((a) => [a.file, 8192])
    );
    const goodInv26Violations = linter.checkInv26TacticalAudioAndSoundscape(
      JSON.stringify({ allQaPassed: true, assets: goodInv26Assets }),
      goodInv26Sizes,
      [
        `function canLoadExternalAudio() { return !globalThis.__KT_STANDALONE_SINGLEFILE__; }`,
        `async function loadAudioBuffer() { return null; }`,
        `export const platformAudio = { canLoadExternalAudio, loadAudioBuffer };`,
      ].join('\n'),
      [
        `export const AUDIO_PREFS_STORAGE_KEY = 'kt_audio_prefs_v41';`,
        `class SfxEngine {`,
        `  public get bgmMuted() { return false; }`,
        `  public setBgmMuted() {}`,
        `  public setSoundscapeState() {}`,
        `  public setMapAudioTheme() {}`,
        `  public playPhaseTransition() {}`,
        `  public playTurnReady() {}`,
        `  public playTargetLock() {}`,
        `  public playObjectiveCapture() {}`,
        `  public playStanceChange() {}`,
        `  public playClockWarningTick() {}`,
        `}`,
      ].join('\n'),
      [
        `export function App() {`,
        `  sfx.setMapAudioTheme('volkus');`,
        `  sfx.setSoundscapeState('lobby');`,
        `  sfx.playTurnReady();`,
        `  sfx.playPhaseTransition();`,
        `  sfx.playObjectiveCapture();`,
        `  sfx.playStanceChange('conceal');`,
        `  return null;`,
        `}`,
      ].join('\n')
    );
    expect(goodInv26Violations).toEqual([]);
  });

  it('catches synthetic WX-01..14 dual-platform regressions ("watch-it-fail")', async () => {
    const linter = await loadLinter();

    // WX-01: raw localStorage / sessionStorage (but ignores strings & comments)
    expect(
      linter.checkWx01NoRawStorage({
        'src/components/Bad.tsx': `const x = localStorage.getItem('k'); window.sessionStorage.setItem('a', 'b');`,
      }).length
    ).toBe(2);
    expect(
      linter.checkWx01NoRawStorage({
        'src/components/Good.tsx': `// localStorage note\nconst msg = "avoid localStorage";`,
      }).length
    ).toBe(0);

    // WX-02: raw AudioContext
    expect(
      linter.checkWx02NoRawAudioContext({
        'src/engine/sfx.ts': `const ctx = new AudioContext(); const w = window.webkitAudioContext;`,
      }).length
    ).toBe(2);

    // WX-03: raw fetch('/api/...')
    expect(
      linter.checkWx03NoRawApiFetch({
        'src/components/SetupScreen.tsx': `await fetch('/api/rooms/create', { method: 'POST' });`,
      }).length
    ).toBe(1);

    // WX-04: unguarded ResizeObserver / setPointerCapture
    expect(
      linter.checkWx04NoUnguardedDomApis({
        'src/components/Board.tsx': `const ro = new ResizeObserver(cb); el.setPointerCapture(e.pointerId);`,
      }).length
    ).toBe(2);

    // WX-05: missing vh fallback before any dvh rule (including 90dvh) + missing capsule var
    expect(
      linter.checkWx05CssDvhAndSafeArea({
        'src/index.css': `.modal { max-height: 90dvh; }\n.topbar-right-btns { gap: 4px; }`,
      }).length
    ).toBe(3);

    // WX-06: direct document.createElement('canvas')
    expect(
      linter.checkWx06CanvasFactory(
        { 'src/renderer/pixelSprites.ts': `const c = document.createElement('canvas');` },
        `export function createRendererCanvas() {}`
      ).length
    ).toBe(1);

    // WX-07: invalid JSON or wrong navigationStyle
    expect(
      linter.validateWechatManifests({
        'wechat-miniprogram/app.json': JSON.stringify({ window: { navigationStyle: 'default' } }),
        'wechat-miniprogram/project.config.json': '{bad json',
        'wechat-miniprogram/pages/game/index.json': JSON.stringify({ navigationStyle: 'default' }),
        'wechat-minigame/game.json': '{}',
        'wechat-minigame/project.config.json': '{}',
      }).length
    ).toBe(3);

    // WX-08: DOM/WX/fetch in pure engine/data layer
    expect(
      linter.checkWx08PureEngineAndData({
        'src/data/commanderProgression.ts': `const w = window.innerWidth; wx.login(); fetch('https://x');`,
      }).length
    ).toBe(3);

    // WX-09: node:/process./Buffer leak in src/platform/** or src/data/**
    expect(
      linter.checkWx09NoNodeLeakInClient({
        'src/platform/storage.ts': `import fs from 'node:fs'; const k = process.env.KEY; const b = Buffer.from('x');`,
      }).length
    ).toBe(3);

    // WX-10: wxTicket outside src/platform/auth.ts or missing replaceState scrub
    expect(
      linter.checkWx10WxTicketIsolation(
        { 'src/App.tsx': `const t = params.get('wxTicket');` },
        `export function bootstrap() { /* missing scrub */ }`
      ).length
    ).toBe(2);

    // WX-11: window.setTimeout / clearTimeout / setInterval / clearInterval
    expect(
      linter.checkWx11NoWindowTimers({
        'src/App.tsx': `const t = window.setTimeout(fn, 10); window.clearTimeout(t); const i = window.setInterval(fn, 100); window.clearInterval(i);`,
      }).length
    ).toBe(4);
    expect(
      linter.checkWx11NoWindowTimers({
        'src/App.tsx': `const t = globalThis.setTimeout(fn, 10); globalThis.clearTimeout(t);`,
      }).length
    ).toBe(0);

    // WX-12: .topbar-row-1 shorthand padding clobbering --kt-safe-top / --kt-capsule-pad-right
    expect(
      linter.checkWx12TopbarCapsulePadding({
        'src/index.css': `@media (max-width: 1059px) { .topbar-row-1 { padding: 4px 6px; } }`,
      }).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      linter.checkWx12TopbarCapsulePadding({
        'src/index.css': [
          `.battle-topbar .topbar-row-1 {`,
          `  padding: 4px 6px;`,
          `  padding-top: max(6px, var(--kt-safe-top, 0px));`,
          `  padding-right: max(8px, var(--kt-capsule-pad-right, 0px));`,
          `}`,
        ].join('\n'),
      }).length
    ).toBe(0);

    // WX-13: root-absolute /favicon.svg & missing local-vault fallback
    expect(
      linter.checkWx13StaticHostPortability(
        `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`,
        `export function loginWebAccount() { return { ok: false }; }`
      ).length
    ).toBe(2);
    expect(
      linter.checkWx13StaticHostPortability(
        `<link rel="icon" type="image/svg+xml" href="./favicon.svg" />`,
        `const VAULT_KEY = 'kt_local_accounts_vault_v2';`
      ).length
    ).toBe(0);

    // WX-14: mobile .battle-status-panels / .battle-action-panels max-height missing safe-area vars
    expect(
      linter.checkWx14MobilePanelSafeArea({
        'src/index.css': [
          `@media (max-width: 539px), (max-width: 1059px) and (max-aspect-ratio: 4/5) {`,
          `  .battle-status-panels { max-height: 33vh; max-height: 33dvh; }`,
          `  .battle-action-panels { max-height: 34vh; max-height: 34dvh; }`,
          `}`,
        ].join('\n'),
      }).length
    ).toBe(2);
    expect(
      linter.checkWx14MobilePanelSafeArea({
        'src/index.css': [
          `@media (max-width: 539px), (max-width: 1059px) and (max-aspect-ratio: 4/5) {`,
          `  .battle-status-panels {`,
          `    max-height: calc(36vh + var(--kt-safe-top, 0px));`,
          `    max-height: calc(36dvh + var(--kt-safe-top, 0px));`,
          `  }`,
          `  .battle-action-panels {`,
          `    max-height: calc(34vh + var(--kt-safe-bottom, 0px));`,
          `    max-height: calc(34dvh + var(--kt-safe-bottom, 0px));`,
          `  }`,
          `}`,
        ].join('\n'),
      }).length
    ).toBe(0);

    // WX-15: modal backdrop WeChat capsule clearance + --kt-capsule-bar-h >= 36px when capRight > 0
    expect(
      linter.checkWx15ModalCapsuleClearance(
        `function installSafeAreaCssVars() { const capsuleBarH = Math.max(0, metrics.capsuleBottomPx - metrics.capsuleTopPx); rootStyle.setProperty('--kt-capsule-bar-h', capsuleBarH + 'px'); }`,
        {
          'src/index.css': `.kt-modal-backdrop { padding: 12px; }`,
          'src/components/hub-v2.css': `.hub-modal-backdrop { padding: 12px; }`,
        }
      ).length
    ).toBe(3);
    expect(
      linter.checkWx15ModalCapsuleClearance(
        `function installSafeAreaCssVars() { const capsuleBarH = metrics.capsulePadRightPx > 0 ? Math.max(38, raw) : raw; rootStyle.setProperty('--kt-capsule-bar-h', capsuleBarH + 'px'); }`,
        {
          'src/index.css': `.kt-modal-backdrop { padding: 14px 12px; padding-top: max(14px, calc(var(--kt-safe-top, 0px) + var(--kt-capsule-bar-h, 0px) + 12px)); }`,
          'src/components/hub-v2.css': `.hub-modal-backdrop { padding: 14px 12px; padding-top: max(14px, calc(var(--kt-safe-top, 0px) + var(--kt-capsule-bar-h, 0px) + 12px)); }`,
        }
      ).length
    ).toBe(0);

    // WX-16: standalone single-file inline data:image/svg+xml favicon, __KT_STANDALONE_SINGLEFILE__ boot flag & /api/* short-circuit
    expect(
      linter.checkWx16StandaloneZeroNetworkPolish(
        `<head><link rel="icon" href="./favicon.svg" /></head><body><script>\${js}</script></body>`,
        `export function isStaticPagesHostWithoutApi() { return hostname.endsWith('.github.io'); }`,
        `export async function request(path) { return fetch(path); }`
      ).length
    ).toBe(4);
    expect(
      linter.checkWx16StandaloneZeroNetworkPolish(
        `const f = 'public/favicon.svg'; const html = '<head><link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,AAA" /></head><body><script>window.__KT_STANDALONE_SINGLEFILE__=true;</script><script>\${js}</script></body>';`,
        `export function isStaticPagesHostWithoutApi() { if (getApiBaseUrl()) return false; return Boolean(globalThis.__KT_STANDALONE_SINGLEFILE__); }`,
        `export async function request(path) { if (path.startsWith('/api/') && isStaticPagesHostWithoutApi()) return { ok: false, offline: true }; }`
      ).length
    ).toBe(0);
  });
});

describe('Full Commander Lifecycle Integration — Guest -> Bootcamp -> Unlock -> Shop -> Match -> Chests -> Sync', () => {
  it('completes end-to-end progression, zero-P2W loadout propagation, offline KT2 sync, and cloud union merge', async () => {
    const baseNow = Date.UTC(2026, 11, 25, 12, 0, 0);

    // 1. Fresh Guest Boot
    let profile: CommanderAccountProfile = createDefaultCommanderAccount({
      nickname: '狼群新兵·阿尔法',
      nowMs: baseNow,
    });
    expect(profile.schemaVersion).toBe(2);
    expect(profile.authMode).toBe('guest');
    expect(profile.level).toBe(1);
    expect(profile.gold).toBe(INITIAL_WELCOME_GOLD);
    expect(profile.unlockedRosterIds).toEqual([
      'aod_intercession',
      'sw_wolf_scouts',
      'ork_kommandos',
    ]);

    // 2. Complete all 3 Bootcamp Stages (verify buildBootcampStageState + rewards: +600 Gold, +300 XP, Lv.3, pedestal_aquila_gold)
    let bootcampBaseGoldSum = 0;
    let bootcampXpSum = 0;
    let levelUpGoldSum = 0;
    for (const stage of BOOTCAMP_STAGES) {
      const stageState = buildBootcampStageState(stage.id);
      expect(stageState.bootcampStageId).toBe(stage.id);
      expect(stageState.operatives.length).toBeGreaterThanOrEqual(2);

      const res = settleActivityRewards(profile, {
        kind: 'bootcamp',
        outcome: 'win',
        bootcampStageId: stage.id,
        nowMs: baseNow + 60_000,
      });
      expect(res.isFirstClear).toBe(true);
      bootcampBaseGoldSum += res.baseGold;
      bootcampXpSum += res.xpGained;
      levelUpGoldSum += res.levelUpGold;
      profile = res.profile;
    }

    expect(bootcampBaseGoldSum).toBe(600);
    expect(bootcampXpSum).toBe(300);
    expect(profile.level).toBe(3); // Lv1->2 (100 XP) + Lv2->3 (145 XP) = 245 XP, leaving 55 XP at Lv.3
    expect(levelUpGoldSum).toBe(200); // +100 Gold per level-up (Lv.2 + Lv.3)
    expect(profile.gold).toBe(INITIAL_WELCOME_GOLD + 600 + 200); // 1000 Gold
    expect(profile.ownedCosmeticIds).toContain('pedestal_aquila_gold');
    expect(profile.bootcampCompletedStages).toHaveLength(3);

    // 3. Unlock a new Kill Team Roster (`sw_strike_pack` @ 600 Gold)
    const strikePackPrice = ROSTER_UNLOCK_PRICES.sw_strike_pack;
    expect(
      ROSTER_UNLOCK_CATALOG.find((c) => c.rosterId === 'sw_strike_pack')?.priceGold
    ).toBe(strikePackPrice);
    const rosterBuy = purchaseRosterWithGold(profile, 'sw_strike_pack', baseNow + 120_000);
    expect(rosterBuy.ok).toBe(true);
    expect(rosterBuy.pricePaid).toBe(600);
    profile = rosterBuy.profile;
    expect(profile.unlockedRosterIds).toContain('sw_strike_pack');
    expect(profile.gold).toBe(400);

    // 4. Play & Settle Ranked Matches (earn Gold + Daily 3-Win Supply Chests) + verify anti-farm guard
    const instantResign = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'loss',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      turningPoint: 1,
      playerVp: 0,
      enemyKills: 0,
      gameOverReason: 'resign_player',
      nowMs: baseNow + 180_000,
    });
    expect(instantResign.antiFarmTriggered).toBe(true);
    expect(instantResign.totalGoldGained).toBe(0);
    expect(instantResign.xpGained).toBe(0);
    profile = instantResign.profile;

    // Settle 3 ranked victories to unlock & claim all 3 daily chests (+80 + 120 + 200 = +400 Gold)
    for (let i = 0; i < 3; i += 1) {
      const winRes = settleActivityRewards(profile, {
        kind: 'match',
        outcome: 'win',
        mode: 'pve',
        aiDifficulty: 'veteran',
        isRankedMatch: true,
        turningPoint: 4,
        playerVp: 14,
        enemyKills: 5,
        nowMs: baseNow + 240_000 + i * 60_000,
      });
      expect(winRes.totalGoldGained).toBeGreaterThan(0);
      expect(winRes.xpGained).toBeGreaterThan(0);
      profile = winRes.profile;
    }

    let chestGoldTotal = 0;
    for (const tier of [1, 2, 3] as const) {
      const claim = claimDailyChestTier(profile, tier, baseNow + 500_000);
      expect(claim.ok).toBe(true);
      chestGoldTotal += claim.goldGained;
      profile = claim.profile;
    }
    expect(chestGoldTotal).toBe(400);
    expect(profile.dailyChestClaimedTiers).toEqual([1, 2, 3]);

    // 5. Purchase & Equip Team Skin + Combat VFX + Map Theme + Bootcamp Pedestal
    const skinDef = TEAM_SKINS.find((s) => s.id === 'skin_sw_frost_13th')!;
    const vfxDef = COMBAT_VFX_STYLES.find((v) => v.id === 'vfx_plasma_arc')!;
    const mapDef = MAP_THEMES.find((m) => m.id === 'map_theme_fenris_polar')!;

    for (const [id, price] of [
      [skinDef.id, skinDef.priceGold],
      [vfxDef.id, vfxDef.priceGold],
      [mapDef.id, mapDef.priceGold],
    ] as const) {
      const buy = purchaseCosmeticWithGold(profile, id, price, baseNow + 600_000);
      expect(buy.ok).toBe(true);
      profile = buy.profile;
    }

    profile = equipCosmeticOnProfile(profile, 'team_skin', skinDef.id, 'space_wolves').profile;
    profile = equipCosmeticOnProfile(profile, 'pedestal', 'pedestal_aquila_gold').profile;
    profile = equipCosmeticOnProfile(profile, 'vfx', vfxDef.id).profile;
    profile = equipCosmeticOnProfile(profile, 'map_theme', mapDef.id).profile;

    // Build Quick Play Battle State with unlocked sw_strike_pack + full cosmetic loadout
    const battleState = buildQuickPlayBattleState(profile, {
      rosterId: 'sw_strike_pack',
      enemyRosterId: 'aod_intercession',
      seed: 4242,
    });
    expect(battleState.player.roster.id).toBe('sw_strike_pack');
    expect(battleState.cosmetics).toEqual({
      playerSkinId: 'skin_sw_frost_13th',
      enemySkinId: 'skin_default',
      playerPedestalId: 'pedestal_aquila_gold',
      enemyPedestalId: 'pedestal_tactical_glass',
      playerVfxId: 'vfx_plasma_arc',
      enemyVfxId: 'vfx_standard',
      mapThemeId: 'map_theme_fenris_polar',
    });

    // Zero-P2W proof: operative stats with full paid cosmetics are 100% identical to default cosmetics
    const defaultCosmeticsProfile: CommanderAccountProfile = {
      ...profile,
      equippedCosmetics: {
        teamSkinsByFaction: {},
        pedestalId: 'pedestal_tactical_glass',
        vfxId: 'vfx_standard',
        mapThemeId: 'map_theme_classic',
      },
    };
    const baselineBattleState = buildQuickPlayBattleState(defaultCosmeticsProfile, {
      rosterId: 'sw_strike_pack',
      enemyRosterId: 'aod_intercession',
      seed: 4242,
    });
    const canonicalRoster = ALL_ROSTERS.find((r) => r.id === 'sw_strike_pack')!;
    const playerOps = battleState.operatives.filter((o) => o.side === 'player');
    const baselineOps = baselineBattleState.operatives.filter((o) => o.side === 'player');
    expect(playerOps.length).toBe(canonicalRoster.operatives.length);
    expect(baselineOps.length).toBe(playerOps.length);
    for (let idx = 0; idx < playerOps.length; idx += 1) {
      expect(playerOps[idx].maxHp).toBe(baselineOps[idx].maxHp);
      expect(playerOps[idx].hp).toBe(baselineOps[idx].hp);
      expect(playerOps[idx].ap).toBe(baselineOps[idx].ap);
      expect(playerOps[idx].template.apl).toBe(baselineOps[idx].template.apl);
      expect(playerOps[idx].template.move).toBe(baselineOps[idx].template.move);
      expect(playerOps[idx].template.save).toBe(baselineOps[idx].template.save);
    }

    // 6. Offline KT2-... Sync Code round-trip & tamper rejection
    const syncCode = exportOfflineSyncCode(profile);
    expect(syncCode.startsWith('KT2-')).toBe(true);
    const imported = importOfflineSyncCode(syncCode);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.profile.uid).toBe(profile.uid);
      expect(imported.profile.nickname).toBe(profile.nickname);
      expect(imported.profile.unlockedRosterIds).toContain('sw_strike_pack');
      expect(imported.profile.ownedCosmeticIds).toContain('skin_sw_frost_13th');
      expect(imported.profile.equippedCosmetics.mapThemeId).toBe('map_theme_fenris_polar');
    }

    const tampered = `${syncCode.slice(0, -1)}${syncCode.endsWith('0') ? '1' : '0'}`;
    expect(importOfflineSyncCode(tampered).ok).toBe(false);

    // 7. Cloud Profile Monotonic Union Merge (both Client & Server helpers never lose unlocks)
    const otherDeviceProfile: CommanderAccountProfile = {
      ...createDefaultCommanderAccount({ uid: profile.uid, nowMs: baseNow + 900_000 }),
      unlockedRosterIds: [
        'aod_intercession',
        'sw_wolf_scouts',
        'ork_kommandos',
        'pm_bubonic',
      ],
      ownedCosmeticIds: ['skin_default', 'pedestal_tactical_glass', 'vfx_standard', 'map_theme_classic', 'pedestal_fenris_rune'],
      clearedPuzzles: ['puzzle_vantage_snipe'],
    };

    const clientMerged = mergeAccountProfiles(profile, otherDeviceProfile);
    expect(clientMerged.unlockedRosterIds).toContain('sw_strike_pack');
    expect(clientMerged.unlockedRosterIds).toContain('pm_bubonic');
    expect(clientMerged.ownedCosmeticIds).toContain('pedestal_aquila_gold');
    expect(clientMerged.ownedCosmeticIds).toContain('pedestal_fenris_rune');
    expect(clientMerged.bootcampCompletedStages).toHaveLength(3);
    expect(clientMerged.clearedPuzzles).toContain('puzzle_vantage_snipe');
    expect(clientMerged.level).toBe(profile.level);

    const { mergeServerProfiles } = await loadServerMerge();
    const serverMerged = mergeServerProfiles(
      profile as unknown as Record<string, unknown>,
      otherDeviceProfile as unknown as Record<string, unknown>,
      { uid: profile.uid, authMode: 'web_account', accountHandle: 'fenris_alpha' },
      baseNow + 950_000
    );
    expect(serverMerged.unlockedRosterIds).toEqual(
      expect.arrayContaining(['sw_strike_pack', 'pm_bubonic'])
    );
    expect(serverMerged.ownedCosmeticIds).toEqual(
      expect.arrayContaining(['pedestal_aquila_gold', 'pedestal_fenris_rune', 'skin_sw_frost_13th'])
    );
    expect(serverMerged.clearedPuzzles).toEqual(
      expect.arrayContaining(['puzzle_vantage_snipe'])
    );
  });
});
