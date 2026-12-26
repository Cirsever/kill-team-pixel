import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = process.cwd();

interface VmModuleResult {
  exports: Record<string, unknown>;
  context: vm.Context;
}

function loadCommonJsInVm(
  relPath: string,
  sandboxGlobals: Record<string, unknown>
): VmModuleResult {
  const absPath = path.join(REPO_ROOT, relPath);
  const code = fs.readFileSync(absPath, 'utf8');
  const dir = path.dirname(absPath);

  const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
  const context = vm.createContext({
    console,
    Promise,
    Map,
    Set,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
    ...sandboxGlobals,
  });

  const localRequire = (specifier: string): unknown => {
    const resolved = path.resolve(dir, specifier);
    const childCode = fs.readFileSync(resolved, 'utf8');
    const childModule: { exports: Record<string, unknown> } = { exports: {} };
    const childWrapper = `(function(exports, require, module, __filename, __dirname) {\n${childCode}\n})`;
    const childFn = vm.runInContext(childWrapper, context, { filename: resolved }) as (
      e: Record<string, unknown>,
      r: (s: string) => unknown,
      m: { exports: Record<string, unknown> },
      f: string,
      d: string
    ) => void;
    childFn(childModule.exports, localRequire, childModule, resolved, path.dirname(resolved));
    return childModule.exports;
  };

  const wrapper = `(function(exports, require, module, __filename, __dirname) {\n${code}\n})`;
  const fn = vm.runInContext(wrapper, context, { filename: absPath }) as (
    e: Record<string, unknown>,
    r: (s: string) => unknown,
    m: { exports: Record<string, unknown> },
    f: string,
    d: string
  ) => void;
  fn(moduleObj.exports, localRequire, moduleObj, absPath, dir);

  return { exports: moduleObj.exports, context };
}

