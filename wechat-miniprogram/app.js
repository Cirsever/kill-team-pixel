const { getSafeAreaMetrics } = require('./utils/safeArea.js');
const { requestWxTicket } = require('./utils/auth.js');

const DEFAULT_H5_ENTRY_URL = 'https://killteam.example.com/index.html';
const DEFAULT_API_BASE_URL = 'https://killteam.example.com';

App({
  globalData: {
    h5EntryUrl: DEFAULT_H5_ENTRY_URL,
    apiBaseUrl: DEFAULT_API_BASE_URL,
    safeArea: null,
    authResult: null,
    authPromise: null,
    latestRoomCode: '',
  },

  onLaunch() {
    this.globalData.safeArea = getSafeAreaMetrics();
    this.refreshAuthTicket();
  },

  refreshAuthTicket() {
    const promise = requestWxTicket(this.globalData.apiBaseUrl).then((result) => {
      this.globalData.authResult = result;
      return result;
    });
    this.globalData.authPromise = promise;
    return promise;
  },
});
