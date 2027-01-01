const path = require('path');

let SQL = null;

class Database {
  constructor(options) {
    this.db = null;
    this.dbPath = null;
    this._autoSaveTimer = null;
    // 允许显式指定数据目录（测试用）；默认仍走 Electron 的 userData
    this._userDataPath = options && options.userDataPath ? options.userDataPath : null;
  }

  async init() {
    if (!SQL) {
      const initSqlJs = require('sql.js');
      SQL = await initSqlJs();
    }

    const fs = require('fs');
    let userDataPath = this._userDataPath;
    if (!userDataPath) {
      const { app } = require('electron');
      userDataPath = app.getPath('userData');
    }
    fs.mkdirSync(userDataPath, { recursive: true });
    this.dbPath = path.join(userDataPath, 'screen-time-data.db');

    if (fs.existsSync(this.dbPath)) {
      try {
        const buffer = fs.readFileSync(this.dbPath);
        const candidate = new SQL.Database(buffer);
        // sql.js 直到真正执行语句时才校验文件头，这里主动探一次，坏文件立刻暴露
        candidate.exec('PRAGMA integrity_check');
        this.db = candidate;
      } catch (err) {
        // 文件损坏（例如断电时写入被截断）：隔离原文件而不是覆盖它，然后重建空库
        const quarantine = this.dbPath + '.corrupt-' + Date.now() + '.bak';
        try { fs.renameSync(this.dbPath, quarantine); } catch (_) {}
        this.recoveredFrom = quarantine;
        this.recoveryError = err && err.message;
        console.error('[Database] 数据库文件损坏（' + (err && err.message) + '），已隔离为 ' + quarantine + '，将重建新库');
        this.db = null;
      }
    }
    if (!this.db) this.db = new SQL.Database();

    this._createTables();
    this._migrate();
    this.db.run('PRAGMA journal_mode=WAL');
    this.db.run('PRAGMA synchronous=NORMAL');
    this._startAutoSave();
  }

  _createTables() {
    this.db.run("CREATE TABLE IF NOT EXISTS app_info (id INTEGER PRIMARY KEY AUTOINCREMENT, process_name TEXT NOT NULL UNIQUE, display_name TEXT, category TEXT DEFAULT '其他', icon TEXT, exe_path TEXT, hidden INTEGER DEFAULT 0)");
    this.db.run('CREATE TABLE IF NOT EXISTS usage_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, app_id INTEGER NOT NULL, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, duration_seconds INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (app_id) REFERENCES app_info(id))');
    this.db.run('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
    this.db.run('CREATE INDEX IF NOT EXISTS idx_sessions_date ON usage_sessions(date)');
    this.db.run('CREATE INDEX IF NOT EXISTS idx_sessions_app ON usage_sessions(app_id)');
    this.db.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('theme', 'default-light')");
    this.db.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('custom_theme_color', '#4A90D9')");
  }

  _migrate() {
    try { this.db.run('ALTER TABLE app_info ADD COLUMN hidden INTEGER DEFAULT 0'); } catch (_) {}
    try { this.db.run('ALTER TABLE app_info ADD COLUMN exe_path TEXT'); } catch (_) {}
  }

  _startAutoSave() {
    this._autoSaveTimer = setInterval(() => this.save(), 30000);
    if (typeof this._autoSaveTimer.unref === 'function') this._autoSaveTimer.unref();
  }

  // 原子保存：先写临时文件并 fsync，再整体替换。
  // 直接 writeFileSync 会在掉电时留下一个"大小正确、内容全 0"的空库（2026-09-15 真实发生过）。
  save() {
    if (!this.db) return;
    try {
      const fs = require('fs');
      const data = Buffer.from(this.db.export());
      const tmp = this.dbPath + '.tmp';
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeSync(fd, data, 0, data.length);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, this.dbPath);
      this._backupRolling();
    } catch (err) {
      console.error('[Database] 保存失败:', err && err.message);
    }
  }

  // 滚动备份：至少间隔 6 小时留一份 .bak，数据库再出问题时还能退回去
  _backupRolling() {
    try {
      const fs = require('fs');
      const bak = this.dbPath + '.bak';
      const SIX_HOURS = 6 * 60 * 60 * 1000;
      if (fs.existsSync(bak) && Date.now() - fs.statSync(bak).mtimeMs < SIX_HOURS) return;
      fs.copyFileSync(this.dbPath, bak);
    } catch (_) {}
  }

