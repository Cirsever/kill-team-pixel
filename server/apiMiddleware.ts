import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

export type ServerAuthMode = 'guest' | 'web_account' | 'wechat';

export interface ServerProfileRecord {
  schemaVersion?: number;
  uid?: string;
  authMode?: ServerAuthMode;
  accountHandle?: string;
  nickname?: string;
  avatarId?: string;
  level?: number;
  xp?: number;
  gold?: number;
  unlockedRosterIds?: string[];
  ownedCosmeticIds?: string[];
  equippedCosmetics?: {
    teamSkinsByFaction?: Record<string, string>;
    pedestalId?: string;
    vfxId?: string;
    mapThemeId?: string;
  };
  bootcampCompletedStages?: string[];
  tutorialSkippedByVeteran?: boolean;
  clearedPuzzles?: string[];
  dailyLastResetDate?: string;
  dailyWinCount?: number;
  dailyChestClaimedTiers?: number[];
  dailyReplayRewardCount?: number;
  savedLoadouts?: Record<string, unknown>;
  stats?: {
    elo?: number;
    peakElo?: number;
    wins?: number;
    losses?: number;
    draws?: number;
    winStreak?: number;
    bestStreak?: number;
    totalMatches?: number;
    totalVpScored?: number;
  };
  updatedAt?: number;
  [key: string]: unknown;
}

export interface ServerRoomEntry {
  code: string;
  status: 'waiting' | 'playing';
  hostMeta?: Record<string, unknown>;
  guestMeta?: Record<string, unknown>;
  gameState?: Record<string, unknown> | null;
  updatedAt: number;
}

interface WebAccountEntry {
  uid: string;
  handle: string;
  handleKey: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

interface TokenEntry {
  token: string;
  uid: string;
  authMode: ServerAuthMode;
  accountHandle?: string;
  createdAt: number;
}

interface WxTicketEntry {
  ticket: string;
  uid: string;
  expiresAt: number;
}

export interface KtApiMiddlewareOptions {
  /** Clock provider for deterministic TTL testing; defaults to Date.now */
  now?: () => number;
  /** Room inactivity TTL in ms; defaults to 2 hours (7,200,000 ms) */
  roomTtlMs?: number;
  /** One-time wxTicket TTL in ms; defaults to 60 seconds (60,000 ms) */
  wxTicketTtlMs?: number;
  /** Optional custom WeChat jscode2session resolver for testing or production injection */
  resolveWxOpenId?: (code: string) => Promise<string>;
}

const DEFAULT_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const DEFAULT_WX_TICKET_TTL_MS = 60 * 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function uniqueStringUnion(a?: unknown, b?: unknown): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === 'string' && item && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  return result;
}

