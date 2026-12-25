const { getSafeAreaMetrics, buildSafeAreaQuery } = require('../../utils/safeArea.js');

function sanitizeRoomCode(raw) {
  if (!raw) return '';
  const clean = String(raw).trim();
  return /^\d{4}$/.test(clean) ? clean : '';
}

function buildGameWebViewUrl(entryUrl, safeArea, authResult, roomCode) {
  const separator = entryUrl.includes('?') ? '&' : '?';
  const parts = ['wxEnv=miniprogram', buildSafeAreaQuery(safeArea)];

  if (authResult && authResult.ok && authResult.wxTicket) {
    parts.push(`wxTicket=${encodeURIComponent(authResult.wxTicket)}`);
  } else {
    parts.push('offlineMode=1');
  }

  if (roomCode) {
    parts.push(`room=${encodeURIComponent(roomCode)}`);
  }

  return `${entryUrl}${separator}${parts.join('&')}`;
}

Page({
  data: {
    webViewUrl: '',
    loadError: false,
    loading: true,
    statusText: '正在同步安全区并接入杀戮区服务器...',
    safeTopPx: 24,
    safeBottomPx: 16,
    latestRoomCode: '',
  },

  latestRoomCode: '',
  latestShareTitle: '《杀戮小队：战棋对弈》— 40K KT3E 战棋对弈',

  onLoad(options) {
    const bootRoom = sanitizeRoomCode(options && options.room);
    if (bootRoom) {
      this.latestRoomCode = bootRoom;
      this.setData({ latestRoomCode: bootRoom });
    }
    this.mountGameWebView(false);
  },

  mountGameWebView(forceRefreshTicket) {
    const app = getApp();
    const safeArea = (app && app.globalData && app.globalData.safeArea) || getSafeAreaMetrics();
    const entryUrl =
      (app && app.globalData && app.globalData.h5EntryUrl) ||
      'https://killteam.example.com/index.html';

    this.setData({
      loading: true,
      loadError: false,
      safeTopPx: safeArea.safeTop + 16,
      safeBottomPx: safeArea.safeBottom + 16,
      statusText: '正在同步微信指挥官档案与胶囊安全区...',
    });

    const ticketPromise =
      forceRefreshTicket && app && typeof app.refreshAuthTicket === 'function'
        ? app.refreshAuthTicket()
        : (app && app.globalData && app.globalData.authPromise) ||
          Promise.resolve({ ok: false, offlineMode: true, wxTicket: '' });

    ticketPromise.then((authResult) => {
      const url = buildGameWebViewUrl(entryUrl, safeArea, authResult, this.latestRoomCode);
      this.setData({
        webViewUrl: url,
        loading: false,
        loadError: false,
      });
    });
  },

  onWebViewLoad() {
    this.setData({ loading: false, loadError: false });
  },

  onWebViewError() {
    this.setData({
      loading: false,
      loadError: true,
      statusText: '无法连接战棋对弈 H5 站点，请检查网络状态或业务域名白名单配置。',
    });
  },

  onWebViewMessage(event) {
    const queue = (event && event.detail && event.detail.data) || [];
    if (!Array.isArray(queue) || queue.length === 0) {
      return;
    }

    for (let i = queue.length - 1; i >= 0; i--) {
      const msg = queue[i];
      if (msg && msg.type === 'KT_SHARE_ROOM') {
        const roomCode = sanitizeRoomCode(msg.roomCode);
        this.latestRoomCode = roomCode;
        if (typeof msg.title === 'string' && msg.title.trim()) {
          this.latestShareTitle = msg.title.trim();
        }
        const app = getApp();
        if (app && app.globalData) {
          app.globalData.latestRoomCode = roomCode;
        }
        this.setData({ latestRoomCode: roomCode });
        break;
      }
    }
  },

  onRetryLoad() {
    this.mountGameWebView(true);
  },

  onShareAppMessage() {
    const room = this.latestRoomCode;
    return {
      title: room
        ? this.latestShareTitle || `来《杀戮小队：战棋对弈》房间 ${room} 一决胜负！`
        : this.latestShareTitle,
      path: room ? `/pages/game/index?room=${encodeURIComponent(room)}` : '/pages/game/index',
    };
  },
});
