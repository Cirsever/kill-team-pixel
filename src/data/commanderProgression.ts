import type {
  AiDifficulty,
  CritOpId,
  EquipmentId,
  FactionId,
  GameMode,
  GameOverReason,
  GameState,
  KillzoneId,
  MatchClockConfig,
  MatchCosmeticsLoadout,
  OrderState,
  PrimaryOpChoice,
  RosterDefinition,
  RosterVariantId,
  SquadCustomConfig,
} from '../types/game';
import { ALL_ROSTERS } from './factions';
import {
  ARMAGEDDON_MAP_IDS,
  resolveCritOpFromD6,
  resolveKillzoneFromD6,
} from './loadouts';
import { CRIT_OPS, KILLZONES, TAC_OPS } from './missions';
import { createInitialGameState } from '../engine/gameLogic';

// ==================== ACCOUNT CONSTANTS & CATALOG PRICES ====================

export const COMMANDER_ACCOUNT_STORAGE_KEY = 'kt_commander_account_v2';
export const LEGACY_PROFILE_STORAGE_KEY = 'kt_commander_profile_v1';

export const INITIAL_WELCOME_GOLD = 200;
export const MAX_COMMANDER_LEVEL = 30;
export const PRESTIGE_OVERFLOW_XP = 200;
export const PRESTIGE_OVERFLOW_GOLD = 50;
export const MAX_DAILY_REPLAY_REWARDS = 3;
export const MIN_COMMANDER_ELO = 950;
export const DEFAULT_STARTING_ELO = 1200;

export type AccountAuthMode = 'guest' | 'web_account' | 'wechat';

export interface EquippedCosmeticsState {
  /** 按阵营装备的小队涂装 ID，缺省为 'skin_default' */
  teamSkinsByFaction: Partial<Record<FactionId, string>>;
  /** 我方微缩底座样式 ID，缺省为 'pedestal_tactical_glass' */
  pedestalId: string;
  /** 我方战斗命中粒子与骰子皮肤 ID，缺省为 'vfx_standard' */
  vfxId: string;
  /** 杀戮区地图视觉主题 ID，缺省为 'map_theme_classic' */
  mapThemeId: string;
}

export interface CommanderCareerStats {
  elo: number;
  peakElo: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestStreak: number;
  totalMatches: number;
  totalVpScored: number;
}

export interface CommanderAccountProfile {
  schemaVersion: 2;
  uid: string;
  authMode: AccountAuthMode;
  accountHandle?: string;
  nickname: string;
  avatarId: string;
  level: number;
  xp: number;
  gold: number;
  unlockedRosterIds: RosterVariantId[];
  ownedCosmeticIds: string[];
  equippedCosmetics: EquippedCosmeticsState;
  bootcampCompletedStages: string[];
  tutorialSkippedByVeteran: boolean;
  clearedPuzzles: string[];
  dailyLastResetDate: string;
  dailyWinCount: number;
  dailyChestClaimedTiers: Array<1 | 2 | 3>;
  dailyReplayRewardCount: number;
  savedLoadouts: Partial<Record<RosterVariantId, SquadCustomConfig>>;
  stats: CommanderCareerStats;
  updatedAt: number;
}

export interface LegacyCommanderProfileV1 {
  elo?: number;
  wins?: number;
  losses?: number;
  draws?: number;
  winStreak?: number;
  bestStreak?: number;
  clearedPuzzles?: string[];
}

export const DEFAULT_EQUIPPED_COSMETICS: EquippedCosmeticsState = {
  teamSkinsByFaction: {},
  pedestalId: 'pedestal_tactical_glass',
  vfxId: 'vfx_standard',
  mapThemeId: 'map_theme_classic',
};

export const DEFAULT_OWNED_COSMETIC_IDS: readonly string[] = [
  'skin_default',
  'pedestal_tactical_glass',
  'vfx_standard',
  'map_theme_classic',
];

export const STARTER_FREE_ROSTER_IDS: RosterVariantId[] = [
  'aod_intercession',
  'sw_wolf_scouts',
  'ork_kommandos',
];

export const ALL_ROSTER_VARIANT_IDS: readonly RosterVariantId[] = [
  'aod_intercession',
  'sw_wolf_scouts',
  'ork_kommandos',
  'sw_strike_pack',
  'pm_bubonic',
  'admech_clade',
  'tau_pathfinders',
  'lotd_spectral',
  'ork_nobz_mob',
];

export const ROSTER_UNLOCK_PRICES: Record<RosterVariantId, number> = {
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

export interface DailyChestTierDef {
  tier: 1 | 2 | 3;
  winsRequired: number;
  name: string;
  icon: string;
  goldReward: number;
  xpReward: number;
}

export const DAILY_CHEST_TIERS: readonly DailyChestTierDef[] = [
  {
    tier: 1,
    winsRequired: 1,
    name: '青铜弹药箱',
    icon: '🥉',
    goldReward: 80,
    xpReward: 40,
  },
  {
    tier: 2,
    winsRequired: 2,
    name: '白银军械箱',
    icon: '🥈',
    goldReward: 120,
    xpReward: 60,
  },
  {
    tier: 3,
    winsRequired: 3,
    name: '圣金圣物箱',
    icon: '👑',
    goldReward: 200,
    xpReward: 100,
  },
];

export interface BootcampStageRewardDef {
  stageId: string;
  firstClearGold: number;
  firstClearXp: number;
  replayGold: number;
  replayXp: number;
  bonusCosmeticId?: string;
}

export const BOOTCAMP_STAGE_REWARDS: Record<string, BootcampStageRewardDef> = {
  bootcamp_1_stealth_move: {
    stageId: 'bootcamp_1_stealth_move',
    firstClearGold: 150,
    firstClearXp: 80,
    replayGold: 0,
    replayXp: 15,
  },
  bootcamp_2_vantage_dice: {
    stageId: 'bootcamp_2_vantage_dice',
    firstClearGold: 200,
    firstClearXp: 100,
    replayGold: 0,
    replayXp: 15,
  },
  bootcamp_3_melee_objective: {
    stageId: 'bootcamp_3_melee_objective',
    firstClearGold: 250,
    firstClearXp: 120,
    replayGold: 0,
    replayXp: 15,
    bonusCosmeticId: 'pedestal_aquila_gold',
  },
};

export const STANDARD_COMPETITIVE_CLOCK: MatchClockConfig = {
  enabled: true,
  stepSeconds: 60,
  reserveSeconds: 180,
  blitzSeconds: 10,
};

// ==================== INTERNAL HELPERS ====================

const VALID_ROSTER_ID_SET = new Set<string>(ALL_ROSTER_VARIANT_IDS);

function dedupeStrings(items: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function dedupeRosterIds(items: readonly string[]): RosterVariantId[] {
  const out: RosterVariantId[] = [];
  const seen = new Set<string>();
  for (const item of [...STARTER_FREE_ROSTER_IDS, ...items]) {
    if (VALID_ROSTER_ID_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as RosterVariantId);
    }
  }
  return out;
}

function dedupeChestTiers(items: readonly unknown[]): Array<1 | 2 | 3> {
  const out: Array<1 | 2 | 3> = [];
  for (const t of [1, 2, 3] as const) {
    if (items.includes(t)) {
      out.push(t);
    }
  }
  return out;
}

function clampNonNegativeInt(val: unknown, fallback = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.floor(val));
}

function sanitizeElo(val: unknown, fallback = DEFAULT_STARTING_ELO): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(MIN_COMMANDER_ELO, Math.round(val));
}

function sanitizeTimestampMs(nowMs?: number): number {
  if (typeof nowMs === 'number' && Number.isFinite(nowMs) && nowMs >= 0) {
    return Math.floor(nowMs);
  }
  return Date.now();
}

function sanitizeNickname(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fallback;
  // Code-point slice via Array.from so multi-byte emoji surrogate pairs are never split
  return Array.from(trimmed).slice(0, 24).join('');
}

