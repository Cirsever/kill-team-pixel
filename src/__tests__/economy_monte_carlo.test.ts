import { describe, expect, it } from 'vitest';
import {
  ALL_ROSTER_VARIANT_IDS,
  BOOTCAMP_STAGE_REWARDS,
  DAILY_CHEST_TIERS,
  DEFAULT_STARTING_ELO,
  INITIAL_WELCOME_GOLD,
  MAX_COMMANDER_LEVEL,
  MAX_DAILY_REPLAY_REWARDS,
  MIN_COMMANDER_ELO,
  PRESTIGE_OVERFLOW_GOLD,
  PRESTIGE_OVERFLOW_XP,
  ROSTER_UNLOCK_PRICES,
  STARTER_FREE_ROSTER_IDS,
  applyXpAndLevelProgress,
  claimDailyChestTier,
  createDefaultCommanderAccount,
  ensureDailyReset,
  exportOfflineSyncCode,
  formatLocalCalendarDate,
  getCumulativeXp,
  getDailyChestStatuses,
  getLevelUpGoldReward,
  getXpRequiredForNextLevel,
  importOfflineSyncCode,
  isAntiFarmInstantResign,
  mergeAccountProfiles,
  normalizeCommanderAccount,
  purchaseCosmeticWithGold,
  purchaseRosterWithGold,
  settleActivityRewards,
  type CommanderAccountProfile,
} from '../data/commanderProgression';
import {
  COMBAT_VFX_STYLES,
  MAP_THEMES,
  PEDESTAL_STYLES,
  TEAM_SKINS,
} from '../data/cosmetics';
import { BOOTCAMP_STAGES } from '../data/bootcamp';
import { ENDGAME_PUZZLES, getRankInfoFromElo } from '../data/matchmaking';
import type { RosterVariantId } from '../types/game';

/** Deterministic Mulberry32 PRNG for reproducible 100-player Monte Carlo careers */
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

const VALID_DAN_LABELS = new Set([
  '9级',
  '6级',
  '3级',
  '初段',
  '三段',
  '五段',
  '九段',
]);

const LOCKED_ROSTER_IDS: readonly RosterVariantId[] = ALL_ROSTER_VARIANT_IDS.filter(
  (id) => !STARTER_FREE_ROSTER_IDS.includes(id)
).sort((a, b) => ROSTER_UNLOCK_PRICES[a] - ROSTER_UNLOCK_PRICES[b]);

const PAID_COSMETIC_CATALOG: ReadonlyArray<{ id: string; priceGold: number }> = [
  ...TEAM_SKINS.filter((s) => !s.isDefault && s.priceGold > 0).map((s) => ({
    id: s.id,
    priceGold: s.priceGold,
  })),
  ...PEDESTAL_STYLES.filter((p) => !p.isDefault && p.priceGold > 0).map((p) => ({
    id: p.id,
    priceGold: p.priceGold,
  })),
  ...COMBAT_VFX_STYLES.filter((v) => !v.isDefault && v.priceGold > 0).map((v) => ({
    id: v.id,
    priceGold: v.priceGold,
  })),
  ...MAP_THEMES.filter((m) => !m.isDefault && m.priceGold > 0).map((m) => ({
    id: m.id,
    priceGold: m.priceGold,
  })),
];

const UNICODE_EMOJI_NICKNAMES: readonly string[] = [
  '芬里斯灰猎🐺🔥',
  '暗黑银河元帅🦅⚔️',
  'WAAAGH!暴躁老大🧨💚',
  '万机神教贤者⚙️🔴',
  '上上善道探路者🎯✨',
  '咒缚亡火幽魂💀🔥',
  '死亡守卫腐疫铁壁☣️🛡️',
  '星际战士连长👑💙',
  // Exactly 24 code points with surrogate-pair emojis at index 23..24 boundary
  '一二三四五六七八九十一二三四五六七八九十一二三🐺',
  'Commander_Alpha_🎖️🏆🎲🔥✨',
];

const BASE_DAY_0_UTC_MS = Date.UTC(2026, 4, 1, 12, 0, 0);
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function dayTimestampMs(dayIndex: number, offsetSeconds = 0): number {
  return BASE_DAY_0_UTC_MS + dayIndex * ONE_DAY_MS + offsetSeconds * 1000;
}

