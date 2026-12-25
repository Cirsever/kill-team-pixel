import { describe, expect, it } from 'vitest';
import {
  ALL_ROSTER_VARIANT_IDS,
  BOOTCAMP_STAGE_REWARDS,
  DAILY_CHEST_TIERS,
  INITIAL_WELCOME_GOLD,
  MAX_COMMANDER_LEVEL,
  ROSTER_UNLOCK_PRICES,
  STANDARD_COMPETITIVE_CLOCK,
  STARTER_FREE_ROSTER_IDS,
  applyXpAndLevelProgress,
  buildQuickPlayBattleState,
  claimDailyChestTier,
  createDefaultCommanderAccount,
  ensureDailyReset,
  equipCosmeticOnProfile,
  exportOfflineSyncCode,
  getCommanderLevelTitle,
  getDailyChestStatuses,
  getLevelMilestones,
  getLevelUpGoldReward,
  getQuickPlayPresetForRoster,
  getXpRequiredForNextLevel,
  importOfflineSyncCode,
  isRosterUnlocked,
  mergeAccountProfiles,
  migrateLegacyProfileV1,
  normalizeCommanderAccount,
  purchaseCosmeticWithGold,
  purchaseRosterWithGold,
  resolveSelectablePlayerRosterId,
  saveRosterLoadoutPreset,
  settleActivityRewards,
} from '../data/commanderProgression';
import {
  BOOTCAMP_STAGES,
  applyBootcampVictoryIfComplete,
  buildBootcampStageState,
  evaluateBootcampProgress,
} from '../data/bootcamp';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES } from '../data/missions';
import {
  computeFreeMovePreview,
  evaluateShootingTarget,
  getObjectiveControlInfo,
  isOperativeOnVantage,
} from '../engine/geometry';
import {
  autoCompleteMeleeDuel,
  createMeleeDuel,
  createShootingSequence,
} from '../engine/combat';
import {
  applyDamageToOperative,
  declareOperativeOrder,
  performObjectiveMissionAction,
} from '../engine/gameLogic';

const DAY_1_MS = new Date(2026, 4, 10, 12, 0, 0).getTime();
const DAY_2_MS = new Date(2026, 4, 11, 9, 0, 0).getTime();

describe('Commander Account v2 Migration, Normalization & Monotonic Merge', () => {
  it('migrates legacy v1 profile losslessly and grants 200 welcome Gold + 3 free starter rosters', () => {
    const v1 = {
      elo: 1385,
      wins: 12,
      losses: 4,
      draws: 1,
      winStreak: 3,
      bestStreak: 5,
      clearedPuzzles: ['puzzle_storm_ambush', 'puzzle_breacha_dynamite'],
    };

    const migrated = migrateLegacyProfileV1(v1, {
      uid: 'guest_test_v1',
      nowMs: DAY_1_MS,
    });

    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.gold).toBe(INITIAL_WELCOME_GOLD);
    expect(migrated.level).toBe(1);
    expect(migrated.xp).toBe(0);
    expect(migrated.unlockedRosterIds).toEqual(STARTER_FREE_ROSTER_IDS);
    expect(migrated.stats.elo).toBe(1385);
    expect(migrated.stats.wins).toBe(12);
    expect(migrated.stats.losses).toBe(4);
    expect(migrated.stats.draws).toBe(1);
    expect(migrated.stats.winStreak).toBe(3);
    expect(migrated.stats.bestStreak).toBe(5);
    expect(migrated.stats.totalMatches).toBe(17);
    expect(migrated.clearedPuzzles).toEqual([
      'puzzle_storm_ambush',
      'puzzle_breacha_dynamite',
    ]);

    // normalizeCommanderAccount should also auto-detect v1 payloads
    const autoMigrated = normalizeCommanderAccount(v1, DAY_1_MS);
    expect(autoMigrated.schemaVersion).toBe(2);
    expect(autoMigrated.stats.elo).toBe(1385);
    expect(autoMigrated.gold).toBe(200);
  });

  it('performs monotonic union cloud merge without losing guest bootcamp progress or unlocks', () => {
    // Local guest cleared all 3 bootcamp stages earlier (T1) and unlocked sw_strike_pack
    let local = createDefaultCommanderAccount({
      uid: 'guest_local',
      nowMs: DAY_1_MS,
    });
    local = settleActivityRewards(local, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_1_stealth_move',
      nowMs: DAY_1_MS + 1000,
    }).profile;
    local = settleActivityRewards(local, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_2_vantage_dice',
      nowMs: DAY_1_MS + 2000,
    }).profile;
    local = settleActivityRewards(local, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_3_melee_objective',
      nowMs: DAY_1_MS + 3000,
    }).profile;
    const bought = purchaseRosterWithGold(local, 'sw_strike_pack', DAY_1_MS + 4000);
    expect(bought.ok).toBe(true);
    local = bought.profile; // Lv.3, 400 Gold + sw_strike_pack (600) + pedestal_aquila_gold

    // Brand-new cloud account created right now (T2 > T1) with default Lv.1 & 200 Gold, plus one puzzle cleared on mobile
    const remote = {
      ...createDefaultCommanderAccount({
        uid: 'acc_cloud_01',
        authMode: 'web_account',
        accountHandle: 'fenris_lord',
        nickname: '芬里斯灰猎',
        nowMs: DAY_1_MS + 10000,
      }),
      clearedPuzzles: ['puzzle_smoke_clutch'],
      unlockedRosterIds: [...STARTER_FREE_ROSTER_IDS, 'pm_bubonic' as const],
    };

    const merged = mergeAccountProfiles(local, remote);
    expect(merged.uid).toBe('acc_cloud_01');
    expect(merged.authMode).toBe('web_account');
    expect(merged.level).toBe(3); // Kept higher XP/level from local!
    expect(merged.unlockedRosterIds).toContain('sw_strike_pack');
    expect(merged.unlockedRosterIds).toContain('pm_bubonic');
    expect(merged.ownedCosmeticIds).toContain('pedestal_aquila_gold');
    expect(merged.bootcampCompletedStages).toHaveLength(3);
    expect(merged.clearedPuzzles).toContain('puzzle_smoke_clutch');
    expect(merged.dailyWinCount).toBe(3);
  });
});

