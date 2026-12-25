function getWindowMetrics() {
  if (typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function') {
    try {
      return wx.getWindowInfo();
    } catch {
      // Fallback below
    }
  }
  if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
    try {
      return wx.getSystemInfoSync();
    } catch {
      // Fallback below
    }
  }
  return {
    windowWidth: 375,
    windowHeight: 667,
    screenHeight: 667,
    statusBarHeight: 20,
    safeArea: { top: 20, bottom: 667 },
  };
}

function getSafeAreaMetrics() {
  const win = getWindowMetrics();
  let rect = { top: 24, bottom: 56, left: 280, right: 367, width: 87, height: 32 };

  if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
    try {
      const measured = wx.getMenuButtonBoundingClientRect();
      if (measured && typeof measured.top === 'number') {
        rect = measured;
      }
    } catch {
      // Keep default capsule rect fallback
    }
  }

  const windowWidth = Number(win.windowWidth) || 375;
  const screenHeight = Number(win.screenHeight || win.windowHeight) || 667;
  const safeArea = win.safeArea || {};
  const safeTop = Math.round(Math.max(0, Number(safeArea.top ?? win.statusBarHeight ?? 0)));
  const safeBottom = Math.round(
    Math.max(0, screenHeight - Number(safeArea.bottom ?? screenHeight))
  );
  const capTop = Math.round(Math.max(0, Number(rect.top || 0)));
  const capBottom = Math.round(Math.max(0, Number(rect.bottom || 0)));
  const capRight = Math.round(Math.max(0, windowWidth - Number(rect.left || windowWidth) + 8));

  return {
    safeTop,
    safeBottom,
    capTop,
    capBottom,
    capRight,
  };
}

function buildSafeAreaQuery(metrics) {
  const m = metrics || getSafeAreaMetrics();
  return [
    `safeTop=${encodeURIComponent(String(m.safeTop))}`,
    `safeBottom=${encodeURIComponent(String(m.safeBottom))}`,
    `capTop=${encodeURIComponent(String(m.capTop))}`,
    `capBottom=${encodeURIComponent(String(m.capBottom))}`,
    `capRight=${encodeURIComponent(String(m.capRight))}`,
  ].join('&');
}

module.exports = {
  getSafeAreaMetrics,
  buildSafeAreaQuery,
};