function uniqueNumberUnion(a?: unknown, b?: unknown): number[] {
  const result: number[] = [];
  const seen = new Set<number>();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === 'number' && Number.isFinite(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  return result.sort((x, y) => x - y);
}

function finiteNumberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clonePlainObject<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Monotonic union merge for CommanderAccountProfile records.
 * Guarantees logging in or syncing across devices never wipes unlocked rosters,
 * cosmetics, completed bootcamp stages, cleared puzzles, or earned progression.
 */
export function mergeServerProfiles(
  existing: ServerProfileRecord | undefined,
  incoming: ServerProfileRecord | undefined,
  overrides?: Partial<Pick<ServerProfileRecord, 'uid' | 'authMode' | 'accountHandle'>>,
  nowMs: number = Date.now()
): ServerProfileRecord {
  if (!existing && !incoming) {
    return {
      schemaVersion: 2,
      uid: overrides?.uid,
      authMode: overrides?.authMode ?? 'guest',
      ...(overrides?.accountHandle ? { accountHandle: overrides.accountHandle } : {}),
      unlockedRosterIds: [],
      ownedCosmeticIds: [],
      bootcampCompletedStages: [],
      clearedPuzzles: [],
      level: 1,
      xp: 0,
      gold: 200,
      updatedAt: nowMs,
    };
  }

  if (!existing && incoming) {
    const base = clonePlainObject(incoming);
    return {
      ...base,
      unlockedRosterIds: uniqueStringUnion(base.unlockedRosterIds),
      ownedCosmeticIds: uniqueStringUnion(base.ownedCosmeticIds),
      bootcampCompletedStages: uniqueStringUnion(base.bootcampCompletedStages),
      clearedPuzzles: uniqueStringUnion(base.clearedPuzzles),
      uid: overrides?.uid ?? base.uid,
      authMode: overrides?.authMode ?? base.authMode ?? 'guest',
      ...(overrides?.accountHandle
        ? { accountHandle: overrides.accountHandle }
        : base.accountHandle
          ? { accountHandle: base.accountHandle }
          : {}),
      updatedAt: Math.max(nowMs, finiteNumberOr(base.updatedAt, 0)),
    };
  }

  if (existing && !incoming) {
    const base = clonePlainObject(existing);
    return {
      ...base,
      uid: overrides?.uid ?? base.uid,
      authMode: overrides?.authMode ?? base.authMode ?? 'guest',
      ...(overrides?.accountHandle
        ? { accountHandle: overrides.accountHandle }
        : base.accountHandle
          ? { accountHandle: base.accountHandle }
          : {}),
    };
  }

  const left = clonePlainObject(existing!);
  const right = clonePlainObject(incoming!);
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

  // Lexicographical max on (level, xp)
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

  // Safe latest/max gold merge:
  // - Cross-UID merge (e.g. guest binding into an account): never lose guest's gold -> Math.max
  // - Same-UID sync where the newer snapshot legitimately spent gold to acquire more unlocks -> newer.gold
  // - Otherwise -> Math.max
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

  // Daily counters: prefer the most recent local calendar date; union/max if same date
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
    dailyWinCount = Math.max(
      finiteNumberOr(left.dailyWinCount, 0),
      finiteNumberOr(right.dailyWinCount, 0)
    );
    dailyChestClaimedTiers = uniqueNumberUnion(
      left.dailyChestClaimedTiers,
      right.dailyChestClaimedTiers
    );
    dailyReplayRewardCount = Math.max(
      finiteNumberOr(left.dailyReplayRewardCount, 0),
      finiteNumberOr(right.dailyReplayRewardCount, 0)
    );
  }

  // Merge equipped cosmetics & saved loadouts preserving newer selections
  const equippedCosmetics = {
    ...(older.equippedCosmetics ?? {}),
    ...(newer.equippedCosmetics ?? {}),
    teamSkinsByFaction: {
      ...(older.equippedCosmetics?.teamSkinsByFaction ?? {}),
      ...(newer.equippedCosmetics?.teamSkinsByFaction ?? {}),
    },
  };

  const savedLoadouts = {
    ...(older.savedLoadouts ?? {}),
    ...(newer.savedLoadouts ?? {}),
  };

  // Merge career stats safely
  const mergedElo = Math.max(
    950,
    finiteNumberOr(newer.stats?.elo, finiteNumberOr(older.stats?.elo, 1200))
  );
  const mergedStats =
    left.stats || right.stats
      ? {
          elo: mergedElo,
          peakElo: Math.max(
            mergedElo,
            finiteNumberOr(left.stats?.peakElo, finiteNumberOr(left.stats?.elo, 1200)),
            finiteNumberOr(right.stats?.peakElo, finiteNumberOr(right.stats?.elo, 1200))
          ),
          wins: Math.max(finiteNumberOr(left.stats?.wins, 0), finiteNumberOr(right.stats?.wins, 0)),
          losses: Math.max(
            finiteNumberOr(left.stats?.losses, 0),
            finiteNumberOr(right.stats?.losses, 0)
          ),
          draws: Math.max(
            finiteNumberOr(left.stats?.draws, 0),
            finiteNumberOr(right.stats?.draws, 0)
          ),
          winStreak: finiteNumberOr(
            newer.stats?.winStreak,
            finiteNumberOr(older.stats?.winStreak, 0)
          ),
          bestStreak: Math.max(
            finiteNumberOr(left.stats?.bestStreak, 0),
            finiteNumberOr(right.stats?.bestStreak, 0)
          ),
          totalMatches: Math.max(
            finiteNumberOr(left.stats?.totalMatches, 0),
            finiteNumberOr(right.stats?.totalMatches, 0)
          ),
          totalVpScored: Math.max(
            finiteNumberOr(left.stats?.totalVpScored, 0),
            finiteNumberOr(right.stats?.totalVpScored, 0)
          ),
        }
      : undefined;

  return {
    ...older,
    ...newer,
    schemaVersion: 2,
    uid: overrides?.uid ?? newer.uid ?? older.uid,
    authMode: overrides?.authMode ?? newer.authMode ?? older.authMode ?? 'guest',
    ...(overrides?.accountHandle
      ? { accountHandle: overrides.accountHandle }
      : newer.accountHandle || older.accountHandle
        ? { accountHandle: newer.accountHandle ?? older.accountHandle }
        : {}),
    level,
    xp,
    gold,
    unlockedRosterIds,
    ownedCosmeticIds,
    bootcampCompletedStages,
    clearedPuzzles,
    tutorialSkippedByVeteran:
      Boolean(newer.tutorialSkippedByVeteran) || Boolean(older.tutorialSkippedByVeteran),
    dailyLastResetDate,
    dailyWinCount,
    dailyChestClaimedTiers,
    dailyReplayRewardCount,
    equippedCosmetics,
    savedLoadouts,
    ...(mergedStats ? { stats: mergedStats } : {}),
    updatedAt: Math.max(nowMs, leftTs, rightTs),
  };
}