function createSeededRng(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ==================== CALENDAR DATE & PROFILE LIFECYCLE ====================

export function formatLocalCalendarDate(nowMs?: number): string {
  const d = new Date(sanitizeTimestampMs(nowMs));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function generateGuestUid(seed?: number): string {
  const base =
    seed !== undefined
      ? Math.abs(Math.floor(seed)).toString(36)
      : `${Date.now().toString(36)}_${Math.floor(Math.random() * 1679616)
          .toString(36)
          .padStart(4, '0')}`;
  return `guest_${base}`;
}

export function createDefaultCommanderAccount(options?: {
  uid?: string;
  authMode?: AccountAuthMode;
  accountHandle?: string;
  nickname?: string;
  avatarId?: string;
  nowMs?: number;
}): CommanderAccountProfile {
  const nowMs = sanitizeTimestampMs(options?.nowMs);
  return {
    schemaVersion: 2,
    uid: options?.uid ?? generateGuestUid(),
    authMode: options?.authMode ?? 'guest',
    accountHandle: options?.accountHandle,
    nickname: sanitizeNickname(options?.nickname, '新晋战团指挥官'),
    avatarId: options?.avatarId ?? 'avatar_sw_scout',
    level: 1,
    xp: 0,
    gold: INITIAL_WELCOME_GOLD,
    unlockedRosterIds: [...STARTER_FREE_ROSTER_IDS],
    ownedCosmeticIds: [...DEFAULT_OWNED_COSMETIC_IDS],
    equippedCosmetics: {
      teamSkinsByFaction: {},
      pedestalId: DEFAULT_EQUIPPED_COSMETICS.pedestalId,
      vfxId: DEFAULT_EQUIPPED_COSMETICS.vfxId,
      mapThemeId: DEFAULT_EQUIPPED_COSMETICS.mapThemeId,
    },
    bootcampCompletedStages: [],
    tutorialSkippedByVeteran: false,
    clearedPuzzles: [],
    dailyLastResetDate: formatLocalCalendarDate(nowMs),
    dailyWinCount: 0,
    dailyChestClaimedTiers: [],
    dailyReplayRewardCount: 0,
    savedLoadouts: {},
    stats: {
      elo: DEFAULT_STARTING_ELO,
      peakElo: DEFAULT_STARTING_ELO,
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      bestStreak: 0,
      totalMatches: 0,
      totalVpScored: 0,
    },
    updatedAt: nowMs,
  };
}

export function migrateLegacyProfileV1(
  v1: LegacyCommanderProfileV1 | null | undefined,
  options?: { uid?: string; nowMs?: number }
): CommanderAccountProfile {
  const base = createDefaultCommanderAccount({
    uid: options?.uid,
    nowMs: options?.nowMs,
  });
  if (!v1 || typeof v1 !== 'object') {
    return base;
  }

  const wins = clampNonNegativeInt(v1.wins, 0);
  const losses = clampNonNegativeInt(v1.losses, 0);
  const draws = clampNonNegativeInt(v1.draws, 0);
  const winStreak = clampNonNegativeInt(v1.winStreak, 0);
  const bestStreak = Math.max(winStreak, clampNonNegativeInt(v1.bestStreak, 0));
  const elo = sanitizeElo(v1.elo, DEFAULT_STARTING_ELO);
  const clearedPuzzles = Array.isArray(v1.clearedPuzzles)
    ? dedupeStrings(v1.clearedPuzzles)
    : [];

  return {
    ...base,
    clearedPuzzles,
    stats: {
      elo,
      peakElo: elo,
      wins,
      losses,
      draws,
      winStreak,
      bestStreak,
      totalMatches: wins + losses + draws,
      totalVpScored: 0,
    },
  };
}

export function ensureDailyReset(
  profile: CommanderAccountProfile,
  nowMs?: number
): CommanderAccountProfile {
  const today = formatLocalCalendarDate(nowMs);
  if (profile.dailyLastResetDate === today) {
    return profile;
  }
  return {
    ...profile,
    dailyLastResetDate: today,
    dailyWinCount: 0,
    dailyChestClaimedTiers: [],
    dailyReplayRewardCount: 0,
  };
}

export function normalizeCommanderAccount(
  raw: unknown,
  nowMs?: number
): CommanderAccountProfile {
  const ts = sanitizeTimestampMs(nowMs);
  if (!raw || typeof raw !== 'object') {
    return createDefaultCommanderAccount({ nowMs: ts });
  }

  const obj = raw as Record<string, unknown>;
  // Detect v1 shape (no schemaVersion === 2, has legacy fields)
  if (obj.schemaVersion !== 2 && ('elo' in obj || 'clearedPuzzles' in obj)) {
    return migrateLegacyProfileV1(obj as LegacyCommanderProfileV1, { nowMs: ts });
  }

  const fallback = createDefaultCommanderAccount({ nowMs: ts });
  const authMode: AccountAuthMode =
    obj.authMode === 'web_account' || obj.authMode === 'wechat'
      ? obj.authMode
      : 'guest';

  const rawStats =
    obj.stats && typeof obj.stats === 'object'
      ? (obj.stats as Record<string, unknown>)
      : {};
  const wins = clampNonNegativeInt(rawStats.wins, 0);
  const losses = clampNonNegativeInt(rawStats.losses, 0);
  const draws = clampNonNegativeInt(rawStats.draws, 0);
  const winStreak = clampNonNegativeInt(rawStats.winStreak, 0);
  const bestStreak = Math.max(
    winStreak,
    clampNonNegativeInt(rawStats.bestStreak, 0)
  );
  const totalMatches = Math.max(
    wins + losses + draws,
    clampNonNegativeInt(rawStats.totalMatches, wins + losses + draws)
  );
  const elo = sanitizeElo(rawStats.elo, DEFAULT_STARTING_ELO);
  const peakElo = Math.max(elo, sanitizeElo(rawStats.peakElo, elo));

  const rawEq =
    obj.equippedCosmetics && typeof obj.equippedCosmetics === 'object'
      ? (obj.equippedCosmetics as Record<string, unknown>)
      : {};
  const rawSkins =
    rawEq.teamSkinsByFaction && typeof rawEq.teamSkinsByFaction === 'object'
      ? (rawEq.teamSkinsByFaction as Record<string, unknown>)
      : {};
  const teamSkinsByFaction: Partial<Record<FactionId, string>> = {};
  for (const [k, v] of Object.entries(rawSkins)) {
    if (typeof v === 'string' && v.length > 0) {
      teamSkinsByFaction[k as FactionId] = v;
    }
  }

  const ownedCosmeticIds = dedupeStrings([
    ...DEFAULT_OWNED_COSMETIC_IDS,
    ...(Array.isArray(obj.ownedCosmeticIds)
      ? (obj.ownedCosmeticIds as string[])
      : []),
  ]);

  const rawLoadouts =
    obj.savedLoadouts && typeof obj.savedLoadouts === 'object'
      ? (obj.savedLoadouts as Partial<Record<RosterVariantId, SquadCustomConfig>>)
      : {};
  const savedLoadouts: Partial<Record<RosterVariantId, SquadCustomConfig>> = {};
  for (const [k, v] of Object.entries(rawLoadouts)) {
    if (VALID_ROSTER_ID_SET.has(k) && v && typeof v === 'object') {
      savedLoadouts[k as RosterVariantId] = v;
    }
  }

  const level = Math.max(
    1,
    Math.min(
      MAX_COMMANDER_LEVEL,
      typeof obj.level === 'number' && Number.isFinite(obj.level)
        ? Math.floor(obj.level)
        : 1
    )
  );

  const normalized: CommanderAccountProfile = {
    schemaVersion: 2,
    uid:
      typeof obj.uid === 'string' && obj.uid.trim().length > 0
        ? obj.uid.trim()
        : fallback.uid,
    authMode,
    accountHandle:
      typeof obj.accountHandle === 'string' && obj.accountHandle.trim().length > 0
        ? obj.accountHandle.trim()
        : undefined,
    nickname: sanitizeNickname(obj.nickname, fallback.nickname),
    avatarId:
      typeof obj.avatarId === 'string' && obj.avatarId.trim().length > 0
        ? obj.avatarId.trim()
        : fallback.avatarId,
    level,
    xp: clampNonNegativeInt(obj.xp, 0),
    gold: clampNonNegativeInt(obj.gold, INITIAL_WELCOME_GOLD),
    unlockedRosterIds: dedupeRosterIds(
      Array.isArray(obj.unlockedRosterIds)
        ? (obj.unlockedRosterIds as string[])
        : []
    ),
    ownedCosmeticIds,
    equippedCosmetics: {
      teamSkinsByFaction,
      pedestalId:
        typeof rawEq.pedestalId === 'string' && rawEq.pedestalId.length > 0
          ? rawEq.pedestalId
          : DEFAULT_EQUIPPED_COSMETICS.pedestalId,
      vfxId:
        typeof rawEq.vfxId === 'string' && rawEq.vfxId.length > 0
          ? rawEq.vfxId
          : DEFAULT_EQUIPPED_COSMETICS.vfxId,
      mapThemeId:
        typeof rawEq.mapThemeId === 'string' && rawEq.mapThemeId.length > 0
          ? rawEq.mapThemeId
          : DEFAULT_EQUIPPED_COSMETICS.mapThemeId,
    },
    bootcampCompletedStages: Array.isArray(obj.bootcampCompletedStages)
      ? dedupeStrings(obj.bootcampCompletedStages as string[])
      : [],
    tutorialSkippedByVeteran: Boolean(obj.tutorialSkippedByVeteran),
    clearedPuzzles: Array.isArray(obj.clearedPuzzles)
      ? dedupeStrings(obj.clearedPuzzles as string[])
      : [],
    dailyLastResetDate:
      typeof obj.dailyLastResetDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(obj.dailyLastResetDate)
        ? obj.dailyLastResetDate
        : formatLocalCalendarDate(ts),
    dailyWinCount: clampNonNegativeInt(obj.dailyWinCount, 0),
    dailyChestClaimedTiers: Array.isArray(obj.dailyChestClaimedTiers)
      ? dedupeChestTiers(obj.dailyChestClaimedTiers)
      : [],
    dailyReplayRewardCount: clampNonNegativeInt(obj.dailyReplayRewardCount, 0),
    savedLoadouts,
    stats: {
      elo,
      peakElo,
      wins,
      losses,
      draws,
      winStreak,
      bestStreak,
      totalMatches,
      totalVpScored: clampNonNegativeInt(rawStats.totalVpScored, 0),
    },
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
        ? Math.floor(obj.updatedAt)
        : ts,
  };

  return ensureDailyReset(normalized, ts);
}

// ==================== LEVELING & XP CURVE (Lv.1 ~ Lv.30) ====================

export function getXpRequiredForNextLevel(level: number): number {
  const safeLv =
    typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 1;
  const clamped = Math.max(1, safeLv);
  if (clamped >= MAX_COMMANDER_LEVEL) {
    return PRESTIGE_OVERFLOW_XP;
  }
  return 100 + 45 * (clamped - 1);
}

export function getCumulativeXp(level: number, xp: number): number {
  const safeLv =
    typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 1;
  const clampedLevel = Math.max(1, Math.min(MAX_COMMANDER_LEVEL, safeLv));
  let total = clampNonNegativeInt(xp, 0);
  for (let lv = 1; lv < clampedLevel; lv++) {
    total += getXpRequiredForNextLevel(lv);
  }
  return total;
}

export function getLevelUpGoldReward(newLevel: number): number {
  if (typeof newLevel !== 'number' || !Number.isFinite(newLevel)) return 0;
  const lv = Math.floor(newLevel);
  if (lv < 2 || lv > MAX_COMMANDER_LEVEL) return 0;
  if (lv % 5 === 0) {
    return 100 + (lv / 5) * 50;
  }
  return 100;
}

export function getCommanderLevelTitle(level: number): string {
  const safeLv =
    typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 1;
  const lv = Math.max(1, Math.min(MAX_COMMANDER_LEVEL, safeLv));
  if (lv >= 30) return '暗黑银河最高元帅';
  if (lv >= 25) return '帝国远征大元帅';
  if (lv >= 20) return '战团星区领主';
  if (lv >= 15) return '杀戮小队冠军连长';
  if (lv >= 10) return '精锐老兵军士长';
  if (lv >= 5) return '前线战术指挥官';
  return '新晋战团见习官';
}

export interface LevelMilestoneInfo {
  level: number;
  title: string;
  goldReward: number;
  isMajorMilestone: boolean;
  xpRequiredFromPrev: number;
}

export function getLevelMilestones(): LevelMilestoneInfo[] {
  const list: LevelMilestoneInfo[] = [];
  for (let lv = 1; lv <= MAX_COMMANDER_LEVEL; lv++) {
    list.push({
      level: lv,
      title: getCommanderLevelTitle(lv),
      goldReward: getLevelUpGoldReward(lv),
      isMajorMilestone: lv >= 5 && lv % 5 === 0,
      xpRequiredFromPrev: lv === 1 ? 0 : getXpRequiredForNextLevel(lv - 1),
    });
  }
  return list;
}

export interface XpProgressionResult {
  level: number;
  xp: number;
  levelsGained: number;
  newlyReachedLevels: number[];
  levelUpGold: number;
  prestigeTriggerCount: number;
  prestigeGold: number;
}

export function applyXpAndLevelProgress(
  currentLevel: number,
  currentXp: number,
  gainXp: number
): XpProgressionResult {
  const safeLevel =
    typeof currentLevel === 'number' && Number.isFinite(currentLevel)
      ? Math.floor(currentLevel)
      : 1;
  let level = Math.max(1, Math.min(MAX_COMMANDER_LEVEL, safeLevel));
  let xp = clampNonNegativeInt(currentXp, 0) + clampNonNegativeInt(gainXp, 0);
  const newlyReachedLevels: number[] = [];
  let levelUpGold = 0;
  let prestigeTriggerCount = 0;
  let prestigeGold = 0;

  while (level < MAX_COMMANDER_LEVEL) {
    const req = getXpRequiredForNextLevel(level);
    if (xp < req) break;
    xp -= req;
    level += 1;
    newlyReachedLevels.push(level);
    levelUpGold += getLevelUpGoldReward(level);
  }

  if (level >= MAX_COMMANDER_LEVEL && xp >= PRESTIGE_OVERFLOW_XP) {
    prestigeTriggerCount = Math.floor(xp / PRESTIGE_OVERFLOW_XP);
    xp = xp % PRESTIGE_OVERFLOW_XP;
    prestigeGold = prestigeTriggerCount * PRESTIGE_OVERFLOW_GOLD;
  }

  return {
    level,
    xp,
    levelsGained: newlyReachedLevels.length,
    newlyReachedLevels,
    levelUpGold,
    prestigeTriggerCount,
    prestigeGold,
  };
}

// ==================== MONOTONIC UNION PROFILE MERGE ====================

function computeAccountAssetScore(
  gold: number,
  unlockedRosterIds: readonly RosterVariantId[],
  ownedCosmeticIds: readonly string[]
): number {
  let rosterValue = 0;
  for (const id of unlockedRosterIds) {
    rosterValue += ROSTER_UNLOCK_PRICES[id] ?? 0;
  }
  const extraCosmetics = Math.max(
    0,
    ownedCosmeticIds.length - DEFAULT_OWNED_COSMETIC_IDS.length
  );
  return clampNonNegativeInt(gold, 0) + rosterValue + extraCosmetics * 350;
}

export function mergeAccountProfiles(
  localRaw: CommanderAccountProfile,
  remoteRaw: CommanderAccountProfile
): CommanderAccountProfile {
  const local = localRaw;
  const remote = remoteRaw;
  const localUpdatedAt = clampNonNegativeInt(local.updatedAt, 0);
  const remoteUpdatedAt = clampNonNegativeInt(remote.updatedAt, 0);
  const newer = remoteUpdatedAt >= localUpdatedAt ? remote : local;
  const older = newer === remote ? local : remote;

  const localRosters = dedupeRosterIds(local.unlockedRosterIds);
  const remoteRosters = dedupeRosterIds(remote.unlockedRosterIds);
  const localCosmetics = dedupeStrings([
    ...DEFAULT_OWNED_COSMETIC_IDS,
    ...local.ownedCosmeticIds,
  ]);
  const remoteCosmetics = dedupeStrings([
    ...DEFAULT_OWNED_COSMETIC_IDS,
    ...remote.ownedCosmeticIds,
  ]);

  const unlockedRosterIds = dedupeRosterIds([
    ...localRosters,
    ...remoteRosters,
  ]);
  const ownedCosmeticIds = dedupeStrings([
    ...DEFAULT_OWNED_COSMETIC_IDS,
    ...localCosmetics,
    ...remoteCosmetics,
  ]);
  const bootcampCompletedStages = dedupeStrings([
    ...local.bootcampCompletedStages,
    ...remote.bootcampCompletedStages,
  ]);
  const clearedPuzzles = dedupeStrings([
    ...local.clearedPuzzles,
    ...remote.clearedPuzzles,
  ]);

  const localCumXp = getCumulativeXp(local.level, local.xp);
  const remoteCumXp = getCumulativeXp(remote.level, remote.xp);
  const xpWinner =
    remoteCumXp > localCumXp
      ? remote
      : localCumXp > remoteCumXp
      ? local
      : newer;

  const localGold = clampNonNegativeInt(local.gold, 0);
  const remoteGold = clampNonNegativeInt(remote.gold, 0);
  const newerGold = clampNonNegativeInt(newer.gold, 0);
  const localAsset = computeAccountAssetScore(localGold, localRosters, localCosmetics);
  const remoteAsset = computeAccountAssetScore(remoteGold, remoteRosters, remoteCosmetics);
  const sameUnlockSurface =
    localRosters.length === remoteRosters.length &&
    localCosmetics.length === remoteCosmetics.length;

  let mergedGold: number;
  if (sameUnlockSurface) {
    mergedGold = Math.max(localGold, remoteGold);
  } else if (remoteAsset > localAsset) {
    mergedGold = remoteGold;
  } else if (localAsset > remoteAsset) {
    mergedGold = localGold;
  } else {
    mergedGold = newerGold;
  }

  // Daily progress merge: keep latest calendar date, union same-day progress
  let dailyLastResetDate: string;
  let dailyWinCount: number;
  let dailyChestClaimedTiers: Array<1 | 2 | 3>;
  let dailyReplayRewardCount: number;

  if (remote.dailyLastResetDate > local.dailyLastResetDate) {
    dailyLastResetDate = remote.dailyLastResetDate;
    dailyWinCount = clampNonNegativeInt(remote.dailyWinCount, 0);
    dailyChestClaimedTiers = dedupeChestTiers(remote.dailyChestClaimedTiers);
    dailyReplayRewardCount = clampNonNegativeInt(remote.dailyReplayRewardCount, 0);
  } else if (local.dailyLastResetDate > remote.dailyLastResetDate) {
    dailyLastResetDate = local.dailyLastResetDate;
    dailyWinCount = clampNonNegativeInt(local.dailyWinCount, 0);
    dailyChestClaimedTiers = dedupeChestTiers(local.dailyChestClaimedTiers);
    dailyReplayRewardCount = clampNonNegativeInt(local.dailyReplayRewardCount, 0);
  } else {
    dailyLastResetDate = local.dailyLastResetDate;
    dailyWinCount = Math.max(
      clampNonNegativeInt(local.dailyWinCount, 0),
      clampNonNegativeInt(remote.dailyWinCount, 0)
    );
    dailyChestClaimedTiers = dedupeChestTiers([
      ...local.dailyChestClaimedTiers,
      ...remote.dailyChestClaimedTiers,
    ]);
    dailyReplayRewardCount = Math.max(
      clampNonNegativeInt(local.dailyReplayRewardCount, 0),
      clampNonNegativeInt(remote.dailyReplayRewardCount, 0)
    );
  }

  const identityOwner =
    remote.authMode !== 'guest'
      ? remote
      : local.authMode !== 'guest'
      ? local
      : newer;

  const localTotalMatches = clampNonNegativeInt(local.stats.totalMatches, 0);
  const remoteTotalMatches = clampNonNegativeInt(remote.stats.totalMatches, 0);
  const statsWinner =
    remoteTotalMatches > localTotalMatches
      ? remote
      : localTotalMatches > remoteTotalMatches
      ? local
      : newer;

  const wins = Math.max(
    clampNonNegativeInt(local.stats.wins, 0),
    clampNonNegativeInt(remote.stats.wins, 0)
  );
  const losses = Math.max(
    clampNonNegativeInt(local.stats.losses, 0),
    clampNonNegativeInt(remote.stats.losses, 0)
  );
  const draws = Math.max(
    clampNonNegativeInt(local.stats.draws, 0),
    clampNonNegativeInt(remote.stats.draws, 0)
  );
  const localElo = sanitizeElo(local.stats.elo, DEFAULT_STARTING_ELO);
  const remoteElo = sanitizeElo(remote.stats.elo, DEFAULT_STARTING_ELO);
  const mergedElo = sanitizeElo(statsWinner.stats.elo, DEFAULT_STARTING_ELO);
  const mergedPeakElo = Math.max(
    mergedElo,
    localElo,
    remoteElo,
    sanitizeElo(local.stats.peakElo, localElo),
    sanitizeElo(remote.stats.peakElo, remoteElo)
  );

  const mergedLevel = Math.max(
    1,
    Math.min(
      MAX_COMMANDER_LEVEL,
      typeof xpWinner.level === 'number' && Number.isFinite(xpWinner.level)
        ? Math.floor(xpWinner.level)
        : 1
    )
  );

  return {
    schemaVersion: 2,
    uid: identityOwner.uid,
    authMode: identityOwner.authMode,
    accountHandle: identityOwner.accountHandle ?? newer.accountHandle,
    nickname: sanitizeNickname(newer.nickname, '新晋战团指挥官'),
    avatarId: newer.avatarId,
    level: mergedLevel,
    xp: clampNonNegativeInt(xpWinner.xp, 0),
    gold: mergedGold,
    unlockedRosterIds,
    ownedCosmeticIds,
    equippedCosmetics: {
      teamSkinsByFaction: {
        ...older.equippedCosmetics.teamSkinsByFaction,
        ...newer.equippedCosmetics.teamSkinsByFaction,
      },
      pedestalId: newer.equippedCosmetics.pedestalId,
      vfxId: newer.equippedCosmetics.vfxId,
      mapThemeId: newer.equippedCosmetics.mapThemeId,
    },
    bootcampCompletedStages,
    tutorialSkippedByVeteran:
      local.tutorialSkippedByVeteran || remote.tutorialSkippedByVeteran,
    clearedPuzzles,
    dailyLastResetDate,
    dailyWinCount,
    dailyChestClaimedTiers,
    dailyReplayRewardCount,
    savedLoadouts: {
      ...older.savedLoadouts,
      ...newer.savedLoadouts,
    },
    stats: {
      elo: mergedElo,
      peakElo: mergedPeakElo,
      wins,
      losses,
      draws,
      winStreak: clampNonNegativeInt(statsWinner.stats.winStreak, 0),
      bestStreak: Math.max(
        clampNonNegativeInt(local.stats.bestStreak, 0),
        clampNonNegativeInt(remote.stats.bestStreak, 0)
      ),
      totalMatches: Math.max(
        wins + losses + draws,
        localTotalMatches,
        remoteTotalMatches
      ),
      totalVpScored: Math.max(
        clampNonNegativeInt(local.stats.totalVpScored, 0),
        clampNonNegativeInt(remote.stats.totalVpScored, 0)
      ),
    },
    updatedAt: Math.max(localUpdatedAt, remoteUpdatedAt),
  };
}

// ==================== ACTIVITY REWARD SETTLEMENT & DAILY CHESTS ====================

export type ActivityKind = 'match' | 'puzzle' | 'bootcamp';
export type MatchOutcome = 'win' | 'loss' | 'draw';

export interface ActivitySettlementInput {
  kind: ActivityKind;
  outcome: MatchOutcome;
  mode?: GameMode;
  aiDifficulty?: AiDifficulty;
  isRankedMatch?: boolean;
  turningPoint?: number;
  playerVp?: number;
  enemyKills?: number;
  gameOverReason?: GameOverReason | 'resign';
  puzzleId?: string;
  bootcampStageId?: string;
  nowMs?: number;
}

export interface ActivitySettlementResult {
  profile: CommanderAccountProfile;
  baseGold: number;
  vpBonusGold: number;
  levelUpGold: number;
  prestigeGold: number;
  totalGoldGained: number;
  xpGained: number;
  eloDelta: number;
  levelsGained: number;
  newLevel: number;
  antiFarmTriggered: boolean;
  isFirstClear: boolean;
  dailyWinIncremented: boolean;
  newlyClaimableChestTiers: Array<1 | 2 | 3>;
  unlockedCosmeticIds: string[];
  summaryLines: string[];
}

export function isAntiFarmInstantResign(input: {
  turningPoint?: number;
  playerVp?: number;
  enemyKills?: number;
  gameOverReason?: GameOverReason | 'resign';
}): boolean {
  const tp =
    typeof input.turningPoint === 'number' && Number.isFinite(input.turningPoint)
      ? Math.floor(input.turningPoint)
      : 1;
  const vp = clampNonNegativeInt(input.playerVp, 0);
  const kills = clampNonNegativeInt(input.enemyKills, 0);
  const isResign =
    input.gameOverReason === 'resign_player' ||
    input.gameOverReason === 'resign';
  return tp <= 1 && vp === 0 && kills === 0 && isResign;
}

export function settleActivityRewards(
  rawProfile: CommanderAccountProfile,
  input: ActivitySettlementInput
): ActivitySettlementResult {
  const nowMs = sanitizeTimestampMs(input.nowMs);
  const cur = ensureDailyReset(rawProfile, nowMs);

  let baseGold = 0;
  let vpBonusGold = 0;
  let xpGained = 0;
  let eloDelta = 0;
  let antiFarmTriggered = false;
  let isFirstClear = false;
  let dailyWinIncremented = false;

  const curGold = clampNonNegativeInt(cur.gold, 0);
  const curElo = sanitizeElo(cur.stats.elo, DEFAULT_STARTING_ELO);
  const curPeakElo = Math.max(curElo, sanitizeElo(cur.stats.peakElo, curElo));
  const nextStats: CommanderCareerStats = {
    ...cur.stats,
    elo: curElo,
    peakElo: curPeakElo,
    wins: clampNonNegativeInt(cur.stats.wins, 0),
    losses: clampNonNegativeInt(cur.stats.losses, 0),
    draws: clampNonNegativeInt(cur.stats.draws, 0),
    winStreak: clampNonNegativeInt(cur.stats.winStreak, 0),
    bestStreak: clampNonNegativeInt(cur.stats.bestStreak, 0),
    totalMatches: clampNonNegativeInt(cur.stats.totalMatches, 0),
    totalVpScored: clampNonNegativeInt(cur.stats.totalVpScored, 0),
  };
  let nextBootcampStages = dedupeStrings(cur.bootcampCompletedStages);
  let nextClearedPuzzles = dedupeStrings(cur.clearedPuzzles);
  let nextOwnedCosmetics = dedupeStrings([
    ...DEFAULT_OWNED_COSMETIC_IDS,
    ...cur.ownedCosmeticIds,
  ]);
  let nextDailyWinCount = clampNonNegativeInt(cur.dailyWinCount, 0);
  let nextDailyReplayCount = clampNonNegativeInt(cur.dailyReplayRewardCount, 0);
  const unlockedCosmeticIds: string[] = [];
  const summaryLines: string[] = [];

  if (input.kind === 'bootcamp') {
    const stageId = input.bootcampStageId ?? '';
    const reward = BOOTCAMP_STAGE_REWARDS[stageId];
    if (input.outcome === 'win' && reward) {
      isFirstClear = !nextBootcampStages.includes(stageId);
      if (isFirstClear) {
        baseGold = reward.firstClearGold;
        xpGained = reward.firstClearXp;
        nextBootcampStages = dedupeStrings([...nextBootcampStages, stageId]);
        nextDailyWinCount += 1;
        dailyWinIncremented = true;
        summaryLines.push(
          `🎓 新兵训练营首通奖励：+${baseGold} 🪙、+${xpGained} XP`
        );
        if (
          reward.bonusCosmeticId &&
          !nextOwnedCosmetics.includes(reward.bonusCosmeticId)
        ) {
          nextOwnedCosmetics = dedupeStrings([
            ...nextOwnedCosmetics,
            reward.bonusCosmeticId,
          ]);
          unlockedCosmeticIds.push(reward.bonusCosmeticId);
          summaryLines.push(
            `🏅 解锁专属毕业微缩底座：【神圣双头鹰金环底座】(${reward.bonusCosmeticId})！`
          );
        }
      } else if (nextDailyReplayCount < MAX_DAILY_REPLAY_REWARDS) {
        baseGold = reward.replayGold;
        xpGained = reward.replayXp;
        nextDailyReplayCount += 1;
        summaryLines.push(
          `🔄 重温训练营完成：+${xpGained} XP（今日重温次数 ${nextDailyReplayCount}/${MAX_DAILY_REPLAY_REWARDS}）`
        );
      } else {
        summaryLines.push(
          `🔄 重温训练营完成（今日重温经验已达 ${MAX_DAILY_REPLAY_REWARDS} 次上限）`
        );
      }
    }
  } else if (input.kind === 'puzzle') {
    const puzzleId = input.puzzleId ?? '';
    if (input.outcome === 'win') {
      isFirstClear = Boolean(puzzleId && !nextClearedPuzzles.includes(puzzleId));
      if (isFirstClear) {
        baseGold = 150;
        xpGained = 90;
        eloDelta = 15;
        nextStats.elo = Math.max(MIN_COMMANDER_ELO, curElo + eloDelta);
        nextStats.peakElo = Math.max(curPeakElo, nextStats.elo);
        nextClearedPuzzles = dedupeStrings([...nextClearedPuzzles, puzzleId]);
        nextDailyWinCount += 1;
        dailyWinIncremented = true;
        summaryLines.push(
          `🧩 实战残局首次破局：+${baseGold} 🪙、+${xpGained} XP、+${eloDelta} ELO`
        );
      } else if (nextDailyReplayCount < MAX_DAILY_REPLAY_REWARDS) {
        baseGold = 15;
        xpGained = 20;
        nextDailyReplayCount += 1;
        summaryLines.push(
          `🧩 残局重刷完成：+${baseGold} 🪙、+${xpGained} XP（今日 ${nextDailyReplayCount}/${MAX_DAILY_REPLAY_REWARDS}）`
        );
      } else {
        summaryLines.push(
          `🧩 残局演练完成（今日重刷奖励已达 ${MAX_DAILY_REPLAY_REWARDS} 次上限）`
        );
      }
    }
  } else {
    // Standard / Ranked / Hotseat / Online PVP Match
    const mode = input.mode ?? 'pve';
    const aiDiff = input.aiDifficulty ?? 'veteran';
    const isHighTier =
      mode === 'online_pvp' || (mode === 'pve' && aiDiff === 'veteran');
    const affectsElo = mode !== 'pvp' && (input.isRankedMatch ?? true);
    const vp = clampNonNegativeInt(input.playerVp, 0);

    antiFarmTriggered = isAntiFarmInstantResign(input);
    const effectiveOutcome: MatchOutcome = antiFarmTriggered ? 'loss' : input.outcome;

    nextStats.totalMatches += 1;
    nextStats.totalVpScored += vp;

    if (effectiveOutcome === 'win') {
      nextStats.wins += 1;
      nextStats.winStreak += 1;
      nextStats.bestStreak = Math.max(nextStats.bestStreak, nextStats.winStreak);
      if (affectsElo) {
        const baseElo = isHighTier ? 28 : 18;
        const streakBonus = Math.min(12, (nextStats.winStreak - 1) * 4);
        const nextElo = Math.max(MIN_COMMANDER_ELO, curElo + baseElo + streakBonus);
        eloDelta = nextElo - curElo;
        nextStats.elo = nextElo;
      }
    } else if (effectiveOutcome === 'loss') {
      nextStats.losses += 1;
      nextStats.winStreak = 0;
      if (affectsElo) {
        const lossPenalty = isHighTier ? -14 : -18;
        const nextElo = Math.max(MIN_COMMANDER_ELO, curElo + lossPenalty);
        eloDelta = nextElo - curElo;
        nextStats.elo = nextElo;
      }
    } else {
      nextStats.draws += 1;
      if (affectsElo) {
        const nextElo = Math.max(MIN_COMMANDER_ELO, curElo + 4);
        eloDelta = nextElo - curElo;
        nextStats.elo = nextElo;
      }
    }
    nextStats.peakElo = Math.max(curPeakElo, nextStats.elo);

    if (antiFarmTriggered) {
      baseGold = 0;
      vpBonusGold = 0;
      xpGained = 0;
      summaryLines.push(
        '⚠️ 第 1 轮 0 VP 零击杀秒投触发防刷保护：本次无军功金币与经验奖励。'
      );
    } else {
      vpBonusGold = Math.min(60, vp * 5);
      if (effectiveOutcome === 'win') {
        baseGold = isHighTier ? 150 : 120;
        xpGained = isHighTier ? 130 : 110;
        nextDailyWinCount += 1;
        dailyWinIncremented = true;
      } else if (effectiveOutcome === 'draw') {
        baseGold = 75;
        xpGained = 75;
      } else {
        baseGold = 50;
        xpGained = 55;
      }
      summaryLines.push(
        `⚔️ 对局结算：基础 +${baseGold} 🪙 + 战术表现 +${vpBonusGold} 🪙，指挥官经验 +${xpGained} XP`
      );
    }
  }

  const xpProgress = applyXpAndLevelProgress(cur.level, cur.xp, xpGained);
  const totalGoldGained =
    baseGold + vpBonusGold + xpProgress.levelUpGold + xpProgress.prestigeGold;

  if (xpProgress.levelsGained > 0) {
    summaryLines.push(
      `🌟 指挥官晋升至 Lv.${xpProgress.level}（${getCommanderLevelTitle(
        xpProgress.level
      )}）！获得里程碑军功 +${xpProgress.levelUpGold} 🪙`
    );
  }
  if (xpProgress.prestigeTriggerCount > 0) {
    summaryLines.push(
      `👑 满级战备溢出转化 ×${xpProgress.prestigeTriggerCount}：额外获得 +${xpProgress.prestigeGold} 🪙`
    );
  }

  const newlyClaimableChestTiers: Array<1 | 2 | 3> = [];
  for (const tierDef of DAILY_CHEST_TIERS) {
    if (
      nextDailyWinCount >= tierDef.winsRequired &&
      !cur.dailyChestClaimedTiers.includes(tierDef.tier)
    ) {
      newlyClaimableChestTiers.push(tierDef.tier);
    }
  }

  const updatedProfile: CommanderAccountProfile = {
    ...cur,
    level: xpProgress.level,
    xp: xpProgress.xp,
    gold: curGold + totalGoldGained,
    ownedCosmeticIds: nextOwnedCosmetics,
    bootcampCompletedStages: nextBootcampStages,
    clearedPuzzles: nextClearedPuzzles,
    dailyWinCount: nextDailyWinCount,
    dailyReplayRewardCount: nextDailyReplayCount,
    stats: nextStats,
    updatedAt: nowMs,
  };

  return {
    profile: updatedProfile,
    baseGold,
    vpBonusGold,
    levelUpGold: xpProgress.levelUpGold,
    prestigeGold: xpProgress.prestigeGold,
    totalGoldGained,
    xpGained,
    eloDelta,
    levelsGained: xpProgress.levelsGained,
    newLevel: xpProgress.level,
    antiFarmTriggered,
    isFirstClear,
    dailyWinIncremented,
    newlyClaimableChestTiers,
    unlockedCosmeticIds,
    summaryLines,
  };
}

export interface DailyChestStatus {
  tier: 1 | 2 | 3;
  name: string;
  icon: string;
  winsRequired: number;
  goldReward: number;
  xpReward: number;
  state: 'locked' | 'claimable' | 'claimed';
}

export function getDailyChestStatuses(
  rawProfile: CommanderAccountProfile,
  nowMs?: number
): DailyChestStatus[] {
  const cur = ensureDailyReset(rawProfile, nowMs);
  return DAILY_CHEST_TIERS.map((t) => {
    const claimed = cur.dailyChestClaimedTiers.includes(t.tier);
    const state = claimed
      ? 'claimed'
      : cur.dailyWinCount >= t.winsRequired
      ? 'claimable'
      : 'locked';
    return {
      tier: t.tier,
      name: t.name,
      icon: t.icon,
      winsRequired: t.winsRequired,
      goldReward: t.goldReward,
      xpReward: t.xpReward,
      state,
    };
  });
}

export interface DailyChestClaimResult {
  ok: boolean;
  profile: CommanderAccountProfile;
  goldGained: number;
  xpGained: number;
  levelUpGold: number;
  prestigeGold: number;
  levelsGained: number;
  error?: string;
}

export function claimDailyChestTier(
  rawProfile: CommanderAccountProfile,
  tier: 1 | 2 | 3,
  nowMs?: number
): DailyChestClaimResult {
  const ts = sanitizeTimestampMs(nowMs);
  const cur = ensureDailyReset(rawProfile, ts);
  const def = DAILY_CHEST_TIERS.find((t) => t.tier === tier);
  if (!def) {
    return {
      ok: false,
      profile: cur,
      goldGained: 0,
      xpGained: 0,
      levelUpGold: 0,
      prestigeGold: 0,
      levelsGained: 0,
      error: '无效的战备箱档位',
    };
  }
  if (cur.dailyChestClaimedTiers.includes(tier)) {
    return {
      ok: false,
      profile: cur,
      goldGained: 0,
      xpGained: 0,
      levelUpGold: 0,
      prestigeGold: 0,
      levelsGained: 0,
      error: `今日【${def.name}】已领取，明日 0 点自动刷新！`,
    };
  }
  if (cur.dailyWinCount < def.winsRequired) {
    const need = def.winsRequired - cur.dailyWinCount;
    return {
      ok: false,
      profile: cur,
      goldGained: 0,
      xpGained: 0,
      levelUpGold: 0,
      prestigeGold: 0,
      levelsGained: 0,
      error: `还需再赢 ${need} 场即可开启【${def.name}】！`,
    };
  }

  const curGold = clampNonNegativeInt(cur.gold, 0);
  const xpProgress = applyXpAndLevelProgress(cur.level, cur.xp, def.xpReward);
  const totalGold =
    def.goldReward + xpProgress.levelUpGold + xpProgress.prestigeGold;

  const updated: CommanderAccountProfile = {
    ...cur,
    level: xpProgress.level,
    xp: xpProgress.xp,
    gold: curGold + totalGold,
    dailyChestClaimedTiers: dedupeChestTiers([
      ...cur.dailyChestClaimedTiers,
      tier,
    ]),
    updatedAt: ts,
  };

  return {
    ok: true,
    profile: updated,
    goldGained: totalGold,
    xpGained: def.xpReward,
    levelUpGold: xpProgress.levelUpGold,
    prestigeGold: xpProgress.prestigeGold,
    levelsGained: xpProgress.levelsGained,
  };
}

// ==================== GOLD ECONOMY: ROSTER & COSMETIC UNLOCKS ====================

export function isRosterUnlocked(
  profile: CommanderAccountProfile,
  rosterId: RosterVariantId
): boolean {
  return (
    STARTER_FREE_ROSTER_IDS.includes(rosterId) ||
    profile.unlockedRosterIds.includes(rosterId)
  );
}

export function resolveSelectablePlayerRosterId(
  profile: CommanderAccountProfile,
  requested?: RosterVariantId
): RosterVariantId {
  if (requested && isRosterUnlocked(profile, requested)) {
    return requested;
  }
  return 'sw_wolf_scouts';
}

export interface PurchaseResult {
  ok: boolean;
  profile: CommanderAccountProfile;
  pricePaid: number;
  reason?: 'already_owned' | 'insufficient_gold' | 'invalid_item';
  shortfall?: number;
  error?: string;
}

export function purchaseRosterWithGold(
  profile: CommanderAccountProfile,
  rosterId: RosterVariantId,
  nowMs?: number
): PurchaseResult {
  if (!VALID_ROSTER_ID_SET.has(rosterId)) {
    return {
      ok: false,
      profile,
      pricePaid: 0,
      reason: 'invalid_item',
      error: '未知的杀戮小队编制编号。',
    };
  }
  if (isRosterUnlocked(profile, rosterId)) {
    return {
      ok: false,
      profile,
      pricePaid: 0,
      reason: 'already_owned',
      error: '该杀戮小队已在你的军械库中解锁！',
    };
  }

  const curGold = clampNonNegativeInt(profile.gold, 0);
  const price = ROSTER_UNLOCK_PRICES[rosterId];
  if (curGold < price) {
    const shortfall = price - curGold;
    return {
      ok: false,
      profile,
      pricePaid: 0,
      reason: 'insufficient_gold',
      shortfall,
      error: `还差 ${shortfall} 🪙 · 打赢排位、领取每日三胜战备箱或通关训练营即可获取`,
    };
  }

  const updated: CommanderAccountProfile = {
    ...profile,
    gold: curGold - price,
    unlockedRosterIds: dedupeRosterIds([...profile.unlockedRosterIds, rosterId]),
    updatedAt: sanitizeTimestampMs(nowMs),
  };

  return {
    ok: true,
    profile: updated,
    pricePaid: price,
  };
}

export function purchaseCosmeticWithGold(
  profile: CommanderAccountProfile,
  cosmeticId: string,
  priceGold: number,
  nowMs?: number
): PurchaseResult {
  const id = typeof cosmeticId === 'string' ? cosmeticId.trim() : '';
  if (!id || !Number.isFinite(priceGold) || priceGold < 0) {
    return {
      ok: false,
      profile,
      pricePaid: 0,
      reason: 'invalid_item',
      error: '无效的外观商品参数或价格。',
    };
  }

  if (
    DEFAULT_OWNED_COSMETIC_IDS.includes(id) ||
    profile.ownedCosmeticIds.includes(id)
  ) {
    return {
      ok: false,
      profile,
      pricePaid: 0,
      reason: 'already_owned',
      error: '你已拥有该涂装或风格外观，可直接穿戴！',
    };
  }

  const curGold = clampNonNegativeInt(profile.gold, 0);
  const cleanPrice = Math.floor(priceGold);
  if (curGold < cleanPrice) {
    const shortfall = cleanPrice - curGold;
    return {
      ok: false,
      profile,
      pricePaid: 0,
      reason: 'insufficient_gold',
      shortfall,
      error: `还差 ${shortfall} 🪙 · 打赢排位、开启每日三胜战备箱或通关残局即可获取`,
    };
  }

  const updated: CommanderAccountProfile = {
    ...profile,
    gold: curGold - cleanPrice,
    ownedCosmeticIds: dedupeStrings([...profile.ownedCosmeticIds, id]),
    updatedAt: sanitizeTimestampMs(nowMs),
  };

  return {
    ok: true,
    profile: updated,
    pricePaid: cleanPrice,
  };
}

export type CosmeticEquipCategory =
  | 'team_skin'
  | 'pedestal'
  | 'vfx'
  | 'map_theme';

export function equipCosmeticOnProfile(
  profile: CommanderAccountProfile,
  category: CosmeticEquipCategory,
  cosmeticId: string,
  factionId?: FactionId,
  nowMs?: number
): { ok: boolean; profile: CommanderAccountProfile; error?: string } {
  const isOwned =
    DEFAULT_OWNED_COSMETIC_IDS.includes(cosmeticId) ||
    profile.ownedCosmeticIds.includes(cosmeticId);
  if (!isOwned) {
    return {
      ok: false,
      profile,
      error: '尚未解锁该外观，请先使用军功金币解锁后再穿戴！',
    };
  }

  const nextEq: EquippedCosmeticsState = {
    ...profile.equippedCosmetics,
    teamSkinsByFaction: { ...profile.equippedCosmetics.teamSkinsByFaction },
  };

  if (category === 'team_skin') {
    if (!factionId) {
      return {
        ok: false,
        profile,
        error: '穿戴小队涂装时需指定目标阵营！',
      };
    }
    nextEq.teamSkinsByFaction[factionId] = cosmeticId;
  } else if (category === 'pedestal') {
    nextEq.pedestalId = cosmeticId;
  } else if (category === 'vfx') {
    nextEq.vfxId = cosmeticId;
  } else {
    nextEq.mapThemeId = cosmeticId;
  }

  return {
    ok: true,
    profile: {
      ...profile,
      equippedCosmetics: nextEq,
      updatedAt: sanitizeTimestampMs(nowMs),
    },
  };
}

export function saveRosterLoadoutPreset(
  profile: CommanderAccountProfile,
  rosterId: RosterVariantId,
  squadCustom: SquadCustomConfig,
  nowMs?: number
): CommanderAccountProfile {
  return {
    ...profile,
    savedLoadouts: {
      ...profile.savedLoadouts,
      [rosterId]: { ...squadCustom },
    },
    updatedAt: sanitizeTimestampMs(nowMs),
  };
}

export function buildMatchCosmeticsFromProfile(
  profile: CommanderAccountProfile,
  playerFactionId: FactionId,
  enemyOverrides?: Partial<MatchCosmeticsLoadout>
): MatchCosmeticsLoadout {
  return {
    playerSkinId:
      profile.equippedCosmetics.teamSkinsByFaction[playerFactionId] ??
      'skin_default',
    enemySkinId: enemyOverrides?.enemySkinId ?? 'skin_default',
    playerPedestalId:
      profile.equippedCosmetics.pedestalId ||
      DEFAULT_EQUIPPED_COSMETICS.pedestalId,
    enemyPedestalId:
      enemyOverrides?.enemyPedestalId ?? DEFAULT_EQUIPPED_COSMETICS.pedestalId,
    playerVfxId:
      profile.equippedCosmetics.vfxId || DEFAULT_EQUIPPED_COSMETICS.vfxId,
    enemyVfxId: enemyOverrides?.enemyVfxId ?? DEFAULT_EQUIPPED_COSMETICS.vfxId,
    mapThemeId:
      profile.equippedCosmetics.mapThemeId ||
      DEFAULT_EQUIPPED_COSMETICS.mapThemeId,
  };
}

// ==================== PURE-TS OFFLINE SYNC CODE (KT2-<base64url>.<fnv1a>) ====================

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const BASE64URL_LOOKUP: Record<string, number> = (() => {
  const table: Record<string, number> = {};
  for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
    table[BASE64URL_ALPHABET[i]] = i;
  }
  return table;
})();

function encodeUtf8Bytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
        i += 1;
      }
    }
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else if (cp <= 0x7ff) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      bytes.push(
        0xe0 | (cp >> 12),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return bytes;
}

