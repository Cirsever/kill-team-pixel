import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FactionId } from '../types/game';
import {
  type CommanderAccountProfile,
  type CosmeticEquipCategory,
  DEFAULT_OWNED_COSMETIC_IDS,
  buildMatchCosmeticsFromProfile,
  buildQuickPlayBattleState,
  claimDailyChestTier,
  createDefaultCommanderAccount,
  equipCosmeticOnProfile,
  getDailyChestStatuses,
  purchaseCosmeticWithGold,
  purchaseRosterWithGold,
  resolveSelectablePlayerRosterId,
  saveRosterLoadoutPreset,
  settleActivityRewards,
} from '../data/commanderProgression';
import {
  COMBAT_VFX_STYLES,
  type CosmeticCategory,
  MAP_THEMES,
  PEDESTAL_STYLES,
  ROSTER_UNLOCK_CATALOG,
  TEAM_SKINS,
  TOTAL_COLLECTIBLE_COSMETICS,
} from '../data/cosmetics';
import { BOOTCAMP_STAGES, buildBootcampStageState } from '../data/bootcamp';
import { ALL_ROSTERS } from '../data/factions';
import { KILLZONES } from '../data/missions';
import { ArmoryAndShopPanel } from '../components/ArmoryAndShopPanel';
import { TopAccountBar } from '../components/TopAccountBar';
import { BootcampAndPuzzlesPanel } from '../components/BootcampAndPuzzlesPanel';
import { CommanderCareerPanel } from '../components/CommanderCareerPanel';
import { AccountAuthModal } from '../components/AccountAuthModal';
import { SetupScreen } from '../components/SetupScreen';

function mapCosmeticCategoryToEquipCategory(
  category: CosmeticCategory
): CosmeticEquipCategory {
  return category === 'combat_vfx' ? 'vfx' : category;
}

function purchaseAndEquipCosmetic(
  profile: CommanderAccountProfile,
  category: CosmeticCategory,
  cosmeticId: string,
  priceGold: number,
  factionId?: FactionId
) {
  const equipCat = mapCosmeticCategoryToEquipCategory(category);
  const owned =
    DEFAULT_OWNED_COSMETIC_IDS.includes(cosmeticId) ||
    profile.ownedCosmeticIds.includes(cosmeticId);
  let nextProfile = profile;
  let purchased = false;
  if (!owned) {
    const buyRes = purchaseCosmeticWithGold(profile, cosmeticId, priceGold);
    if (!buyRes.ok) {
      return { ok: false, profile, purchased: false, error: buyRes.error };
    }
    nextProfile = buyRes.profile;
    purchased = true;
  }
  const eqRes = equipCosmeticOnProfile(nextProfile, equipCat, cosmeticId, factionId);
  return {
    ok: eqRes.ok,
    profile: eqRes.profile,
    purchased,
    error: eqRes.error,
  };
}

