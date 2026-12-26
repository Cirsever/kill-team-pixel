import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_SESSION_STORAGE_KEY,
  ExternalHttpError,
  platform,
  type WebAudioLikeContext,
  type WxGlobalLike,
} from '../platform';

interface MutableGlobalScope {
  window?: unknown;
  document?: unknown;
  navigator?: unknown;
  localStorage?: unknown;
  fetch?: unknown;
  wx?: WxGlobalLike;
  GameGlobal?: Record<string, unknown>;
  AudioContext?: unknown;
  webkitAudioContext?: unknown;
  ResizeObserver?: unknown;
  __wxjs_environment?: string;
  __KT_API_BASE_URL__?: string;
  __KT_BOOT_ROOM_CODE__?: string;
  __KT_WX_MINIGAME_BRIDGE__?: unknown;
  __KT_STANDALONE_SINGLEFILE__?: boolean;
}

const savedGlobals: Record<string, PropertyDescriptor | undefined> = {};
const TRACKED_KEYS: Array<keyof MutableGlobalScope> = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'fetch',
  'wx',
  'GameGlobal',
  'AudioContext',
  'webkitAudioContext',
  'ResizeObserver',
  '__wxjs_environment',
  '__KT_API_BASE_URL__',
  '__KT_BOOT_ROOM_CODE__',
  '__KT_WX_MINIGAME_BRIDGE__',
  '__KT_STANDALONE_SINGLEFILE__',
];