function decodeUtf8Bytes(bytes: number[]): string | null {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      if (i >= bytes.length) return null;
      const b1 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80) return null;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0) {
      if (i + 1 >= bytes.length) return null;
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
      out += String.fromCharCode(
        ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f)
      );
    } else if ((b0 & 0xf8) === 0xf0) {
      if (i + 2 >= bytes.length) return null;
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      if (
        (b1 & 0xc0) !== 0x80 ||
        (b2 & 0xc0) !== 0x80 ||
        (b3 & 0xc0) !== 0x80
      ) {
        return null;
      }
      const cp =
        (((b0 & 0x07) << 18) |
          ((b1 & 0x3f) << 12) |
          ((b2 & 0x3f) << 6) |
          (b3 & 0x3f)) -
        0x10000;
      if (cp < 0 || cp > 0xfffff) return null;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      return null;
    }
  }
  return out;
}

export function encodeBase64UrlUtf8(input: string): string {
  const bytes = encodeUtf8Bytes(input);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;

    out += BASE64URL_ALPHABET[b0 >> 2];
    out += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (has1) {
      out += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    }
    if (has2) {
      out += BASE64URL_ALPHABET[b2 & 0x3f];
    }
  }
  return out;
}

export function decodeBase64UrlUtf8(encoded: string): string | null {
  if (!encoded || encoded.length % 4 === 1) return null;
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 4) {
    const c0 = BASE64URL_LOOKUP[encoded[i]];
    const c1 = BASE64URL_LOOKUP[encoded[i + 1]];
    if (c0 === undefined || c1 === undefined) return null;

    const has2 = i + 2 < encoded.length;
    const has3 = i + 3 < encoded.length;
    const c2 = has2 ? BASE64URL_LOOKUP[encoded[i + 2]] : 0;
    const c3 = has3 ? BASE64URL_LOOKUP[encoded[i + 3]] : 0;
    if ((has2 && c2 === undefined) || (has3 && c3 === undefined)) return null;

    bytes.push((c0 << 2) | (c1 >> 4));
    if (has2) {
      bytes.push(((c1 & 0x0f) << 4) | (c2 >> 2));
    }
    if (has3) {
      bytes.push(((c2 & 0x03) << 6) | c3);
    }
  }
  return decodeUtf8Bytes(bytes);
}

