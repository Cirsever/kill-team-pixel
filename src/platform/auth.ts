import { apiClient, setApiBearerToken } from './apiClient';
import { detectPlatformKind, getWxGlobal } from './env';
import { platformStorage } from './storage';
import type { ApiResult, AuthSession } from './types';

export const AUTH_SESSION_STORAGE_KEY = 'kt_auth_session_v2';
export const LOCAL_ACCOUNTS_VAULT_STORAGE_KEY = 'kt_local_accounts_vault_v2';

interface AuthServerLoginResponse<TProfile = Record<string, unknown>> {
  ok: boolean;
  uid: string;
  authMode: 'guest' | 'web_account' | 'wechat';
  token: string;
  accountHandle?: string;
  nickname?: string;
  profile?: TProfile;
  error?: string;
}

interface WxLoginTicketResponse {
  ok: boolean;
  wxTicket: string;
  expiresIn: number;
  uid: string;
  error?: string;
}

interface ProfileResponse<TProfile> {
  ok: boolean;
  profile: TProfile;
  error?: string;
}

interface LocalVaultAccountEntry {
  uid: string;
  handle: string;
  handleKey: string;
  passcodeDigest: string;
  profile?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

interface LocalAccountsVault {
  version: 2;
  accounts: Record<string, LocalVaultAccountEntry>;
}

let cachedSession: AuthSession | null = null;

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Deterministic salted multi-round digest (zero Node/crypto dependencies) for
 * verifying passcodes in the local static-host account vault.
 */
function computeLocalPasscodeDigest(handleKey: string, passcode: string): string {
  let h1 = fnv1a32(`kt2_a:${handleKey}:${passcode}`, 0x811c9dc5);
  let h2 = fnv1a32(`kt2_b:${passcode}:${handleKey}`, 0x9e3779b9);
  for (let round = 0; round < 4; round += 1) {
    h1 = fnv1a32(`${h1.toString(16)}:${h2.toString(16)}:${round}:${passcode}`, h1 ^ 0x5bd1e995);
    h2 = fnv1a32(`${h2.toString(16)}:${h1.toString(16)}:${round}:${handleKey}`, h2 ^ 0x27d4eb2d);
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function makeLocalAccountUid(handleKey: string): string {
  const asciiSlug = handleKey.replace(/[^a-z0-9_-]/g, '').slice(0, 20);
  const hashSuffix = fnv1a32(`uid:${handleKey}`, 0x811c9dc5).toString(16).padStart(8, '0');
  if (asciiSlug && asciiSlug === handleKey && asciiSlug.length >= 3) {
    return `acc_local_${asciiSlug}`;
  }
  return asciiSlug ? `acc_local_${asciiSlug}_${hashSuffix}` : `acc_local_${hashSuffix}`;
}

function readLocalAccountsVault(): LocalAccountsVault {
  const raw = platformStorage.getJson<Partial<LocalAccountsVault> | null>(
    LOCAL_ACCOUNTS_VAULT_STORAGE_KEY,
    null
  );
  if (raw && typeof raw === 'object' && raw.accounts && typeof raw.accounts === 'object') {
    return {
      version: 2,
      accounts: { ...raw.accounts },
    };
  }
  return { version: 2, accounts: {} };
}

function writeLocalAccountsVault(vault: LocalAccountsVault): void {
  platformStorage.setJson(LOCAL_ACCOUNTS_VAULT_STORAGE_KEY, vault);
}

function uniqueStringUnion(a?: unknown, b?: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === 'string' && item && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
  }
  return out;
}

function uniqueNumberUnion(a?: unknown, b?: unknown): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === 'number' && Number.isFinite(item) && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
  }
  return out.sort((x, y) => x - y);
}

function finiteNumberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function cloneRecord(rec: Record<string, unknown>): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(rec)) as Record<string, unknown>;
  } catch {
    return { ...rec };
  }
}

/**
 * Monotonic union merge for CommanderAccountProfile records stored in the offline local vault.
 * Mirrors server/apiMiddleware.ts mergeServerProfiles so offline login/sync never drops unlocks.
 */