function setGlobal<K extends keyof MutableGlobalScope>(key: K, value: MutableGlobalScope[K]): void {
  Object.defineProperty(globalThis, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function deleteGlobal<K extends keyof MutableGlobalScope>(key: K): void {
  if (key in globalThis) {
    Reflect.deleteProperty(globalThis, key);
  }
}

beforeEach(() => {
  for (const key of TRACKED_KEYS) {
    savedGlobals[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  }
  platform.storage.clearMemoryFallback();
  platform.auth.resetCachedSession();
  platform.audio.resetAudioForTest();
  deleteGlobal('wx');
  deleteGlobal('GameGlobal');
  deleteGlobal('__wxjs_environment');
  deleteGlobal('__KT_API_BASE_URL__');
  deleteGlobal('__KT_BOOT_ROOM_CODE__');
  deleteGlobal('__KT_WX_MINIGAME_BRIDGE__');
  deleteGlobal('__KT_STANDALONE_SINGLEFILE__');
});

afterEach(() => {
  for (const key of TRACKED_KEYS) {
    const desc = savedGlobals[key];
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      deleteGlobal(key);
    }
  }
  platform.storage.clearMemoryFallback();
  platform.auth.resetCachedSession();
  platform.audio.resetAudioForTest();
  vi.restoreAllMocks();
});

describe('platform.env', () => {
  it('detects web, web_standalone, wx_webview, and wx_minigame safely', () => {
    deleteGlobal('window');
    expect(platform.env.detectPlatformKind()).toBe('web');

    setGlobal('window', {
      location: { protocol: 'file:', search: '', pathname: '/index.html', origin: 'null', hash: '' },
    });
    expect(platform.env.detectPlatformKind()).toBe('web_standalone');
    expect(platform.env.isOfflineStandalone()).toBe(true);

    setGlobal('window', {
      location: {
        protocol: 'https:',
        search: '?wxEnv=miniprogram&capRight=104',
        pathname: '/index.html',
        origin: 'https://game.example.com',
        hash: '',
      },
    });
    expect(platform.env.detectPlatformKind()).toBe('wx_webview');
    expect(platform.env.isOfflineStandalone()).toBe(false);

    setGlobal('wx', { getStorageSync: () => '' });
    setGlobal('GameGlobal', {});
    expect(platform.env.detectPlatformKind()).toBe('wx_minigame');
  });

  it('reads runtime API base URL override without trailing slash', () => {
    setGlobal('__KT_API_BASE_URL__', 'https://api.killteam.example.com///');
    expect(platform.env.getApiBaseUrl()).toBe('https://api.killteam.example.com');
  });
});

describe('platform.storage', () => {
  it('normalizes empty string and undefined from wx.getStorageSync to null', () => {
    const backing = new Map<string, unknown>([
      ['empty_key', ''],
      ['undef_key', undefined],
      ['real_key', '{"gold":500}'],
    ]);

    setGlobal('GameGlobal', {});
    setGlobal('wx', {
      getStorageSync: (key: string) => backing.get(key),
      setStorageSync: (key: string, val: string) => {
        backing.set(key, val);
      },
      removeStorageSync: (key: string) => {
        backing.delete(key);
      },
    });

    expect(platform.storage.getItem('empty_key')).toBeNull();
    expect(platform.storage.getItem('undef_key')).toBeNull();
    expect(platform.storage.getItem('missing_key')).toBeNull();
    expect(platform.storage.getItem('real_key')).toBe('{"gold":500}');
    expect(platform.storage.getJson('empty_key', { gold: 200 })).toEqual({ gold: 200 });
    expect(platform.storage.getJson('real_key', { gold: 0 })).toEqual({ gold: 500 });

    platform.storage.setJson('saved', { level: 3 });
    expect(backing.get('saved')).toBe('{"level":3}');
    platform.storage.removeItem('saved');
    expect(backing.has('saved')).toBe(false);
  });

  it('falls back to in-memory Map when localStorage throws SecurityError', () => {
    setGlobal('localStorage', {
      getItem() {
        throw new Error('SecurityError: storage blocked');
      },
      setItem() {
        throw new Error('SecurityError: storage blocked');
      },
      removeItem() {
        throw new Error('SecurityError: storage blocked');
      },
    });

    expect(platform.storage.getItem('k1')).toBeNull();
    platform.storage.setItem('k1', 'v1');
    expect(platform.storage.getItem('k1')).toBe('v1');
    platform.storage.setJson('profile', { gold: 999 });
    expect(platform.storage.getJson('profile', { gold: 0 })).toEqual({ gold: 999 });
    platform.storage.removeItem('k1');
    expect(platform.storage.getItem('k1')).toBeNull();
  });
});

describe('platform.viewport', () => {
  it('computes safe area metrics and installs --kt-capsule-pad-right CSS vars from URL query', () => {
    const cssVars = new Map<string, string>();
    setGlobal('window', {
      innerWidth: 390,
      innerHeight: 844,
      location: {
        protocol: 'https:',
        search: '?wxEnv=miniprogram&safeTop=44&safeBottom=34&capTop=48&capBottom=80&capRight=104',
        pathname: '/',
        origin: 'https://game.example.com',
        hash: '',
      },
    });
    setGlobal('document', {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => cssVars.set(k, v),
        },
      },
    });

    const metrics = platform.viewport.installSafeAreaCssVars();
    expect(metrics).toEqual({
      safeTopPx: 44,
      safeBottomPx: 34,
      capsuleTopPx: 48,
      capsuleBottomPx: 80,
      capsulePadRightPx: 104,
    });
    expect(cssVars.get('--kt-safe-top')).toBe('44px');
    expect(cssVars.get('--kt-safe-bottom')).toBe('34px');
    expect(cssVars.get('--kt-capsule-pad-right')).toBe('104px');
    expect(cssVars.get('--kt-capsule-bar-h')).toBe('38px');

    // Partial WeChat query (?capRight=104&safeTop=44 without capTop/capBottom) still enforces >= 38px
    cssVars.clear();
    setGlobal('window', {
      innerWidth: 390,
      innerHeight: 844,
      location: {
        protocol: 'https:',
        search: '?wxEnv=miniprogram&safeTop=44&capRight=104',
        pathname: '/',
        origin: 'https://game.example.com',
        hash: '',
      },
    });
    platform.viewport.installSafeAreaCssVars();
    expect(cssVars.get('--kt-safe-top')).toBe('44px');
    expect(cssVars.get('--kt-capsule-pad-right')).toBe('104px');
    expect(cssVars.get('--kt-capsule-bar-h')).toBe('38px');

    // Desktop web (no capsule) keeps --kt-capsule-bar-h at 0px
    cssVars.clear();
    setGlobal('window', {
      innerWidth: 1440,
      innerHeight: 900,
      location: {
        protocol: 'https:',
        search: '',
        pathname: '/',
        origin: 'https://game.example.com',
        hash: '',
      },
    });
    platform.viewport.installSafeAreaCssVars();
    expect(cssVars.get('--kt-capsule-pad-right')).toBe('0px');
    expect(cssVars.get('--kt-capsule-bar-h')).toBe('0px');
  });

  it('computes capsulePadRightPx from native wx.getMenuButtonBoundingClientRect', () => {
    deleteGlobal('window');
    setGlobal('wx', {
      getWindowInfo: () => ({
        windowWidth: 375,
        windowHeight: 812,
        screenHeight: 812,
        safeArea: { top: 44, bottom: 778 },
      }),
      getMenuButtonBoundingClientRect: () => ({
        top: 48,
        bottom: 80,
        left: 281,
        right: 368,
        width: 87,
        height: 32,
      }),
    });

    const metrics = platform.viewport.getSafeAreaMetrics();
    // 375 - 281 + 8 = 102
    expect(metrics.capsulePadRightPx).toBe(102);
    expect(metrics.safeTopPx).toBe(44);
    expect(metrics.safeBottomPx).toBe(34);
  });

  it('falls back to window resize when ResizeObserver is unavailable and guards setPointerCapture', () => {
    deleteGlobal('ResizeObserver');
    const listeners = new Map<string, () => void>();
    setGlobal('window', {
      addEventListener: (ev: string, fn: () => void) => listeners.set(ev, fn),
      removeEventListener: (ev: string) => listeners.delete(ev),
    });

    const cb = vi.fn();
    const unsub = platform.viewport.observeResize(null, cb);
    expect(listeners.has('resize')).toBe(true);
    listeners.get('resize')?.();
    expect(cb).toHaveBeenCalledTimes(1);
    unsub();
    expect(listeners.has('resize')).toBe(false);

    const throwingTarget = {
      setPointerCapture() {
        throw new Error('Foldable device cancelled pointer');
      },
    } as unknown as EventTarget;
    expect(() => platform.viewport.trySetPointerCapture(throwingTarget, 1)).not.toThrow();
  });
});

