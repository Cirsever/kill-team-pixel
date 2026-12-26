import type { RuntimePlatformKind, WxGlobalLike } from './types';

interface PlatformGlobalScope {
  wx?: WxGlobalLike;
  GameGlobal?: Record<string, unknown>;
  __wxjs_environment?: string;
  __KT_API_BASE_URL__?: string;
  __KT_WX_MINIGAME_BRIDGE__?: unknown;
  __KT_STANDALONE_SINGLEFILE__?: boolean;
}

function getGlobalScope(): PlatformGlobalScope {
  return globalThis as unknown as PlatformGlobalScope;
}

export function getWxGlobal(): WxGlobalLike | null {
  const scope = getGlobalScope();
  if (scope.wx && typeof scope.wx === 'object') {
    return scope.wx;
  }
  return null;
}

export function detectPlatformKind(): RuntimePlatformKind {
  const scope = getGlobalScope();
  const wxObj = getWxGlobal();

  // 1. WeChat Mini-Game runtime (GameGlobal / bridge / wx.createCanvas without DOM document)
  if (
    Boolean(scope.__KT_WX_MINIGAME_BRIDGE__) ||
    (typeof scope.GameGlobal === 'object' && scope.GameGlobal !== null && Boolean(wxObj)) ||
    (Boolean(wxObj) && typeof wxObj?.createCanvas === 'function' && typeof document === 'undefined')
  ) {
    return 'wx_minigame';
  }

  // 2. Node / Vitest / headless SSR without window
  if (typeof window === 'undefined') {
    return 'web';
  }

  // 3. WeChat Mini-Program <web-view>
  const winScope = window as unknown as PlatformGlobalScope;
  if (scope.__wxjs_environment === 'miniprogram' || winScope.__wxjs_environment === 'miniprogram') {
    return 'wx_webview';
  }

  try {
    const search = window.location?.search ?? '';
    if (search) {
      const params = new URLSearchParams(search);
      if (params.get('wxEnv') === 'miniprogram') {
        return 'wx_webview';
      }
    }
  } catch {
    // Ignore malformed location.search
  }

  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (/miniprogram/i.test(ua)) {
      return 'wx_webview';
    }
  } catch {
    // Ignore restricted navigator access
  }

  // 4. Standalone single-file HTML opened via file://
  try {
    if (window.location?.protocol === 'file:') {
      return 'web_standalone';
    }
  } catch {
    // Ignore restricted location access
  }

  return 'web';
}

export function isOfflineStandalone(): boolean {
  return detectPlatformKind() === 'web_standalone';
}

export function getApiBaseUrl(): string {
  const scope = getGlobalScope();
  if (typeof scope.__KT_API_BASE_URL__ === 'string' && scope.__KT_API_BASE_URL__.trim()) {
    return scope.__KT_API_BASE_URL__.trim().replace(/\/+$/, '');
  }

  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const configured = metaEnv?.VITE_API_BASE_URL;
    if (typeof configured === 'string' && configured.trim()) {
      return configured.trim().replace(/\/+$/, '');
    }
  } catch {
    // Ignore missing import.meta.env
  }

  return '';
}

export function isStaticPagesHostWithoutApi(): boolean {
  if (getApiBaseUrl()) {
    return false;
  }
  try {
    const scope = globalThis as unknown as {
      __KT_STANDALONE_SINGLEFILE__?: boolean;
      location?: { hostname?: string; pathname?: string; protocol?: string };
      window?: {
        __KT_STANDALONE_SINGLEFILE__?: boolean;
        location?: { hostname?: string; pathname?: string; protocol?: string };
      };
    };
    if (
      scope.__KT_STANDALONE_SINGLEFILE__ === true ||
      scope.window?.__KT_STANDALONE_SINGLEFILE__ === true
    ) {
      return true;
    }
    const loc = scope.window?.location ?? scope.location;
    const protocol = (loc?.protocol ?? '').trim().toLowerCase();
    if (protocol === 'file:') {
      return true;
    }
    const hostname = (loc?.hostname ?? '').trim().toLowerCase();
    if (hostname.endsWith('.github.io')) {
      return true;
    }
    const pathname = (loc?.pathname ?? '').trim().toLowerCase();
    if (pathname.endsWith('.html') && !/(?:^|\/)index\.html$/i.test(pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const platformEnv = {
  detectPlatformKind,
  isOfflineStandalone,
  isStaticPagesHostWithoutApi,
  getApiBaseUrl,
  getWxGlobal,
};
