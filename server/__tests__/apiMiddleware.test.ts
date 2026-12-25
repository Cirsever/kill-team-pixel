import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createKtApiMiddleware,
  mergeServerProfiles,
  type KtApiMiddlewareInstance,
  type KtApiMiddlewareOptions,
  type ServerProfileRecord,
} from '../apiMiddleware.ts';

interface RunningTestServer {
  baseUrl: string;
  api: KtApiMiddlewareInstance;
  close: () => Promise<void>;
}

const activeServers: RunningTestServer[] = [];

async function startTestServer(options?: KtApiMiddlewareOptions): Promise<RunningTestServer> {
  const api = createKtApiMiddleware(options);
  const server = http.createServer((req, res) => {
    void api.handler(req, res, () => {
      res.statusCode = 404;
      res.end('NOT_FOUND');
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }

  const entry: RunningTestServer = {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    api,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
  activeServers.push(entry);
  return entry;
}

async function jsonRequest<T = Record<string, unknown>>(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: unknown,
  token?: string
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

function measureDirBytes(dirPath: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += measureDirBytes(full);
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await srv.close();
    }
  }
});

describe('server/apiMiddleware auth, profile merge, and rooms', () => {
  it('issues and reuses guest sessions via POST /api/auth/guest', async () => {
    const { baseUrl } = await startTestServer();
    const first = await jsonRequest<{ ok: boolean; uid: string; authMode: string; token: string }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { nickname: '芬里斯新兵' }
    );
    expect(first.status).toBe(200);
    expect(first.data.ok).toBe(true);
    expect(first.data.authMode).toBe('guest');
    expect(first.data.uid.startsWith('guest_')).toBe(true);
    expect(first.data.token.startsWith('kt_tok_')).toBe(true);

    const renewed = await jsonRequest<{ ok: boolean; uid: string; token: string }>(
      baseUrl,
      'POST',
      '/api/auth/guest',
      { clientUid: first.data.uid }
    );
    expect(renewed.status).toBe(200);
    expect(renewed.data.uid).toBe(first.data.uid);
    expect(renewed.data.token).not.toBe(first.data.token);
  });

  it('registers & authenticates web accounts with scrypt hash and preserves guest progress via monotonic union merge', async () => {
    const { baseUrl } = await startTestServer();

    // 1. Auto-register with initial cloud state
    const reg = await jsonRequest<{
      ok: boolean;
      uid: string;
      authMode: string;
      token: string;
      profile: ServerProfileRecord;
    }>(baseUrl, 'POST', '/api/auth/login', {
      handle: 'fenris_lord',
      passcode: 'russ-40k-pass',
      localProfile: {
        uid: 'guest_alpha',
        level: 2,
        xp: 40,
        gold: 350,
        unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos', 'pm_bubonic'],
        ownedCosmeticIds: ['skin_default', 'skin_sw_frost_13th'],
        bootcampCompletedStages: ['bootcamp_1_stealth_move'],
        clearedPuzzles: ['puzzle_1'],
        updatedAt: 1000,
      },
    });

    expect(reg.status).toBe(200);
    expect(reg.data.ok).toBe(true);
    expect(reg.data.authMode).toBe('web_account');
    expect(reg.data.uid.startsWith('acc_')).toBe(true);

    // 2. Reject wrong passcode with 401
    const wrongPass = await jsonRequest<{ ok: boolean; error: string }>(
      baseUrl,
      'POST',
      '/api/auth/login',
      {
        handle: 'fenris_lord',
        passcode: 'wrong-passcode',
      }
    );
    expect(wrongPass.status).toBe(401);
    expect(wrongPass.data.ok).toBe(false);

    // 3. Login from another device carrying different guest progress -> monotonic union merge!
    const loginMerge = await jsonRequest<{
      ok: boolean;
      uid: string;
      token: string;
      profile: ServerProfileRecord;
    }>(baseUrl, 'POST', '/api/auth/login', {
      handle: 'FENRIS_LORD',
      passcode: 'russ-40k-pass',
      localProfile: {
        uid: 'guest_beta',
        level: 3,
        xp: 25,
        gold: 900,
        unlockedRosterIds: ['aod_intercession', 'sw_strike_pack'],
        ownedCosmeticIds: ['skin_default', 'pedestal_aquila_gold'],
        bootcampCompletedStages: ['bootcamp_2_vantage_dice', 'bootcamp_3_melee_objective'],
        clearedPuzzles: ['puzzle_2'],
        updatedAt: 2000,
      },
    });

    expect(loginMerge.status).toBe(200);
    expect(loginMerge.data.uid).toBe(reg.data.uid);
    const merged = loginMerge.data.profile;
    expect(merged.level).toBe(3);
    expect(merged.xp).toBe(25);
    expect(merged.gold).toBe(900);
    expect(merged.unlockedRosterIds).toEqual(
      expect.arrayContaining([
        'aod_intercession',
        'sw_wolf_scouts',
        'ork_kommandos',
        'pm_bubonic',
        'sw_strike_pack',
      ])
    );
    expect(merged.ownedCosmeticIds).toEqual(
      expect.arrayContaining(['skin_default', 'skin_sw_frost_13th', 'pedestal_aquila_gold'])
    );
    expect(merged.bootcampCompletedStages).toEqual(
      expect.arrayContaining([
        'bootcamp_1_stealth_move',
        'bootcamp_2_vantage_dice',
        'bootcamp_3_melee_objective',
      ])
    );
    expect(merged.clearedPuzzles).toEqual(expect.arrayContaining(['puzzle_1', 'puzzle_2']));

    // 4. Protected profile endpoint requires matching Bearer token
    const unauthGet = await jsonRequest(baseUrl, 'GET', `/api/profile/${reg.data.uid}`);
    expect(unauthGet.status).toBe(401);

    const authGet = await jsonRequest<{ ok: boolean; profile: ServerProfileRecord }>(
      baseUrl,
      'GET',
      `/api/profile/${reg.data.uid}`,
      undefined,
      loginMerge.data.token
    );
    expect(authGet.status).toBe(200);
    expect(authGet.data.profile.gold).toBe(900);
  });

  it('enforces one-time 60s wxTicket exchange and blocks replay & expiry', async () => {
    let fakeNow = 1_700_000_000_000;
    const { baseUrl } = await startTestServer({ now: () => fakeNow });

    // 1. Issue ticket via wx-login
    const wxLogin = await jsonRequest<{
      ok: boolean;
      wxTicket: string;
      expiresIn: number;
      uid: string;
    }>(baseUrl, 'POST', '/api/auth/wx-login', { code: 'wx_code_alpha_001' });

    expect(wxLogin.status).toBe(200);
    expect(wxLogin.data.ok).toBe(true);
    expect(wxLogin.data.expiresIn).toBe(60);
    expect(wxLogin.data.uid.startsWith('wx_')).toBe(true);
    expect(wxLogin.data.wxTicket.startsWith('wxt_')).toBe(true);

    // 2. First exchange succeeds and merges guest profile
    const exchange1 = await jsonRequest<{
      ok: boolean;
      uid: string;
      authMode: string;
      token: string;
      profile: ServerProfileRecord;
    }>(baseUrl, 'POST', '/api/auth/wx-ticket-exchange', {
      wxTicket: wxLogin.data.wxTicket,
      localProfile: {
        uid: 'guest_local_1',
        level: 4,
        xp: 70,
        gold: 640,
        unlockedRosterIds: ['sw_wolf_scouts'],
        bootcampCompletedStages: ['bootcamp_1_stealth_move'],
      },
    });

    expect(exchange1.status).toBe(200);
    expect(exchange1.data.authMode).toBe('wechat');
    expect(exchange1.data.uid).toBe(wxLogin.data.uid);
    expect(exchange1.data.profile.gold).toBe(640);

    // 3. Replay attempt with the SAME wxTicket MUST be rejected
    const replay = await jsonRequest<{ ok: boolean; error: string }>(
      baseUrl,
      'POST',
      '/api/auth/wx-ticket-exchange',
      { wxTicket: wxLogin.data.wxTicket }
    );
    expect(replay.status).toBe(401);
    expect(replay.data.ok).toBe(false);

    // 4. Second ticket expires after 60s TTL
    const wxLogin2 = await jsonRequest<{ ok: boolean; wxTicket: string; uid: string }>(
      baseUrl,
      'POST',
      '/api/auth/wx-login',
      { code: 'wx_code_alpha_001' }
    );
    expect(wxLogin2.data.uid).toBe(wxLogin.data.uid);

    fakeNow += 61_000;
    const expired = await jsonRequest<{ ok: boolean; error: string }>(
      baseUrl,
      'POST',
      '/api/auth/wx-ticket-exchange',
      { wxTicket: wxLogin2.data.wxTicket }
    );
    expect(expired.status).toBe(401);
    expect(expired.data.ok).toBe(false);
  });

  it('supports /api/rooms/* CRUD lifecycle and prunes rooms inactive > 2 hours', async () => {
    let fakeNow = 1_700_000_000_000;
    const { baseUrl, api } = await startTestServer({ now: () => fakeNow });

    // Create room
    const created = await jsonRequest<{ ok: boolean; room: { code: string; status: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/create',
      { hostMeta: { rosterId: 'sw_wolf_scouts', killzoneId: 'volkus' } }
    );
    expect(created.status).toBe(200);
    const code = created.data.room.code;
    expect(code).toMatch(/^\d{4}$/);
    expect(created.data.room.status).toBe('waiting');

    // Join room
    const joined = await jsonRequest<{
      ok: boolean;
      room: { code: string; status: string; guestMeta?: { rosterId: string } };
    }>(baseUrl, 'POST', `/api/rooms/${code}/join`, {
      guestMeta: { rosterId: 'ork_kommandos' },
    });
    expect(joined.status).toBe(200);
    expect(joined.data.room.status).toBe('playing');
    expect(joined.data.room.guestMeta?.rosterId).toBe('ork_kommandos');

    // Push state
    const pushed = await jsonRequest<{
      ok: boolean;
      room: { gameState?: { stateVersion: number } };
    }>(baseUrl, 'POST', `/api/rooms/${code}/state`, {
      gameState: { stateVersion: 7, turningPoint: 2 },
    });
    expect(pushed.status).toBe(200);
    expect(pushed.data.room.gameState?.stateVersion).toBe(7);

    // Fetch room with cache-busting query string
    const fetched = await jsonRequest<{
      ok: boolean;
      room: { code: string; gameState?: { stateVersion: number } };
    }>(baseUrl, 'GET', `/api/rooms/${code}?_t=123`);
    expect(fetched.status).toBe(200);
    expect(fetched.data.room.gameState?.stateVersion).toBe(7);

    // Advance clock > 2 hours -> room automatically pruned on next request
    fakeNow += 2 * 60 * 60 * 1000 + 5_000;
    const afterExpiry = await jsonRequest<{ ok: boolean; error: string }>(
      baseUrl,
      'GET',
      `/api/rooms/${code}`
    );
    expect(afterExpiry.status).toBe(404);
    expect(api.getRoomCount()).toBe(0);
  });

  it('merges same-account legitimate gold spending without reverting new unlocks', () => {
    const existing: ServerProfileRecord = {
      uid: 'acc_same',
      level: 5,
      xp: 120,
      gold: 800,
      unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos'],
      ownedCosmeticIds: ['skin_default'],
      updatedAt: 1000,
    };
    const afterPurchase: ServerProfileRecord = {
      uid: 'acc_same',
      level: 5,
      xp: 120,
      gold: 200,
      unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos', 'sw_strike_pack'],
      ownedCosmeticIds: ['skin_default'],
      updatedAt: 2000,
    };

    const merged = mergeServerProfiles(existing, afterPurchase);
    expect(merged.unlockedRosterIds).toContain('sw_strike_pack');
    expect(merged.gold).toBe(200);
  });

  it('ships valid WeChat Mini-Program (< 120 KB) and Mini-Game shells', () => {
    const rootDir = process.cwd();
    const mpDir = path.join(rootDir, 'wechat-miniprogram');
    const mgDir = path.join(rootDir, 'wechat-minigame');

    const mpBytes = measureDirBytes(mpDir);
    expect(mpBytes).toBeGreaterThan(500);
    expect(mpBytes).toBeLessThan(120 * 1024);

    const mpProject = JSON.parse(
      fs.readFileSync(path.join(mpDir, 'project.config.json'), 'utf8')
    ) as { compileType?: string };
    const mpApp = JSON.parse(fs.readFileSync(path.join(mpDir, 'app.json'), 'utf8')) as {
      pages?: string[];
      window?: { navigationStyle?: string };
    };
    expect(mpProject.compileType).toBe('miniprogram');
    expect(mpApp.pages).toContain('pages/game/index');
    expect(mpApp.window?.navigationStyle).toBe('custom');

    const mgProject = JSON.parse(
      fs.readFileSync(path.join(mgDir, 'project.config.json'), 'utf8')
    ) as { compileType?: string };
    const mgGame = JSON.parse(fs.readFileSync(path.join(mgDir, 'game.json'), 'utf8')) as {
      deviceOrientation?: string;
    };
    expect(mgProject.compileType).toBe('game');
    expect(mgGame.deviceOrientation).toBe('portrait');
  });
});