export function computeFnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function exportOfflineSyncCode(profile: CommanderAccountProfile): string {
  const json = JSON.stringify(profile);
  const payload = encodeBase64UrlUtf8(json);
  const checksum = computeFnv1a32Hex(`KT2:${payload}`);
  return `KT2-${payload}.${checksum}`;
}

export type OfflineSyncImportResult =
  | { ok: true; profile: CommanderAccountProfile }
  | { ok: false; error: string };

export function importOfflineSyncCode(
  rawCode: string,
  nowMs?: number
): OfflineSyncImportResult {
  const trimmed = typeof rawCode === 'string' ? rawCode.trim() : '';
  if (!trimmed.startsWith('KT2-')) {
    return {
      ok: false,
      error: '引继码格式无效：必须以 KT2- 开头。',
    };
  }

  const body = trimmed.slice(4);
  const dotIdx = body.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === body.length - 1) {
    return {
      ok: false,
      error: '引继码结构残缺：缺少校验和后缀。',
    };
  }

  const payload = body.slice(0, dotIdx);
  const checksum = body.slice(dotIdx + 1);
  if (!/^[0-9a-f]{8}$/.test(checksum)) {
    return {
      ok: false,
      error: '引继码校验和格式非法。',
    };
  }

  const expected = computeFnv1a32Hex(`KT2:${payload}`);
  if (checksum !== expected) {
    return {
      ok: false,
      error: '引继码校验和验证失败（内容可能被篡改或复制不完整）。',
    };
  }

  const json = decodeBase64UrlUtf8(payload);
  if (!json) {
    return {
      ok: false,
      error: '引继码载荷解码失败。',
    };
  }

  try {
    const parsed: unknown = JSON.parse(json);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed as Record<string, unknown>).schemaVersion !== 2
    ) {
      return {
        ok: false,
        error: '引继码版本不受支持或存档数据损坏。',
      };
    }
    return {
      ok: true,
      profile: normalizeCommanderAccount(
        parsed,
        nowMs !== undefined ? sanitizeTimestampMs(nowMs) : undefined
      ),
    };
  } catch {
    return {
      ok: false,
      error: '引继码 JSON 解析失败，请检查是否完整复制。',
    };
  }
}