describe('W3-2 Home Hub, Armory & Cosmetics Shop, Daily Chests & Bootcamp', () => {
  it('Quick Play injects equipped cosmetics and falls back safely when requested roster is locked', () => {
    const base = createDefaultCommanderAccount({ nowMs: 1_700_000_000_000 });
    const rich = {
      ...base,
      gold: 5000,
    };

    // Buy & equip a Space Wolves skin, pedestal, combat_vfx, and map theme
    const r1 = purchaseAndEquipCosmetic(
      rich,
      'team_skin',
      'skin_sw_frost_13th',
      400,
      'space_wolves'
    );
    expect(r1.ok).toBe(true);
    const r2 = purchaseAndEquipCosmetic(
      r1.profile,
      'pedestal',
      'pedestal_fenris_rune',
      450
    );
    expect(r2.ok).toBe(true);
    const r3 = purchaseAndEquipCosmetic(
      r2.profile,
      'combat_vfx',
      'vfx_plasma_arc',
      500
    );
    expect(r3.ok).toBe(true);
    const r4 = purchaseAndEquipCosmetic(
      r3.profile,
      'map_theme',
      'map_theme_fenris_polar',
      500
    );
    expect(r4.ok).toBe(true);

    // Locked roster request ('ork_nobz_mob') MUST fall back to unlocked 'sw_wolf_scouts'
    expect(resolveSelectablePlayerRosterId(r4.profile, 'ork_nobz_mob')).toBe(
      'sw_wolf_scouts'
    );

    const quickState = buildQuickPlayBattleState(r4.profile, {
      rosterId: 'ork_nobz_mob',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      seed: 42,
    });

    expect(quickState.player.roster.id).toBe('sw_wolf_scouts');
    expect(quickState.phase).toBe('deployment');
    expect(quickState.isRankedMatch).toBe(true);
    expect(quickState.cosmetics).toEqual({
      playerSkinId: 'skin_sw_frost_13th',
      enemySkinId: 'skin_default',
      playerPedestalId: 'pedestal_fenris_rune',
      enemyPedestalId: 'pedestal_tactical_glass',
      playerVfxId: 'vfx_plasma_arc',
      enemyVfxId: 'vfx_standard',
      mapThemeId: 'map_theme_fenris_polar',
    });

    // Save custom loadout preset and verify Quick Play picks it up
    const withPreset = saveRosterLoadoutPreset(r4.profile, 'sw_wolf_scouts', {
      ws_pack_leader: {
        personalGearIds: ['sw_wolfteeth_necklace'],
        initialOrder: 'engage',
      },
    });
    const quickWithPreset = buildQuickPlayBattleState(withPreset, {
      rosterId: 'sw_wolf_scouts',
      seed: 99,
    });
    const packLeader = quickWithPreset.operatives.find(
      (o) => o.side === 'player' && o.template.templateId === 'ws_pack_leader'
    );
    expect(packLeader?.order).toBe('engage');
  });

  it('Maps combat_vfx -> vfx cleanly and handles roster & cosmetic Gold purchase flows', () => {
    expect(mapCosmeticCategoryToEquipCategory('team_skin')).toBe('team_skin');
    expect(mapCosmeticCategoryToEquipCategory('pedestal')).toBe('pedestal');
    expect(mapCosmeticCategoryToEquipCategory('combat_vfx')).toBe('vfx');
    expect(mapCosmeticCategoryToEquipCategory('map_theme')).toBe('map_theme');

    const starter = createDefaultCommanderAccount({ nowMs: 1_700_000_000_000 });
    expect(starter.gold).toBe(200);

    // Insufficient Gold returns explicit shortfall (never silent)
    const shortRes = purchaseRosterWithGold(starter, 'sw_strike_pack');
    expect(shortRes.ok).toBe(false);
    expect(shortRes.reason).toBe('insufficient_gold');
    expect(shortRes.shortfall).toBe(400);
    expect(shortRes.error).toContain('400');

    // Buying combat_vfx with enough gold deducts Gold, records ownership, and equips vfxId
    const vfxItem = COMBAT_VFX_STYLES.find((v) => v.id === 'vfx_waaagh_shockwave')!;
    const funded = { ...starter, gold: 1200 };
    const vfxRes = purchaseAndEquipCosmetic(
      funded,
      'combat_vfx',
      vfxItem.id,
      vfxItem.priceGold
    );
    expect(vfxRes.ok).toBe(true);
    expect(vfxRes.purchased).toBe(true);
    expect(vfxRes.profile.gold).toBe(1200 - vfxItem.priceGold);
    expect(vfxRes.profile.ownedCosmeticIds).toContain(vfxItem.id);
    expect(vfxRes.profile.equippedCosmetics.vfxId).toBe(vfxItem.id);

    // Unlocking T1 roster works and unlocks it for selection
    const rosterBuy = purchaseRosterWithGold(vfxRes.profile, 'sw_strike_pack');
    expect(rosterBuy.ok).toBe(true);
    expect(rosterBuy.profile.unlockedRosterIds).toContain('sw_strike_pack');
    expect(resolveSelectablePlayerRosterId(rosterBuy.profile, 'sw_strike_pack')).toBe(
      'sw_strike_pack'
    );

    // Catalog counts align with v2 design
    expect(ROSTER_UNLOCK_CATALOG.length).toBe(9);
    expect(TEAM_SKINS.length).toBe(17);
    expect(PEDESTAL_STYLES.length).toBe(6);
    expect(COMBAT_VFX_STYLES.length).toBe(5);
    expect(MAP_THEMES.length).toBe(4);
    expect(TOTAL_COLLECTIBLE_COSMETICS).toBe(32);
  });

  it('Daily 3-Win Supply Chests transition locked -> claimable -> claimed and award Gold & XP', () => {
    const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);
    let profile = createDefaultCommanderAccount({ nowMs });

    // Initially all 3 tiers are locked
    const initStatuses = getDailyChestStatuses(profile, nowMs);
    expect(initStatuses.map((s) => s.state)).toEqual(['locked', 'locked', 'locked']);

    const failEarly = claimDailyChestTier(profile, 1, nowMs);
    expect(failEarly.ok).toBe(false);

    // Record 2 match wins
    profile = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'veteran',
      turningPoint: 3,
      playerVp: 8,
      nowMs,
    }).profile;
    profile = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'recruit',
      turningPoint: 4,
      playerVp: 6,
      nowMs,
    }).profile;

    const midStatuses = getDailyChestStatuses(profile, nowMs);
    expect(midStatuses.map((s) => s.state)).toEqual([
      'claimable',
      'claimable',
      'locked',
    ]);

    const goldBefore = profile.gold;
    const claim1 = claimDailyChestTier(profile, 1, nowMs);
    expect(claim1.ok).toBe(true);
    expect(claim1.goldGained).toBeGreaterThanOrEqual(80);
    expect(claim1.xpGained).toBe(40);
    expect(claim1.profile.gold).toBe(goldBefore + claim1.goldGained);

    // Duplicate claim rejected
    const dupClaim = claimDailyChestTier(claim1.profile, 1, nowMs);
    expect(dupClaim.ok).toBe(false);

    const afterClaim1 = getDailyChestStatuses(claim1.profile, nowMs);
    expect(afterClaim1.map((s) => s.state)).toEqual([
      'claimed',
      'claimable',
      'locked',
    ]);
  });

  it('Bootcamp launcher builds valid playable states with player cosmetics for all 3 stages', () => {
    const profile = createDefaultCommanderAccount();
    expect(BOOTCAMP_STAGES.length).toBe(3);

    for (const stage of BOOTCAMP_STAGES) {
      const cosmetics = buildMatchCosmeticsFromProfile(profile, 'space_wolves');
      const st = buildBootcampStageState(stage.id, cosmetics);
      expect(st.bootcampStageId).toBe(stage.id);
      expect(st.tutorial?.active).toBe(true);
      expect(st.phase).toBe('firefight');
      expect(st.cosmetics).toEqual(cosmetics);
      expect(st.operatives.some((o) => o.side === 'player' && o.hp > 0)).toBe(true);
      expect(st.operatives.some((o) => o.side === 'enemy' && o.hp > 0)).toBe(true);
    }
  });

  it('Renders all Hub v2 UI components cleanly without stale counts or forbidden terminology', () => {
    const profile = createDefaultCommanderAccount();
    const noop = () => {};

    const setupHtml = renderToStaticMarkup(
      React.createElement(SetupScreen, {
        onStartBattleState: noop,
        accountProfile: profile,
        onAccountProfileChange: noop,
      })
    );
    expect(setupHtml).toContain('小队');
    expect(setupHtml).toContain('对战');
    expect(setupHtml).toContain('试炼');
    expect(setupHtml).toContain('百科');
    expect(setupHtml).toContain('开始对战');
    expect(setupHtml).toContain('好友 / 自定义对局');
    expect(setupHtml).not.toContain('每日三胜战备箱');
    expect(setupHtml).not.toContain('3 张战区地图');
    expect(setupHtml).not.toContain('3 张杀戮区');
    expect(setupHtml).not.toContain('▲ 进攻');

    const topBarHtml = renderToStaticMarkup(
      React.createElement(TopAccountBar, {
        profile,
        soundMuted: false,
        coachMode: true,
        onToggleMute: noop,
        onToggleCoachMode: noop,
        onResetTutorial: noop,
        onOpenAuthModal: noop,
        onJumpToShop: noop,
        onOpenLibrary: noop,
        onOpenCodex: noop,
        onOpenLlmModal: noop,
      })
    );
    expect(topBarHtml).toContain(profile.nickname);
    expect(topBarHtml).toContain('Lv.1');

    const armoryHtml = renderToStaticMarkup(
      React.createElement(ArmoryAndShopPanel, {
        profile,
        selectedRosterId: 'sw_wolf_scouts',
        onSelectActiveRoster: noop,
        onUpdateProfile: noop,
        onInspectOperative: noop,
        onOpenRosterInLibrary: noop,
      })
    );
    expect(armoryHtml).toContain('查看完整数据卡与团策');
    expect(armoryHtml).toContain('还差');

    const bootcampHtml = renderToStaticMarkup(
      React.createElement(BootcampAndPuzzlesPanel, {
        profile,
        onUpdateProfile: noop,
        onLaunchBattleState: noop,
      })
    );
    expect(bootcampHtml).toContain('跳过引导 (老兵直通)');
    expect(bootcampHtml).toContain('神圣双头鹰金环底座');

    const careerHtml = renderToStaticMarkup(
      React.createElement(CommanderCareerPanel, {
        profile,
        onOpenAuthModal: noop,
        onOpenLibrary: noop,
        onJumpToArmory: noop,
      })
    );
    expect(careerHtml).toContain(`${KILLZONES.length} 张战区地图`);
    expect(careerHtml).toContain(`${ALL_ROSTERS.length} 支杀戮小队`);

    const authHtml = renderToStaticMarkup(
      React.createElement(AccountAuthModal, {
        profile,
        onUpdateProfile: noop,
        onClose: noop,
      })
    );
    expect(authHtml).toContain('微信小程序一键登录');
    expect(authHtml).toContain('生成并复制引继码');
  });
});