describe('Wave 5 — WeChat Mini-Program & Mini-Game Native Shell VM Sandbox Suite', () => {
  it('executes wechat-miniprogram/utils/safeArea.js inside node:vm and computes capsule geometry & query accurately', () => {
    const wxMock = {
      getWindowInfo: () => ({
        windowWidth: 390,
        windowHeight: 844,
        screenHeight: 844,
        statusBarHeight: 44,
        safeArea: { top: 44, bottom: 810 },
      }),
      getMenuButtonBoundingClientRect: () => ({
        top: 48,
        bottom: 80,
        left: 294,
        right: 381,
        width: 87,
        height: 32,
      }),
    };

    const { exports } = loadCommonJsInVm('wechat-miniprogram/utils/safeArea.js', { wx: wxMock });
    const getSafeAreaMetrics = exports.getSafeAreaMetrics as () => {
      safeTop: number;
      safeBottom: number;
      capTop: number;
      capBottom: number;
      capRight: number;
    };
    const buildSafeAreaQuery = exports.buildSafeAreaQuery as (m?: unknown) => string;

    const metrics = getSafeAreaMetrics();
    // capRight = 390 - 294 + 8 = 104, safeBottom = 844 - 810 = 34
    expect(metrics).toEqual({
      safeTop: 44,
      safeBottom: 34,
      capTop: 48,
      capBottom: 80,
      capRight: 104,
    });
    expect(buildSafeAreaQuery(metrics)).toBe(
      'safeTop=44&safeBottom=34&capTop=48&capBottom=80&capRight=104'
    );

    // Fallback path when getWindowInfo throws and getSystemInfoSync provides iPhone SE metrics
    const fallbackWx = {
      getWindowInfo: () => {
        throw new Error('unsupported');
      },
      getSystemInfoSync: () => ({
        windowWidth: 375,
        windowHeight: 667,
        screenHeight: 667,
        statusBarHeight: 20,
        safeArea: { top: 20, bottom: 667 },
      }),
      getMenuButtonBoundingClientRect: () => ({
        top: 24,
        bottom: 56,
        left: 281,
        right: 368,
        width: 87,
        height: 32,
      }),
    };
    const fallbackMod = loadCommonJsInVm('wechat-miniprogram/utils/safeArea.js', { wx: fallbackWx });
    const fallbackMetrics = (fallbackMod.exports.getSafeAreaMetrics as () => Record<string, number>)();
    expect(fallbackMetrics).toEqual({
      safeTop: 20,
      safeBottom: 0,
      capTop: 24,
      capBottom: 56,
      capRight: 102,
    });
  });

  it('executes wechat-miniprogram/utils/auth.js inside node:vm for wx.login -> wxTicket exchange and offline degradation', async () => {
    const requestCalls: Array<{ url: string; method: string; data: Record<string, unknown> }> = [];
    const wxSuccess = {
      login: ({ success }: { success: (res: { code: string }) => void }) => {
        success({ code: 'wx_js_code_2026' });
      },
      request: (opts: {
        url: string;
        method: string;
        data: Record<string, unknown>;
        success: (resp: { statusCode: number; data: Record<string, unknown> }) => void;
      }) => {
        requestCalls.push({ url: opts.url, method: opts.method, data: opts.data });
        opts.success({
          statusCode: 200,
          data: { ok: true, wxTicket: 'wxt_vm_ticket_abc123', uid: 'wx_0011223344556677' },
        });
      },
    };

    const { exports } = loadCommonJsInVm('wechat-miniprogram/utils/auth.js', { wx: wxSuccess });
    const requestWxTicket = exports.requestWxTicket as (
      base: string
    ) => Promise<{ ok: boolean; wxTicket: string; uid: string; offlineMode: boolean; error?: string }>;

    const okRes = await requestWxTicket('https://api.killteam.example.com///');
    expect(okRes).toEqual({
      ok: true,
      wxTicket: 'wxt_vm_ticket_abc123',
      uid: 'wx_0011223344556677',
      offlineMode: false,
    });
    expect(requestCalls).toHaveLength(1);
    expect(requestCalls[0].url).toBe('https://api.killteam.example.com/api/auth/wx-login');
    expect(requestCalls[0].method).toBe('POST');
    expect(requestCalls[0].data.code).toBe('wx_js_code_2026');

    // Network failure degrades gracefully to offlineMode without rejecting
    const wxFail = {
      login: ({ success }: { success: (res: { code: string }) => void }) => {
        success({ code: 'wx_js_code_fail' });
      },
      request: (opts: { fail: (err: { errMsg: string }) => void }) => {
        opts.fail({ errMsg: 'request:fail timeout' });
      },
    };
    const failMod = loadCommonJsInVm('wechat-miniprogram/utils/auth.js', { wx: wxFail });
    const failReq = failMod.exports.requestWxTicket as typeof requestWxTicket;
    const offlineRes = await failReq('https://api.killteam.example.com');
    expect(offlineRes.ok).toBe(false);
    expect(offlineRes.offlineMode).toBe(true);
    expect(offlineRes.wxTicket).toBe('');
    expect(offlineRes.error).toContain('timeout');
  });

  it('executes wechat-miniprogram/pages/game/index.js inside node:vm for <web-view> URL assembly, KT_SHARE_ROOM caching & onShareAppMessage', async () => {
    let capturedPageDef: Record<string, unknown> | null = null;
    const appState = {
      globalData: {
        h5EntryUrl: 'https://killteam.example.com/index.html',
        safeArea: null as null | Record<string, number>,
        authPromise: Promise.resolve({
          ok: true,
          wxTicket: 'wxt_page_ticket_999',
          uid: 'wx_page_uid',
          offlineMode: false,
        }),
        latestRoomCode: '',
      },
      refreshAuthTicket: () =>
        Promise.resolve({
          ok: false,
          wxTicket: '',
          uid: '',
          offlineMode: true,
        }),
    };

    const wxMock = {
      getWindowInfo: () => ({
        windowWidth: 390,
        windowHeight: 844,
        screenHeight: 844,
        statusBarHeight: 44,
        safeArea: { top: 44, bottom: 810 },
      }),
      getMenuButtonBoundingClientRect: () => ({
        top: 48,
        bottom: 80,
        left: 294,
        right: 381,
        width: 87,
        height: 32,
      }),
    };

    loadCommonJsInVm('wechat-miniprogram/pages/game/index.js', {
      wx: wxMock,
      getApp: () => appState,
      Page: (def: Record<string, unknown>) => {
        capturedPageDef = def;
      },
    });

    expect(capturedPageDef).not.toBeNull();

    // Instantiate a Mini-Program Page instance with setData semantics
    const pageInstance: Record<string, unknown> = {
      ...capturedPageDef!,
      data: { ...(capturedPageDef!.data as Record<string, unknown>) },
      setData(patch: Record<string, unknown>) {
        Object.assign(this.data as Record<string, unknown>, patch);
      },
    };

    // 1. onLoad with boot room 4829 builds full web-view URL
    (pageInstance.onLoad as (opts: { room?: string }) => void)({ room: '4829' });
    await Promise.resolve();
    await Promise.resolve();

    const dataAfterLoad = pageInstance.data as {
      webViewUrl: string;
      loading: boolean;
      loadError: boolean;
      latestRoomCode: string;
    };
    expect(dataAfterLoad.loading).toBe(false);
    expect(dataAfterLoad.loadError).toBe(false);
    expect(dataAfterLoad.latestRoomCode).toBe('4829');
    expect(dataAfterLoad.webViewUrl).toContain('https://killteam.example.com/index.html?');
    expect(dataAfterLoad.webViewUrl).toContain('wxEnv=miniprogram');
    expect(dataAfterLoad.webViewUrl).toContain('wxTicket=wxt_page_ticket_999');
    expect(dataAfterLoad.webViewUrl).toContain('capRight=104');
    expect(dataAfterLoad.webViewUrl).toContain('safeTop=44');
    expect(dataAfterLoad.webViewUrl).toContain('room=4829');

    // 2. Receive KT_SHARE_ROOM postMessage from H5 web-view -> updates latestRoomCode & onShareAppMessage path
    (
      pageInstance.onWebViewMessage as (ev: {
        detail: { data: Array<Record<string, unknown>> };
      }) => void
    )({
      detail: {
        data: [
          { type: 'KT_NOISE', roomCode: '1111' },
          { type: 'KT_SHARE_ROOM', roomCode: '7391', title: '来战房间 7391！' },
        ],
      },
    });

    expect(appState.globalData.latestRoomCode).toBe('7391');
    const sharePayload = (
      pageInstance.onShareAppMessage as () => { title: string; path: string }
    )();
    expect(sharePayload.path).toBe('/pages/game/index?room=7391');
    expect(sharePayload.title).toBe('来战房间 7391！');

    // 3. Retry triggers forceRefreshTicket offline fallback -> offlineMode=1 without wxTicket
    (pageInstance.onRetryLoad as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    const retryUrl = (pageInstance.data as { webViewUrl: string }).webViewUrl;
    expect(retryUrl).toContain('offlineMode=1');
    expect(retryUrl).not.toContain('wxTicket=');
    expect(retryUrl).toContain('room=7391');
  });

  it('executes wechat-minigame/adapter/weapp-bridge.js inside node:vm for storage normalization and Canvas/Audio/Share bridges', () => {
    const backingStore = new Map<string, unknown>([
      ['empty_val', ''],
      ['undef_val', undefined],
      ['json_val', '{"gold":777}'],
    ]);
    let shareCallback: (() => { title: string; query: string }) | null = null;
    const offscreenCalls: Array<{ type: string; width: number; height: number }> = [];
    const mainCanvasToken = { kind: 'wx-main-canvas' };
    const audioCtxToken = { kind: 'wx-webaudio-ctx' };

    const gameGlobal: Record<string, unknown> = {};
    const wxMock = {
      getWindowInfo: () => ({
        windowWidth: 390,
        windowHeight: 844,
        screenHeight: 844,
        safeArea: { top: 44, bottom: 810 },
      }),
      getMenuButtonBoundingClientRect: () => ({
        top: 48,
        bottom: 80,
        left: 294,
        right: 381,
        width: 87,
        height: 32,
      }),
      getStorageSync: (k: string) => (backingStore.has(k) ? backingStore.get(k) : ''),
      setStorageSync: (k: string, v: string) => {
        if (k === 'quota_fail') {
          throw new Error('storage full');
        }
        backingStore.set(k, v);
      },
      removeStorageSync: (k: string) => {
        backingStore.delete(k);
      },
      createCanvas: () => mainCanvasToken,
      createOffscreenCanvas: (opts: { type: string; width: number; height: number }) => {
        offscreenCalls.push(opts);
        return { kind: 'wx-offscreen-canvas', ...opts };
      },
      createWebAudioContext: () => audioCtxToken,
      getLaunchOptionsSync: () => ({ query: { room: '6042' } }),
      showShareMenu: () => {},
      onShareAppMessage: (cb: () => { title: string; query: string }) => {
        shareCallback = cb;
      },
    };

    const { exports } = loadCommonJsInVm('wechat-minigame/adapter/weapp-bridge.js', {
      wx: wxMock,
      GameGlobal: gameGlobal,
    });

    expect(exports.runtime).toBe('wx_minigame');
    expect(gameGlobal.__KT_WX_MINIGAME_BRIDGE__).toBe(exports);

    // Storage empty-string normalization & memory fallback on throw
    const storage = exports.storage as {
      getItem: (k: string) => string | null;
      setItem: (k: string, v: string) => void;
      removeItem: (k: string) => void;
    };
    expect(storage.getItem('empty_val')).toBeNull();
    expect(storage.getItem('undef_val')).toBeNull();
    expect(storage.getItem('missing_key')).toBeNull();
    expect(storage.getItem('json_val')).toBe('{"gold":777}');

    storage.setItem('new_key', 'abc');
    expect(storage.getItem('new_key')).toBe('abc');
    storage.removeItem('new_key');
    expect(storage.getItem('new_key')).toBeNull();

    storage.setItem('quota_fail', 'in_mem_ok');
    expect(storage.getItem('quota_fail')).toBe('in_mem_ok');

    // Canvas, OffscreenCanvas & WebAudio bridges
    expect((exports.createMainCanvas as () => unknown)()).toBe(mainCanvasToken);
    const offscreen = (exports.createOffscreenCanvas as (w: number, h: number) => Record<string, unknown>)(
      256.8,
      128.4
    );
    expect(offscreenCalls).toEqual([{ type: '2d', width: 256, height: 128 }]);
    expect(offscreen.width).toBe(256);
    expect((exports.createWebAudioContext as () => unknown)()).toBe(audioCtxToken);

    // Safe area, boot room code & share handler
    const safe = (exports.getSafeAreaMetrics as () => Record<string, number>)();
    expect(safe.safeTopPx).toBe(44);
    expect(safe.safeBottomPx).toBe(34);
    expect(safe.capsulePadRightPx).toBe(104);

    const bootRoom = (exports.getBootRoomCode as () => string | null)();
    expect(bootRoom).toBe('6042');
    expect(gameGlobal.__KT_BOOT_ROOM_CODE__).toBe('6042');

    (exports.registerShareHandler as (fn: () => { title: string; query: string }) => void)(() => ({
      title: '小游戏对战邀请',
      query: 'room=6042',
    }));
    expect(shareCallback).not.toBeNull();
    expect(shareCallback!()).toEqual({ title: '小游戏对战邀请', query: 'room=6042' });
  });
});