describe('Lv.1–30 XP Curve, Milestones, Prestige Overflow & Activity Settlement', () => {
  it('matches exact §2.4 XP curve, milestone Gold rewards, Lv.30 title, and prestige overflow', () => {
    expect(getXpRequiredForNextLevel(1)).toBe(100);
    expect(getXpRequiredForNextLevel(2)).toBe(145);
    expect(getXpRequiredForNextLevel(5)).toBe(280);
    expect(getXpRequiredForNextLevel(15)).toBe(730);
    expect(getXpRequiredForNextLevel(29)).toBe(1360);
    expect(getXpRequiredForNextLevel(30)).toBe(200);

    expect(getLevelUpGoldReward(1)).toBe(0);
    expect(getLevelUpGoldReward(2)).toBe(100);
    expect(getLevelUpGoldReward(5)).toBe(150);
    expect(getLevelUpGoldReward(10)).toBe(200);
    expect(getLevelUpGoldReward(15)).toBe(250);
    expect(getLevelUpGoldReward(20)).toBe(300);
    expect(getLevelUpGoldReward(25)).toBe(350);
    expect(getLevelUpGoldReward(30)).toBe(400);

    expect(getCommanderLevelTitle(30)).toBe('暗黑银河最高元帅');
    const milestones = getLevelMilestones();
    expect(milestones).toHaveLength(MAX_COMMANDER_LEVEL);
    expect(milestones[29].title).toBe('暗黑银河最高元帅');
    expect(milestones[29].goldReward).toBe(400);

    // Lv.30 overflow: 450 XP => 2 triggers (+100 Gold) with 50 XP remainder
    const overflow = applyXpAndLevelProgress(30, 0, 450);
    expect(overflow.level).toBe(30);
    expect(overflow.xp).toBe(50);
    expect(overflow.prestigeTriggerCount).toBe(2);
    expect(overflow.prestigeGold).toBe(100);

    // Multi-level jump from Lv.29 (1300 XP) + 500 XP => Lv.30 (+400 Gold) + 440 overflow => 2 prestige (+100 Gold) + 40 XP
    const capJump = applyXpAndLevelProgress(29, 1300, 500);
    expect(capJump.level).toBe(30);
    expect(capJump.levelUpGold).toBe(400);
    expect(capJump.prestigeTriggerCount).toBe(2);
    expect(capJump.prestigeGold).toBe(100);
    expect(capJump.xp).toBe(40);
  });

  it('reproduces §2.4 First-Day Economy: 200 welcome + 3 bootcamp clears => Lv.3, 1,000 Gold & pedestal_aquila_gold', () => {
    let profile = createDefaultCommanderAccount({ nowMs: DAY_1_MS });

    const r1 = settleActivityRewards(profile, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_1_stealth_move',
      nowMs: DAY_1_MS + 1000,
    });
    expect(r1.isFirstClear).toBe(true);
    expect(r1.baseGold).toBe(150);
    expect(r1.xpGained).toBe(80);
    profile = r1.profile;

    const r2 = settleActivityRewards(profile, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_2_vantage_dice',
      nowMs: DAY_1_MS + 2000,
    });
    expect(r2.isFirstClear).toBe(true);
    expect(r2.baseGold).toBe(200);
    expect(r2.xpGained).toBe(100);
    expect(r2.levelUpGold).toBe(100); // Reached Lv.2!
    profile = r2.profile;

    const r3 = settleActivityRewards(profile, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_3_melee_objective',
      nowMs: DAY_1_MS + 3000,
    });
    expect(r3.isFirstClear).toBe(true);
    expect(r3.baseGold).toBe(250);
    expect(r3.xpGained).toBe(120);
    expect(r3.levelUpGold).toBe(100); // Reached Lv.3!
    expect(r3.unlockedCosmeticIds).toContain('pedestal_aquila_gold');
    profile = r3.profile;

    expect(profile.level).toBe(3);
    expect(profile.gold).toBe(1000);
    expect(profile.ownedCosmeticIds).toContain('pedestal_aquila_gold');
    expect(profile.dailyWinCount).toBe(3);

    // Replaying bootcamp grants +15 XP / 0 Gold up to 3 times per day, then 0
    for (let i = 0; i < 3; i++) {
      const rep = settleActivityRewards(profile, {
        kind: 'bootcamp',
        outcome: 'win',
        bootcampStageId: 'bootcamp_1_stealth_move',
        nowMs: DAY_1_MS + 4000 + i * 100,
      });
      expect(rep.isFirstClear).toBe(false);
      expect(rep.baseGold).toBe(0);
      expect(rep.xpGained).toBe(15);
      expect(rep.dailyWinIncremented).toBe(false);
      profile = rep.profile;
    }
    const repCapped = settleActivityRewards(profile, {
      kind: 'bootcamp',
      outcome: 'win',
      bootcampStageId: 'bootcamp_1_stealth_move',
      nowMs: DAY_1_MS + 5000,
    });
    expect(repCapped.baseGold).toBe(0);
    expect(repCapped.xpGained).toBe(0);
  });

  it('settles Veteran/Recruit PvE, Online PvP, Hotseat, Draw, Loss, Puzzle, and blocks TP1 0-VP resign farming', () => {
    let profile = createDefaultCommanderAccount({ nowMs: DAY_1_MS });

    // Veteran PvE Win with 14 VP (vpBonus capped at 60)
    const vetWin = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      turningPoint: 4,
      playerVp: 14,
      enemyKills: 5,
      gameOverReason: 'turns_completed',
      nowMs: DAY_1_MS + 1000,
    });
    expect(vetWin.baseGold).toBe(150);
    expect(vetWin.vpBonusGold).toBe(60);
    expect(vetWin.xpGained).toBe(130);
    expect(vetWin.eloDelta).toBe(28);
    expect(vetWin.antiFarmTriggered).toBe(false);
    profile = vetWin.profile;

    // Hotseat 2P Win (0 ELO change, recruit-tier Gold/XP)
    const hotseatWin = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'win',
      mode: 'pvp',
      turningPoint: 3,
      playerVp: 8,
      enemyKills: 3,
      nowMs: DAY_1_MS + 2000,
    });
    expect(hotseatWin.baseGold).toBe(120);
    expect(hotseatWin.vpBonusGold).toBe(40);
    expect(hotseatWin.xpGained).toBe(110);
    expect(hotseatWin.eloDelta).toBe(0);
    profile = hotseatWin.profile;

    // Anti-farm guard: TP1 0 VP 0 kills resign_player => 0 Gold, 0 XP, but ranked ELO still drops!
    const preElo = profile.stats.elo;
    const antiFarm = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'loss',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      turningPoint: 1,
      playerVp: 0,
      enemyKills: 0,
      gameOverReason: 'resign_player',
      nowMs: DAY_1_MS + 3000,
    });
    expect(antiFarm.antiFarmTriggered).toBe(true);
    expect(antiFarm.baseGold).toBe(0);
    expect(antiFarm.vpBonusGold).toBe(0);
    expect(antiFarm.totalGoldGained).toBe(0);
    expect(antiFarm.xpGained).toBe(0);
    expect(antiFarm.eloDelta).toBe(-14);
    expect(antiFarm.profile.stats.elo).toBe(preElo - 14);
    profile = antiFarm.profile;

    // Normal Loss on TP3 => +50 base Gold + VP bonus + 55 XP
    const normalLoss = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'loss',
      mode: 'pve',
      aiDifficulty: 'recruit',
      isRankedMatch: true,
      turningPoint: 3,
      playerVp: 6,
      enemyKills: 2,
      gameOverReason: 'turns_completed',
      nowMs: DAY_1_MS + 4000,
    });
    expect(normalLoss.antiFarmTriggered).toBe(false);
    expect(normalLoss.baseGold).toBe(50);
    expect(normalLoss.vpBonusGold).toBe(30);
    expect(normalLoss.xpGained).toBe(55);
    expect(normalLoss.eloDelta).toBe(-18);
    profile = normalLoss.profile;

    // Draw => +75 base Gold + VP bonus + 75 XP + 4 ELO
    const drawRes = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'draw',
      mode: 'online_pvp',
      isRankedMatch: true,
      turningPoint: 4,
      playerVp: 10,
      enemyKills: 3,
      gameOverReason: 'agreed_draw',
      nowMs: DAY_1_MS + 5000,
    });
    expect(drawRes.baseGold).toBe(75);
    expect(drawRes.vpBonusGold).toBe(50);
    expect(drawRes.xpGained).toBe(75);
    expect(drawRes.eloDelta).toBe(4);
    profile = drawRes.profile;

    // Puzzle first clear => +150 Gold, +90 XP, +15 ELO; replay => +15 Gold, +20 XP, 0 ELO
    const puz1 = settleActivityRewards(profile, {
      kind: 'puzzle',
      outcome: 'win',
      puzzleId: 'puzzle_storm_ambush',
      nowMs: DAY_1_MS + 6000,
    });
    expect(puz1.isFirstClear).toBe(true);
    expect(puz1.baseGold).toBe(150);
    expect(puz1.xpGained).toBe(90);
    expect(puz1.eloDelta).toBe(15);

    const puzReplay = settleActivityRewards(puz1.profile, {
      kind: 'puzzle',
      outcome: 'win',
      puzzleId: 'puzzle_storm_ambush',
      nowMs: DAY_1_MS + 7000,
    });
    expect(puzReplay.isFirstClear).toBe(false);
    expect(puzReplay.baseGold).toBe(15);
    expect(puzReplay.xpGained).toBe(20);
    expect(puzReplay.eloDelta).toBe(0);
  });

  it('tracks Daily 3-Win Supply Chests across tiers 1/2/3 and resets cleanly on the next calendar day', () => {
    let profile = createDefaultCommanderAccount({ nowMs: DAY_1_MS });

    // 0 wins -> tier 1 locked
    const lockedAttempt = claimDailyChestTier(profile, 1, DAY_1_MS);
    expect(lockedAttempt.ok).toBe(false);

    // Earn 3 wins
    for (let i = 1; i <= 3; i++) {
      profile = settleActivityRewards(profile, {
        kind: 'match',
        outcome: 'win',
        mode: 'pve',
        aiDifficulty: 'recruit',
        turningPoint: 3,
        playerVp: 6,
        nowMs: DAY_1_MS + i * 1000,
      }).profile;
    }

    const statuses = getDailyChestStatuses(profile, DAY_1_MS + 4000);
    expect(statuses.map((s) => s.state)).toEqual([
      'claimable',
      'claimable',
      'claimable',
    ]);

    for (const tierDef of DAILY_CHEST_TIERS) {
      const goldBefore = profile.gold;
      const claim = claimDailyChestTier(profile, tierDef.tier, DAY_1_MS + 5000);
      expect(claim.ok).toBe(true);
      expect(claim.xpGained).toBe(tierDef.xpReward);
      expect(claim.goldGained).toBe(
        tierDef.goldReward + claim.levelUpGold + claim.prestigeGold
      );
      expect(claim.profile.gold).toBe(goldBefore + claim.goldGained);
      profile = claim.profile;

      // Duplicate claim rejected
      const dup = claimDailyChestTier(profile, tierDef.tier, DAY_1_MS + 6000);
      expect(dup.ok).toBe(false);
    }

    // Next calendar day resets win count and claimed tiers
    const nextDay = ensureDailyReset(profile, DAY_2_MS);
    expect(nextDay.dailyWinCount).toBe(0);
    expect(nextDay.dailyChestClaimedTiers).toEqual([]);
    expect(nextDay.dailyReplayRewardCount).toBe(0);
    expect(getDailyChestStatuses(nextDay, DAY_2_MS).map((s) => s.state)).toEqual([
      'locked',
      'locked',
      'locked',
    ]);
  });
});

