function requestWxTicket(apiBaseUrl) {
  const cleanBase = String(apiBaseUrl || '').replace(/\/+$/, '');
  if (!cleanBase || typeof wx === 'undefined' || typeof wx.login !== 'function') {
    return Promise.resolve({
      ok: false,
      wxTicket: '',
      uid: '',
      offlineMode: true,
      error: '未配置后端地址或不在微信运行时',
    });
  }

  return new Promise((resolve) => {
    wx.login({
      success(loginRes) {
        const code = loginRes && loginRes.code ? String(loginRes.code).trim() : '';
        if (!code) {
          resolve({
            ok: false,
            wxTicket: '',
            uid: '',
            offlineMode: true,
            error: 'wx.login 未返回 code',
          });
          return;
        }

        wx.request({
          url: `${cleanBase}/api/auth/wx-login`,
          method: 'POST',
          header: { 'Content-Type': 'application/json' },
          data: { code, apiBase: cleanBase },
          timeout: 8000,
          success(resp) {
            const payload = resp && resp.data ? resp.data : {};
            if (resp.statusCode >= 200 && resp.statusCode < 300 && payload.ok && payload.wxTicket) {
              resolve({
                ok: true,
                wxTicket: String(payload.wxTicket),
                uid: String(payload.uid || ''),
                offlineMode: false,
              });
              return;
            }
            resolve({
              ok: false,
              wxTicket: '',
              uid: '',
              offlineMode: true,
              error: payload.error || `HTTP ${resp.statusCode}`,
            });
          },
          fail(err) {
            resolve({
              ok: false,
              wxTicket: '',
              uid: '',
              offlineMode: true,
              error: (err && err.errMsg) || 'wx.request 失败',
            });
          },
        });
      },
      fail(err) {
        resolve({
          ok: false,
          wxTicket: '',
          uid: '',
          offlineMode: true,
          error: (err && err.errMsg) || 'wx.login 失败',
        });
      },
    });
  });
}

module.exports = {
  requestWxTicket,
};