function mergeLocalVaultProfiles(
  existing: Record<string, unknown> | undefined,
  incoming: Record<string, unknown> | undefined,
  overrides: { uid: string; authMode: 'web_account'; accountHandle: string },
  nowMs: number = Date.now()
): Record<string, unknown> | undefined {
  if (!existing && !incoming) return undefined;
  if (!existing && incoming) {
    const base = cloneRecord(incoming);
    return {
      ...base,
      ...(Array.isArray(base.unlockedRosterIds)
        ? { unlockedRosterIds: uniqueStringUnion(base.unlockedRosterIds) }
        : {}),
      ...(Array.isArray(base.ownedCosmeticIds)
        ? { ownedCosmeticIds: uniqueStringUnion(base.ownedCosmeticIds) }
        : {}),
      ...(Array.isArray(base.bootcampCompletedStages)
        ? { bootcampCompletedStages: uniqueStringUnion(base.bootcampCompletedStages) }
        : {}),
      ...(Array.isArray(base.clearedPuzzles)
        ? { clearedPuzzles: uniqueStringUnion(base.clearedPuzzles) }
        : {}),
      uid: overrides.uid,
      authMode: overrides.authMode,
      accountHandle: overrides.accountHandle,
      updatedAt: Math.max(nowMs, finiteNumberOr(base.updatedAt, 0)),
    };
  }
  if (existing && !incoming) {
    const base = cloneRecord(existing);
    return {
      ...base,
      uid: overrides.uid,
      authMode: overrides.authMode,
      accountHandle: overrides.accountHandle,
    };
  }

  const left = cloneRecord(existing!);
  const right = cloneRecord(incoming!);
  const leftTs = finiteNumberOr(left.updatedAt, 0);
  const rightTs = finiteNumberOr(right.updatedAt, 0);
  const incomingIsNewer = rightTs >= leftTs;
  const newer = incomingIsNewer ? right : left;
  const older = incomingIsNewer ? left : right;

  const unlockedRosterIds = uniqueStringUnion(left.unlockedRosterIds, right.unlockedRosterIds);
  const ownedCosmeticIds = uniqueStringUnion(left.ownedCosmeticIds, right.ownedCosmeticIds);
  const bootcampCompletedStages = uniqueStringUnion(
    left.bootcampCompletedStages,
    right.bootcampCompletedStages
  );
  const clearedPuzzles = uniqueStringUnion(left.clearedPuzzles, right.clearedPuzzles);

  const leftLevel = Math.max(1, finiteNumberOr(left.level, 1));
  const rightLevel = Math.max(1, finiteNumberOr(right.level, 1));
  const leftXp = Math.max(0, finiteNumberOr(left.xp, 0));
  const rightXp = Math.max(0, finiteNumberOr(right.xp, 0));
  let level: number;
  let xp: number;
  if (rightLevel > leftLevel) {
    level = rightLevel;
    xp = rightXp;
  } else if (leftLevel > rightLevel) {
    level = leftLevel;
    xp = leftXp;
  } else {
    level = leftLevel;
    xp = Math.max(leftXp, rightXp);
  }

  const leftGold = Math.max(0, finiteNumberOr(left.gold, 0));
  const rightGold = Math.max(0, finiteNumberOr(right.gold, 0));
  const sameAccountUid = Boolean(left.uid && right.uid && left.uid === right.uid);
  const newerUnlockCount =
    uniqueStringUnion(newer.unlockedRosterIds).length +
    uniqueStringUnion(newer.ownedCosmeticIds).length;
  const olderUnlockCount =
    uniqueStringUnion(older.unlockedRosterIds).length +
    uniqueStringUnion(older.ownedCosmeticIds).length;
  const newerGold = Math.max(0, finiteNumberOr(newer.gold, 0));
  const gold =
    sameAccountUid && newerUnlockCount > olderUnlockCount
      ? newerGold
      : Math.max(leftGold, rightGold);

  const leftDate = typeof left.dailyLastResetDate === 'string' ? left.dailyLastResetDate : '';
  const rightDate = typeof right.dailyLastResetDate === 'string' ? right.dailyLastResetDate : '';
  let dailyLastResetDate = leftDate;
  let dailyWinCount = finiteNumberOr(left.dailyWinCount, 0);
  let dailyChestClaimedTiers = uniqueNumberUnion(left.dailyChestClaimedTiers);
  let dailyReplayRewardCount = finiteNumberOr(left.dailyReplayRewardCount, 0);

  if (rightDate > leftDate) {
    dailyLastResetDate = rightDate;
    dailyWinCount = finiteNumberOr(right.dailyWinCount, 0);
    dailyChestClaimedTiers = uniqueNumberUnion(right.dailyChestClaimedTiers);
    dailyReplayRewardCount = finiteNumberOr(right.dailyReplayRewardCount, 0);
  } else if (rightDate === leftDate) {
    dailyWinCount = Math.max(dailyWinCount, finiteNumberOr(right.dailyWinCount, 0));
    dailyChestClaimedTiers = uniqueNumberUnion(
      left.dailyChestClaimedTiers,
      right.dailyChestClaimedTiers
    );
    dailyReplayRewardCount = Math.max(
      dailyReplayRewardCount,
      finiteNumberOr(right.dailyReplayRewardCount, 0)
    );
  }

  const olderCos = isPlainRecord(older.equippedCosmetics) ? older.equippedCosmetics : {};
  const newerCos = isPlainRecord(newer.equippedCosmetics) ? newer.equippedCosmetics : {};
  const olderSkins = isPlainRecord(olderCos.teamSkinsByFaction)
    ? olderCos.teamSkinsByFaction
    : {};
  const newerSkins = isPlainRecord(newerCos.teamSkinsByFaction)
    ? newerCos.teamSkinsByFaction
    : {};

  const olderStats = isPlainRecord(older.stats) ? older.stats : {};
  const newerStats = isPlainRecord(newer.stats) ? newer.stats : {};
  const leftStats = isPlainRecord(left.stats) ? left.stats : {};
  const rightStats = isPlainRecord(right.stats) ? right.stats : {};

  return {
    ...older,
    ...newer,
    uid: overrides.uid,
    authMode: overrides.authMode,
    accountHandle: overrides.accountHandle,
    level,
    xp,
    gold,
    unlockedRosterIds,
    ownedCosmeticIds,
    bootcampCompletedStages,
    clearedPuzzles,
    tutorialSkippedByVeteran: Boolean(
      left.tutorialSkippedByVeteran || right.tutorialSkippedByVeteran
    ),
    ...(dailyLastResetDate ? { dailyLastResetDate } : {}),
    dailyWinCount,
    dailyChestClaimedTiers,
    dailyReplayRewardCount,
    equippedCosmetics: {
      ...olderCos,
      ...newerCos,
      teamSkinsByFaction: {
        ...olderSkins,
        ...newerSkins,
      },
    },
    savedLoadouts: {
      ...(isPlainRecord(older.savedLoadouts) ? older.savedLoadouts : {}),
      ...(isPlainRecord(newer.savedLoadouts) ? newer.savedLoadouts : {}),
    },
    stats: {
      ...olderStats,
      ...newerStats,
      elo: Math.max(950, finiteNumberOr(newerStats.elo, finiteNumberOr(olderStats.elo, 1200))),
      peakElo: Math.max(
        950,
        finiteNumberOr(newerStats.elo, finiteNumberOr(olderStats.elo, 1200)),
        finiteNumberOr(leftStats.peakElo, finiteNumberOr(leftStats.elo, 1200)),
        finiteNumberOr(rightStats.peakElo, finiteNumberOr(rightStats.elo, 1200))
      ),
      wins: Math.max(finiteNumberOr(leftStats.wins, 0), finiteNumberOr(rightStats.wins, 0)),
      losses: Math.max(finiteNumberOr(leftStats.losses, 0), finiteNumberOr(rightStats.losses, 0)),
      draws: Math.max(finiteNumberOr(leftStats.draws, 0), finiteNumberOr(rightStats.draws, 0)),
      winStreak: finiteNumberOr(
        newerStats.winStreak,
        finiteNumberOr(olderStats.winStreak, 0)
      ),
      bestStreak: Math.max(
        finiteNumberOr(leftStats.bestStreak, 0),
        finiteNumberOr(rightStats.bestStreak, 0)
      ),
      totalMatches: Math.max(
        finiteNumberOr(leftStats.totalMatches, 0),
        finiteNumberOr(rightStats.totalMatches, 0)
      ),
      totalVpScored: Math.max(
        finiteNumberOr(leftStats.totalVpScored, 0),
        finiteNumberOr(rightStats.totalVpScored, 0)
      ),
    },
    updatedAt: Math.max(nowMs, leftTs, rightTs),
  };
}

