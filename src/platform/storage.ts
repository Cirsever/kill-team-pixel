import { detectPlatformKind, getWxGlobal } from './env';

const memoryFallback = new Map<string, string>();

function shouldUseWxSyncStorage(): boolean {
  if (detectPlatformKind() !== 'wx_minigame') {
    return false;
  }
  const wxObj = getWxGlobal();
  return Boolean(wxObj && typeof wxObj.getStorageSync === 'function');
}

function getWebLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const storage = globalThis.localStorage;
      if (storage && typeof storage.getItem === 'function') {
        return storage;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function getItem(key: string): string | null {
  if (shouldUseWxSyncStorage()) {
    const wxObj = getWxGlobal();
    try {
      const raw = wxObj?.getStorageSync?.(key);
      // Explicitly normalize "" and undefined (and null) from wx.getStorageSync to null
      if (raw === '' || raw === undefined || raw === null) {
        return memoryFallback.has(key) ? (memoryFallback.get(key) ?? null) : null;
      }
      return typeof raw === 'string' ? raw : JSON.stringify(raw);
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  }

  const webStorage = getWebLocalStorage();
  if (webStorage) {
    try {
      const raw = webStorage.getItem(key);
      return raw === null || raw === undefined ? null : raw;
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  }

  return memoryFallback.get(key) ?? null;
}

function setItem(key: string, val: string): void {
  const normalized = String(val);

  if (shouldUseWxSyncStorage()) {
    const wxObj = getWxGlobal();
    try {
      wxObj?.setStorageSync?.(key, normalized);
      memoryFallback.delete(key);
      return;
    } catch {
      memoryFallback.set(key, normalized);
      return;
    }
  }

  const webStorage = getWebLocalStorage();
  if (webStorage) {
    try {
      webStorage.setItem(key, normalized);
      memoryFallback.delete(key);
      return;
    } catch {
      memoryFallback.set(key, normalized);
      return;
    }
  }

  memoryFallback.set(key, normalized);
}

function removeItem(key: string): void {
  memoryFallback.delete(key);

  if (shouldUseWxSyncStorage()) {
    const wxObj = getWxGlobal();
    try {
      wxObj?.removeStorageSync?.(key);
      return;
    } catch {
      return;
    }
  }

  const webStorage = getWebLocalStorage();
  if (webStorage) {
    try {
      webStorage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
}

function getJson<T>(key: string, fallback: T): T {
  const raw = getItem(key);
  if (raw === null || raw === '') {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function setJson<T>(key: string, val: T): void {
  try {
    setItem(key, JSON.stringify(val));
  } catch {
    // Ignore non-serializable payload errors
  }
}

function clearMemoryFallback(): void {
  memoryFallback.clear();
}

export const platformStorage = {
  getItem,
  setItem,
  removeItem,
  remove: removeItem,
  getJson,
  setJson,
  clearMemoryFallback,
};