  close() {
    if (this._autoSaveTimer) { clearInterval(this._autoSaveTimer); this._autoSaveTimer = null; }
    this.save();
    if (this.db) { this.db.close(); this.db = null; }
  }

  // --- 底层查询 ---
  _getOne(sql, params) {
    var stmt = this.db.prepare(sql);
    if (params && params.length > 0) stmt.bind(params);
    if (stmt.step()) { var row = stmt.getAsObject(); stmt.free(); return row; }
    stmt.free(); return null;
  }

  // --- 应用管理 ---
  async findOrCreateApp(processName, fileDesc, exePath) {
    var existing = this._getOne('SELECT id FROM app_info WHERE process_name = ?', [processName]);
    if (existing) {
      // 更新路径（可能之前没有）
      if (exePath && !existing.exe_path) {
        this.db.run('UPDATE app_info SET exe_path = ? WHERE id = ?', [exePath, existing.id]);
      }
      return existing.id;
    }
    var displayName = this._generateDisplayName(processName, fileDesc || '');
    var category = this._autoCategorize(processName, fileDesc || '');
    this.db.run('INSERT INTO app_info (process_name, display_name, category, exe_path) VALUES (?, ?, ?, ?)', [processName, displayName, category, exePath || '']);
    var row = this._getOne('SELECT id FROM app_info WHERE process_name = ?', [processName]);
    return row ? row.id : null;
  }