function createGuestUid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `guest_${hex}`;
    }
  } catch {
    // Fallback to Math.random
  }
  const rand = Math.floor(Math.random() * 0xffffffffffff)
    .toString(16)
    .padStart(12, '0');
  return `guest_${rand}`;
}

function persistSession(session: AuthSession): AuthSession {
  cachedSession = { ...session };
  setApiBearerToken(session.token);
  platformStorage.setJson(AUTH_SESSION_STORAGE_KEY, cachedSession);
  return { ...cachedSession };
}

function getSession(): AuthSession {
  if (cachedSession) {
    setApiBearerToken(cachedSession.token);
    return { ...cachedSession };
  }

  const stored = platformStorage.getJson<Partial<AuthSession> | null>(
    AUTH_SESSION_STORAGE_KEY,
    null
  );

  if (
    stored &&
    typeof stored.uid === 'string' &&
    stored.uid.trim() &&
    (stored.authMode === 'guest' ||
      stored.authMode === 'web_account' ||
      stored.authMode === 'wechat')
  ) {
    const restored: AuthSession = {
      uid: stored.uid.trim(),
      authMode: stored.authMode,
      token: typeof stored.token === 'string' && stored.token.trim() ? stored.token : undefined,
      nickname: typeof stored.nickname === 'string' ? stored.nickname : undefined,
      accountHandle: typeof stored.accountHandle === 'string' ? stored.accountHandle : undefined,
    };
    cachedSession = restored;
    setApiBearerToken(restored.token);
    return { ...restored };
  }

  return persistSession({
    uid: createGuestUid(),
    authMode: 'guest',
  });
}

