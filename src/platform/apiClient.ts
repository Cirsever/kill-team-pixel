import {
  detectPlatformKind,
  getApiBaseUrl,
  getWxGlobal,
  isOfflineStandalone,
  isStaticPagesHostWithoutApi,
} from './env';
import type {
  ApiRequestOptions,
  ApiResult,
  ExternalHttpResponse,
  ExternalRequestInit,
  RoomApiResponse,
} from './types';

let activeBearerToken: string | undefined;

export function setApiBearerToken(token?: string): void {
  activeBearerToken = token && token.trim() ? token.trim() : undefined;
}

export function getApiBearerToken(): string | undefined {
  return activeBearerToken;
}

export class ExternalHttpError extends Error {
  public readonly status: number;
  public readonly responseJson?: unknown;
  public readonly responseText?: string;

  constructor(message: string, status: number, responseJson?: unknown, responseText?: string) {
    super(message);
    this.name = 'ExternalHttpError';
    this.status = status;
    this.responseJson = responseJson;
    this.responseText = responseText;
  }
}

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

function performWxRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string
): Promise<{ status: number; data: unknown; rawText: string }> {
  const wxObj = getWxGlobal();
  if (!wxObj || typeof wxObj.request !== 'function') {
    return Promise.reject(new Error('wx.request 不可用'));
  }

  return new Promise((resolve, reject) => {
    wxObj.request?.({
      url,
      method,
      header: headers,
      data: body,
      dataType: 'text',
      success: (res) => {
        const rawText = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
        let parsed: unknown = res.data;
        if (typeof res.data === 'string' && res.data.trim()) {
          try {
            parsed = JSON.parse(res.data);
          } catch {
            parsed = res.data;
          }
        }
        resolve({ status: res.statusCode ?? 200, data: parsed, rawText });
      },
      fail: (err) => {
        reject(new Error(err?.errMsg || 'wx.request 网络请求失败'));
      },
    });
  });
}

const STATIC_HOST_FALLBACK_STATUSES = new Set([403, 404, 405, 501, 502, 503]);

function isInternalAuthOrProfilePath(path: string): boolean {
  const normalized = path.trim();
  if (/^\/api\/(?:auth|profile)(?:\/|$|\?)/i.test(normalized)) {
    return true;
  }
  try {
    if (/^https?:\/\//i.test(normalized)) {
      const pathname = new URL(normalized).pathname;
      return /^\/api\/(?:auth|profile)(?:\/|$)/i.test(pathname);
    }
  } catch {
    // Ignore malformed URLs
  }
  return false;
}

/**
 * Pure static hosts (GitHub Pages, @Sites, preview sandboxes) reject POST/GET to /api/*
 * with 403/404/405/501/502/503 and HTML/plain-text/empty bodies (not an explicit JSON
 * `{ ok: false, error: string }` from server/apiMiddleware.ts).
 */
function isStaticHostApiRejection(path: string, status: number, parsed: unknown): boolean {
  if (!isInternalAuthOrProfilePath(path)) return false;
  if (!STATIC_HOST_FALLBACK_STATUSES.has(status)) return false;
  const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  if (obj && obj.ok === false && typeof obj.error === 'string' && obj.error.trim().length > 0) {
    return false;
  }
  return true;
}