// ==================== 1-CLICK QUICK PLAY PRESETS & BUILDER ====================

export interface QuickPlayPreset {
  rosterId: RosterVariantId;
  equipment: EquipmentId[];
  subOptionId: string;
  squadCustom: SquadCustomConfig;
  primaryOp: PrimaryOpChoice;
}

const QUICK_PLAY_EQUIPMENT_BY_ROSTER: Record<RosterVariantId, EquipmentId[]> = {
  aod_intercession: [
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_barricade',
    'eq_med_stimms',
  ],
  sw_wolf_scouts: [
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_frag_pack',
    'eq_purity_talisman',
  ],
  ork_kommandos: [
    'eq_frag_pack',
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_purity_talisman',
  ],
  sw_strike_pack: [
    'eq_frag_pack',
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_med_stimms',
  ],
  pm_bubonic: [
    'eq_smoke_grenade',
    'eq_barricade',
    'eq_purity_talisman',
    'eq_med_stimms',
  ],
  admech_clade: [
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_barricade',
    'eq_purity_talisman',
  ],
  tau_pathfinders: [
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_barricade',
    'eq_purity_talisman',
  ],
  lotd_spectral: [
    'eq_smoke_grenade',
    'eq_frag_pack',
    'eq_purity_talisman',
    'eq_med_stimms',
  ],
  ork_nobz_mob: [
    'eq_frag_pack',
    'eq_smoke_grenade',
    'eq_climbing_rope',
    'eq_med_stimms',
  ],
};