function extractAndScrubWxTicketFromUrl(): string | null {
  if (typeof window === 'undefined' || !window.location?.search) {
    return null;
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const ticket = params.get('wxTicket')?.trim() || '';
    if (!ticket) {
      return null;
    }

    // Immediately erase one-time wxTicket from the address bar so forwarding cannot leak it
    params.delete('wxTicket');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
    try {
      window.history?.replaceState?.(null, '', nextUrl);
    } catch {
      // Ignore history.replaceState restrictions (e.g. file://)
    }

    return ticket;
  } catch {
    return null;
  }
}

async function bootstrapFromUrlOrWx<TProfile = Record<string, unknown>>(
  localProfile?: TProfile
): Promise<AuthSession> {
  const current = getSession();
  const wxTicket = extractAndScrubWxTicketFromUrl();

  if (wxTicket) {
    const res = await apiClient.request<AuthServerLoginResponse<TProfile>>(
      '/api/auth/wx-ticket-exchange',
      {
        method: 'POST',
        body: localProfile !== undefined ? { wxTicket, localProfile } : { wxTicket },
      }
    );

    if (res.ok && res.data?.uid && res.data?.token) {
      return persistSession({
        uid: res.data.uid,
        authMode: 'wechat',
        token: res.data.token,
        nickname: res.data.nickname ?? current.nickname,
      });
    }
    return current;
  }

  if (detectPlatformKind() === 'wx_minigame' && current.authMode === 'guest') {
    const wxRes = await loginWeChatNative(localProfile);
    if (wxRes.ok && wxRes.data?.session) {
      return wxRes.data.session;
    }
  }

  return current;
}

