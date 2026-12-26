import { getWxGlobal } from './env';
import type { SafeAreaMetrics } from './types';

function parseNonNegativePx(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') {
    return null;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    return null;
  }
  return Math.round(n);
}

function getSafeAreaMetrics(): SafeAreaMetrics {
  const metrics: SafeAreaMetrics = {
    safeTopPx: 0,
    safeBottomPx: 0,
    capsuleTopPx: 0,
    capsuleBottomPx: 0,
    capsulePadRightPx: 0,
  };

  // 1. URL query overrides injected by WeChat Mini-Program <web-view> shell
  if (typeof window !== 'undefined' && window.location?.search) {
    try {
      const params = new URLSearchParams(window.location.search);
      const safeTop = parseNonNegativePx(params.get('safeTop'));
      const safeBottom = parseNonNegativePx(params.get('safeBottom'));
      const capTop = parseNonNegativePx(params.get('capTop'));
      const capBottom = parseNonNegativePx(params.get('capBottom'));
      const capRight = parseNonNegativePx(params.get('capRight'));
      const capLeft = parseNonNegativePx(params.get('capLeft'));

      if (safeTop !== null) metrics.safeTopPx = safeTop;
      if (safeBottom !== null) metrics.safeBottomPx = safeBottom;
      if (capTop !== null) metrics.capsuleTopPx = capTop;
      if (capBottom !== null) metrics.capsuleBottomPx = capBottom;

      if (capRight !== null) {
        metrics.capsulePadRightPx = capRight;
      } else if (capLeft !== null && typeof window.innerWidth === 'number' && window.innerWidth > 0) {
        metrics.capsulePadRightPx = Math.max(0, Math.round(window.innerWidth - capLeft + 8));
      }

      if (
        safeTop !== null ||
        safeBottom !== null ||
        capTop !== null ||
        capBottom !== null ||
        capRight !== null ||
        capLeft !== null
      ) {
        return metrics;
      }
    } catch {
      // Ignore malformed search query
    }
  }

  // 2. Native WeChat Mini-Game / wx runtime geometry
  const wxObj = getWxGlobal();
  if (wxObj && typeof wxObj.getMenuButtonBoundingClientRect === 'function') {
    try {
      const rect = wxObj.getMenuButtonBoundingClientRect();
      const win = typeof wxObj.getWindowInfo === 'function' ? wxObj.getWindowInfo() : undefined;
      const windowWidth = win?.windowWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0);
      const screenHeight = win?.screenHeight ?? win?.windowHeight ?? 0;
      const safeTop = win?.safeArea?.top ?? win?.statusBarHeight ?? 0;
      const safeBottom =
        screenHeight > 0 && typeof win?.safeArea?.bottom === 'number'
          ? Math.max(0, screenHeight - win.safeArea.bottom)
          : 0;
      const capTop = rect?.top ?? 0;
      const capBottom = rect?.bottom ?? 0;
      const capPadRight =
        windowWidth > 0 && typeof rect?.left === 'number'
          ? Math.max(0, windowWidth - rect.left + 8)
          : typeof rect?.width === 'number'
            ? Math.max(0, rect.width + 16)
            : 0;

      return {
        safeTopPx: Math.round(Math.max(0, safeTop)),
        safeBottomPx: Math.round(Math.max(0, safeBottom)),
        capsuleTopPx: Math.round(Math.max(0, capTop)),
        capsuleBottomPx: Math.round(Math.max(0, capBottom)),
        capsulePadRightPx: Math.round(Math.max(0, capPadRight)),
      };
    } catch {
      // Fall through to zeros
    }
  }

  return metrics;
}

function installSafeAreaCssVars(): SafeAreaMetrics {
  const metrics = getSafeAreaMetrics();
  if (typeof document !== 'undefined' && document.documentElement?.style) {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--kt-safe-top', `${metrics.safeTopPx}px`);
    rootStyle.setProperty('--kt-safe-bottom', `${metrics.safeBottomPx}px`);
    rootStyle.setProperty('--kt-capsule-pad-right', `${metrics.capsulePadRightPx}px`);
    const rawCapsuleBarH =
      metrics.capsuleBottomPx > metrics.safeTopPx
        ? metrics.capsuleBottomPx - metrics.safeTopPx
        : Math.max(0, metrics.capsuleBottomPx - metrics.capsuleTopPx);
    const capsuleBarH =
      metrics.capsulePadRightPx > 0 ? Math.max(38, rawCapsuleBarH) : rawCapsuleBarH;
    rootStyle.setProperty('--kt-capsule-bar-h', `${capsuleBarH}px`);
  }
  return metrics;
}

function getSize(): { width: number; height: number } {
  if (
    typeof window !== 'undefined' &&
    typeof window.innerWidth === 'number' &&
    typeof window.innerHeight === 'number' &&
    window.innerWidth > 0 &&
    window.innerHeight > 0
  ) {
    return { width: window.innerWidth, height: window.innerHeight };
  }

  const wxObj = getWxGlobal();
  if (wxObj && typeof wxObj.getWindowInfo === 'function') {
    try {
      const info = wxObj.getWindowInfo();
      if (info.windowWidth && info.windowHeight) {
        return { width: info.windowWidth, height: info.windowHeight };
      }
    } catch {
      // Fallback below
    }
  }

  return { width: 1280, height: 720 };
}

function observeResize(el: Element | null, cb: () => void): () => void {
  if (el && typeof ResizeObserver !== 'undefined') {
    try {
      const observer = new ResizeObserver(() => cb());
      observer.observe(el);
      return () => {
        try {
          observer.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
    } catch {
      // Fall through to window resize
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', cb);
    return () => {
      window.removeEventListener('resize', cb);
    };
  }

  return () => {};
}

function trySetPointerCapture(target: EventTarget | null, pointerId: number): void {
  if (!target || typeof target !== 'object') {
    return;
  }
  const maybeEl = target as Partial<Element>;
  if (typeof maybeEl.setPointerCapture !== 'function') {
    return;
  }
  try {
    maybeEl.setPointerCapture(pointerId);
  } catch {
    // Safely ignore NotFoundError / unsupported WebView / foldable state transitions
  }
}

function createOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  const width = Math.max(1, Math.floor(w));
  const height = Math.max(1, Math.floor(h));

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  const wxObj = getWxGlobal();
  if (wxObj && typeof wxObj.createOffscreenCanvas === 'function') {
    return wxObj.createOffscreenCanvas({ type: '2d', width, height });
  }

  throw new Error('当前运行环境不支持创建离屏 Canvas');
}

function createImage(): HTMLImageElement | null {
  if (typeof Image !== 'undefined') {
    try {
      return new Image();
    } catch {
      // Fall through to wx.createImage
    }
  }

  const wxObj = getWxGlobal();
  if (wxObj && typeof wxObj.createImage === 'function') {
    try {
      return wxObj.createImage();
    } catch {
      return null;
    }
  }

  return null;
}

export const platformViewport = {
  getSafeAreaMetrics,
  installSafeAreaCssVars,
  getSize,
  observeResize,
  trySetPointerCapture,
  createOffscreenCanvas,
  createImage,
};