function recommendInitialOrderForOperative(
  roster: RosterDefinition,
  templateId: string,
  idx: number
): OrderState {
  // Stealth/sniper/scout/grot/leader units default to Conceal behind Drop Zone cover;
  // frontline heavy shooters / bruisers can start Engage on aggressive rosters.
  const id = templateId.toLowerCase();
  if (
    id.includes('sniper') ||
    id.includes('frosteye') ||
    id.includes('stealth') ||
    id.includes('grot') ||
    id.includes('squig') ||
    id.includes('wolf') ||
    id.includes('medic') ||
    id.includes('fangbearer')
  ) {
    return 'conceal';
  }
  if (
    roster.id === 'sw_wolf_scouts' ||
    roster.id === 'ork_kommandos' ||
    roster.id === 'tau_pathfinders'
  ) {
    return 'conceal';
  }
  // Heavy gunners & frontline champions ready to establish fire lanes
  if (
    id.includes('heavy') ||
    id.includes('gunner') ||
    id.includes('dakka') ||
    id.includes('skorcha') ||
    idx === 1
  ) {
    return 'engage';
  }
  return 'conceal';
}

export function getQuickPlayPresetForRoster(
  rosterId: RosterVariantId
): QuickPlayPreset {
  const roster =
    ALL_ROSTERS.find((r) => r.id === rosterId) ?? ALL_ROSTERS[0];
  const equipment = [
    ...(QUICK_PLAY_EQUIPMENT_BY_ROSTER[roster.id] ?? [
      'eq_smoke_grenade',
      'eq_climbing_rope',
      'eq_barricade',
      'eq_med_stimms',
    ]),
  ];
  const squadCustom: SquadCustomConfig = {};
  roster.operatives.forEach((op, idx) => {
    squadCustom[op.templateId] = {
      initialOrder: recommendInitialOrderForOperative(
        roster,
        op.templateId,
        idx
      ),
    };
  });

  return {
    rosterId: roster.id,
    equipment,
    subOptionId: roster.subOptions?.[0]?.id ?? '',
    squadCustom,
    primaryOp: 'crit',
  };
}