describe('Gold Economy Purchases, Cosmetic Equip & Offline KT2 Sync Code', () => {
  it('enforces all 9 Roster unlock prices, shortfall messages, ownership dedup, and fallback selection', () => {
    expect(ALL_ROSTER_VARIANT_IDS).toHaveLength(9);
    expect(ROSTER_UNLOCK_PRICES).toEqual({
      aod_intercession: 0,
      sw_wolf_scouts: 0,
      ork_kommandos: 0,
      sw_strike_pack: 600,
      pm_bubonic: 800,
      admech_clade: 1000,
      tau_pathfinders: 1200,
      lotd_spectral: 1500,
      ork_nobz_mob: 1500,
    });

    const profile = createDefaultCommanderAccount({ nowMs: DAY_1_MS }); // 200 Gold
    expect(isRosterUnlocked(profile, 'aod_intercession')).toBe(true);
    expect(isRosterUnlocked(profile, 'sw_wolf_scouts')).toBe(true);
    expect(isRosterUnlocked(profile, 'ork_kommandos')).toBe(true);
    expect(isRosterUnlocked(profile, 'lotd_spectral')).toBe(false);

    // Locked roster falls back to sw_wolf_scouts
    expect(resolveSelectablePlayerRosterId(profile, 'lotd_spectral')).toBe(
      'sw_wolf_scouts'
    );

    // Insufficient Gold returns explicit Chinese shortfall hint
    const failBuy = purchaseRosterWithGold(profile, 'sw_strike_pack', DAY_1_MS);
    expect(failBuy.ok).toBe(false);
    expect(failBuy.reason).toBe('insufficient_gold');
    expect(failBuy.shortfall).toBe(400);
    expect(failBuy.error).toContain('还差 400 🪙');

    // Give enough Gold & purchase roster
    const rich = { ...profile, gold: 1000 };
    const okBuy = purchaseRosterWithGold(rich, 'sw_strike_pack', DAY_1_MS);
    expect(okBuy.ok).toBe(true);
    expect(okBuy.pricePaid).toBe(600);
    expect(okBuy.profile.gold).toBe(400);
    expect(isRosterUnlocked(okBuy.profile, 'sw_strike_pack')).toBe(true);

    // Duplicate purchase rejected
    const dupBuy = purchaseRosterWithGold(okBuy.profile, 'sw_strike_pack', DAY_1_MS);
    expect(dupBuy.ok).toBe(false);
    expect(dupBuy.reason).toBe('already_owned');

    // Cosmetic purchase with insufficient Gold -> shortfall message
    const failCos = purchaseCosmeticWithGold(
      okBuy.profile,
      'vfx_imperial_sanctified',
      600,
      DAY_1_MS
    );
    expect(failCos.ok).toBe(false);
    expect(failCos.shortfall).toBe(200);
    expect(failCos.error).toContain('还差 200 🪙');

    // Negative price rejected
    const invalidCos = purchaseCosmeticWithGold(
      okBuy.profile,
      'skin_bad',
      -50,
      DAY_1_MS
    );
    expect(invalidCos.ok).toBe(false);
    expect(invalidCos.reason).toBe('invalid_item');

    // Valid cosmetic purchase & equip
    const okCos = purchaseCosmeticWithGold(
      okBuy.profile,
      'skin_sw_frost_13th',
      400,
      DAY_1_MS
    );
    expect(okCos.ok).toBe(true);
    expect(okCos.profile.gold).toBe(0);
    expect(okCos.profile.ownedCosmeticIds).toContain('skin_sw_frost_13th');

    const dupCos = purchaseCosmeticWithGold(
      okCos.profile,
      'skin_sw_frost_13th',
      400,
      DAY_1_MS
    );
    expect(dupCos.ok).toBe(false);
    expect(dupCos.reason).toBe('already_owned');

    const equipped = equipCosmeticOnProfile(
      okCos.profile,
      'team_skin',
      'skin_sw_frost_13th',
      'space_wolves',
      DAY_1_MS
    );
    expect(equipped.ok).toBe(true);
    expect(equipped.profile.equippedCosmetics.teamSkinsByFaction.space_wolves).toBe(
      'skin_sw_frost_13th'
    );

    // Cannot equip unowned cosmetic
    const unownedEquip = equipCosmeticOnProfile(
      okCos.profile,
      'map_theme',
      'map_theme_armageddon_ash',
      undefined,
      DAY_1_MS
    );
    expect(unownedEquip.ok).toBe(false);
  });

  it('round-trips KT2-<base64url>.<fnv1a> offline sync code with Unicode/emoji and rejects tampering', () => {
    let profile = createDefaultCommanderAccount({
      uid: 'guest_sync_test',
      nickname: '芬里斯狼主🐺🔥',
      nowMs: DAY_1_MS,
    });
    profile = {
      ...profile,
      level: 12,
      xp: 340,
      gold: 1280,
      unlockedRosterIds: [
        ...STARTER_FREE_ROSTER_IDS,
        'lotd_spectral',
        'ork_nobz_mob',
      ],
      ownedCosmeticIds: [
        ...profile.ownedCosmeticIds,
        'pedestal_aquila_gold',
        'skin_sw_frost_13th',
      ],
      bootcampCompletedStages: ['bootcamp_1_stealth_move', 'bootcamp_2_vantage_dice'],
    };
    profile = saveRosterLoadoutPreset(
      profile,
      'sw_wolf_scouts',
      { ws_pack_leader: { initialOrder: 'engage' } },
      DAY_1_MS
    );

    const code = exportOfflineSyncCode(profile);
    expect(code.startsWith('KT2-')).toBe(true);
    expect(code).toMatch(/^KT2-[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);

    const imported = importOfflineSyncCode(code, DAY_1_MS);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.profile.nickname).toBe('芬里斯狼主🐺🔥');
      expect(imported.profile.level).toBe(12);
      expect(imported.profile.gold).toBe(1280);
      expect(imported.profile.unlockedRosterIds).toContain('lotd_spectral');
      expect(imported.profile.ownedCosmeticIds).toContain('pedestal_aquila_gold');
      expect(
        imported.profile.savedLoadouts.sw_wolf_scouts?.ws_pack_leader?.initialOrder
      ).toBe('engage');
    }

    // Tamper 1 char inside payload
    const [prefixAndPayload, checksum] = code.split('.');
    const flippedChar = prefixAndPayload.endsWith('A') ? 'B' : 'A';
    const tamperedPayload = `${prefixAndPayload.slice(0, -1)}${flippedChar}.${checksum}`;
    const res1 = importOfflineSyncCode(tamperedPayload, DAY_1_MS);
    expect(res1.ok).toBe(false);

    // Tamper checksum
    const tamperedChecksum = `${prefixAndPayload}.${
      checksum === '00000000' ? 'ffffffff' : '00000000'
    }`;
    const res2 = importOfflineSyncCode(tamperedChecksum, DAY_1_MS);
    expect(res2.ok).toBe(false);

    // Invalid prefix
    const res3 = importOfflineSyncCode('KT1-abc.12345678', DAY_1_MS);
    expect(res3.ok).toBe(false);
  });
});

