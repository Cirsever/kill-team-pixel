/**
 * Cross-runtime Offscreen Canvas & Image Factory for `src/renderer/*` (WX-06).
 *
 * Encapsulates Web DOM (`document.createElement('canvas')`, `new Image()`) and
 * WeChat Mini-Game (`wx.createOffscreenCanvas`, `wx.createImage`) creation behind
 * a single safe factory so renderer modules never scatter raw DOM globals.
 */

interface WxCanvasRuntime {
  createOffscreenCanvas?: (opts: {
    type: '2d';
    width: number;
    height: number;
  }) => HTMLCanvasElement;
  createImage?: () => HTMLImageElement;
}

function getWxCanvasRuntime(): WxCanvasRuntime | undefined {
  const g = globalThis as unknown as {
    wx?: WxCanvasRuntime;
    GameGlobal?: unknown;
  };
  // Only prefer wx.createOffscreenCanvas in genuine WeChat Mini-Game runtime (or when DOM is absent)
  if (g.wx && (typeof g.GameGlobal !== 'undefined' || typeof document === 'undefined')) {
    return g.wx;
  }
  return undefined;
}

export function canCreateRendererCanvas(): boolean {
  const wxRuntime = getWxCanvasRuntime();
  if (wxRuntime && typeof wxRuntime.createOffscreenCanvas === 'function') {
    return true;
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    return true;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return true;
  }
  return false;
}

export function createRendererCanvas(width: number, height: number): HTMLCanvasElement {
  const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));

  const wxRuntime = getWxCanvasRuntime();
  if (wxRuntime && typeof wxRuntime.createOffscreenCanvas === 'function') {
    const canvas = wxRuntime.createOffscreenCanvas({
      type: '2d',
      width: safeW,
      height: safeH,
    });
    canvas.width = safeW;
    canvas.height = safeH;
    return canvas;
  }

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = safeW;
    canvas.height = safeH;
    return canvas;
  }

  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(safeW, safeH);
    return offscreen as unknown as HTMLCanvasElement;
  }

  throw new Error(
    'createRendererCanvas: No canvas implementation available in current runtime'
  );
}

export function createRendererImage(): HTMLImageElement | null {
  const wxRuntime = getWxCanvasRuntime();
  if (wxRuntime && typeof wxRuntime.createImage === 'function') {
    return wxRuntime.createImage();
  }
  if (typeof Image !== 'undefined') {
    return new Image();
  }
  return null;
}