describe('platform.audio & platform.share', () => {
  it('falls back to wx.createWebAudioContext and resumes suspended contexts', () => {
    deleteGlobal('AudioContext');
    deleteGlobal('webkitAudioContext');
    deleteGlobal('window');

    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const fakeCtx = {
      currentTime: 0,
      state: 'suspended',
      destination: {} as AudioNode,
      resume: resumeMock,
      createOscillator: () => ({}) as OscillatorNode,
      createGain: () => ({}) as GainNode,
    } satisfies WebAudioLikeContext;

    setGlobal('wx', {
      createWebAudioContext: () => fakeCtx,
    });

    const ctx = platform.audio.getContext();
    expect(ctx).toBe(fakeCtx);
    expect(resumeMock).toHaveBeenCalledTimes(1);
  });

  it('extracts ?room=XXXX invite code and posts KT_SHARE_ROOM in wx_webview', async () => {
    const postMessage = vi.fn();
    setGlobal('window', {
      location: {
        protocol: 'https:',
        search: '?wxEnv=miniprogram&room=4829',
        pathname: '/index.html',
        origin: 'https://game.example.com',
        hash: '',
      },
    });
    setGlobal('wx', {
      miniProgram: { postMessage },
    });

    expect(platform.share.getBootRoomInviteCode()).toBe('4829');
    const res = await platform.share.copyOrShareRoomInvite('4829');
    expect(res.copied).toBe(false);
    expect(res.message).toContain('4829');
    expect(postMessage).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'KT_SHARE_ROOM',
        roomCode: '4829',
      }),
    });
  });
});