async function request<T>(path: string, init?: ApiRequestOptions): Promise<ApiResult<T>> {
  const baseUrl = getApiBaseUrl();
  const isAbsolute = /^https?:\/\//i.test(path);

  if (
    path.startsWith('/api/') &&
    ((isOfflineStandalone() && !baseUrl) || isStaticPagesHostWithoutApi())
  ) {
    return {
      ok: false,
      offline: true,
      error: 'Static host local mode',
    };
  }

  if (isOfflineStandalone() && !baseUrl && !isAbsolute) {
    return {
      ok: false,
      offline: true,
      error: '当前处于离线单页环境，暂不可访问在线接口',
    };
  }

  const url = resolveApiUrl(path);
  const method = (init?.method || 'GET').toUpperCase();
  const headers: Record<string, string> = { ...(init?.headers ?? {}) };
  const token = init?.token ?? activeBearerToken;
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let bodyStr: string | undefined;
  if (init?.body !== undefined) {
    if (typeof init.body === 'string') {
      bodyStr = init.body;
    } else {
      bodyStr = JSON.stringify(init.body);
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    }
  }

  // WeChat Mini-Game runtime uses wx.request
  if (detectPlatformKind() === 'wx_minigame') {
    try {
      const res = await performWxRequest(url, method, headers, bodyStr);
      const isOkStatus = res.status >= 200 && res.status < 300;
      const obj = res.data && typeof res.data === 'object' ? (res.data as Record<string, unknown>) : null;
      if (!isOkStatus) {
        if (isStaticHostApiRejection(path, res.status, res.data)) {
          return {
            ok: false,
            offline: true,
            status: res.status,
            data: res.data as T,
            error: '当前运行于纯静态托管环境，已自动切换至本机离线同步',
          };
        }
        return {
          ok: false,
          status: res.status,
          data: res.data as T,
          error: typeof obj?.error === 'string' ? obj.error : `HTTP ${res.status}`,
        };
      }
      if (obj && obj.ok === false) {
        return {
          ok: false,
          status: res.status,
          data: res.data as T,
          error: typeof obj.error === 'string' ? obj.error : '请求失败',
        };
      }
      return { ok: true, status: res.status, data: res.data as T };
    } catch (err) {
      return {
        ok: false,
        offline: true,
        error: err instanceof Error ? err.message : '网络请求失败',
      };
    }
  }

  if (typeof globalThis.fetch !== 'function') {
    return {
      ok: false,
      offline: true,
      error: '当前运行环境不支持 fetch 网络请求',
    };
  }

  try {
    const res = await globalThis.fetch(url, {
      method,
      headers,
      body: bodyStr,
      signal: init?.signal,
    });

    const rawText = await res.text();
    let parsed: unknown = undefined;
    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }
    }

    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    if (!res.ok) {
      if (isStaticHostApiRejection(path, res.status, parsed)) {
        return {
          ok: false,
          offline: true,
          status: res.status,
          data: parsed as T,
          error: '当前运行于纯静态托管环境，已自动切换至本机离线同步',
        };
      }
      return {
        ok: false,
        status: res.status,
        data: parsed as T,
        error: typeof obj?.error === 'string' ? obj.error : `HTTP ${res.status}`,
      };
    }

    if (obj && obj.ok === false) {
      return {
        ok: false,
        status: res.status,
        data: parsed as T,
        error: typeof obj.error === 'string' ? obj.error : '请求失败',
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed as T,
    };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error: err instanceof Error ? err.message : '网络不可达',
    };
  }
}

async function requestExternalResponse(
  url: string,
  init?: ExternalRequestInit
): Promise<ExternalHttpResponse> {
  const method = (init?.method || 'GET').toUpperCase();
  const headers: Record<string, string> = { ...(init?.headers ?? {}) };

  if (detectPlatformKind() === 'wx_minigame') {
    const res = await performWxRequest(url, method, headers, init?.body);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      async json<T = unknown>() {
        return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T;
      },
      async text() {
        return res.rawText;
      },
    };
  }

  const res = await globalThis.fetch(url, {
    method,
    headers,
    body: init?.body,
    signal: init?.signal,
  });

  const cachedTextPromise = res.text();
  return {
    ok: res.ok,
    status: res.status,
    async json<T = unknown>() {
      const txt = await cachedTextPromise;
      return JSON.parse(txt) as T;
    },
    async text() {
      return cachedTextPromise;
    },
  };
}

async function requestExternalJson<T>(url: string, init?: ExternalRequestInit): Promise<T> {
  const res = await requestExternalResponse(url, init);
  const rawText = await res.text();
  let parsed: unknown = undefined;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = undefined;
    }
  }

  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === 'object'
        ? (parsed as { error?: { message?: string } | string })
        : null;
    const detail =
      typeof errObj?.error === 'string'
        ? errObj.error
        : typeof errObj?.error?.message === 'string'
          ? errObj.error.message
          : rawText.slice(0, 200);
    throw new ExternalHttpError(
      detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`,
      res.status,
      parsed,
      rawText
    );
  }

  if (parsed === undefined) {
    throw new ExternalHttpError('响应体不是合法的 JSON 格式', res.status, undefined, rawText);
  }

  return parsed as T;
}

function createRoom(hostMeta: Record<string, unknown>): Promise<ApiResult<RoomApiResponse>> {
  return request<RoomApiResponse>('/api/rooms/create', {
    method: 'POST',
    body: { hostMeta },
  });
}

function getRoom(code: string): Promise<ApiResult<RoomApiResponse>> {
  return request<RoomApiResponse>(`/api/rooms/${encodeURIComponent(code)}`, {
    method: 'GET',
  });
}

function joinRoom(
  code: string,
  guestMeta: Record<string, unknown>
): Promise<ApiResult<RoomApiResponse>> {
  return request<RoomApiResponse>(`/api/rooms/${encodeURIComponent(code)}/join`, {
    method: 'POST',
    body: { guestMeta },
  });
}

function pushRoomState(
  code: string,
  gameState: Record<string, unknown>
): Promise<ApiResult<RoomApiResponse>> {
  return request<RoomApiResponse>(`/api/rooms/${encodeURIComponent(code)}/state`, {
    method: 'POST',
    body: { gameState },
  });
}

export const apiClient = {
  request,
  requestExternalResponse,
  requestExternalJson,
  createRoom,
  getRoom,
  joinRoom,
  pushRoomState,
  setBearerToken: setApiBearerToken,
  getBearerToken: getApiBearerToken,
};