async function loginWebAccount<TProfile = Record<string, unknown>>(
  handle: string,
  passcode: string,
  localProfile?: TProfile
): Promise<ApiResult<{ session: AuthSession; profile?: TProfile }>> {
  const cleanHandle = handle.trim();
  if (cleanHandle.length < 3 || cleanHandle.length > 24) {
    return { ok: false, error: '账号名需为 3~24 个字符' };
  }
  if (!passcode || passcode.length < 4) {
    return { ok: false, error: '通行口令至少需要 4 位字符' };
  }

  const res = await apiClient.request<AuthServerLoginResponse<TProfile>>('/api/auth/login', {
    method: 'POST',
    body: {
      handle: cleanHandle,
      passcode,
      ...(localProfile !== undefined ? { localProfile } : {}),
    },
  });

  // Seamless local-vault fallback when running on static hosts (GitHub Pages, @Sites, sandbox)
  if (!res.ok && res.offline) {
    const nowMs = Date.now();
    const handleKey = cleanHandle.toLowerCase();
    const digest = computeLocalPasscodeDigest(handleKey, passcode);
    const vault = readLocalAccountsVault();
    let entry = vault.accounts[handleKey];

    if (entry) {
      if (entry.passcodeDigest !== digest) {
        return {
          ok: false,
          offline: true,
          status: 401,
          error: '通行口令错误，请重试（或更换新账号名注册）',
        };
      }
    } else {
      entry = {
        uid: makeLocalAccountUid(handleKey),
        handle: cleanHandle,
        handleKey,
        passcodeDigest: digest,
        createdAt: nowMs,
        updatedAt: nowMs,
      };
    }

    const incomingRec = isPlainRecord(localProfile) ? localProfile : undefined;
    const mergedProfile = mergeLocalVaultProfiles(
      entry.profile,
      incomingRec,
      {
        uid: entry.uid,
        authMode: 'web_account',
        accountHandle: entry.handle,
      },
      nowMs
    );

    entry.profile = mergedProfile;
    entry.updatedAt = nowMs;
    vault.accounts[handleKey] = entry;
    writeLocalAccountsVault(vault);

    const nickname =
      mergedProfile && typeof mergedProfile.nickname === 'string'
        ? mergedProfile.nickname
        : undefined;

    const session = persistSession({
      uid: entry.uid,
      authMode: 'web_account',
      accountHandle: entry.handle,
      nickname,
    });

    return {
      ok: true,
      offline: true,
      status: res.status,
      data: {
        session,
        profile: mergedProfile as TProfile | undefined,
      },
    };
  }

  if (!res.ok || !res.data?.uid || !res.data?.token) {
    return {
      ok: false,
      offline: res.offline,
      status: res.status,
      error: res.error || '账号登录失败',
    };
  }

  const session = persistSession({
    uid: res.data.uid,
    authMode: 'web_account',
    token: res.data.token,
    accountHandle: res.data.accountHandle || cleanHandle,
    nickname: res.data.nickname,
  });

  return {
    ok: true,
    status: res.status,
    data: {
      session,
      profile: res.data.profile,
    },
  };
}

async function loginWeChatNative<TProfile = Record<string, unknown>>(
  localProfile?: TProfile
): Promise<ApiResult<{ session: AuthSession; profile?: TProfile }>> {
  const wxObj = getWxGlobal();
  if (!wxObj || typeof wxObj.login !== 'function') {
    return {
      ok: false,
      offline: true,
      error: '当前运行环境不支持原生微信登录，请在微信小程序或小游戏中使用',
    };
  }

  const code = await new Promise<string | null>((resolve) => {
    try {
      wxObj.login?.({
        success: (res) => resolve(res?.code?.trim() || null),
        fail: () => resolve(null),
      });
    } catch {
      resolve(null);
    }
  });

  if (!code) {
    return {
      ok: false,
      error: '获取微信登录 code 失败',
    };
  }

  const ticketRes = await apiClient.request<WxLoginTicketResponse>('/api/auth/wx-login', {
    method: 'POST',
    body: { code },
  });

  if (!ticketRes.ok || !ticketRes.data?.wxTicket) {
    return {
      ok: false,
      offline: ticketRes.offline,
      status: ticketRes.status,
      error: ticketRes.error || '微信登录凭证签发失败',
    };
  }

  const exchangeRes = await apiClient.request<AuthServerLoginResponse<TProfile>>(
    '/api/auth/wx-ticket-exchange',
    {
      method: 'POST',
      body: {
        wxTicket: ticketRes.data.wxTicket,
        ...(localProfile !== undefined ? { localProfile } : {}),
      },
    }
  );

  if (!exchangeRes.ok || !exchangeRes.data?.uid || !exchangeRes.data?.token) {
    return {
      ok: false,
      offline: exchangeRes.offline,
      status: exchangeRes.status,
      error: exchangeRes.error || '微信会话兑换失败',
    };
  }

  const session = persistSession({
    uid: exchangeRes.data.uid,
    authMode: 'wechat',
    token: exchangeRes.data.token,
    nickname: exchangeRes.data.nickname,
  });

  return {
    ok: true,
    status: exchangeRes.status,
    data: {
      session,
      profile: exchangeRes.data.profile,
    },
  };
}

function isLocalVaultOnlySession(session: AuthSession, targetUid?: string): boolean {
  const uid = (targetUid || session.uid || '').trim();
  if (uid.startsWith('acc_local_')) return true;
  if (session.authMode === 'web_account' && !session.token) return true;
  return false;
}

