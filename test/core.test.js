/*
 * 屏幕时间统计器 · 核心逻辑测试（node:test，无需 Electron 窗口）
 * 运行：npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Database } = require('../src/database');
const { Analytics } = require('../src/analytics');
const { Categories } = require('../src/categories');
const { Tracker } = require('../src/tracker');

function pad(n) { return String(n).padStart(2, '0'); }
function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() - offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function openTempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stt-test-'));
  const db = new Database({ userDataPath: dir });
  await db.init();
  t.after(() => {
    try { db.close(); } catch (_) {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  });
  return { db, dir };
}

async function seed(db, processName, fileDesc, sessions) {
  const appId = await db.findOrCreateApp(processName, fileDesc, '');
  for (const s of sessions) {
    await db.saveSession({
      app_id: appId,
      date: s.date,
      start_time: s.start || '09:00:00',
      end_time: s.end || '09:10:00',
      duration_seconds: s.seconds,
    });
  }
  return appId;
}

test('Database: 应用去重、自动分类与显示名', async (t) => {
  const { db } = await openTempDb(t);
  const id1 = await db.findOrCreateApp('chrome', 'Google Chrome', 'C:\\chrome.exe');
  const id2 = await db.findOrCreateApp('chrome', 'Google Chrome', 'C:\\chrome.exe');
  assert.equal(id1, id2, '同一进程名应复用同一条应用记录');

  const apps = await db.getAllApps();
  assert.equal(apps.length, 1);
  assert.equal(apps[0].display_name, '谷歌浏览器');
  assert.equal(apps[0].category, '浏览器');
});

test('Database: 会话落库与按日汇总', async (t) => {
  const { db } = await openTempDb(t);
  await seed(db, 'code', 'Visual Studio Code', [
    { date: '2027-01-01', seconds: 600, start: '09:00:00', end: '09:10:00' },
    { date: '2027-01-01', seconds: 300, start: '10:00:00', end: '10:05:00' },
    { date: '2027-01-02', seconds: 120, start: '11:00:00', end: '11:02:00' },
  ]);

  const totals = db.getDailyTotals('2027-01-01', '2027-01-02');
  assert.deepEqual(totals.map((r) => [r.date, r.total_seconds]), [
    ['2027-01-01', 900],
    ['2027-01-02', 120],
  ]);

  const detail = db.getDayDetail('2027-01-01');
  assert.equal(detail.length, 2);
  assert.equal(detail[0].display_name, 'VS Code');
  assert.equal(detail[0].category, '开发工具');
});

test('Database: 设置读写与隐藏应用', async (t) => {
  const { db } = await openTempDb(t);
  db.setSetting('theme', 'dark');
  assert.equal(db.getSetting('theme'), 'dark');
  assert.equal(db.getSetting('not-exist'), null);

  const id = await seed(db, 'notepad', 'Notepad', [{ date: localDate(0), seconds: 125 }]);
  db.setAppHidden(id, true);
  assert.equal(db.getHiddenApps().length, 1);
  assert.equal(db.getTodaySessionsWithAppInfo().length, 0);
  assert.equal(db.getSessionsByDateRange(localDate(0), localDate(0)).length, 0);
});

test('Database: 保存后可重新打开并读回数据', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stt-persist-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} });

  const db1 = new Database({ userDataPath: dir });
  await db1.init();
  await seed(db1, 'wechat', 'WeChat', [{ date: localDate(0), seconds: 240 }]);
  db1.close();
  assert.ok(fs.existsSync(path.join(dir, 'screen-time-data.db')));

  const db2 = new Database({ userDataPath: dir });
  await db2.init();
  const rows = db2.getTodaySessionsWithAppInfo();
  db2.close();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].duration_seconds, 240);
  assert.equal(rows[0].display_name, '微信');
});

test('Analytics: 今日数据按应用与分类聚合', async (t) => {
  const { db } = await openTempDb(t);
  const today = localDate(0);
  await seed(db, 'chrome', 'Google Chrome', [
    { date: today, seconds: 3600, start: '09:00:00', end: '10:00:00' },
    { date: today, seconds: 1800, start: '14:00:00', end: '14:30:00' },
  ]);
  await seed(db, 'code', 'Visual Studio Code', [{ date: today, seconds: 900 }]);

  const analytics = new Analytics(db);
  const data = await analytics.getTodayData();
  assert.equal(data.date, today);
  assert.equal(data.total_seconds, 6300);
  assert.equal(data.total_formatted, '1 小时 45 分钟');
  assert.equal(data.app_count, 2);
  assert.equal(data.top_app, '谷歌浏览器');
  assert.equal(data.apps[0].total_seconds, 5400);
  assert.equal(data.apps[0].session_count, 2);
  assert.equal(data.categories[0].category, '浏览器');
  assert.equal(data.categories[0].total_seconds, 5400);
  assert.equal(data.categories[1].category, '开发工具');
  assert.equal(data.categories[1].total_seconds, 900);
});

test('Analytics: 隐藏应用不计入今日统计', async (t) => {
  const { db } = await openTempDb(t);
  const today = localDate(0);
  await seed(db, 'chrome', 'Google Chrome', [{ date: today, seconds: 600 }]);
  const tempId = await seed(db, 'notepad', 'Notepad', [{ date: today, seconds: 125 }]);

  const analytics = new Analytics(db);
  assert.equal((await analytics.getTodayData()).total_seconds, 725);
  db.setAppHidden(tempId, true);
  const after = await analytics.getTodayData();
  assert.equal(after.total_seconds, 600);
  assert.equal(after.app_count, 1);
});

test('Analytics: 每日统计补齐空档日期并标注今天/昨天', async (t) => {
  const { db } = await openTempDb(t);
  await seed(db, 'chrome', 'Google Chrome', [
    { date: localDate(0), seconds: 250 },
    { date: localDate(2), seconds: 100 },
  ]);

  const stats = await new Analytics(db).getDailyStats(7);
  assert.equal(stats.length, 7);
  assert.equal(stats[6].date, localDate(0));
  assert.equal(stats[6].day_label, '今天');
  assert.equal(stats[6].total_seconds, 250);
  assert.equal(stats[5].day_label, '昨天');
  assert.equal(stats[5].total_seconds, 0, '没有记录的日期应补 0');
  assert.equal(stats[4].date, localDate(2));
  assert.equal(stats[4].total_seconds, 100);
  assert.match(stats[4].day_label, /^周[一二三四五六日]$/);
});

test('Analytics: 周/月汇总覆盖全部会话', async (t) => {
  const { db } = await openTempDb(t);
  await seed(db, 'chrome', 'Google Chrome', [
    { date: localDate(0), seconds: 300 },
    { date: localDate(1), seconds: 100 },
  ]);
  const analytics = new Analytics(db);

  const weeks = await analytics.getWeeklyStats(4);
  assert.ok(weeks.length >= 1 && weeks.length <= 4);
  assert.equal(weeks.reduce((sum, w) => sum + w.total_seconds, 0), 400);
  assert.ok(weeks[0].label.includes(' ~ '));

  const months = await analytics.getMonthlyStats(6);
  assert.ok(months.length >= 1 && months.length <= 6);
  assert.equal(months.reduce((sum, m) => sum + m.total_seconds, 0), 400);
});

test('Analytics: 时长格式化', () => {
  const a = new Analytics(null);
  assert.equal(a._formatDuration(0), '0 分钟');
  assert.equal(a._formatDuration(59), '0 分钟');
  assert.equal(a._formatDuration(3600), '1 小时 ');
  assert.equal(a._formatDuration(5400), '1 小时 30 分钟');
  assert.equal(a._formatDurationShort(0), '0m');
  assert.equal(a._formatDurationShort(90), '1m');
  assert.equal(a._formatDurationShort(3600), '1h 0m');
  assert.equal(a._formatDurationShort(5400), '1h 30m');
});

test('Categories: 关键词匹配覆盖各默认分类', () => {
  const cats = new Categories(null);
  assert.equal(cats.matchCategory('winword'), '办公工具');
  assert.equal(cats.matchCategory('chrome'), '浏览器');
  assert.equal(cats.matchCategory('Code'), '开发工具');
  assert.equal(cats.matchCategory('wechat'), '社交通讯');
  assert.equal(cats.matchCategory('steam'), '游戏娱乐');
  assert.equal(cats.matchCategory('spotify'), '影音媒体');
  assert.equal(cats.matchCategory('explorer'), '系统工具');
  assert.equal(cats.matchCategory('totally-unknown-app'), '其他');
});

test('Categories: 分类列表、图标与自定义分类', () => {
  const cats = new Categories(null);
  const names = cats.getAllCategories().map((c) => c.name);
  assert.equal(names.length, 8);
  assert.ok(names.includes('其他'));
  assert.equal(cats.getCategoryIcon('浏览器'), '🌐');
  assert.equal(cats.getCategoryIcon('其他'), '📦');
  assert.equal(cats.getCategoryIcon('不存在'), '📦');

  assert.equal(cats.addCustomCategory('学习', '📚', ['anki']), true);
  assert.equal(cats.addCustomCategory('学习', '📚', ['anki']), false, '重名分类应被拒绝');
  assert.equal(cats.matchCategory('anki-desktop'), '学习');
  assert.equal(cats.getAllCategories().length, 9);
  assert.equal(cats.removeCustomCategory('学习'), true);
  assert.equal(cats.removeCustomCategory('学习'), false);
  assert.equal(cats.matchCategory('anki-desktop'), '其他');
});

test('Categories: autoClassifyApps 只更新可识别的“其他”应用', async () => {
  const updates = [];
  const fakeDb = {
    async getAllApps() {
      return [
        { id: 1, process_name: 'chrome', category: '其他' },
        { id: 2, process_name: 'totally-unknown-app', category: '其他' },
        { id: 3, process_name: 'wechat', category: '办公工具' }, // 已有分类不动
      ];
    },
    updateAppCategory(id, category) { updates.push([id, category]); },
    updateAppName() {},
  };
  const cats = new Categories(fakeDb);
  await cats.autoClassifyApps();
  assert.deepEqual(updates, [[1, '浏览器']]);
});

test('Tracker: 系统进程忽略表不区分大小写', () => {
  const tracker = new Tracker(null);
  for (const name of ['svchost', 'SYSTEM', 'Dwm', 'csrss', 'SystemSettings', 'SearchApp']) {
    assert.equal(tracker._shouldIgnore(name), true, name + ' 应被忽略');
  }
  for (const name of ['chrome', 'Code', 'wechat', 'explorer']) {
    assert.equal(tracker._shouldIgnore(name), false, name + ' 应被统计');
  }
});