export interface QuickPlayOptions {
  rosterId?: RosterVariantId;
  enemyRosterId?: RosterVariantId;
  killzoneId?: KillzoneId;
  critOpId?: CritOpId;
  aiDifficulty?: AiDifficulty;
  isRankedMatch?: boolean;
  coachMode?: boolean;
  mode?: GameMode;
  seed?: number;
}

function rollD6(rng: () => number): number {
  return Math.floor(rng() * 6) + 1;
}

function resolveFairNineMapKillzoneId(rng: () => number): KillzoneId {
  const primaryD6 = rollD6(rng);
  const baseId = resolveKillzoneFromD6(primaryD6);
  if (baseId === 'armageddon') {
    const subD6 = rollD6(rng);
    return ARMAGEDDON_MAP_IDS[subD6 - 1] ?? 'armageddon';
  }
  return baseId;
}

function pickRecommendedTacOp(roster: RosterDefinition) {
  const primaryArchetype = roster.archetypes[0];
  return (
    TAC_OPS.find((t) => t.archetype === primaryArchetype) ??
    TAC_OPS.find((t) => roster.archetypes.includes(t.archetype)) ??
    TAC_OPS[0]
  );
}

export function buildQuickPlayBattleState(
  profile: CommanderAccountProfile,
  options?: QuickPlayOptions
): GameState {
  const rng =
    options?.seed !== undefined ? createSeededRng(options.seed) : Math.random;

  const resolvedPlayerId = resolveSelectablePlayerRosterId(
    profile,
    options?.rosterId
  );
  const playerRoster =
    ALL_ROSTERS.find((r) => r.id === resolvedPlayerId) ?? ALL_ROSTERS[0];

  let enemyRoster: RosterDefinition;
  if (options?.enemyRosterId) {
    enemyRoster =
      ALL_ROSTERS.find((r) => r.id === options.enemyRosterId) ?? ALL_ROSTERS[0];
  } else {
    const candidateEnemies = ALL_ROSTERS.filter(
      (r) => r.id !== playerRoster.id
    );
    const pool = candidateEnemies.length > 0 ? candidateEnemies : ALL_ROSTERS;
    const pickIdx = Math.floor(rng() * pool.length);
    enemyRoster = pool[pickIdx] ?? ALL_ROSTERS[0];
  }

  const playerPreset = getQuickPlayPresetForRoster(playerRoster.id);
  const enemyPreset = getQuickPlayPresetForRoster(enemyRoster.id);

  const savedPlayerCustom = profile.savedLoadouts[playerRoster.id];
  const playerSquadCustom =
    savedPlayerCustom && Object.keys(savedPlayerCustom).length > 0
      ? savedPlayerCustom
      : playerPreset.squadCustom;

  const mapId = options?.killzoneId ?? resolveFairNineMapKillzoneId(rng);
  const killzone =
    KILLZONES.find((k) => k.id === mapId) ?? KILLZONES[0];

  const critOpId = options?.critOpId ?? resolveCritOpFromD6(rollD6(rng));
  const critOp =
    CRIT_OPS.find((c) => c.id === critOpId) ?? CRIT_OPS[0];

  const playerTacOp = pickRecommendedTacOp(playerRoster);
  const enemyTacOp = pickRecommendedTacOp(enemyRoster);

  const baseState = createInitialGameState({
    mode: options?.mode ?? 'pve',
    aiDifficulty: options?.aiDifficulty ?? 'veteran',
    coachMode: options?.coachMode ?? true,
    playerRoster,
    enemyRoster,
    killzone,
    critOp,
    playerTacOp,
    enemyTacOp,
    playerPrimaryOp: playerPreset.primaryOp,
    enemyPrimaryOp: enemyPreset.primaryOp,
    playerEquipment: playerPreset.equipment,
    enemyEquipment: enemyPreset.equipment,
    playerSquadCustom,
    enemySquadCustom: enemyPreset.squadCustom,
    playerSubOptionId: playerPreset.subOptionId,
    enemySubOptionId: enemyPreset.subOptionId,
    clockConfig: STANDARD_COMPETITIVE_CLOCK,
  });

  const cosmetics = buildMatchCosmeticsFromProfile(
    profile,
    playerRoster.factionId
  );

  return {
    ...baseState,
    isRankedMatch: options?.isRankedMatch ?? true,
    cosmetics,
    battleLog: [
      `⚡【一键快速开战】智能整备完成：${playerRoster.name} vs ${enemyRoster.name}（4 EP 竞技装备 + 推荐机密战术卡已装载）`,
      ...baseState.battleLog,
    ].slice(-40),
  };
}