function syncProfileToLocalVault<T>(
  session: AuthSession,
  profile: T,
  status?: number
): ApiResult<T> {
  const profileRec = isPlainRecord(profile) ? profile : undefined;
  const rawHandle =
    session.accountHandle ||
    (profileRec && typeof profileRec.accountHandle === 'string'
      ? profileRec.accountHandle
      : undefined);
  const cleanHandle = rawHandle?.trim();

  if (cleanHandle && profileRec) {
    const nowMs = Date.now();
    const handleKey = cleanHandle.toLowerCase();
    const vault = readLocalAccountsVault();
    const existing = vault.accounts[handleKey];
    const targetUid = existing?.uid || session.uid || makeLocalAccountUid(handleKey);
    const merged = mergeLocalVaultProfiles(
      existing?.profile,
      profileRec,
      {
        uid: targetUid,
        authMode: 'web_account',
        accountHandle: existing?.handle || cleanHandle,
      },
      nowMs
    );
    if (existing) {
      existing.profile = merged;
      existing.updatedAt = nowMs;
      vault.accounts[handleKey] = existing;
      writeLocalAccountsVault(vault);
    }
    return {
      ok: true,
      offline: true,
      ...(status !== undefined ? { status } : {}),
      data: (merged ?? profile) as T,
    };
  }

  return {
    ok: true,
    offline: true,
    ...(status !== undefined ? { status } : {}),
    data: profile,
  };
}

function fetchProfileFromLocalVault<T>(
  session: AuthSession,
  targetUid: string,
  status?: number
): ApiResult<T> | null {
  const vault = readLocalAccountsVault();
  const byHandle = session.accountHandle
    ? vault.accounts[session.accountHandle.trim().toLowerCase()]
    : undefined;
  const matched =
    byHandle ?? Object.values(vault.accounts).find((entry) => entry.uid === targetUid);
  if (matched?.profile) {
    return {
      ok: true,
      offline: true,
      ...(status !== undefined ? { status } : {}),
      data: matched.profile as T,
    };
  }
  return null;
}

async function syncProfileToCloud<T>(profile: T): Promise<ApiResult<T>> {
  const session = getSession();
  if (isLocalVaultOnlySession(session)) {
    return syncProfileToLocalVault(session, profile);
  }

  const res = await apiClient.request<ProfileResponse<T>>('/api/profile/sync', {
    method: 'POST',
    token: session.token,
    body: { profile },
  });

  if (!res.ok && res.offline) {
    return syncProfileToLocalVault(session, profile, res.status);
  }

  if (!res.ok || !res.data || res.data.profile === undefined) {
    return {
      ok: false,
      offline: res.offline,
      status: res.status,
      error: res.error || '云端档案同步失败',
    };
  }

  return {
    ok: true,
    status: res.status,
    data: res.data.profile,
  };
}

async function fetchCloudProfile<T>(uid?: string): Promise<ApiResult<T>> {
  const session = getSession();
  const targetUid = uid?.trim() || session.uid;
  if (isLocalVaultOnlySession(session, targetUid)) {
    const localHit = fetchProfileFromLocalVault<T>(session, targetUid);
    if (localHit) return localHit;
    return {
      ok: false,
      offline: true,
      error: '本机离线账号保险库中暂无已同步档案',
    };
  }

  const res = await apiClient.request<ProfileResponse<T>>(
    `/api/profile/${encodeURIComponent(targetUid)}`,
    {
      method: 'GET',
      token: session.token,
    }
  );

  if (!res.ok && res.offline) {
    const localHit = fetchProfileFromLocalVault<T>(session, targetUid, res.status);
    if (localHit) return localHit;
  }

  if (!res.ok || !res.data || res.data.profile === undefined) {
    return {
      ok: false,
      offline: res.offline,
      status: res.status,
      error: res.error || '读取云端档案失败',
    };
  }

  return {
    ok: true,
    status: res.status,
    data: res.data.profile,
  };
}

function logoutToGuest(): AuthSession {
  return persistSession({
    uid: createGuestUid(),
    authMode: 'guest',
  });
}

function resetCachedSession(): void {
  cachedSession = null;
  setApiBearerToken(undefined);
}

export const platformAuth = {
  getSession,
  bootstrapFromUrlOrWx,
  loginWebAccount,
  loginWeChatNative,
  syncProfileToCloud,
  fetchCloudProfile,
  logoutToGuest,
  resetCachedSession,
};
