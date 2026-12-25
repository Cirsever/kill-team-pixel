import { getWxGlobal } from './env';
import type { WebAudioLikeContext } from './types';

interface AudioGlobalScope {
  AudioContext?: new () => WebAudioLikeContext;
  webkitAudioContext?: new () => WebAudioLikeContext;
}

let cachedContext: WebAudioLikeContext | null = null;
let gestureHooked = false;
let resumeLifecycleHooked = false;

function resumeIfSuspended(ctx: WebAudioLikeContext | null): void {
  if (!ctx || ctx.state !== 'suspended') {
    return;
  }
  try {
    const maybePromise = ctx.resume();
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {});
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

function getContext(): WebAudioLikeContext | null {
  if (cachedContext && cachedContext.state !== 'closed') {
    resumeIfSuspended(cachedContext);
    return cachedContext;
  }

  cachedContext = createAudioContext();
  if (cachedContext) {
    attachResumeLifecycleHooks();
    resumeIfSuspended(cachedContext);
  }
  return cachedContext;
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
    resumeIfSuspended(ctx);
  };

  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('touchstart', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true, passive: true });
}

function resetAudioForTest(): void {
  cachedContext = null;
  gestureHooked = false;
  resumeLifecycleHooked = false;
}

export const platformAudio = {
  getContext,
  unlockOnFirstGesture,
  resetAudioForTest,
};
