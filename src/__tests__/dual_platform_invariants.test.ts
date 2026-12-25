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

describe('Shift-Left 29-Rule Invariant Linter — Live Repo & Negative "Watch-It-Fail" Suite', () => {
  it('passes all 29 INV-* and WX-* engineering invariants on the live repository', async () => {
    const linter = await loadLinter();
    const report = linter.runAllInvariantChecks();

    expect(report.totalRules).toBe(29);
    expect(report.totalViolations).toBe(0);
    expect(report.passedCount).toBe(29);
    expect(report.ok).toBe(true);

    const ruleIds = report.results.map((r) => r.id);
    expect(ruleIds).toContain('INV-01');
    expect(ruleIds).toContain('INV-14');
    expect(ruleIds).toContain('INV-15');
    expect(ruleIds).toContain('WX-01');
    expect(ruleIds).toContain('WX-12');
    expect(ruleIds).toContain('WX-13');
    expect(ruleIds).toContain('WX-14');
  });

  it('catches synthetic INV-01..15 regressions ("watch-it-fail")', async () => {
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
