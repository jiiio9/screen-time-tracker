const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // 数据查询
  getTodayData: () => ipcRenderer.invoke('get-today-data'),
  getDailyStats: (days) => ipcRenderer.invoke('get-daily-stats', days),
  getDailyByCategory: (days) => ipcRenderer.invoke('get-daily-by-category', days),
  getWeeklyStats: (weeks) => ipcRenderer.invoke('get-weekly-stats', weeks),
  getWeeklyByCategory: (weeks) => ipcRenderer.invoke('get-weekly-by-category', weeks),
  getMonthlyStats: (months) => ipcRenderer.invoke('get-monthly-stats', months),
  getMonthlyByCategory: (months) => ipcRenderer.invoke('get-monthly-by-category', months),
  getHourlyDistribution: (date) => ipcRenderer.invoke('get-hourly-distribution', date),
  getHourlyByApp: (date) => ipcRenderer.invoke('get-hourly-by-app', date),
  getDayDetail: (date) => ipcRenderer.invoke('get-day-detail', date),
  getComparisonData: (type, start, end) => ipcRenderer.invoke('get-comparison-data', type, start, end),
  getTodaySessions: () => ipcRenderer.invoke('get-today-sessions'),

  // 分类管理
  getCategories: () => ipcRenderer.invoke('get-categories'),
  updateAppCategory: (appId, category) => ipcRenderer.invoke('update-app-category', appId, category),
  updateAppName: (appId, displayName) => ipcRenderer.invoke('update-app-name', appId, displayName),
  setAppHidden: (appId, hidden) => ipcRenderer.invoke('set-app-hidden', appId, hidden),
  getHiddenApps: () => ipcRenderer.invoke('get-hidden-apps'),
  getAllApps: () => ipcRenderer.invoke('get-all-apps'),
  refreshTracker: () => ipcRenderer.invoke('refresh-tracker'),

  // 设置
  getSetting: (key) => ipcRenderer.invoke('get-setting', key),
  setSetting: (key, value) => ipcRenderer.invoke('set-setting', key, value),

  // 窗口透明度
  setWindowOpacity: (v) => ipcRenderer.invoke('set-window-opacity', v),

  // 开机自启
  setAutoStart: (v) => ipcRenderer.invoke('set-auto-start', v),
  getAutoStart: () => ipcRenderer.invoke('get-auto-start'),

  // 跟踪状态
  getTrackerStatus: () => ipcRenderer.invoke('get-tracker-status'),

  // 监听数据更新（主进程推送）
  onDataUpdated: (callback) => {
    ipcRenderer.on('data-updated', () => callback());
  },
  removeDataUpdatedListener: () => {
    ipcRenderer.removeAllListeners('data-updated');
  }
});