function readJsonBody(
  req: IncomingMessage
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    let raw = '';
    let size = 0;
    let oversized = false;

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        oversized = true;
        return;
      }
      raw += chunk.toString('utf8');
    });

    req.on('end', () => {
      if (oversized) {
        resolve({ ok: false, error: '请求体过大' });
        return;
      }
      if (!raw.trim()) {
        resolve({ ok: true, data: {} });
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          resolve({ ok: true, data: parsed as Record<string, unknown> });
        } else {
          resolve({ ok: false, error: 'JSON 请求体必须为对象' });
        }
      } catch {
        resolve({ ok: false, error: '非法 JSON 请求体' });
      }
    });

    req.on('error', () => {
      resolve({ ok: false, error: '读取请求体失败' });
    });
  });
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  setCorsHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function hashPasscode(passcode: string, salt: string): string {
  return scryptSync(passcode, salt, 64).toString('hex');
}

function verifyPasscode(passcode: string, salt: string, expectedHex: string): boolean {
  const derived = scryptSync(passcode, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}

function isProtectedUid(uid: string): boolean {
  return uid.startsWith('acc_') || uid.startsWith('wx_');
}

export interface KtApiMiddlewareInstance {
  handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;
  pruneExpiredRooms: () => number;
  pruneExpiredTickets: () => number;
  getRoomCount: () => number;
  getProfileCount: () => number;
}

export function createKtApiMiddleware(options?: KtApiMiddlewareOptions): KtApiMiddlewareInstance {
  const now = options?.now ?? (() => Date.now());
  const roomTtlMs = options?.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  const wxTicketTtlMs = options?.wxTicketTtlMs ?? DEFAULT_WX_TICKET_TTL_MS;

  const accountsByHandle = new Map<string, WebAccountEntry>();
  const tokens = new Map<string, TokenEntry>();
  const wxTickets = new Map<string, WxTicketEntry>();
  const profiles = new Map<string, ServerProfileRecord>();
  const rooms = new Map<string, ServerRoomEntry>();

  function issueToken(uid: string, authMode: ServerAuthMode, accountHandle?: string): string {
    const token = `kt_tok_${randomBytes(24).toString('hex')}`;
    tokens.set(token, {
      token,
      uid,
      authMode,
      accountHandle,
      createdAt: now(),
    });
    return token;
  }

  function pruneExpiredRooms(): number {
    const cutoff = now() - roomTtlMs;
    let removed = 0;
    for (const [code, room] of rooms.entries()) {
      if (room.updatedAt < cutoff) {
        rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  function pruneExpiredTickets(): number {
    const current = now();
    let removed = 0;
    for (const [ticket, entry] of wxTickets.entries()) {
      if (entry.expiresAt <= current) {
        wxTickets.delete(ticket);
        removed++;
      }
    }
    return removed;
  }

  async function resolveWeChatUid(code: string): Promise<{ ok: true; uid: string } | { ok: false; error: string }> {
    if (options?.resolveWxOpenId) {
      try {
        const openid = await options.resolveWxOpenId(code);
        if (!openid) {
          return { ok: false, error: '微信 jscode2session 未返回 openid' };
        }
        const uid = `wx_${createHash('sha256').update(openid).digest('hex').slice(0, 16)}`;
        return { ok: true, uid };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : '微信登录鉴权失败',
        };
      }
    }

    const appId = process.env.WX_APPID?.trim();
    const appSecret = process.env.WX_SECRET?.trim();
    if (appId && appSecret && typeof globalThis.fetch === 'function') {
      try {
        const qs = new URLSearchParams({
          appid: appId,
          secret: appSecret,
          js_code: code,
          grant_type: 'authorization_code',
        });
        const resp = await globalThis.fetch(
          `https://api.weixin.qq.com/sns/jscode2session?${qs.toString()}`
        );
        const json = (await resp.json()) as { openid?: string; errcode?: number; errmsg?: string };
        if (!json.openid) {
          return {
            ok: false,
            error: json.errmsg ? `微信鉴权失败: ${json.errmsg}` : '微信 jscode2session 失败',
          };
        }
        const uid = `wx_${createHash('sha256').update(json.openid).digest('hex').slice(0, 16)}`;
        return { ok: true, uid };
      } catch {
        return { ok: false, error: '连接微信 jscode2session 服务失败' };
      }
    }

    // Development / sandbox deterministic derivation
    const uid = `wx_${createHash('sha256').update(`kt_wx_sandbox:${code}`).digest('hex').slice(0, 16)}`;
    return { ok: true, uid };
  }

  const handler = async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ): Promise<void> => {
    const rawUrl = req.url || '';
    let pathname = rawUrl;
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch {
      pathname = rawUrl.split('?')[0] || '';
    }

    if (
      !pathname.startsWith('/api/auth') &&
      !pathname.startsWith('/api/profile') &&
      !pathname.startsWith('/api/rooms')
    ) {
      next();
      return;
    }

    const method = (req.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      setCorsHeaders(res);
      res.statusCode = 204;
      res.end();
      return;
    }

    // ==================== AUTH ROUTES ====================
    if (method === 'POST' && pathname === '/api/auth/guest') {
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendJson(res, 400, { ok: false, error: parsed.error });
        return;
      }
      const clientUid = typeof parsed.data.clientUid === 'string' ? parsed.data.clientUid.trim() : '';
      const validGuestUid = /^guest_[a-zA-Z0-9_-]{4,48}$/.test(clientUid)
        ? clientUid
        : `guest_${randomBytes(8).toString('hex')}`;
      const nickname =
        typeof parsed.data.nickname === 'string' && parsed.data.nickname.trim()
          ? parsed.data.nickname.trim().slice(0, 32)
          : undefined;
      const token = issueToken(validGuestUid, 'guest');
      sendJson(res, 200, {
        ok: true,
        uid: validGuestUid,
        authMode: 'guest',
        token,
        ...(nickname ? { nickname } : {}),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendJson(res, 400, { ok: false, error: parsed.error });
        return;
      }

      const handle = typeof parsed.data.handle === 'string' ? parsed.data.handle.trim() : '';
      const passcode = typeof parsed.data.passcode === 'string' ? parsed.data.passcode : '';
      const localProfile =
        parsed.data.localProfile && typeof parsed.data.localProfile === 'object'
          ? (parsed.data.localProfile as ServerProfileRecord)
          : undefined;

      if (handle.length < 3 || handle.length > 24) {
        sendJson(res, 400, { ok: false, error: '账号名需为 3~24 个字符' });
        return;
      }
      if (passcode.length < 4 || passcode.length > 128) {
        sendJson(res, 400, { ok: false, error: '通行口令长度需在 4~128 位之间' });
        return;
      }

      const handleKey = handle.toLowerCase();
      let account = accountsByHandle.get(handleKey);
      if (!account) {
        const salt = randomBytes(16).toString('hex');
        const passwordHash = hashPasscode(passcode, salt);
        const uid = `acc_${createHash('sha256').update(`${handleKey}:${salt}`).digest('hex').slice(0, 16)}`;
        account = {
          uid,
          handle,
          handleKey,
          salt,
          passwordHash,
          createdAt: now(),
        };
        accountsByHandle.set(handleKey, account);
      } else if (!verifyPasscode(passcode, account.salt, account.passwordHash)) {
        sendJson(res, 401, { ok: false, error: '账号名或通行口令错误' });
        return;
      }

      const existingProfile = profiles.get(account.uid);
      const mergedProfile = mergeServerProfiles(
        existingProfile,
        localProfile,
        {
          uid: account.uid,
          authMode: 'web_account',
          accountHandle: account.handle,
        },
        now()
      );
      profiles.set(account.uid, mergedProfile);

      const token = issueToken(account.uid, 'web_account', account.handle);
      sendJson(res, 200, {
        ok: true,
        uid: account.uid,
        authMode: 'web_account',
        accountHandle: account.handle,
        token,
        profile: mergedProfile,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/wx-login') {
      pruneExpiredTickets();
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendJson(res, 400, { ok: false, error: parsed.error });
        return;
      }
      const code = typeof parsed.data.code === 'string' ? parsed.data.code.trim() : '';
      if (!code || code.length > 256) {
        sendJson(res, 400, { ok: false, error: '缺少有效的微信登录 code' });
        return;
      }

      const resolved = await resolveWeChatUid(code);
      if (!resolved.ok) {
        sendJson(res, 502, { ok: false, error: resolved.error });
        return;
      }

      const wxTicket = `wxt_${randomBytes(24).toString('hex')}`;
      wxTickets.set(wxTicket, {
        ticket: wxTicket,
        uid: resolved.uid,
        expiresAt: now() + wxTicketTtlMs,
      });

      sendJson(res, 200, {
        ok: true,
        wxTicket,
        expiresIn: Math.floor(wxTicketTtlMs / 1000),
        uid: resolved.uid,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/wx-ticket-exchange') {
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendJson(res, 400, { ok: false, error: parsed.error });
        return;
      }
      const ticketStr = typeof parsed.data.wxTicket === 'string' ? parsed.data.wxTicket.trim() : '';
      if (!ticketStr) {
        sendJson(res, 400, { ok: false, error: '缺少 wxTicket 参数' });
        return;
      }

      const entry = wxTickets.get(ticketStr);
      // Burn immediately on read to prevent replay attacks
      wxTickets.delete(ticketStr);
      if (!entry) {
        sendJson(res, 401, { ok: false, error: '无效或已使用的微信登录凭证' });
        return;
      }
      if (entry.expiresAt <= now()) {
        sendJson(res, 401, { ok: false, error: '微信登录凭证已过期，请重新进入小程序' });
        return;
      }

      const localProfile =
        parsed.data.localProfile && typeof parsed.data.localProfile === 'object'
          ? (parsed.data.localProfile as ServerProfileRecord)
          : undefined;

      const existingProfile = profiles.get(entry.uid);
      const mergedProfile = mergeServerProfiles(
        existingProfile,
        localProfile,
        {
          uid: entry.uid,
          authMode: 'wechat',
        },
        now()
      );
      profiles.set(entry.uid, mergedProfile);

      const token = issueToken(entry.uid, 'wechat');
      sendJson(res, 200, {
        ok: true,
        uid: entry.uid,
        authMode: 'wechat',
        token,
        profile: mergedProfile,
      });
      return;
    }

    // ==================== PROFILE ROUTES ====================
    if (method === 'POST' && pathname === '/api/profile/sync') {
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendJson(res, 400, { ok: false, error: parsed.error });
        return;
      }
      const incoming =
        parsed.data.profile && typeof parsed.data.profile === 'object'
          ? (parsed.data.profile as ServerProfileRecord)
          : undefined;
      if (!incoming) {
        sendJson(res, 400, { ok: false, error: '缺少有效的 profile 数据' });
        return;
      }

      const bearer = extractBearerToken(req);
      const tokenEntry = bearer ? tokens.get(bearer) : undefined;
      if (bearer && !tokenEntry) {
        sendJson(res, 401, { ok: false, error: '登录会话无效或已过期' });
        return;
      }

      const targetUid =
        tokenEntry?.uid || (typeof incoming.uid === 'string' ? incoming.uid.trim() : '');
      if (!targetUid) {
        sendJson(res, 400, { ok: false, error: '缺少指挥官 UID' });
        return;
      }
      if (isProtectedUid(targetUid) && (!tokenEntry || tokenEntry.uid !== targetUid)) {
        sendJson(res, 401, { ok: false, error: '同步账号档案需要有效的登录凭证' });
        return;
      }

      const merged = mergeServerProfiles(
        profiles.get(targetUid),
        incoming,
        {
          uid: targetUid,
          authMode: tokenEntry?.authMode ?? incoming.authMode ?? 'guest',
          ...(tokenEntry?.accountHandle ? { accountHandle: tokenEntry.accountHandle } : {}),
        },
        now()
      );
      profiles.set(targetUid, merged);
      sendJson(res, 200, { ok: true, profile: merged });
      return;
    }

    const profileMatch = pathname.match(/^\/api\/profile\/([^/]+)$/);
    if (profileMatch) {
      const targetUid = decodeURIComponent(profileMatch[1]);
      const bearer = extractBearerToken(req);
      const tokenEntry = bearer ? tokens.get(bearer) : undefined;

      if (bearer && !tokenEntry) {
        sendJson(res, 401, { ok: false, error: '登录会话无效或已过期' });
        return;
      }
      if (tokenEntry && tokenEntry.uid !== targetUid) {
        sendJson(res, 403, { ok: false, error: '无权访问其他指挥官档案' });
        return;
      }
      if (isProtectedUid(targetUid) && !tokenEntry) {
        sendJson(res, 401, { ok: false, error: '访问账号档案需要有效的登录凭证' });
        return;
      }

      if (method === 'GET') {
        const profile = profiles.get(targetUid);
        if (!profile) {
          sendJson(res, 404, { ok: false, error: '未找到云端档案' });
          return;
        }
        sendJson(res, 200, { ok: true, profile });
        return;
      }

      if (method === 'PUT') {
        const parsed = await readJsonBody(req);
        if (!parsed.ok) {
          sendJson(res, 400, { ok: false, error: parsed.error });
          return;
        }
        const incoming =
          parsed.data.profile && typeof parsed.data.profile === 'object'
            ? (parsed.data.profile as ServerProfileRecord)
            : undefined;
        if (!incoming) {
          sendJson(res, 400, { ok: false, error: '缺少有效的 profile 数据' });
          return;
        }

        const merged = mergeServerProfiles(
          profiles.get(targetUid),
          incoming,
          {
            uid: targetUid,
            authMode: tokenEntry?.authMode ?? incoming.authMode ?? 'guest',
            ...(tokenEntry?.accountHandle ? { accountHandle: tokenEntry.accountHandle } : {}),
          },
          now()
        );
        profiles.set(targetUid, merged);
        sendJson(res, 200, { ok: true, profile: merged });
        return;
      }
    }

    // ==================== ROOM ROUTES ====================
    if (pathname.startsWith('/api/rooms')) {
      pruneExpiredRooms();

      if (method === 'POST' && pathname === '/api/rooms/create') {
        const parsed = await readJsonBody(req);
        if (!parsed.ok) {
          sendJson(res, 400, { ok: false, error: parsed.error });
          return;
        }

        let code = String(Math.floor(1000 + Math.random() * 9000));
        let attempts = 0;
        while (rooms.has(code) && attempts < 200) {
          code = String(Math.floor(1000 + Math.random() * 9000));
          attempts++;
        }

        const entry: ServerRoomEntry = {
          code,
          status: 'waiting',
          hostMeta: parsed.data.hostMeta as Record<string, unknown> | undefined,
          updatedAt: now(),
        };
        rooms.set(code, entry);
        sendJson(res, 200, { ok: true, room: entry });
        return;
      }

      const roomMatch = pathname.match(/^\/api\/rooms\/(\d{4})(\/[a-z]+)?$/);
      if (roomMatch) {
        const code = roomMatch[1];
        const sub = roomMatch[2] || '';
        const room = rooms.get(code);
        if (!room) {
          sendJson(res, 404, { ok: false, error: '房间号不存在或已过期' });
          return;
        }

        if (method === 'GET' && sub === '') {
          sendJson(res, 200, { ok: true, room });
          return;
        }

        if (method === 'DELETE' && sub === '') {
          rooms.delete(code);
          sendJson(res, 200, { ok: true, deleted: true });
          return;
        }

        if (method === 'POST' && sub === '/join') {
          const parsed = await readJsonBody(req);
          if (!parsed.ok) {
            sendJson(res, 400, { ok: false, error: parsed.error });
            return;
          }
          room.guestMeta = parsed.data.guestMeta as Record<string, unknown> | undefined;
          room.status = 'playing';
          room.updatedAt = now();
          sendJson(res, 200, { ok: true, room });
          return;
        }

        if (method === 'POST' && sub === '/state') {
          const parsed = await readJsonBody(req);
          if (!parsed.ok) {
            sendJson(res, 400, { ok: false, error: parsed.error });
            return;
          }
          if (parsed.data.gameState && typeof parsed.data.gameState === 'object') {
            room.gameState = parsed.data.gameState as Record<string, unknown>;
            room.status = 'playing';
            room.updatedAt = now();
          }
          sendJson(res, 200, { ok: true, room });
          return;
        }
      }
    }

    sendJson(res, 404, { ok: false, error: 'Unknown API endpoint' });
  };

  return {
    handler,
    pruneExpiredRooms,
    pruneExpiredTickets,
    getRoomCount: () => rooms.size,
    getProfileCount: () => profiles.size,
  };
}

export function createKtApiPlugin(options?: KtApiMiddlewareOptions): Plugin {
  const api = createKtApiMiddleware(options);

  const attach = (middlewares: {
    use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
  }) => {
    middlewares.use((req, res, next) => {
      void api.handler(req, res, next);
    });
  };

  return {
    name: 'kt-dual-platform-api-plugin',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}
