const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog } = require('electron');
const path = require('path');
const { Tracker } = require('./src/tracker');
const { Database } = require('./src/database');
const { Analytics } = require('./src/analytics');
const { Categories } = require('./src/categories');

// 任何漏网的 Promise 异常都要留下痕迹，绝不静默
process.on('unhandledRejection', (err) => {
  console.error('[Main] 未处理的 Promise 异常:', (err && err.stack) || err);
});

// 内存优化：限制 Chromium 内存使用
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=128');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('enable-low-end-device-mode');

// 单实例锁
const isSingleInstance = app.requestSingleInstanceLock();
if (!isSingleInstance) { app.quit(); }

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

let mainWindow = null;
let tracker = null;
let database = null;
let analytics = null;
let categories = null;
let tray = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 650,
    title: '屏幕时间统计器',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
      enablePreferredSizeMode: true
    },
    show: false,
    backgroundColor: '#F5F7FA'
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 兜底：万一 ready-to-show 一直不来（例如渲染进程加载失败），也要把窗口显示出来，
  // 否则会变成"进程活着、单实例锁被占住、却永远没有窗口"的僵尸进程
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  }, 5000);

  mainWindow.on('close', (event) => {
    if (tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  // 托盘图标必须看得见：原来用 createEmpty()，窗口一关（close 被改成隐藏）就没有任何入口能把它叫回来
  let icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.ico'));
  if (icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
  tray = new Tray(icon);
  tray.setToolTip('屏幕时间统计器');

  const contextMenu = Menu.buildFromTemplate([
    { label: '显示主窗口', click: () => { mainWindow.show(); mainWindow.focus(); } },
    { type: 'separator' },
    { label: '退出', click: () => { tray = null; app.quit(); } }
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('click', () => { mainWindow.show(); mainWindow.focus(); });
}

// --- IPC Handlers ---

function setupIPC() {
  // 获取今日数据
  ipcMain.handle('get-today-data', async () => {
    return analytics.getTodayData();
  });

  // 获取每日统计数据
  ipcMain.handle('get-daily-stats', async (_, days = 7) => {
    return analytics.getDailyStats(days);
  });

  ipcMain.handle('get-daily-by-category', async (_, days) => {
    return analytics.getDailyByCategory(days || 7);
  });

  // 获取每周统计数据
  ipcMain.handle('get-weekly-stats', async (_, weeks = 4) => {
    return analytics.getWeeklyStats(weeks);
  });

  ipcMain.handle('get-weekly-by-category', async (_, weeks) => {
    return analytics.getWeeklyByCategory(weeks);
  });

  // 获取每月统计数据
  ipcMain.handle('get-monthly-stats', async (_, months = 6) => {
    return analytics.getMonthlyStats(months);
  });

  ipcMain.handle('get-monthly-by-category', async (_, months) => {
    return analytics.getMonthlyByCategory(months);
  });

  // 获取每小时使用分布（按应用分组）
  ipcMain.handle('get-hourly-by-app', async (_, date) => {
    return analytics.getHourlyByApp(date);
  });

  // 获取每小时使用分布
  ipcMain.handle('get-hourly-distribution', async (_, date) => {
    return analytics.getHourlyDistribution(date);
  });

  // 获取某天的详细记录
  ipcMain.handle('get-day-detail', async (_, date) => {
    return analytics.getDayDetail(date);
  });

  // 获取指定日期范围的对比数据
  ipcMain.handle('get-comparison-data', async (_, type, startDate, endDate) => {
    return analytics.getComparisonData(type, startDate, endDate);
  });

  // 获取所有应用分类
  ipcMain.handle('get-categories', async () => {
    return categories.getAllCategories();
  });

  // 更新应用分类
  ipcMain.handle('update-app-category', async (_, appId, category) => {
    return categories.updateAppCategory(appId, category);
  });

  // 更新应用显示名
  ipcMain.handle('update-app-name', async (_, appId, displayName) => {
    return categories.updateAppName(appId, displayName);
  });

  // 隐藏/显示应用
  ipcMain.handle('set-app-hidden', async (_, appId, hidden) => {
    database.setAppHidden(appId, hidden);
    if (tracker) tracker.refreshAppCache();
    return true;
  });

  // 获取已隐藏应用列表
  ipcMain.handle('get-hidden-apps', async () => {
    return database.getHiddenApps();
  });

  // 获取所有应用列表
  ipcMain.handle('get-all-apps', async () => {
    return database.getAllApps();
  });

  // 获取设置
  ipcMain.handle('get-setting', async (_, key) => {
    return database.getSetting(key);
  });

  // 保存设置
  ipcMain.handle('set-setting', async (_, key, value) => {
    return database.setSetting(key, value);
  });

  // 获取跟踪状态
  ipcMain.handle('get-tracker-status', async () => {
    return tracker ? tracker.getStatus() : { running: false };
  });

  // 获取当天原始会话记录（用于实时更新）
  ipcMain.handle('get-today-sessions', async () => {
    return database.getTodaySessionsWithAppInfo();
  });

  // 刷新跟踪数据（当分类更改后）
  ipcMain.handle('refresh-tracker', async () => {
    if (tracker) {
      tracker.refreshAppCache();
    }
    return true;
  });

  // 设置窗口透明度
  ipcMain.handle('set-window-opacity', async (_, opacity) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setOpacity(opacity);
    }
    return true;
  });

  // 开机自启
  ipcMain.handle('set-auto-start', async (_, enabled) => {
    app.setLoginItemSettings({ openAtLogin: enabled });
    return true;
  });
  ipcMain.handle('get-auto-start', async () => {
    return app.getLoginItemSettings().openAtLogin;
  });
}

app.whenReady().then(async () => {
  if (!isSingleInstance) return;

  // 初始化数据库
  database = new Database();
  await database.init();

  // 初始化分类系统
  categories = new Categories(database);

  // 对已有应用重新执行自动分类
  var recat = database.reAutoCategorizeAll();
  if (recat > 0) console.log('[Main] 重新分类了', recat, '个应用');

  // 初始化分析引擎
  analytics = new Analytics(database);

  // 初始化跟踪器
  tracker = new Tracker(database);
  tracker.start();

  // 设置 IPC
  setupIPC();

  // 创建窗口
  createWindow();
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else {
      mainWindow.show();
    }
  });
}).catch((err) => {
  // 初始化失败时不再静默卡死：弹窗告知并退出，
  // 避免留下"进程活着、占着单实例锁、却永远没有窗口"的僵尸进程
  console.error('[Main] 启动初始化失败:', (err && err.stack) || err);
  try { dialog.showErrorBox('屏幕时间统计器 启动失败', String((err && err.stack) || err)); } catch (_) {}
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (tracker) {
    tracker.stop();
  }
  if (database) {
    database.close();
  }
  tray = null;
});