describe('1-Click Quick Play Battle Builder Across All 9 Rosters', () => {
  it('builds valid GameState across all 9 rosters, applies savedLoadouts & cosmetics, and covers all 9 maps', () => {
    let fullProfile = createDefaultCommanderAccount({ nowMs: DAY_1_MS });
    fullProfile = {
      ...fullProfile,
      unlockedRosterIds: [...ALL_ROSTER_VARIANT_IDS],
      ownedCosmeticIds: [
        ...fullProfile.ownedCosmeticIds,
        'skin_sw_frost_13th',
        'pedestal_aquila_gold',
        'vfx_plasma_arc',
        'map_theme_fenris_polar',
      ],
      equippedCosmetics: {
        teamSkinsByFaction: { space_wolves: 'skin_sw_frost_13th' },
        pedestalId: 'pedestal_aquila_gold',
        vfxId: 'vfx_plasma_arc',
        mapThemeId: 'map_theme_fenris_polar',
      },
    };
    fullProfile = saveRosterLoadoutPreset(
      fullProfile,
      'sw_wolf_scouts',
      { ws_pack_leader: { initialOrder: 'engage' } },
      DAY_1_MS
    );

    for (let i = 0; i < ALL_ROSTERS.length; i++) {
      const roster = ALL_ROSTERS[i];
      const preset = getQuickPlayPresetForRoster(roster.id);
      expect(preset.equipment).toHaveLength(4);
      expect(preset.primaryOp).toBe('crit');

      const state = buildQuickPlayBattleState(fullProfile, {
        rosterId: roster.id,
        seed: 1000 + i * 37,
      });

      expect(state.screen).toBe('battle');
      expect(state.phase).toBe('deployment');
      expect(state.player.roster.id).toBe(roster.id);
      expect(state.enemy.roster.id).not.toBe(roster.id);
      expect(state.player.equipment).toHaveLength(4);
      expect(state.enemy.equipment).toHaveLength(4);
      expect(state.player.primaryOp).toBe('crit');
      expect(state.clockConfig).toEqual(STANDARD_COMPETITIVE_CLOCK);
      expect(state.cosmetics?.playerPedestalId).toBe('pedestal_aquila_gold');
      expect(state.cosmetics?.playerVfxId).toBe('vfx_plasma_arc');
      expect(state.cosmetics?.mapThemeId).toBe('map_theme_fenris_polar');
      expect(state.operatives.length).toBe(
        roster.operatives.length + state.enemy.roster.operatives.length
      );

      if (roster.id === 'sw_wolf_scouts') {
        expect(state.cosmetics?.playerSkinId).toBe('skin_sw_frost_13th');
        const packLeader = state.operatives.find(
          (o) => o.side === 'player' && o.template.templateId === 'ws_pack_leader'
        );
        expect(packLeader?.order).toBe('engage');
      }
    }

    // Verify fair D6 rolls cover all 9 Killzones and all 6 Crit Ops across seeds
    const seenMaps = new Set<string>();
    const seenCrits = new Set<string>();
    const seenEnemyRosters = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const st = buildQuickPlayBattleState(fullProfile, {
        rosterId: 'aod_intercession',
        seed,
      });
      seenMaps.add(st.killzone.id);
      seenCrits.add(st.critOp.id);
      seenEnemyRosters.add(st.enemy.roster.id);
    }
    expect(seenMaps.size).toBe(KILLZONES.length); // All 9 maps reachable!
    expect(seenCrits.size).toBe(CRIT_OPS.length); // All 6 Crit Ops reachable!
    expect(seenEnemyRosters.size).toBe(ALL_ROSTERS.length - 1); // All 8 other rosters reachable!
  });
});

