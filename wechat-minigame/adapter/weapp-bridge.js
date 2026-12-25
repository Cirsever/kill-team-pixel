const rootGlobal = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;

function getSafeAreaMetrics() {
  const win =
    typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function'
      ? wx.getWindowInfo()
      : { windowWidth: 375, windowHeight: 667, screenHeight: 667, safeArea: { top: 0, bottom: 667 } };
  const rect =
    typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function'
      ? wx.getMenuButtonBoundingClientRect()
      : { top: 24, bottom: 56, left: 280, right: 367, width: 87, height: 32 };

  const windowWidth = Number(win.windowWidth) || 375;
  const screenHeight = Number(win.screenHeight || win.windowHeight) || 667;
  const safeTopPx = Math.round(Math.max(0, Number((win.safeArea && win.safeArea.top) || win.statusBarHeight || 0)));
  const safeBottomPx = Math.round(
    Math.max(0, screenHeight - Number((win.safeArea && win.safeArea.bottom) || screenHeight))
  );
  const capsuleTopPx = Math.round(Math.max(0, Number(rect.top || 0)));
  const capsuleBottomPx = Math.round(Math.max(0, Number(rect.bottom || 0)));
  const capsulePadRightPx = Math.round(Math.max(0, windowWidth - Number(rect.left || windowWidth) + 8));

  return {
    windowWidth,
    windowHeight: Number(win.windowHeight) || 667,
    safeTopPx,
    safeBottomPx,
    capsuleTopPx,
    capsuleBottomPx,
    capsulePadRightPx,
  };
}

const memoryFallback = new Map();

const storage = {
  getItem(key) {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      try {
        const raw = wx.getStorageSync(key);
        if (raw === '' || raw === undefined || raw === null) {
          return memoryFallback.has(key) ? memoryFallback.get(key) : null;
        }
        return typeof raw === 'string' ? raw : JSON.stringify(raw);
      } catch {
        return memoryFallback.has(key) ? memoryFallback.get(key) : null;
      }
    }
    return memoryFallback.has(key) ? memoryFallback.get(key) : null;
  },

  setItem(key, value) {
    const normalized = String(value);
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      try {
        wx.setStorageSync(key, normalized);
        memoryFallback.delete(key);
        return;
      } catch {
        memoryFallback.set(key, normalized);
        return;
      }
    }
    memoryFallback.set(key, normalized);
  },

  removeItem(key) {
    memoryFallback.delete(key);
    if (typeof wx !== 'undefined' && typeof wx.removeStorageSync === 'function') {
      try {
        wx.removeStorageSync(key);
      } catch {
        // Ignore storage error
      }
    }
  },
};

function createMainCanvas() {
  if (typeof wx !== 'undefined' && typeof wx.createCanvas === 'function') {
    return wx.createCanvas();
  }
  return null;
}

function createOffscreenCanvas(width, height) {
  if (typeof wx !== 'undefined' && typeof wx.createOffscreenCanvas === 'function') {
    return wx.createOffscreenCanvas({
      type: '2d',
      width: Math.max(1, Math.floor(width)),
      height: Math.max(1, Math.floor(height)),
    });
  }
  return null;
}

function createWebAudioContext() {
  if (typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function') {
    try {
      return wx.createWebAudioContext();
    } catch {
      return null;
    }
  }
  return null;
}

function getBootRoomCode() {
  if (typeof wx !== 'undefined' && typeof wx.getLaunchOptionsSync === 'function') {
    try {
      const launch = wx.getLaunchOptionsSync();
      const raw = launch && launch.query ? String(launch.query.room || '').trim() : '';
      if (/^\d{4}$/.test(raw)) {
        rootGlobal.__KT_BOOT_ROOM_CODE__ = raw;
        return raw;
      }
    } catch {
      // Ignore launch option errors
    }
  }
  return null;
}

function registerShareHandler(getSharePayload) {
  if (typeof wx === 'undefined') return;
  if (typeof wx.showShareMenu === 'function') {
    try {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage'] });
    } catch {
      // Ignore unsupported menu options
    }
  }
  if (typeof wx.onShareAppMessage === 'function') {
    wx.onShareAppMessage(() => {
      const payload = typeof getSharePayload === 'function' ? getSharePayload() : {};
      return {
        title: payload.title || '《杀戮小队：战棋对弈》— 40K KT3E 战棋对弈',
        query: payload.query || '',
      };
    });
  }
}

const bridge = {
  runtime: 'wx_minigame',
  createMainCanvas,
  createOffscreenCanvas,
  createWebAudioContext,
  storage,
  getSafeAreaMetrics,
  getBootRoomCode,
  registerShareHandler,
};

rootGlobal.__KT_WX_MINIGAME_BRIDGE__ = bridge;

module.exports = bridge;