  async getAllApps() {
    var stmt = this.db.prepare('SELECT * FROM app_info ORDER BY display_name');
    var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  updateAppCategory(appId, category) { this.db.run('UPDATE app_info SET category = ? WHERE id = ?', [category, appId]); }
  updateAppName(appId, displayName) { this.db.run('UPDATE app_info SET display_name = ? WHERE id = ?', [displayName, appId]); }
  updateAppPath(appId, exePath) { this.db.run('UPDATE app_info SET exe_path = ? WHERE id = ? AND (exe_path IS NULL OR exe_path = \'\')', [exePath, appId]); }

  // 对所有"其他"分类的应用重新执行自动分类
  reAutoCategorizeAll() {
    var self = this;
    var stmt = this.db.prepare("SELECT id, process_name, display_name FROM app_info WHERE category = '其他' OR category IS NULL");
    var apps = []; while (stmt.step()) apps.push(stmt.getAsObject()); stmt.free();
    var updated = 0;
    apps.forEach(function(a) {
      var cat = self._autoCategorize(a.process_name, a.display_name);
      if (cat !== '其他') {
        self.db.run('UPDATE app_info SET category = ? WHERE id = ?', [cat, a.id]);
        updated++;
      }
    });
    return updated;
  }
  setAppHidden(appId, hidden) { this.db.run('UPDATE app_info SET hidden = ? WHERE id = ?', [hidden ? 1 : 0, appId]); }
  getHiddenApps() {
    var stmt = this.db.prepare('SELECT * FROM app_info WHERE hidden = 1 ORDER BY display_name');
    var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  // --- 会话记录 ---
  async saveSession(s) {
    this.db.run('INSERT INTO usage_sessions (app_id, date, start_time, end_time, duration_seconds) VALUES (?, ?, ?, ?, ?)',
      [s.app_id, s.date, s.start_time, s.end_time, s.duration_seconds]);
  }

  getTodaySessionsWithAppInfo() {
    var d = new Date(); var today = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    var stmt = this.db.prepare('SELECT s.*, a.process_name, a.display_name, a.category FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE s.date = ? AND a.hidden = 0 ORDER BY s.start_time DESC');
    stmt.bind([today]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getSessionsByDateRange(startDate, endDate) {
    var stmt = this.db.prepare('SELECT a.id as app_id, a.process_name, a.display_name, a.category, SUM(s.duration_seconds) as total_seconds, COUNT(*) as session_count FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE s.date >= ? AND s.date <= ? AND a.hidden = 0 GROUP BY a.id ORDER BY total_seconds DESC');
    stmt.bind([startDate, endDate]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getDailyTotals(startDate, endDate) {
    var stmt = this.db.prepare('SELECT date, SUM(duration_seconds) as total_seconds FROM usage_sessions WHERE date >= ? AND date <= ? GROUP BY date ORDER BY date ASC');
    stmt.bind([startDate, endDate]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getDailyByCategory(startDate, endDate) {
    var stmt = this.db.prepare('SELECT s.date, a.category, SUM(s.duration_seconds) as total_seconds FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE s.date >= ? AND s.date <= ? AND a.hidden = 0 GROUP BY s.date, a.category ORDER BY s.date ASC, total_seconds DESC');
    stmt.bind([startDate, endDate]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getWeeklyTotals(weeks) {
    var stmt = this.db.prepare("SELECT strftime('%Y-%W', date) as week, MIN(date) as week_start, MAX(date) as week_end, SUM(duration_seconds) as total_seconds, COUNT(DISTINCT date) as active_days FROM usage_sessions GROUP BY week ORDER BY week DESC LIMIT ?");
    stmt.bind([weeks]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getWeeklyByCategory(weeks) {
    var stmt = this.db.prepare("SELECT strftime('%Y-%W', s.date) as week, a.category, SUM(s.duration_seconds) as total_seconds FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE a.hidden = 0 GROUP BY week, a.category ORDER BY week DESC, total_seconds DESC");
    stmt.bind(); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getMonthlyTotals(months) {
    var stmt = this.db.prepare("SELECT strftime('%Y-%m', date) as month, MIN(date) as month_start, MAX(date) as month_end, SUM(duration_seconds) as total_seconds, COUNT(DISTINCT date) as active_days FROM usage_sessions GROUP BY month ORDER BY month DESC LIMIT ?");
    stmt.bind([months]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getMonthlyByCategory(months) {
    var stmt = this.db.prepare("SELECT strftime('%Y-%m', s.date) as month, a.category, SUM(s.duration_seconds) as total_seconds FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE a.hidden = 0 GROUP BY month, a.category ORDER BY month DESC, total_seconds DESC");
    stmt.bind(); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getHourlyDistribution(date) {
    var stmt = this.db.prepare("SELECT CAST(substr(start_time, 1, 2) AS INTEGER) as hour, SUM(duration_seconds) as total_seconds FROM usage_sessions WHERE date = ? GROUP BY hour ORDER BY hour ASC");
    stmt.bind([date]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getHourlyByApp(date) {
    var stmt = this.db.prepare("SELECT CAST(substr(s.start_time, 1, 2) AS INTEGER) as hour, a.id as app_id, a.process_name, a.display_name, a.category, SUM(s.duration_seconds) as total_seconds FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE s.date = ? AND a.hidden = 0 GROUP BY hour, a.id ORDER BY hour ASC, total_seconds DESC");
    stmt.bind([date]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  getDayDetail(date) {
    var stmt = this.db.prepare('SELECT a.id as app_id, a.process_name, a.display_name, a.category, s.start_time, s.end_time, s.duration_seconds FROM usage_sessions s JOIN app_info a ON s.app_id = a.id WHERE s.date = ? ORDER BY s.start_time DESC');
    stmt.bind([date]); var rows = []; while (stmt.step()) rows.push(stmt.getAsObject()); stmt.free(); return rows;
  }

  // --- 设置 ---
  getSetting(key) { var row = this._getOne('SELECT value FROM settings WHERE key = ?', [key]); return row ? row.value : null; }
  setSetting(key, value) { this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]); }

  // --- 内部 ---
  _DEFAULT_CAT = '其他';

  _autoCategorize(processName, fileDesc) {
    var lower = processName.toLowerCase();
    var desc = (fileDesc || '').toLowerCase();
    // 关键词 → 分类映射
    var rules = [
      { cat: '浏览器', kw: ['chrome','msedge','firefox','opera','brave','vivaldi','chromium','safari','maxthon','360se','qqbrowser','sogou','edge','browser','iexplore','iron','waterfox','librewolf','thorium','yandex','naver','whale','lunascape','pale','moon','basilisk','tor','浏览器','极速','安全','搜狗','猎豹','遨游','webview','web','browse','internet','上网','浏览','msedgewebview','edgewebview','cef','webclient','http','html','webkit','blink','gecko'] },
      { cat: '办公工具', kw: ['winword','excel','powerpnt','wps','notion','onenote','outlook','wordpad','evernote','obsidian','typora','xmind','mindmanager','drawio','canva','figma','acrobat','photoshop','illustrator','indesign','publisher','word','office','pdf','document','note','writer','spreadsheet','slide','presentation','adobe','金山','永中','石墨','腾讯文档','语雀','飞书文档','processon','亿图','visio','project','axure','sketch','墨刀','蓝湖','mastergo','pixso','稿定','创客贴','美图','秀秀','snipaste','录屏','ocam','bandicam','reader','福昕','foxit','sumatra','calibre','scribus','abiword','libre','openoffice','onlyoffice','collabora','doc','docx','xls','xlsx','ppt','pptx','csv','txt','md','markdown','print','scan','fax','ocr','汉王','扫描'] },
      { cat: '开发工具', kw: ['code','devenv','idea','pycharm','webstorm','phpstorm','clion','rider','goland','datagrip','sublime','atom','notepad++','vim','gvim','emacs','eclipse','netbeans','studio64','postman','insomnia','dbeaver','heidisql','mysql','cursor','windsurf','mobaxterm','putty','winscp','filezilla','gitkraken','sourcetree','docker','terminal','visual studio','intellij','editor','ide','debug','console','shell','bash','apifox','apipost','jenkins','gitlab','nginx','xshell','tabby','warp','cmder','conemu','fiddler','charles','wireshark','proxyman','devtools','editplus','ultraedit','hxd','redis','desktop','robo','3t','mongodb','compass','python','node','npm','npx','yarn','pnpm','tsc','ts','js','html','css','scss','less','compiler','gcc','g++','clang','lldb','gdb','make','cmake','gradle','maven','ant','nuget','cargo','rustc','go','java','javac','dotnet','net','csharp','fsharp','ruby','perl','php','lua','rlang','julia','kotlin','swift','objc','groovy','scala','haskell','erlang','elixir','ocaml','racket','scheme','lisp','forth','fortran','cobol','pascal','delphi','lazarus','qt','gtk','wxwidgets','electron','tauri','flutter','react','angular','vue','svelte','next','gatsby','nuxt','django','flask','fastapi','spring','rails','laravel','express','koa','gin','echo','fiber'] },
      { cat: '社交通讯', kw: ['wechat','qq','dingtalk','teams','slack','discord','telegram','skype','whatsapp','signal','line','zoom','feishu','lark','welink','tim','yy','kook','im','chat','message','通话','视频会议','voov','腾讯会议','wemeet','飞书','钉钉','微信','陌陌','探探','soul','脉脉','linkedin','twitter','微博','weibo','小红书','豆瓣','知乎','zhihu','贴吧','tieba','天涯','虎扑','nga','v2ex','酷安','coolapk','即刻','jike','最右','小黑盒','heybox','voip','sip','rtc','webrtc','视频','语音','会议','conference','webinar','直播','live','stream','弹幕','聊天','聊天室','论坛','bbs','社区','community','朋友圈','动态','feed','moment','story','status'] },
      { cat: '游戏娱乐', kw: ['steam','epicgames','origin','battle','ubisoft','minecraft','league of legends','valorant','overwatch','csgo','dota2','pubg','fortnite','genshin','honkai','roblox','uplay','gog','itch','retroarch','dolphin','pcsx2','game','launcher','原神','崩坏','星铁','star','rail','绝区零','zzz','鸣潮','wuthering','waves','永劫','naraka','无间','apex','apex英雄','彩虹','rainbow','siege','r6','战地','battlefield','cod','call','duty','gta','侠盗','rdr','荒野','大镖客','witcher','2077','cyberpunk','赛博','老头环','elden','ring','法环','只狼','sekiro','黑神话','悟空','wukong','wow','魔兽','warcraft','ffxiv','最终幻想','final fantasy','怪猎','monster','hunter','生化','resident','evil','鬼泣','dmc','nba2k','fifa','实况','pes','forza','尘埃','dirt','assetto','corsa','模拟','飞行','flight','simulator','逃离','tarkov','暗黑','diablo','破坏神','流放','poe','path','exile','三国','无双','dynasty','warriors','文明','civilization','群星','stellaris','钢铁','雄心','hoi','skyline','都市','simcity','factorio','rimworld','饥荒','dont starve','泰拉瑞亚','terraria','星露谷','stardew','valley','深岩','银河','deep rock','致命','公司','lethal','company','恐鬼症','phasmophobia','among us','幻兽','帕鲁','palworld','英灵','神殿','valheim','森林','forest','rust','dayz','消光','dying light','僵尸','zombie','求生','left4dead','l4d','payday','无主','borderlands','destiny','warframe','全境','division','幽灵','ghost','recon','杀手','hitman','上古','skyrim','辐射','fallout','质量','mass','effect','博德','baldur','gate','神界','divinity','原罪','空洞','hollow','knight','奥日','ori','蔚蓝','celeste','茶杯','cuphead','死亡','细胞','dead cells','黑帝斯','hades','以撒','杀戮','尖塔','slay spire','元气','soul knight','暖雪','warm snow','枪火','reborn','小丑','牌','card','poker','麻将','mahjong','斗地主','象棋','围棋','chess','扫雷','minesweeper','桌游','board','剧本杀','unity','unreal','ue4','ue5','godot','cryengine','gamemaker','rpgmaker','renpy','pygame','love2d','phaser','pixi','three','babylon','playcanvas','cocos','cocos2d','egret','layabox','galgame','visual','novel','adv','avg','模拟器','emulator','arcade','nes','snes','n64','gb','gba','nds','3ds','psp','ps1','ps2','ps3','wii','switch','lakka','batocera','retropie','recalbox','mame','fba','neogeo'] },
      { cat: '影音媒体', kw: ['spotify','netease','qqmusic','kugou','kuwo','potplayer','vlc','kmplayer','bilibili','douyin','kuaishou','twitch','youtube','foobar2000','aimp','musicbee','plex','jellyfin','kodi','music','player','video','audio','media','播放器','音乐','视频','网易云','酷狗','酷我','虾米','爱奇艺','优酷','腾讯视频','芒果','mango','搜狐','乐视','西瓜','火山','剪映','capcut','必剪','快影','premiere','premiere','after effects','davinci','resolve','vegas','格式工厂','handbrake','mediacoder','podcast','播客','有声','听书','朗读','电台','fm','am','广播','streaming','流媒体','直播','录播','回放','播放','playlist','歌单','专辑','album','artist','歌手','dj','混音','remix','音效','sound','effect','采样','sample','合成器','synthesizer','daw','ableton','flstudio','cubase','logic','protools','reaper','audacity','audition','goldwave','wavelab','izotope','rx','melodyne','autotune'] },
      { cat: '系统工具', kw: ['explorer','taskmgr','cmd','powershell','notepad','control','regedit','msconfig','devmgmt','diskmgmt','calc','mspaint','snippingtool','mstsc','winrar','7zfm','peazip','everything','ccleaner','cpu-z','gpu-z','hwinfo','crystaldisk','setup','install','uninstall','cleaner','monitor','tool','utility','setting','资源管理','任务管理','命令提示','注册表','控制面板','磁盘管理','设备管理','画图','计算器','截图','远程桌面','压缩','解压','bandizip','haozip','好压','快压','驱动精灵','驱动人生','鲁大师','腾讯管家','火绒','huorong','360safe','360sd','毒霸','卫士','瑞星','geek','uninstall','iobit','wise','care','dism','context','menu','driver','驱动','显卡','声卡','网卡','蓝牙','wifi','无线','网络','network','ip','dns','dhcp','vpn','proxy','firewall','防火墙','安全','security','杀毒','antivirus','防病毒','反病毒','恶意','malware','间谍','spyware','广告','adware','勒索','ransomware','木马','trojan','病毒','virus','备份','backup','还原','restore','恢复','recovery','分区','partition','格式化','format','碎片','整理','defrag','优化','optimize','加速','speed','boost','清理','垃圾','junk','临时','temp','缓存','cache','cookie','历史','history','隐私','privacy','擦除','wipe','shred','粉碎','加密','encrypt','解密','decrypt','密码','password','key','证书','certificate','签名','sign','验证','verify','hash','checksum','md5','sha','crc'] }
    ]
    for (var i = 0; i < rules.length; i++) {
      for (var j = 0; j < rules[i].kw.length; j++) {
        if (lower.indexOf(rules[i].kw[j]) >= 0 || desc.indexOf(rules[i].kw[j]) >= 0) {
          return rules[i].cat;
        }
      }
    }
    return this._DEFAULT_CAT;
  }

  _generateDisplayName(processName, fileDesc) {
    var lower = processName.toLowerCase();
    var map = {
      // 浏览器
      'chrome':'谷歌浏览器','msedge':'Edge 浏览器','firefox':'火狐浏览器',
      'opera':'Opera 浏览器','brave':'Brave 浏览器','chromium':'Chromium',
      'iexplore':'IE 浏览器','360se':'360 浏览器','qqbrowser':'QQ 浏览器',
      'sogouexplorer':'搜狗浏览器','maxthon':'傲游浏览器',
      // 开发工具
      'code':'VS Code','devenv':'Visual Studio','idea64':'IntelliJ IDEA',
      'pycharm64':'PyCharm','webstorm64':'WebStorm','sublime_text':'Sublime Text',
      'notepad++':'Notepad++','cursor':'Cursor AI','windsurf':'Windsurf',
      'phpstorm64':'PhpStorm','clion64':'CLion','rider64':'Rider',
      'goland64':'GoLand','datagrip64':'DataGrip','studio64':'Android Studio',
      'eclipse':'Eclipse','netbeans64':'NetBeans','postman':'Postman',
      'dbeaver':'DBeaver','heidisql':'HeidiSQL','navicat':'Navicat',
      'mobaxterm':'MobaXterm','putty':'PuTTY','winscp':'WinSCP',
      'filezilla':'FileZilla','gitkraken':'GitKraken','sourcetree':'SourceTree',
      // 办公工具
      'winword':'Word','excel':'Excel','powerpnt':'PowerPoint',
      'wps':'WPS Office','notion':'Notion','onenote':'OneNote','outlook':'Outlook',
      'evernote':'Evernote','obsidian':'Obsidian','typora':'Typora',
      'photoshop':'Photoshop','illustrator':'Illustrator','acrobat':'Acrobat',
      'visio':'Visio','project':'Project','publisher':'Publisher',
      'xmind':'XMind','drawio':'draw.io','figma':'Figma',
      'canva':'Canva','wordpad':'写字板','mspub':'Publisher',
      // 社交通讯
      'wechat':'微信','qq':'QQ','dingtalk':'钉钉','feishu':'飞书',
      'lark':'飞书','tim':'TIM','teams':'Teams','slack':'Slack',
      'discord':'Discord','telegram':'Telegram','skype':'Skype',
      'zoom':'Zoom','wemeet':'腾讯会议','voov':'VooV Meeting',
      'whatsapp':'WhatsApp','signal':'Signal','line':'Line',
      'yy':'YY语音','kook':'KOOK','welink':'WeLink',
      // 系统工具
      'explorer':'文件资源管理器','taskmgr':'任务管理器',
      'cmd':'命令提示符','powershell':'PowerShell','notepad':'记事本',
      'calc':'计算器','mspaint':'画图','snippingtool':'截图工具',
      'terminal':'终端','windowsterminal':'Windows 终端',
      'mstsc':'远程桌面','regedit':'注册表编辑器',
      'winrar':'WinRAR','7zfm':'7-Zip','peazip':'PeaZip',
      'everything':'Everything','ccleaner':'CCleaner',
      'cpu-z':'CPU-Z','gpu-z':'GPU-Z','hwinfo64':'HWInfo',
      // 影音媒体
      'spotify':'Spotify','netease':'网易云音乐','qqmusic':'QQ音乐',
      'kugou':'酷狗音乐','kuwo':'酷我音乐','xiami':'虾米音乐',
      'vlc':'VLC 播放器','potplayer':'PotPlayer','kmplayer':'KMPlayer',
      'bilibili':'哔哩哔哩','douyin':'抖音','kuaishou':'快手',
      'foobar2000':'Foobar2000','aimp':'AIMP','musicbee':'MusicBee',
      'plex':'Plex','jellyfin':'Jellyfin','kodi':'Kodi',
      // 游戏
      'steam':'Steam','epicgames':'Epic Games','ubisoftconnect':'Ubisoft Connect',
      'minecraft':'Minecraft','gta5':'GTA5','league of legends':'英雄联盟',
      'valorant':'Valorant','overwatch':'守望先锋','csgo':'CS:GO',
      'genshinimpact':'原神','honkai':'崩坏','roblox':'Roblox',
      // 其他
      'vmware':'VMware','virtualbox':'VirtualBox',
      'obs64':'OBS Studio','obsidian':'Obsidian','git':'Git',
      'docker':'Docker','tor':'Tor 浏览器','librewolf':'LibreWolf',
      'alacritty':'Alacritty','kitty':'Kitty 终端',
      'notepad':'记事本','write':'写字板',
      'thunderbird':'Thunderbird 邮件','foxmail':'Foxmail',
      'baidunetdisk':'百度网盘','xunlei':'迅雷',
      'alipay':'支付宝','wechatweb':'微信网页版',
      'nvim':'Neovim','vim':'Vim','emacs':'Emacs',
      'totalcommander':'Total Commander','doublecmd':'Double Commander'
    };
    if (map[lower]) return map[lower];
    // 优先使用 exe 的 FileDescription
    if (fileDesc && fileDesc.length > 0 && fileDesc.length < 60) {
      // 自动翻译常见英文描述
      var tl = this._translateDesc(fileDesc);
      if (tl) return tl;
      return fileDesc;
    }
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }

  _translateDesc(desc) {
    var t = {
      'google chrome':'谷歌浏览器','microsoft edge':'Edge 浏览器',
      'mozilla firefox':'火狐浏览器','opera browser':'Opera 浏览器',
      'visual studio code':'VS Code','intellij idea':'IntelliJ IDEA',
      'microsoft word':'Word','microsoft excel':'Excel',
      'microsoft powerpoint':'PowerPoint','microsoft outlook':'Outlook',
      'microsoft onenote':'OneNote','microsoft visio':'Visio',
      'microsoft publisher':'Publisher','microsoft project':'Project',
      'microsoft teams':'Teams','microsoft edge web viewer':'Edge WebView',
      'windows explorer':'文件资源管理器','task manager':'任务管理器',
      'command prompt':'命令提示符','windows powershell':'PowerShell',
      'notepad':'记事本','paint':'画图','calculator':'计算器',
      'snipping tool':'截图工具','windows terminal':'Windows 终端',
      'remote desktop connection':'远程桌面','registry editor':'注册表编辑器',
      'adobe photoshop':'Photoshop','adobe illustrator':'Illustrator',
      'adobe acrobat':'Acrobat','adobe indesign':'InDesign',
      'spotify music':'Spotify','vlc media player':'VLC 播放器',
      'obs studio':'OBS Studio','obsidian':'Obsidian','typora':'Typora',
      'notepad++':'Notepad++','sublime text':'Sublime Text',
      'postman':'Postman','dbeaver':'DBeaver','git for windows':'Git',
      'docker desktop':'Docker','vmware workstation':'VMware',
      'steam client':'Steam','epic games launcher':'Epic Games',
      'file explorer':'文件资源管理器','control panel':'控制面板',
      'system settings':'系统设置','device manager':'设备管理器',
      'disk management':'磁盘管理','ease of access':'轻松使用',
      'windows security':'Windows 安全中心','windows update':'Windows 更新',
      'microsoft store':'微软商店','xbox game bar':'Xbox Game Bar',
      'video editor':'视频编辑器','camera':'相机','voice recorder':'录音机',
      'maps':'地图','weather':'天气','clock':'时钟','calendar':'日历',
      'mail':'邮件','photos':'照片','movies & tv':'电影和电视',
      'groove music':'Groove 音乐','skype':'Skype','cortana':'Cortana',
      'sticky notes':'便签','snip & sketch':'截图和草图',
      'your phone':'你的手机','feedback hub':'反馈中心'
    };
    var d = desc.toLowerCase().trim();
    if (t[d]) return t[d];
    // 部分匹配
    for (var k in t) { if (d.indexOf(k) >= 0) return t[k]; }
    return '';
  }
}

module.exports = { Database };