describe('3-Stage Interactive Newbie Bootcamp — Real Engine Playthroughs', () => {
  it('exposes all 3 bootcamp stages with matching rewards metadata', () => {
    expect(BOOTCAMP_STAGES).toHaveLength(3);
    expect(BOOTCAMP_STAGES.map((s) => s.id)).toEqual([
      'bootcamp_1_stealth_move',
      'bootcamp_2_vantage_dice',
      'bootcamp_3_melee_objective',
    ]);
    expect(BOOTCAMP_STAGES[2].bonusCosmeticId).toBe('pedestal_aquila_gold');
    expect(BOOTCAMP_STAGE_REWARDS.bootcamp_3_melee_objective.firstClearGold).toBe(
      250
    );
  });

  it('Stage 1 (bootcamp_1_stealth_move): Move to cover -> Dash to Obj A -> immune to enemy flat-ground fire -> Victory', () => {
    let state = buildBootcampStageState('bootcamp_1_stealth_move');
    expect(state.bootcampStageId).toBe('bootcamp_1_stealth_move');
    expect(state.phase).toBe('firefight');

    const initEval = evaluateBootcampProgress(state)!;
    expect(initEval.isVictory).toBe(false);
    expect(initEval.completedCount).toBe(0);

    const scout = state.operatives.find((o) => o.side === 'player')!;
    const enemy = state.operatives.find((o) => o.side === 'enemy')!;
    expect(scout.order).toBe('conceal');

    // Step 1: Move behind vk_crate_a (4.3, 17.8)
    const movePreview = computeFreeMovePreview(
      scout,
      4.3,
      17.8,
      'move',
      state.killzone,
      state.operatives,
      state.zoneTokens,
      0,
      state.player.equipment,
      1
    );
    expect(movePreview.valid).toBe(true);
    expect(movePreview.inCoverFromEnemies).toBeGreaterThanOrEqual(1);

    state = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === scout.uid
          ? {
              ...o,
              x: movePreview.destX,
              y: movePreview.destY,
              elevation: 1,
              ap: o.ap - 1,
              hasMovedThisActivation: true,
            }
          : o
      ),
    };

    const midEval = evaluateBootcampProgress(state)!;
    expect(midEval.steps[0].completed).toBe(true);
    expect(midEval.steps[1].completed).toBe(false);
    expect(midEval.isVictory).toBe(false);

    // Step 2: Dash into Objective A & behind vk_crate_a2 (4.5, 15.0) while Concealed
    const movedScout = state.operatives.find((o) => o.uid === scout.uid)!;
    const dashPreview = computeFreeMovePreview(
      movedScout,
      4.5,
      15.0,
      'dash',
      state.killzone,
      state.operatives,
      state.zoneTokens,
      0,
      state.player.equipment,
      1
    );
    expect(dashPreview.valid).toBe(true);
    expect(dashPreview.contestedObjectives).toContain('A');

    state = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === scout.uid
          ? {
              ...o,
              x: dashPreview.destX,
              y: dashPreview.destY,
              elevation: 1,
              ap: o.ap - 1,
              hasDashedThisActivation: true,
            }
          : o
      ),
    };

    // Confirm real KT3E geometry blocks enemy flat-ground fire against Conceal + Light Cover!
    const finalScout = state.operatives.find((o) => o.uid === scout.uid)!;
    const enemyWeapon = enemy.template.weapons.find((w) => w.type === 'ranged')!;
    const shotCheck = evaluateShootingTarget(
      enemy,
      finalScout,
      enemyWeapon,
      state.killzone,
      state.operatives,
      state.zoneTokens
    );
    expect(shotCheck.valid).toBe(false);

    const objA = state.killzone.objectives.find((o) => o.id === 'A')!;
    expect(
      getObjectiveControlInfo(objA, state.operatives, state.critOp.id).controlledBy
    ).toBe('player');

    const finalEval = evaluateBootcampProgress(state)!;
    expect(finalEval.isVictory).toBe(true);
    const finished = applyBootcampVictoryIfComplete(state);
    expect(finished.screen).toBe('gameover');
    expect(finished.gameOverReason).toBe('puzzle_solved');
  });

  it('Stage 2 (bootcamp_2_vantage_dice): Engage -> Climb 2F Vantage -> break Light Cover Conceal -> shoot kill -> Victory', () => {
    let state = buildBootcampStageState('bootcamp_2_vantage_dice');
    expect(state.bootcampStageId).toBe('bootcamp_2_vantage_dice');

    const warrior = state.operatives.find(
      (o) => o.side === 'player' && o.template.templateId === 'sm_warrior'
    )!;
    const enemy = state.operatives.find((o) => o.side === 'enemy')!;
    const rifle = warrior.template.weapons.find((w) => w.type === 'ranged')!;

    // Step 1: Switch warrior to ▲ Engage
    state = declareOperativeOrder(state, warrior.uid, 'engage');
    const engagedWarrior = state.operatives.find((o) => o.uid === warrior.uid)!;
    expect(engagedWarrior.order).toBe('engage');

    // On 1F ground, target is Concealed behind Light Cover -> CANNOT be shot!
    const groundShot = evaluateShootingTarget(
      engagedWarrior,
      enemy,
      rifle,
      state.killzone,
      state.operatives,
      state.zoneTokens
    );
    expect(groundShot.valid).toBe(false);

    // Step 2: Climb up onto south 2F Vantage deck (8.2, 21.2)
    const climbPreview = computeFreeMovePreview(
      engagedWarrior,
      8.2,
      21.2,
      'move',
      state.killzone,
      state.operatives,
      state.zoneTokens,
      0,
      state.player.equipment,
      2
    );
    expect(climbPreview.valid).toBe(true);
    expect(climbPreview.destElevation).toBe(2);
    expect(climbPreview.onVantage).toBe(true);

    state = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === warrior.uid
          ? {
              ...o,
              x: climbPreview.destX,
              y: climbPreview.destY,
              elevation: 2,
              ap: o.ap - 1,
              hasMovedThisActivation: true,
            }
          : o
      ),
    };

    const vantageWarrior = state.operatives.find((o) => o.uid === warrior.uid)!;
    expect(isOperativeOnVantage(vantageWarrior, state.killzone)).toBe(true);

    const midEval = evaluateBootcampProgress(state)!;
    expect(midEval.steps[0].completed).toBe(true);
    expect(midEval.steps[1].completed).toBe(true);
    expect(midEval.steps[2].completed).toBe(false);

    // From 2F Vantage, shooting breaks Light Cover Conceal!
    const vantageShot = evaluateShootingTarget(
      vantageWarrior,
      enemy,
      rifle,
      state.killzone,
      state.operatives,
      state.zoneTokens
    );
    expect(vantageShot.valid).toBe(true);
    expect(vantageShot.vantageBreaksConceal).toBe(true);
    expect(vantageShot.vantageRevealedConceal).toBe(true);
    expect(vantageShot.obscured).toBe(false);

    // Step 3: Execute shooting sequence via engine combat helper and apply fatal damage
    const seq = createShootingSequence(
      vantageWarrior,
      enemy,
      rifle,
      vantageShot,
      state.player,
      state.enemy,
      state.operatives,
      state.zoneTokens
    );
    expect(seq.expectedAutoCover).toBeGreaterThanOrEqual(1);

    state = applyDamageToOperative(
      state,
      enemy.uid,
      Math.max(enemy.hp, seq.totalDamage),
      warrior.uid,
      false
    ).nextState;

    const finalEval = evaluateBootcampProgress(state)!;
    expect(finalEval.isVictory).toBe(true);
    const finished = applyBootcampVictoryIfComplete(state);
    expect(finished.screen).toBe('gameover');
    expect(finished.gameOverReason).toBe('puzzle_solved');
  });

  it('Stage 3 (bootcamp_3_melee_objective): Charge -> Melee duel slay guard -> Capture & Upload Objective B -> Victory', () => {
    let state = buildBootcampStageState('bootcamp_3_melee_objective');
    expect(state.bootcampStageId).toBe('bootcamp_3_melee_objective');

    const nob = state.operatives.find(
      (o) => o.side === 'player' && o.template.templateId === 'ork_nob'
    )!;
    const guard = state.operatives.find(
      (o) => o.side === 'enemy' && o.template.templateId === 'tau_leader'
    )!;

    // Step 1: Charge guard on Objective B (11.0, 15.0)
    const chargePreview = computeFreeMovePreview(
      nob,
      guard.x,
      guard.y,
      'charge',
      state.killzone,
      state.operatives,
      state.zoneTokens,
      0,
      state.player.equipment,
      1
    );
    expect(chargePreview.valid).toBe(true);

    state = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === nob.uid
          ? {
              ...o,
              x: chargePreview.destX,
              y: chargePreview.destY,
              elevation: 1,
              ap: o.ap - 1,
              hasChargedThisTurn: true,
            }
          : o
      ),
    };

    const afterChargeEval = evaluateBootcampProgress(state)!;
    expect(afterChargeEval.steps[0].completed).toBe(true);
    expect(afterChargeEval.steps[1].completed).toBe(false);

    // Step 2: Fight guard in MeleeModal engine duel & finish guard
    const chargedNob = state.operatives.find((o) => o.uid === nob.uid)!;
    const klaw = chargedNob.template.weapons.find((w) => w.type === 'melee')!;
    const duel = createMeleeDuel(
      chargedNob,
      guard,
      klaw,
      state.player,
      state.enemy,
      state.operatives,
      state.zoneTokens
    );
    const resolvedDuel = autoCompleteMeleeDuel(
      duel,
      chargedNob,
      guard,
      state.player,
      state.enemy
    );
    expect(resolvedDuel.finished).toBe(true);

    // Apply decisive melee kill damage (ensuring deterministic test even on freak all-1s roll)
    state = {
      ...state,
      operatives: state.operatives.map((o) =>
        o.uid === nob.uid ? { ...o, ap: o.ap - 1 } : o
      ),
    };
    state = applyDamageToOperative(
      state,
      guard.uid,
      guard.hp,
      nob.uid,
      true
    ).nextState;

    const afterMeleeEval = evaluateBootcampProgress(state)!;
    expect(afterMeleeEval.steps[1].completed).toBe(true);
    expect(afterMeleeEval.steps[2].completed).toBe(false);
    expect(afterMeleeEval.isVictory).toBe(false);

    // Step 3: Perform Transmission Mission Action on Objective B using nob's remaining 1 AP (or ally boy)
    const objB = state.killzone.objectives.find((o) => o.id === 'B')!;
    expect(
      getObjectiveControlInfo(objB, state.operatives, state.critOp.id).controlledBy
    ).toBe('player');

    state = performObjectiveMissionAction(state, nob.uid, 'B');
    expect(state.player.score.critVp).toBe(5);

    const finalEval = evaluateBootcampProgress(state)!;
    expect(finalEval.isVictory).toBe(true);
    const finished = applyBootcampVictoryIfComplete(state);
    expect(finished.screen).toBe('gameover');
    expect(finished.gameOverReason).toBe('puzzle_solved');
  });
});