describe('platform.apiClient & platform.auth', () => {
  it('returns offline result on file:// standalone without throwing', async () => {
    setGlobal('window', {
      location: {
        protocol: 'file:',
        search: '',
        pathname: '/kill-team-pixel-standalone.html',
        origin: 'null',
        hash: '',
      },
    });

    const res = await platform.apiClient.createRoom({ rosterId: 'sw_wolf_scouts' });
    expect(res.ok).toBe(false);
    expect(res.offline).toBe(true);
  });

  it('exchanges ?wxTicket=... on boot and immediately scrubs wxTicket from URL', async () => {
    const replaceState = vi.fn();
    setGlobal('window', {
      location: {
        protocol: 'https:',
        search: '?wxEnv=miniprogram&wxTicket=wxt_secret_123&room=7788',
        pathname: '/index.html',
        origin: 'https://game.example.com',
        hash: '#battle',
      },
      history: { replaceState },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ok: true,
          uid: 'wx_deadbeef12345678',
          authMode: 'wechat',
          token: 'kt_tok_wx_session',
        }),
    });
    setGlobal('fetch', fetchMock);

    const session = await platform.auth.bootstrapFromUrlOrWx();
    expect(session.uid).toBe('wx_deadbeef12345678');
    expect(session.authMode).toBe('wechat');
    expect(session.token).toBe('kt_tok_wx_session');

    // URL must no longer contain wxTicket while preserving room & wxEnv
    expect(replaceState).toHaveBeenCalledTimes(1);
    const cleanedUrl = String(replaceState.mock.calls[0][2]);
    expect(cleanedUrl).not.toContain('wxTicket');
    expect(cleanedUrl).toContain('room=7788');
    expect(cleanedUrl).toContain('wxEnv=miniprogram');

    // Persisted in platform storage
    const stored = platform.storage.getJson<{ uid?: string } | null>(
      AUTH_SESSION_STORAGE_KEY,
      null
    );
    expect(stored?.uid).toBe('wx_deadbeef12345678');

    // Logout resets cleanly to guest
    const guest = platform.auth.logoutToGuest();
    expect(guest.authMode).toBe('guest');
    expect(guest.uid.startsWith('guest_')).toBe(true);
  });

  it('throws structured ExternalHttpError from requestExternalJson on non-2xx responses', async () => {
    deleteGlobal('window');
    setGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: { message: 'Use max_completion_tokens' } }),
      })
    );

    await expect(
      platform.apiClient.requestExternalJson('https://api.example.com/v1/chat/completions', {
        method: 'POST',
        body: '{}',
      })
    ).rejects.toMatchObject({
      name: 'ExternalHttpError',
      status: 400,
    });

    try {
      await platform.apiClient.requestExternalJson('https://api.example.com/v1/chat/completions');
    } catch (err) {
      expect(err).toBeInstanceOf(ExternalHttpError);
    }
  });

  it('degrades seamlessly to local account vault when static host returns HTTP 403/405 on /api/auth/login and /api/profile/sync', async () => {
    setGlobal('window', {
      location: {
        protocol: 'https:',
        search: '',
        pathname: '/kill-team/',
        origin: 'https://static-sites.example.com',
        hash: '',
      },
    });

    // Simulate static host returning HTTP 403 HTML on /api/auth/login and HTTP 405 text on /api/profile/sync
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/api/auth/login')) {
        return {
          ok: false,
          status: 403,
          text: async () => '<html><body>403 Forbidden</body></html>',
        };
      }
      if (url.includes('/api/profile/sync')) {
        return {
          ok: false,
          status: 405,
          text: async () => 'Method Not Allowed',
        };
      }
      return {
        ok: false,
        status: 404,
        text: async () => 'Not Found',
      };
    });
    setGlobal('fetch', fetchMock);

    // 1. Register new account offline
    const regProfile = {
      schemaVersion: 2,
      uid: 'guest_first',
      authMode: 'guest',
      nickname: '芬里斯狼主',
      level: 3,
      xp: 120,
      gold: 450,
      unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos', 'sw_strike_pack'],
      ownedCosmeticIds: ['skin_default', 'skin_sw_frost_13th'],
      bootcampCompletedStages: ['bootcamp_1_stealth_move'],
      clearedPuzzles: ['puzzle_1'],
      updatedAt: 1000,
    };
    const regRes = await platform.auth.loginWebAccount('WolfLord', 'fenris2026', regProfile);
    expect(regRes.ok).toBe(true);
    expect(regRes.offline).toBe(true);
    expect(regRes.data?.session.authMode).toBe('web_account');
    expect(regRes.data?.session.accountHandle).toBe('WolfLord');
    expect(regRes.data?.session.uid).toMatch(/^acc_local_/);

    // 2. Wrong passcode must be rejected even offline
    const badPw = await platform.auth.loginWebAccount('WolfLord', 'wrongpass', regProfile);
    expect(badPw.ok).toBe(false);
    expect(badPw.error).toContain('通行口令');

    // 3. Local-vault session (acc_local_* with !session.token) resolves sync & fetch locally with ZERO network fetch calls
    fetchMock.mockClear();
    const updatedProfile = {
      ...regProfile,
      uid: regRes.data!.session.uid,
      authMode: 'web_account',
      accountHandle: 'WolfLord',
      gold: 880,
      bootcampCompletedStages: ['bootcamp_1_stealth_move', 'bootcamp_2_vantage_dice'],
      updatedAt: 2000,
    };
    const syncRes = await platform.auth.syncProfileToCloud(updatedProfile);
    expect(syncRes.ok).toBe(true);
    expect(syncRes.offline).toBe(true);
    expect(syncRes.data?.gold).toBe(880);
    expect(syncRes.data?.bootcampCompletedStages).toContain('bootcamp_2_vantage_dice');

    const loadedRes = await platform.auth.fetchCloudProfile<typeof updatedProfile>(
      regRes.data!.session.uid
    );
    expect(loadedRes.ok).toBe(true);
    expect(loadedRes.offline).toBe(true);
    expect(loadedRes.data?.gold).toBe(880);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // 3b. Tokenized or guest sync hitting HTTP 405 on static host also degrades cleanly without error
    platform.auth.logoutToGuest();
    const guestSyncRes = await platform.auth.syncProfileToCloud({
      ...regProfile,
      uid: 'guest_first',
      authMode: 'guest',
    });
    expect(guestSyncRes.ok).toBe(true);
    expect(guestSyncRes.offline).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 4. Re-login from another guest snapshot merges unlocks monotonically without losing prior progress
    platform.auth.logoutToGuest();
    const secondLocalProfile = {
      schemaVersion: 2,
      uid: 'guest_second',
      authMode: 'guest',
      nickname: '芬里斯狼主',
      level: 2,
      xp: 50,
      gold: 300,
      unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos', 'pm_bubonic'],
      ownedCosmeticIds: ['skin_default', 'pedestal_aquila_gold'],
      bootcampCompletedStages: ['bootcamp_3_melee_objective'],
      clearedPuzzles: ['puzzle_2'],
      updatedAt: 3000,
    };
    const reloginRes = await platform.auth.loginWebAccount(
      'wolflord',
      'fenris2026',
      secondLocalProfile
    );
    expect(reloginRes.ok).toBe(true);
    expect(reloginRes.offline).toBe(true);
    expect(reloginRes.data?.session.uid).toBe(regRes.data?.session.uid);
    expect(reloginRes.data?.profile?.level).toBe(3);
    expect(reloginRes.data?.profile?.gold).toBe(880);
    expect(reloginRes.data?.profile?.unlockedRosterIds).toEqual(
      expect.arrayContaining(['sw_strike_pack', 'pm_bubonic'])
    );
    expect(reloginRes.data?.profile?.ownedCosmeticIds).toEqual(
      expect.arrayContaining(['skin_sw_frost_13th', 'pedestal_aquila_gold'])
    );
    expect(reloginRes.data?.profile?.bootcampCompletedStages).toEqual(
      expect.arrayContaining([
        'bootcamp_1_stealth_move',
        'bootcamp_2_vantage_dice',
        'bootcamp_3_melee_objective',
      ])
    );

    // 5. Explicit JSON API error (401 from real server) is NOT treated as offline fallback
    setGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ ok: false, error: '通行口令错误，请重试' }),
      })
    );
    const serverErr = await platform.auth.loginWebAccount('WolfLord', 'wrong_server', regProfile);
    expect(serverErr.ok).toBe(false);
    expect(serverErr.offline).toBeFalsy();
    expect(serverErr.error).toContain('通行口令错误');
  });

  it('short-circuits /api/* requests on *.github.io with empty API base URL (0 fetch calls) and logs in via local vault', async () => {
    setGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'cirsever.github.io',
        search: '',
        pathname: '/kill-team-pixel/',
        origin: 'https://cirsever.github.io',
        hash: '',
      },
    });
    expect(platform.env.isStaticPagesHostWithoutApi()).toBe(true);

    const fetchMock = vi.fn().mockRejectedValue(new Error('Should not call fetch on *.github.io'));
    setGlobal('fetch', fetchMock);

    const guestProfile = {
      schemaVersion: 2,
      uid: 'guest_gh_pages',
      authMode: 'guest',
      nickname: 'GitHubPages测试员',
      level: 1,
      xp: 0,
      gold: 200,
      unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos'],
      ownedCosmeticIds: ['skin_default'],
      updatedAt: 1000,
    };

    const loginRes = await platform.auth.loginWebAccount('PagesWolf', 'fenris2026', guestProfile);
    expect(loginRes.ok).toBe(true);
    expect(loginRes.offline).toBe(true);
    expect(loginRes.data?.session.authMode).toBe('web_account');
    expect(loginRes.data?.session.accountHandle).toBe('PagesWolf');
    expect(loginRes.data?.session.uid).toMatch(/^acc_local_/);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // Direct /api/* call also short-circuits cleanly without calling fetch
    const roomRes = await platform.apiClient.createRoom({ rosterId: 'sw_wolf_scouts' });
    expect(roomRes.ok).toBe(false);
    expect(roomRes.offline).toBe(true);
    expect(roomRes.error).toBe('Static host local mode');
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // When explicit API base URL is configured, isStaticPagesHostWithoutApi() returns false
    setGlobal('__KT_API_BASE_URL__', 'https://api.example.com');
    expect(platform.env.isStaticPagesHostWithoutApi()).toBe(false);
  });

  it('short-circuits /api/* with 0 fetch calls in standalone single-file mode on generic static HTTP hosts (BUG-W7-01)', async () => {
    // 1. Standalone single-file boot flag on generic static host (even when served as /index.html on 127.0.0.1:4174)
    setGlobal('__KT_STANDALONE_SINGLEFILE__', true);
    setGlobal('window', {
      __KT_STANDALONE_SINGLEFILE__: true,
      location: {
        protocol: 'http:',
        hostname: '127.0.0.1',
        search: '',
        pathname: '/index.html',
        origin: 'http://127.0.0.1:4174',
        hash: '',
      },
    });
    expect(platform.env.isStaticPagesHostWithoutApi()).toBe(true);

    const fetchMock = vi
      .fn()
      .mockRejectedValue(new Error('Should NOT issue any network fetch in standalone single-file mode'));
    setGlobal('fetch', fetchMock);

    const guestProfile = {
      schemaVersion: 2,
      uid: 'guest_standalone',
      authMode: 'guest',
      nickname: '离线单文件指挥官',
      level: 2,
      xp: 40,
      gold: 350,
      unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos'],
      ownedCosmeticIds: ['skin_default'],
      updatedAt: 2000,
    };

    const syncRes = await platform.auth.syncProfileToCloud(guestProfile);
    expect(syncRes.ok).toBe(true);
    expect(syncRes.offline).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    const loginRes = await platform.auth.loginWebAccount('SoloOps', 'fenris2026', guestProfile);
    expect(loginRes.ok).toBe(true);
    expect(loginRes.offline).toBe(true);
    expect(loginRes.data?.session.uid).toMatch(/^acc_local_/);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // 2. Even without the boot flag, non-index standalone *.html pathname on static HTTP short-circuits cleanly
    deleteGlobal('__KT_STANDALONE_SINGLEFILE__');
    setGlobal('window', {
      location: {
        protocol: 'http:',
        hostname: '127.0.0.1',
        search: '',
        pathname: '/kill-team-pixel-standalone.html',
        origin: 'http://127.0.0.1:4174',
        hash: '',
      },
    });
    expect(platform.env.isStaticPagesHostWithoutApi()).toBe(true);
    const roomRes = await platform.apiClient.createRoom({ rosterId: 'aod_intercession' });
    expect(roomRes.ok).toBe(false);
    expect(roomRes.offline).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // 3. Explicit __KT_API_BASE_URL__ override still enables remote API in standalone single-file mode
    setGlobal('__KT_STANDALONE_SINGLEFILE__', true);
    setGlobal('__KT_API_BASE_URL__', 'https://api.killteam.example.com');
    expect(platform.env.isStaticPagesHostWithoutApi()).toBe(false);
  });
});
