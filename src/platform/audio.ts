import { detectPlatformKind, getWxGlobal } from './env';
import type { WebAudioLikeContext } from './types';

interface AudioGlobalScope {
  AudioContext?: new () => WebAudioLikeContext;
  webkitAudioContext?: new () => WebAudioLikeContext;
  __KT_STANDALONE_SINGLEFILE__?: boolean;
}

let cachedContext: WebAudioLikeContext | null = null;
let gestureHooked = false;
let resumeLifecycleHooked = false;
let contextReadyNotified = false;

const contextReadyListeners = new Set<() => void>();
const bufferCache = new Map<string, Promise<AudioBuffer | null>>();

function notifyContextReady(): void {
  if (!cachedContext || cachedContext.state === 'closed') {
    return;
  }
  if (contextReadyNotified) {
    return;
  }
  contextReadyNotified = true;
  for (const listener of Array.from(contextReadyListeners)) {
    try {
      listener();
    } catch {
      // Never break audio lifecycle if a subscriber throws
    }
  }
}

function resumeIfSuspended(ctx: WebAudioLikeContext | null): void {
  if (!ctx) {
    return;
  }
  if (ctx.state === 'running') {
    notifyContextReady();
    return;
  }
  if (ctx.state !== 'suspended') {
    return;
  }
  try {
    const maybePromise = ctx.resume();
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise
        .then(() => {
          notifyContextReady();
        })
        .catch(() => {});
    }
  } catch {
    // Ignore autoplay policy restrictions until user interacts
  }
}

function attachResumeLifecycleHooks(): void {
  if (resumeLifecycleHooked) {
    return;
  }
  resumeLifecycleHooked = true;

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        resumeIfSuspended(cachedContext);
      }
    });
  }

  const wxObj = getWxGlobal();
  if (wxObj && typeof wxObj.onAudioInterruptionEnd === 'function') {
    try {
      wxObj.onAudioInterruptionEnd(() => {
        resumeIfSuspended(cachedContext);
      });
    } catch {
      // Ignore unsupported wx audio hook
    }
  }
}

function createAudioContext(): WebAudioLikeContext | null {
  const scope = globalThis as unknown as AudioGlobalScope;
  const winScope =
    typeof window !== 'undefined' ? (window as unknown as AudioGlobalScope) : undefined;

  const StandardCtor = winScope?.AudioContext ?? scope.AudioContext;
  if (typeof StandardCtor === 'function') {
    try {
      return new StandardCtor();
    } catch {
      // Fall through to next provider
    }
  }

  const WebkitCtor = winScope?.webkitAudioContext ?? scope.webkitAudioContext;
  if (typeof WebkitCtor === 'function') {
    try {
      return new WebkitCtor();
    } catch {
      // Fall through to wx provider
    }
  }

  const wxObj = getWxGlobal();
  if (wxObj && typeof wxObj.createWebAudioContext === 'function') {
    try {
      return wxObj.createWebAudioContext();
    } catch {
      return null;
    }
  }

  return null;
}

function canLoadExternalAudio(): boolean {
  const scope = globalThis as unknown as AudioGlobalScope;
  if (scope.__KT_STANDALONE_SINGLEFILE__ === true) {
    return false;
  }

  if (typeof window === 'undefined') {
    return false;
  }

  const winScope = window as unknown as AudioGlobalScope;
  if (winScope.__KT_STANDALONE_SINGLEFILE__ === true) {
    return false;
  }

  const kind = detectPlatformKind();
  if (kind === 'wx_minigame' || kind === 'web_standalone') {
    return false;
  }

  if (typeof fetch !== 'function') {
    return false;
  }

  try {
    const protocol = (window.location?.protocol ?? '').trim().toLowerCase();
    if (protocol && protocol !== 'http:' && protocol !== 'https:') {
      return false;
    }
  } catch {
    return false;
  }

  return true;
}

function getContext(): WebAudioLikeContext | null {
  if (cachedContext && cachedContext.state !== 'closed') {
    resumeIfSuspended(cachedContext);
    return cachedContext;
  }

  // If a prior context closed, clear stale decoded buffers and ready flag
  if (cachedContext && cachedContext.state === 'closed') {
    bufferCache.clear();
    contextReadyNotified = false;
  }

  cachedContext = createAudioContext();
  if (cachedContext) {
    attachResumeLifecycleHooks();
    resumeIfSuspended(cachedContext);
  }
  return cachedContext;
}

function loadAudioBuffer(relUrl: string): Promise<AudioBuffer | null> {
  if (!relUrl || !canLoadExternalAudio()) {
    return Promise.resolve(null);
  }

  const ctx = getContext();
  if (!ctx || ctx.state === 'closed' || typeof ctx.decodeAudioData !== 'function') {
    return Promise.resolve(null);
  }

  const cached = bufferCache.get(relUrl);
  if (cached) {
    return cached;
  }

  const pending = (async (): Promise<AudioBuffer | null> => {
    try {
      const response = await fetch(relUrl);
      if (!response || !response.ok) {
        return null;
      }
      const arrayBuf = await response.arrayBuffer();
      if (!arrayBuf) {
        return null;
      }
      if (ctx.state === 'closed' || typeof ctx.decodeAudioData !== 'function') {
        return null;
      }
      const decoded = await ctx.decodeAudioData(arrayBuf);
      return decoded ?? null;
    } catch {
      return null;
    }
  })();

  bufferCache.set(relUrl, pending);
  return pending;
}

function onContextReady(cb: () => void): void {
  contextReadyListeners.add(cb);
  if (contextReadyNotified && cachedContext && cachedContext.state !== 'closed') {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function unlockOnFirstGesture(): void {
  attachResumeLifecycleHooks();
  if (gestureHooked) {
    return;
  }
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }

  gestureHooked = true;
  const unlock = () => {
    const ctx = getContext();
    if (!ctx) {
      return;
    }
    resumeIfSuspended(ctx);
    notifyContextReady();
  };

  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('touchstart', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true, passive: true });
}

function resetAudioForTest(): void {
  cachedContext = null;
  gestureHooked = false;
  resumeLifecycleHooked = false;
  contextReadyNotified = false;
  contextReadyListeners.clear();
  bufferCache.clear();
}

export const platformAudio = {
  getContext,
  canLoadExternalAudio,
  loadAudioBuffer,
  onContextReady,
  unlockOnFirstGesture,
  resetAudioForTest,
};