function flipSingleCharAt(str: string, index: number): string {
  const ch = str.charAt(index);
  // Flip bit 5 (case flip) if ASCII letter, else shift code unit cleanly
  const code = ch.charCodeAt(0);
  const flipped =
    (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
      ? String.fromCharCode(code ^ 0x20)
      : ch === '0'
      ? '1'
      : ch === '.'
      ? '_'
      : '0';
  return `${str.slice(0, index)}${flipped}${str.slice(index + 1)}`;
}

function hasNoDuplicates(items: readonly string[]): boolean {
  return new Set(items).size === items.length;
}

describe('Wave 9: Economy, Progression, ELO, Anti-Farm & Sync Edge-Case Audits', () => {
  it('handles Lv.29 -> Lv.30 boundary crossing with simultaneous >= 200 XP prestige overflow in O(1) with zero lost XP', () => {
    const req29 = getXpRequiredForNextLevel(29);
    expect(req29).toBe(1360);

    // Case 1: Lv.29 (1350 XP) + 650 XP -> crosses Lv.30 (+400 Gold) with 640 XP leftover -> 3 prestige (+150 Gold) + 40 XP remainder
    const res1 = applyXpAndLevelProgress(29, 1350, 650);
    expect(res1.level).toBe(MAX_COMMANDER_LEVEL);
    expect(res1.newlyReachedLevels).toEqual([30]);
    expect(res1.levelUpGold).toBe(getLevelUpGoldReward(30));
    expect(res1.levelUpGold).toBe(400);
    expect(res1.prestigeTriggerCount).toBe(3);
    expect(res1.prestigeGold).toBe(3 * PRESTIGE_OVERFLOW_GOLD);
    expect(res1.xp).toBe(40);
    expect(req29 + res1.prestigeTriggerCount * PRESTIGE_OVERFLOW_XP + res1.xp).toBe(
      1350 + 650
    );

    // Case 2: Exact boundary Lv.29 (1300 XP) + 260 XP -> Lv.30 + 200 XP -> 1 prestige (+50 Gold) + 0 XP remainder
    const res2 = applyXpAndLevelProgress(29, 1300, 260);
    expect(res2.level).toBe(30);
    expect(res2.prestigeTriggerCount).toBe(1);
    expect(res2.prestigeGold).toBe(50);
    expect(res2.xp).toBe(0);

    // Case 3: Huge finite XP (10,000,000 XP) executes in O(1) without infinite loop or precision drift
    const resHuge = applyXpAndLevelProgress(30, 150, 10_000_000);
    expect(resHuge.level).toBe(30);
    expect(resHuge.prestigeTriggerCount).toBe(Math.floor(10_000_150 / PRESTIGE_OVERFLOW_XP));
    expect(resHuge.xp).toBe(10_000_150 % PRESTIGE_OVERFLOW_XP);
    expect(resHuge.prestigeGold).toBe(
      resHuge.prestigeTriggerCount * PRESTIGE_OVERFLOW_GOLD
    );

    // Case 4: NaN / Infinity / negative inputs never hang or emit NaN
    const resInf = applyXpAndLevelProgress(30, 50, Number.POSITIVE_INFINITY);
    expect(Number.isFinite(resInf.xp)).toBe(true);
    expect(resInf.level).toBe(30);
    expect(resInf.xp).toBe(50);
    expect(resInf.prestigeTriggerCount).toBe(0);

    const resNan = applyXpAndLevelProgress(Number.NaN, Number.NaN, Number.NaN);
    expect(resNan.level).toBe(1);
    expect(resNan.xp).toBe(0);
    expect(resNan.levelUpGold).toBe(0);
    expect(resNan.prestigeGold).toBe(0);

    // Case 5: Real settleActivityRewards + Daily Chest crossing Lv.29 -> Lv.30 + Prestige
    let profile = createDefaultCommanderAccount({ nowMs: dayTimestampMs(0) });
    profile = {
      ...profile,
      level: 29,
      xp: 1320,
      gold: 500,
      dailyWinCount: 2,
    };
    const matchRes = settleActivityRewards(profile, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      turningPoint: 4,
      playerVp: 12,
      enemyKills: 5,
      nowMs: dayTimestampMs(0, 60),
    });
    // 1320 + 130 = 1450 -> crosses 1360 into Lv.30 with 90 XP leftover
    expect(matchRes.profile.level).toBe(30);
    expect(matchRes.profile.xp).toBe(90);
    expect(matchRes.levelUpGold).toBe(400);
    expect(matchRes.prestigeGold).toBe(0);

    // Claim Tier 1 (+40 XP) + Tier 2 (+60 XP) + Tier 3 (+100 XP) = +200 XP -> 290 XP -> 1 prestige (+50 Gold), 90 XP left
    let cur = matchRes.profile;
    let totalPrestigeGold = 0;
    for (const tier of [1, 2, 3] as const) {
      const claim = claimDailyChestTier(cur, tier, dayTimestampMs(0, 120 + tier));
      expect(claim.ok).toBe(true);
      totalPrestigeGold += claim.prestigeGold;
      cur = claim.profile;
    }
    expect(cur.level).toBe(30);
    expect(cur.xp).toBe(90);
    expect(totalPrestigeGold).toBe(50);
  });

  it('sanitizes malformed/negative/NaN inputs across settleActivityRewards, anti-farm, calendar dates & ELO rank ladder', () => {
    const base = createDefaultCommanderAccount({ nowMs: dayTimestampMs(0) });

    // formatLocalCalendarDate never emits NaN-NaN-NaN
    expect(formatLocalCalendarDate(Number.NaN)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(formatLocalCalendarDate(Number.POSITIVE_INFINITY)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(formatLocalCalendarDate(-99999)).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // getRankInfoFromElo clamps NaN / Infinity / negative ELO to 9级 (never falls through to 九段!)
    expect(getRankInfoFromElo(Number.NaN).danLabel).toBe('9级');
    expect(getRankInfoFromElo(Number.POSITIVE_INFINITY).danLabel).toBe('9级');
    expect(getRankInfoFromElo(Number.NEGATIVE_INFINITY).danLabel).toBe('9级');
    expect(getRankInfoFromElo(-500).danLabel).toBe('9级');
    expect(getRankInfoFromElo(950).danLabel).toBe('9级');
    expect(getRankInfoFromElo(1080).danLabel).toBe('6级');
    expect(getRankInfoFromElo(1160).danLabel).toBe('3级');
    expect(getRankInfoFromElo(1240).danLabel).toBe('初段');
    expect(getRankInfoFromElo(1340).danLabel).toBe('三段');
    expect(getRankInfoFromElo(1460).danLabel).toBe('五段');
    expect(getRankInfoFromElo(1600).danLabel).toBe('九段');

    // Malformed / NaN / negative inputs to settleActivityRewards never produce NaN or negative balances
    const weirdMatch = settleActivityRewards(base, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'veteran',
      turningPoint: Number.NaN,
      playerVp: Number.NaN,
      enemyKills: -5,
      nowMs: Number.NaN,
    });
    expect(Number.isFinite(weirdMatch.profile.gold)).toBe(true);
    expect(weirdMatch.profile.gold).toBeGreaterThanOrEqual(base.gold);
    expect(Number.isFinite(weirdMatch.profile.xp)).toBe(true);
    expect(Number.isFinite(weirdMatch.profile.stats.elo)).toBe(true);
    expect(Number.isFinite(weirdMatch.profile.stats.peakElo)).toBe(true);
    expect(Number.isFinite(weirdMatch.profile.stats.totalVpScored)).toBe(true);
    expect(Number.isFinite(weirdMatch.profile.updatedAt)).toBe(true);
    expect(weirdMatch.profile.dailyLastResetDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Anti-farm guard cannot be bypassed with NaN/negative values or 'resign' alias or spoofed outcome='win'
    for (const badInput of [
      { turningPoint: 1, playerVp: 0, enemyKills: 0, gameOverReason: 'resign_player' as const },
      { turningPoint: 1, playerVp: 0, enemyKills: 0, gameOverReason: 'resign' as const },
      { turningPoint: 0, playerVp: -3, enemyKills: -1, gameOverReason: 'resign_player' as const },
      { turningPoint: Number.NaN, playerVp: Number.NaN, enemyKills: Number.NaN, gameOverReason: 'resign' as const },
    ]) {
      expect(isAntiFarmInstantResign(badInput)).toBe(true);
      const res = settleActivityRewards(base, {
        kind: 'match',
        outcome: 'win', // Spoofed win on instant resign must still award 0 Gold / 0 XP / 0 dailyWin!
        mode: 'pve',
        aiDifficulty: 'veteran',
        isRankedMatch: true,
        ...badInput,
        nowMs: dayTimestampMs(0, 30),
      });
      expect(res.antiFarmTriggered).toBe(true);
      expect(res.totalGoldGained).toBe(0);
      expect(res.xpGained).toBe(0);
      expect(res.dailyWinIncremented).toBe(false);
      expect(res.profile.dailyWinCount).toBe(0);
    }

    // 20-loss streak ELO floor clamping & monotonic peakElo + Hotseat/Unranked/Bootcamp ELO isolation
    let p = settleActivityRewards(base, {
      kind: 'match',
      outcome: 'win',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: true,
      turningPoint: 4,
      playerVp: 10,
      enemyKills: 4,
      nowMs: dayTimestampMs(0, 60),
    }).profile;
    const peakAfterWin = p.stats.peakElo;
    expect(peakAfterWin).toBe(DEFAULT_STARTING_ELO + 28);

    // Hotseat & unranked losses must NOT deduct ELO
    const hotseatLoss = settleActivityRewards(p, {
      kind: 'match',
      outcome: 'loss',
      mode: 'pvp',
      turningPoint: 3,
      playerVp: 4,
      enemyKills: 1,
      nowMs: dayTimestampMs(0, 120),
    });
    expect(hotseatLoss.eloDelta).toBe(0);
    expect(hotseatLoss.profile.stats.elo).toBe(p.stats.elo);

    const unrankedLoss = settleActivityRewards(hotseatLoss.profile, {
      kind: 'match',
      outcome: 'loss',
      mode: 'pve',
      aiDifficulty: 'veteran',
      isRankedMatch: false,
      turningPoint: 3,
      playerVp: 4,
      enemyKills: 1,
      nowMs: dayTimestampMs(0, 180),
    });
    expect(unrankedLoss.eloDelta).toBe(0);
    expect(unrankedLoss.profile.stats.elo).toBe(p.stats.elo);

    const bootcampLoss = settleActivityRewards(unrankedLoss.profile, {
      kind: 'bootcamp',
      outcome: 'loss',
      bootcampStageId: 'bootcamp_1_stealth_move',
      nowMs: dayTimestampMs(0, 240),
    });
    expect(bootcampLoss.eloDelta).toBe(0);
    expect(bootcampLoss.profile.stats.elo).toBe(p.stats.elo);

    // 25 consecutive ranked losses clamp at MIN_COMMANDER_ELO (950) while peakElo stays intact
    p = bootcampLoss.profile;
    for (let i = 0; i < 25; i++) {
      p = settleActivityRewards(p, {
        kind: 'match',
        outcome: 'loss',
        mode: 'pve',
        aiDifficulty: 'recruit',
        isRankedMatch: true,
        turningPoint: 3,
        playerVp: 4,
        enemyKills: 1,
        nowMs: dayTimestampMs(0, 300 + i * 60),
      }).profile;
      expect(p.stats.elo).toBeGreaterThanOrEqual(MIN_COMMANDER_ELO);
      expect(p.stats.peakElo).toBe(peakAfterWin);
      expect(p.stats.peakElo).toBeGreaterThanOrEqual(p.stats.elo);
    }
    expect(p.stats.elo).toBe(MIN_COMMANDER_ELO);
    expect(getRankInfoFromElo(p.stats.elo).danLabel).toBe('9级');
    expect(getRankInfoFromElo(p.stats.peakElo).danLabel).toBe('3级');

    // Long Unicode emoji nickname normalization never splits surrogate pairs
    const longEmojiName = '一二三四五六七八九十一二三四五六七八九十一二三🐺🔥🦅';
    const norm = normalizeCommanderAccount(
      { ...base, nickname: longEmojiName },
      dayTimestampMs(0)
    );
    expect(Array.from(norm.nickname).length).toBe(24);
    expect(norm.nickname.endsWith('🐺')).toBe(true);
    // Zero lone UTF-16 surrogates
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(norm.nickname)).toBe(false);
  });
});

describe('Wave 9: 100-Player 30-Day Career Monte Carlo Simulation (Seeded Mulberry32)', () => {
  it('simulates 100 complete 30-day player careers across 4 archetypes (Casual, Hardcore Grinder, Replay/Idempotency, Adversarial Exploiter) + 100/100 KT2 sync round-trip & tamper fuzzing', () => {
    const rng = createMulberry32(20260909);
    const allDay30Profiles: CommanderAccountProfile[] = [];

    // Aggregate telemetry counters
    let casualDay1MinGold = Number.POSITIVE_INFINITY;
    let casualMinRosters = Number.POSITIVE_INFINITY;
    let casualMinCosmetics = Number.POSITIVE_INFINITY;
    let casualTotalTransactions = 0;

    let grinderTotalMatchesSettled = 0;
    let grinderMinLevel = Number.POSITIVE_INFINITY;
    let grinderTotalPrestigeTriggers = 0;
    let grinderMinPrestigePerPlayer = Number.POSITIVE_INFINITY;

    let replayTotalAttempts = 0;
    let exploiterTotalResigns = 0;
    let exploiterTotalMerges = 0;

    // =========================================================================
    // ARCHETYPE 1: 25 Casual Daily-Chest Players (3-5 matches/day x 30 days)
    // =========================================================================
    for (let i = 0; i < 25; i++) {
      const nickname = UNICODE_EMOJI_NICKNAMES[i % UNICODE_EMOJI_NICKNAMES.length];
      let profile = createDefaultCommanderAccount({
        uid: `casual_${String(i + 1).padStart(2, '0')}`,
        nickname,
        nowMs: dayTimestampMs(0, 10),
      });
      let totalGoldEarned = 0;
      let totalGoldSpent = 0;
      let secCursor = 20;

      // Day 1: Complete all 3 Bootcamp stages + 3 Endgame Puzzles
      for (const stage of BOOTCAMP_STAGES) {
        const res = settleActivityRewards(profile, {
          kind: 'bootcamp',
          outcome: 'win',
          bootcampStageId: stage.id,
          nowMs: dayTimestampMs(0, (secCursor += 30)),
        });
        expect(res.isFirstClear).toBe(true);
        totalGoldEarned += res.totalGoldGained;
        profile = res.profile;
      }
      for (const puzzle of ENDGAME_PUZZLES) {
        const res = settleActivityRewards(profile, {
          kind: 'puzzle',
          outcome: 'win',
          puzzleId: puzzle.meta.id,
          nowMs: dayTimestampMs(0, (secCursor += 30)),
        });
        expect(res.isFirstClear).toBe(true);
        totalGoldEarned += res.totalGoldGained;
        profile = res.profile;
      }

      // Day-1 Gold before spending must easily afford the first 600-800 Gold roster
      casualDay1MinGold = Math.min(casualDay1MinGold, profile.gold);
      expect(profile.gold).toBeGreaterThanOrEqual(800);

      // 30 consecutive simulated days
      for (let day = 0; day < 30; day++) {
        let daySec = day === 0 ? secCursor + 60 : 60;
        const matchesToday = randInt(rng, 3, 5);

        // Verify fresh day resets daily chests cleanly (days 1..29)
        if (day > 0) {
          const resetCheck = ensureDailyReset(profile, dayTimestampMs(day, 10));
          expect(resetCheck.dailyWinCount).toBe(0);
          expect(resetCheck.dailyChestClaimedTiers).toEqual([]);
          expect(
            getDailyChestStatuses(resetCheck, dayTimestampMs(day, 10)).every(
              (s) => s.state === 'locked'
            )
          ).toBe(true);
        }

        for (let m = 0; m < matchesToday; m++) {
          const roll = rng();
          const outcome = roll < 0.62 ? 'win' : roll < 0.92 ? 'loss' : 'draw';
          const vp = outcome === 'win' ? randInt(rng, 8, 16) : randInt(rng, 3, 9);
          const kills = outcome === 'win' ? randInt(rng, 3, 6) : randInt(rng, 1, 3);
          const aiDiff = rng() < 0.55 ? 'veteran' : 'recruit';

          const res = settleActivityRewards(profile, {
            kind: 'match',
            outcome,
            mode: 'pve',
            aiDifficulty: aiDiff,
            isRankedMatch: true,
            turningPoint: randInt(rng, 3, 4),
            playerVp: vp,
            enemyKills: kills,
            gameOverReason: 'turns_completed',
            nowMs: dayTimestampMs(day, (daySec += 120)),
          });
          totalGoldEarned += res.totalGoldGained;
          profile = res.profile;
          expect(profile.gold).toBeGreaterThanOrEqual(0);
          expect(INITIAL_WELCOME_GOLD + totalGoldEarned - totalGoldSpent).toBe(
            profile.gold
          );
        }

        // Claim all eligible Daily 3-Win Supply Chests and verify double-claim rejection
        for (const tierDef of DAILY_CHEST_TIERS) {
          if (profile.dailyWinCount >= tierDef.winsRequired) {
            const claim = claimDailyChestTier(
              profile,
              tierDef.tier,
              dayTimestampMs(day, (daySec += 15))
            );
            expect(claim.ok).toBe(true);
            totalGoldEarned += claim.goldGained;
            profile = claim.profile;

            // Strict no double-claim on same day
            const dupClaim = claimDailyChestTier(
              profile,
              tierDef.tier,
              dayTimestampMs(day, (daySec += 5))
            );
            expect(dupClaim.ok).toBe(false);
            expect(dupClaim.goldGained).toBe(0);
          }
        }

        // Spend Gold: prioritize all 6 locked rosters first, then cosmetics
        for (const rosterId of LOCKED_ROSTER_IDS) {
          if (!profile.unlockedRosterIds.includes(rosterId)) {
            const price = ROSTER_UNLOCK_PRICES[rosterId];
            if (profile.gold >= price) {
              const goldBefore = profile.gold;
              const buy = purchaseRosterWithGold(
                profile,
                rosterId,
                dayTimestampMs(day, (daySec += 10))
              );
              expect(buy.ok).toBe(true);
              expect(buy.pricePaid).toBe(price);
              expect(buy.profile.gold).toBe(goldBefore - price);
              totalGoldSpent += buy.pricePaid;
              profile = buy.profile;
              casualTotalTransactions += 1;

              // Duplicate unlock strictly rejected
              const dup = purchaseRosterWithGold(
                profile,
                rosterId,
                dayTimestampMs(day, (daySec += 2))
              );
              expect(dup.ok).toBe(false);
              expect(dup.reason).toBe('already_owned');
              expect(dup.pricePaid).toBe(0);
            }
          }
        }

        if (profile.unlockedRosterIds.length === ALL_ROSTER_VARIANT_IDS.length) {
          for (const item of PAID_COSMETIC_CATALOG) {
            if (!profile.ownedCosmeticIds.includes(item.id) && profile.gold >= item.priceGold) {
              const goldBefore = profile.gold;
              const buy = purchaseCosmeticWithGold(
                profile,
                item.id,
                item.priceGold,
                dayTimestampMs(day, (daySec += 10))
              );
              expect(buy.ok).toBe(true);
              expect(buy.pricePaid).toBe(item.priceGold);
              expect(buy.profile.gold).toBe(goldBefore - item.priceGold);
              totalGoldSpent += buy.pricePaid;
              profile = buy.profile;
              casualTotalTransactions += 1;

              const dup = purchaseCosmeticWithGold(
                profile,
                item.id,
                item.priceGold,
                dayTimestampMs(day, (daySec += 2))
              );
              expect(dup.ok).toBe(false);
              expect(dup.reason).toBe('already_owned');
            }
          }
        }

        // Per-day invariants
        expect(profile.gold).toBeGreaterThanOrEqual(0);
        expect(hasNoDuplicates(profile.unlockedRosterIds)).toBe(true);
        expect(hasNoDuplicates(profile.ownedCosmeticIds)).toBe(true);
        expect(INITIAL_WELCOME_GOLD + totalGoldEarned - totalGoldSpent).toBe(
          profile.gold
        );
      }

      casualMinRosters = Math.min(casualMinRosters, profile.unlockedRosterIds.length);
      casualMinCosmetics = Math.min(casualMinCosmetics, profile.ownedCosmeticIds.length);

      expect(profile.unlockedRosterIds).toHaveLength(ALL_ROSTER_VARIANT_IDS.length);
      expect(profile.ownedCosmeticIds.length).toBeGreaterThanOrEqual(10);
      expect(profile.gold).toBeGreaterThanOrEqual(0);
      expect(INITIAL_WELCOME_GOLD + totalGoldEarned - totalGoldSpent).toBe(
        profile.gold
      );
      allDay30Profiles.push(profile);
    }

    // =========================================================================
    // ARCHETYPE 2: 25 Hardcore Ranked Grinders (15 ranked matches/day x 30 days = 450 matches)
    // =========================================================================
    for (let i = 0; i < 25; i++) {
      const nickname = UNICODE_EMOJI_NICKNAMES[(i + 3) % UNICODE_EMOJI_NICKNAMES.length];
      let profile = createDefaultCommanderAccount({
        uid: `grinder_${String(i + 1).padStart(2, '0')}`,
        nickname,
        nowMs: dayTimestampMs(0, 10),
      });
      let totalGoldEarned = 0;
      let playerPrestigeCount = 0;
      let prevPeakElo = profile.stats.peakElo;
      // Vary true skill across grinders (0.35..0.72 win rate), plus occasional loss streaks
      const baseWinProb = 0.35 + (i / 24) * 0.37;

      for (let day = 0; day < 30; day++) {
        let daySec = 60;
        for (let m = 0; m < 15; m++) {
          // Inject a deliberate 10-loss slump on day 15 for even grinders to stress peakElo monotonicity
          const inSlump = i % 2 === 0 && day === 15 && m < 10;
          const roll = rng();
          const outcome = inSlump
            ? 'loss'
            : roll < baseWinProb
            ? 'win'
            : roll < 0.94
            ? 'loss'
            : 'draw';
          const mode = rng() < 0.5 ? 'online_pvp' : 'pve';
          const vp = outcome === 'win' ? randInt(rng, 10, 18) : randInt(rng, 2, 10);
          const kills = outcome === 'win' ? randInt(rng, 4, 7) : randInt(rng, 1, 4);

          const res = settleActivityRewards(profile, {
            kind: 'match',
            outcome,
            mode,
            aiDifficulty: 'veteran',
            isRankedMatch: true,
            turningPoint: randInt(rng, 3, 4),
            playerVp: vp,
            enemyKills: kills,
            gameOverReason: 'turns_completed',
            nowMs: dayTimestampMs(day, (daySec += 120)),
          });

          totalGoldEarned += res.totalGoldGained;
          if (res.prestigeGold > 0) {
            playerPrestigeCount += res.prestigeGold / PRESTIGE_OVERFLOW_GOLD;
          }
          profile = res.profile;
          grinderTotalMatchesSettled += 1;

          // Step-level invariants across all 450 matches (zero-overhead hot-loop checks)
          if (
            !Number.isFinite(profile.gold) ||
            profile.gold < 0 ||
            INITIAL_WELCOME_GOLD + totalGoldEarned !== profile.gold
          ) {
            throw new Error(
              `Grinder ${i} day ${day} match ${m}: gold parity failure (${profile.gold} vs ${
                INITIAL_WELCOME_GOLD + totalGoldEarned
              })`
            );
          }
          if (profile.level < 1 || profile.level > MAX_COMMANDER_LEVEL) {
            throw new Error(`Grinder ${i}: invalid level ${profile.level}`);
          }
          if (
            profile.level === MAX_COMMANDER_LEVEL &&
            (profile.xp < 0 || profile.xp >= PRESTIGE_OVERFLOW_XP)
          ) {
            throw new Error(`Grinder ${i}: Lv.30 XP out of range (${profile.xp})`);
          }
          if (
            profile.stats.elo < MIN_COMMANDER_ELO ||
            profile.stats.peakElo < profile.stats.elo ||
            profile.stats.peakElo < prevPeakElo
          ) {
            throw new Error(
              `Grinder ${i}: ELO invariant broken (elo=${profile.stats.elo}, peak=${profile.stats.peakElo}, prevPeak=${prevPeakElo})`
            );
          }
          prevPeakElo = profile.stats.peakElo;
          if (
            !VALID_DAN_LABELS.has(getRankInfoFromElo(profile.stats.elo).danLabel) ||
            !VALID_DAN_LABELS.has(getRankInfoFromElo(profile.stats.peakElo).danLabel)
          ) {
            throw new Error(`Grinder ${i}: invalid Kyu/Dan rank label`);
          }
        }

        // Claim any unlocked Daily Chests on this day
        for (const tierDef of DAILY_CHEST_TIERS) {
          if (profile.dailyWinCount >= tierDef.winsRequired) {
            const claim = claimDailyChestTier(
              profile,
              tierDef.tier,
              dayTimestampMs(day, (daySec += 10))
            );
            if (!claim.ok) {
              throw new Error(`Grinder ${i} day ${day}: chest tier ${tierDef.tier} failed`);
            }
            totalGoldEarned += claim.goldGained;
            if (claim.prestigeGold > 0) {
              playerPrestigeCount += claim.prestigeGold / PRESTIGE_OVERFLOW_GOLD;
            }
            profile = claim.profile;
            if (
              profile.level === MAX_COMMANDER_LEVEL &&
              (profile.xp < 0 || profile.xp >= PRESTIGE_OVERFLOW_XP)
            ) {
              throw new Error(`Grinder ${i}: post-chest Lv.30 XP out of range (${profile.xp})`);
            }
          }
        }
      }

      grinderMinLevel = Math.min(grinderMinLevel, profile.level);
      grinderTotalPrestigeTriggers += playerPrestigeCount;
      grinderMinPrestigePerPlayer = Math.min(
        grinderMinPrestigePerPlayer,
        playerPrestigeCount
      );

      expect(profile.level).toBe(MAX_COMMANDER_LEVEL);
      expect(playerPrestigeCount).toBeGreaterThanOrEqual(50);
      expect(profile.xp).toBeGreaterThanOrEqual(0);
      expect(profile.xp).toBeLessThan(PRESTIGE_OVERFLOW_XP);
      expect(profile.stats.totalMatches).toBe(450);
      allDay30Profiles.push(profile);
    }

    // =========================================================================
    // ARCHETYPE 3: 25 Bootcamp & Puzzle Replay / Idempotency Players
    // =========================================================================
    for (let i = 0; i < 25; i++) {
      const nickname = UNICODE_EMOJI_NICKNAMES[(i + 5) % UNICODE_EMOJI_NICKNAMES.length];
      let profile = createDefaultCommanderAccount({
        uid: `replayer_${String(i + 1).padStart(2, '0')}`,
        nickname,
        nowMs: dayTimestampMs(0, 10),
      });

      // Clear Bootcamp Stages 1-3 & Puzzles 1-3 once on Day 0
      let firstClearBootcampGold = 0;
      let firstClearPuzzleGold = 0;
      let sec = 30;

      for (const stage of BOOTCAMP_STAGES) {
        const res = settleActivityRewards(profile, {
          kind: 'bootcamp',
          outcome: 'win',
          bootcampStageId: stage.id,
          nowMs: dayTimestampMs(0, (sec += 30)),
        });
        expect(res.isFirstClear).toBe(true);
        expect(res.baseGold).toBe(BOOTCAMP_STAGE_REWARDS[stage.id].firstClearGold);
        firstClearBootcampGold += res.baseGold;
        profile = res.profile;
      }
      expect(firstClearBootcampGold).toBe(600);
      expect(profile.ownedCosmeticIds).toContain('pedestal_aquila_gold');
      expect(
        profile.ownedCosmeticIds.filter((id) => id === 'pedestal_aquila_gold')
      ).toHaveLength(1);

      for (const puzzle of ENDGAME_PUZZLES) {
        const res = settleActivityRewards(profile, {
          kind: 'puzzle',
          outcome: 'win',
          puzzleId: puzzle.meta.id,
          nowMs: dayTimestampMs(0, (sec += 30)),
        });
        expect(res.isFirstClear).toBe(true);
        expect(res.baseGold).toBe(150);
        expect(res.eloDelta).toBe(15);
        firstClearPuzzleGold += res.baseGold;
        profile = res.profile;
      }
      expect(firstClearPuzzleGold).toBe(450);
      const eloAfterFirstClears = profile.stats.elo;

      // Toggle Veteran Skip on/off and replay each stage & puzzle 15 times across 30 days
      for (let rep = 0; rep < 15; rep++) {
        // Spread replays across days (some same-day bursts, some cross-day)
        const day = Math.min(29, rep * 2);
        let daySec = 100;
        let sameDayReplayGrants = 0;

        // Toggle tutorialSkippedByVeteran back and forth
        profile = {
          ...profile,
          tutorialSkippedByVeteran: rep % 2 === 0,
        };

        for (const stage of BOOTCAMP_STAGES) {
          const res = settleActivityRewards(profile, {
            kind: 'bootcamp',
            outcome: 'win',
            bootcampStageId: stage.id,
            nowMs: dayTimestampMs(day, (daySec += 20)),
          });
          if (
            res.isFirstClear ||
            res.baseGold !== 0 ||
            res.unlockedCosmeticIds.length !== 0 ||
            res.dailyWinIncremented
          ) {
            throw new Error(`Replayer ${i}: bootcamp replay leaked first-clear reward`);
          }
          if (res.xpGained > 0) {
            sameDayReplayGrants += 1;
            if (sameDayReplayGrants > MAX_DAILY_REPLAY_REWARDS) {
              throw new Error(`Replayer ${i}: exceeded MAX_DAILY_REPLAY_REWARDS`);
            }
          }
          profile = res.profile;
          replayTotalAttempts += 1;
        }

        for (const puzzle of ENDGAME_PUZZLES) {
          const res = settleActivityRewards(profile, {
            kind: 'puzzle',
            outcome: 'win',
            puzzleId: puzzle.meta.id,
            nowMs: dayTimestampMs(day, (daySec += 20)),
          });
          if (
            res.isFirstClear ||
            res.eloDelta !== 0 ||
            res.dailyWinIncremented ||
            res.baseGold !== 0 ||
            res.xpGained !== 0
          ) {
            throw new Error(`Replayer ${i}: puzzle replay leaked reward after daily cap`);
          }
          profile = res.profile;
          replayTotalAttempts += 1;
        }
      }

      // Advance cleanly to Day 29 timestamp for uniform Day-30 sync code testing
      profile = ensureDailyReset(profile, dayTimestampMs(29, 600));
      profile = { ...profile, updatedAt: dayTimestampMs(29, 600) };

      expect(profile.stats.elo).toBe(eloAfterFirstClears);
      expect(profile.bootcampCompletedStages).toHaveLength(3);
      expect(profile.clearedPuzzles).toHaveLength(3);
      expect(hasNoDuplicates(profile.ownedCosmeticIds)).toBe(true);
      expect(
        profile.ownedCosmeticIds.filter((id) => id === 'pedestal_aquila_gold')
      ).toHaveLength(1);
      allDay30Profiles.push(profile);
    }

    // =========================================================================
    // ARCHETYPE 4: 25 Adversarial Exploiters (100 TP1 Resigns + 50 Out-of-Order Merges)
    // =========================================================================
    for (let i = 0; i < 25; i++) {
      const nickname = UNICODE_EMOJI_NICKNAMES[(i + 7) % UNICODE_EMOJI_NICKNAMES.length];
      let profile = createDefaultCommanderAccount({
        uid: `exploiter_${String(i + 1).padStart(2, '0')}`,
        nickname,
        nowMs: dayTimestampMs(0, 10),
      });
      const initialGold = profile.gold;
      const initialXp = profile.xp;

      // 100 TP1 instant resigns per exploiter (2,500 total)
      for (let r = 0; r < 100; r++) {
        const day = Math.min(29, Math.floor((r / 100) * 30));
        const useAlias = r % 3 === 0;
        const useMalformed = r % 5 === 0;
        const res = settleActivityRewards(profile, {
          kind: 'match',
          outcome: r % 4 === 0 ? 'win' : 'loss', // even spoofed 'win' must yield 0
          mode: 'pve',
          aiDifficulty: 'veteran',
          isRankedMatch: true,
          turningPoint: useMalformed ? (r % 2 === 0 ? 0 : Number.NaN) : 1,
          playerVp: useMalformed ? (r % 2 === 0 ? -2 : Number.NaN) : 0,
          enemyKills: useMalformed ? (r % 2 === 0 ? -1 : Number.NaN) : 0,
          gameOverReason: useAlias ? 'resign' : 'resign_player',
          nowMs: dayTimestampMs(day, 60 + r * 5),
        });
        if (
          !res.antiFarmTriggered ||
          res.baseGold !== 0 ||
          res.vpBonusGold !== 0 ||
          res.totalGoldGained !== 0 ||
          res.xpGained !== 0 ||
          res.dailyWinIncremented ||
          res.profile.dailyWinCount !== 0
        ) {
          throw new Error(`Exploiter ${i} resign ${r}: anti-farm bypassed!`);
        }
        profile = res.profile;
        exploiterTotalResigns += 1;
      }

      // 0 Gold, 0 XP farmed; 0 daily win chests unlocked
      expect(profile.gold).toBe(initialGold);
      expect(profile.level).toBe(1);
      expect(profile.xp).toBe(initialXp);
      expect(profile.dailyWinCount).toBe(0);
      expect(claimDailyChestTier(profile, 1, dayTimestampMs(29, 900)).ok).toBe(false);
      expect(profile.stats.elo).toBe(MIN_COMMANDER_ELO);
      expect(profile.stats.peakElo).toBe(DEFAULT_STARTING_ELO);

      // 50 out-of-order stale/offline vs online cloud merges per exploiter (1,250 total)
      let deviceA: CommanderAccountProfile = {
        ...profile,
        gold: 1800,
        level: 6,
        xp: 120,
        unlockedRosterIds: [...STARTER_FREE_ROSTER_IDS, 'sw_strike_pack'],
        ownedCosmeticIds: [...profile.ownedCosmeticIds, 'pedestal_aquila_gold'],
        bootcampCompletedStages: ['bootcamp_1_stealth_move', 'bootcamp_2_vantage_dice'],
        clearedPuzzles: ['puzzle_storm_ambush'],
        stats: { ...profile.stats, elo: 1280, peakElo: 1410, bestStreak: 5 },
        updatedAt: dayTimestampMs(20, 100),
      };
      let deviceB: CommanderAccountProfile = {
        ...profile,
        gold: 900,
        level: 8,
        xp: 50,
        unlockedRosterIds: [...STARTER_FREE_ROSTER_IDS, 'pm_bubonic'],
        ownedCosmeticIds: [...profile.ownedCosmeticIds, 'skin_sw_frost_13th'],
        bootcampCompletedStages: ['bootcamp_3_melee_objective'],
        clearedPuzzles: ['puzzle_breacha_dynamite', 'puzzle_smoke_clutch'],
        stats: { ...profile.stats, elo: 1190, peakElo: 1360, bestStreak: 3 },
        updatedAt: dayTimestampMs(18, 100), // Stale timestamp vs deviceA!
      };

      for (let m = 0; m < 50; m++) {
        // Randomly mutate one side with a new unlock or progress, sometimes with an older timestamp
        const pickRoster = LOCKED_ROSTER_IDS[randInt(rng, 0, LOCKED_ROSTER_IDS.length - 1)];
        const pickCos = PAID_COSMETIC_CATALOG[randInt(rng, 0, PAID_COSMETIC_CATALOG.length - 1)];
        const staleTs = dayTimestampMs(randInt(rng, 10, 29), randInt(rng, 1, 5000));

        if (m % 2 === 0) {
          deviceA = {
            ...deviceA,
            unlockedRosterIds: [...deviceA.unlockedRosterIds, pickRoster],
            ownedCosmeticIds: [...deviceA.ownedCosmeticIds, pickCos.id],
            updatedAt: staleTs,
          };
        } else {
          deviceB = {
            ...deviceB,
            unlockedRosterIds: [...deviceB.unlockedRosterIds, pickRoster],
            ownedCosmeticIds: [...deviceB.ownedCosmeticIds, pickCos.id],
            updatedAt: staleTs,
          };
        }

        const mergedAB = mergeAccountProfiles(deviceA, deviceB);
        const mergedBA = mergeAccountProfiles(deviceB, deviceA);

        // Zero lost unlocks / clears
        const setRostersAB = new Set(mergedAB.unlockedRosterIds);
        const setCosAB = new Set(mergedAB.ownedCosmeticIds);
        const setBootAB = new Set(mergedAB.bootcampCompletedStages);
        const setPuzAB = new Set(mergedAB.clearedPuzzles);

        for (const rId of [...deviceA.unlockedRosterIds, ...deviceB.unlockedRosterIds]) {
          if (!setRostersAB.has(rId)) throw new Error(`Lost roster ${rId} on merge`);
        }
        for (const cId of [...deviceA.ownedCosmeticIds, ...deviceB.ownedCosmeticIds]) {
          if (!setCosAB.has(cId)) throw new Error(`Lost cosmetic ${cId} on merge`);
        }
        for (const bId of [
          ...deviceA.bootcampCompletedStages,
          ...deviceB.bootcampCompletedStages,
        ]) {
          if (!setBootAB.has(bId)) throw new Error(`Lost bootcamp ${bId} on merge`);
        }
        for (const pId of [...deviceA.clearedPuzzles, ...deviceB.clearedPuzzles]) {
          if (!setPuzAB.has(pId)) throw new Error(`Lost puzzle ${pId} on merge`);
        }

        // Set commutativity + monotonic level/peakElo/bestStreak
        if (
          setRostersAB.size !== new Set(mergedBA.unlockedRosterIds).size ||
          setCosAB.size !== new Set(mergedBA.ownedCosmeticIds).size ||
          setBootAB.size !== new Set(mergedBA.bootcampCompletedStages).size ||
          setPuzAB.size !== new Set(mergedBA.clearedPuzzles).size
        ) {
          throw new Error('Merge set commutativity violated');
        }
        if (
          getCumulativeXp(mergedAB.level, mergedAB.xp) !==
            getCumulativeXp(mergedBA.level, mergedBA.xp) ||
          mergedAB.stats.peakElo !== mergedBA.stats.peakElo ||
          mergedAB.stats.peakElo < Math.max(deviceA.stats.peakElo, deviceB.stats.peakElo) ||
          mergedAB.stats.bestStreak !== mergedBA.stats.bestStreak
        ) {
          throw new Error('Merge monotonic progression/peakElo invariant violated');
        }

        // Strict idempotence: merge(M, M) === M
        if (m % 10 === 0) {
          expect(mergeAccountProfiles(mergedAB, mergedAB)).toEqual(mergedAB);
        } else {
          const idem = mergeAccountProfiles(mergedAB, mergedAB);
          if (JSON.stringify(idem) !== JSON.stringify(mergedAB)) {
            throw new Error('Merge idempotence violated');
          }
        }

        deviceA = mergedAB;
        exploiterTotalMerges += 1;
      }

      // Normalize to Day 29 calendar date before KT2 sync round-trip
      const finalExploiter = normalizeCommanderAccount(
        { ...deviceA, dailyLastResetDate: formatLocalCalendarDate(dayTimestampMs(29, 900)) },
        dayTimestampMs(29, 900)
      );
      allDay30Profiles.push(finalExploiter);
    }

    // =========================================================================
    // GLOBAL 100/100 DAY-30 KT2 OFFLINE SYNC CODE ROUND-TRIP & BIT-FLIP FUZZER
    // =========================================================================
    expect(allDay30Profiles).toHaveLength(100);
    const day30RefMs = dayTimestampMs(29, 1000);
    let roundTripPassed = 0;
    let tamperTotalTests = 0;
    let tamperRejectedCount = 0;

    for (const rawProf of allDay30Profiles) {
      // Align dailyLastResetDate to day30RefMs so same-day import is strictly lossless
      const prof = normalizeCommanderAccount(
        {
          ...rawProf,
          dailyLastResetDate: formatLocalCalendarDate(day30RefMs),
        },
        day30RefMs
      );

      const code = exportOfflineSyncCode(prof);
      expect(code).toMatch(/^KT2-[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);

      // 1. Lossless round-trip restoration
      const restored = importOfflineSyncCode(code, day30RefMs);
      expect(restored.ok).toBe(true);
      if (restored.ok) {
        expect(restored.profile).toEqual(prof);
        roundTripPassed += 1;
      }

      // 2. Single-character bit-flip tampering across prefix, payload (start/mid/end), dot separator, and checksum
      const dotIdx = code.lastIndexOf('.');
      const tamperPositions = [
        0, // 'K' in prefix
        2, // '2' in prefix
        3, // '-' in prefix
        4, // first payload char
        Math.floor((4 + dotIdx) / 2), // middle payload char
        dotIdx - 1, // last payload char
        dotIdx, // '.' separator
        dotIdx + 1, // first checksum char
        code.length - 1, // last checksum char
      ];
      for (const pos of tamperPositions) {
        const tampered = flipSingleCharAt(code, pos);
        if (tampered === code) {
          throw new Error(`flipSingleCharAt failed to mutate index ${pos}`);
        }
        const res = importOfflineSyncCode(tampered, day30RefMs);
        tamperTotalTests += 1;
        if (!res.ok) {
          tamperRejectedCount += 1;
        } else {
          throw new Error(`KT2 tamper at pos ${pos} was NOT rejected!`);
        }
      }
    }

    // Final cohort assertions
    expect(casualDay1MinGold).toBeGreaterThanOrEqual(800);
    expect(casualMinRosters).toBe(9);
    expect(casualMinCosmetics).toBeGreaterThanOrEqual(10);
    expect(casualTotalTransactions).toBeGreaterThanOrEqual(25 * 12);
    expect(grinderTotalMatchesSettled).toBe(11_250);
    expect(grinderMinLevel).toBe(30);
    expect(grinderMinPrestigePerPlayer).toBeGreaterThanOrEqual(50);
    expect(grinderTotalPrestigeTriggers).toBeGreaterThanOrEqual(1_250);
    expect(replayTotalAttempts).toBe(25 * 15 * 6);
    expect(exploiterTotalResigns).toBe(2_500);
    expect(exploiterTotalMerges).toBe(1_250);
    expect(roundTripPassed).toBe(100);
    expect(tamperRejectedCount).toBe(tamperTotalTests);
    expect(tamperTotalTests).toBe(900);

    console.log(
      `[Wave9-Economy-MC100] careers=100 casualDay1MinGold=${casualDay1MinGold} casualMinRosters=${casualMinRosters}/9 casualMinCosmetics=${casualMinCosmetics} casualTx=${casualTotalTransactions} grinderMatches=${grinderTotalMatchesSettled} grinderMinLv=${grinderMinLevel} grinderPrestigeTotal=${grinderTotalPrestigeTriggers} grinderPrestigeMin=${grinderMinPrestigePerPlayer} replays=${replayTotalAttempts} tp1ResignsBlocked=${exploiterTotalResigns} cloudMerges=${exploiterTotalMerges} kt2RoundTrip=${roundTripPassed}/100 kt2TamperBlocked=${tamperRejectedCount}/${tamperTotalTests}`
    );
  }, 30_000);
});
