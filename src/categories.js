// 默认分类规则：根据进程名关键词匹配
const DEFAULT_CATEGORIES = [
  {
    name: '办公工具',
    icon: '🖥️',
    keywords: [
      'winword', 'excel', 'powerpnt', 'wps', 'notion', 'onenote', 'outlook',
      'acrobat', 'photoshop', 'illustrator', 'indesign', 'publisher',
      'mspub', 'visio', 'project', 'wordpad', 'evernote', 'obsidian',
      'typora', 'xmind', 'mindmanager', 'drawio', 'canva', 'figma'
    ]
  },
  {
    name: '浏览器',
    icon: '🌐',
    keywords: [
      'chrome', 'msedge', 'firefox', 'iexplore', 'opera', 'brave',
      'vivaldi', 'chromium', 'safari', 'maxthon', '360se', 'qqbrowser',
      'sogouexplorer', 'liebao'
    ]
  },
  {
    name: '开发工具',
    icon: '💻',
    keywords: [
      'code', 'devenv', 'idea', 'pycharm', 'webstorm', 'phpstorm',
      'clion', 'rider', 'goland', 'datagrip', 'sublime_text',
      'sublime', 'atom', 'notepad++', 'vim', 'gvim', 'emacs',
      'eclipse', 'netbeans', 'android studio', 'xcode', 'postman',
      'insomnia', 'dbeaver', 'heidisql', 'mysqlworkbench', 'robo3t',
      'studio64', 'rider64', 'nvim', 'cursor', 'windsurf', 'tabby',
      'mobaxterm', 'putty', 'winscp', 'filezilla', 'git', 'gitkraken',
      'sourcetree', 'tortoisegit', 'docker', 'rancher'
    ]
  },
  {
    name: '社交通讯',
    icon: '💬',
    keywords: [
      'wechat', 'qq', 'dingtalk', 'teams', 'slack', 'discord',
      'telegram', 'skype', 'whatsapp', 'signal', 'line', 'zoom',
      'feishu', 'lark', 'welink', 'tim', 'yy', 'kook'
    ]
  },
  {
    name: '游戏娱乐',
    icon: '🎮',
    keywords: [
      'steam', 'epicgames', 'origin', 'battle.net', 'ubisoft',
      'minecraft', 'league of legends', 'valorant', 'overwatch',
      'csgo', 'dota2', 'pubg', 'apex', 'fortnite', 'genshin',
      'honkai', 'warthunder', 'roblox', 'uplay', 'gog', 'itch',
      'retroarch', 'dolphin', 'pcsx2', 'cemu', 'yuzu', 'ryujinx'
    ]
  },
  {
    name: '影音媒体',
    icon: '🎵',
    keywords: [
      'spotify', 'netease', 'qqmusic', 'kugou', 'kuwo', 'xiami',
      'potplayer', 'vlc', 'wmplayer', 'mplayer', 'mpc', 'kmplayer',
      'gOM', 'bilibili', 'douyin', 'kuaishou', 'twitch', 'youtube',
      'apple music', 'itunes', 'foobar2000', 'aimp', 'musicbee',
      'plex', 'jellyfin', 'emby', 'kodi'
    ]
  },
  {
    name: '系统工具',
    icon: '📁',
    keywords: [
      'explorer', 'taskmgr', 'cmd', 'powershell', 'notepad',
      'control', 'regedit', 'msconfig', 'services', 'eventvwr',
      'devmgmt', 'diskmgmt', 'compmgmt', 'calc', 'mspaint',
      'snippingtool', 'mstsc', 'winrar', '7zfm', 'peazip',
      'everything', 'windirstat', 'wiztree', 'spacesniffer',
      'ccleaner', 'revo', 'cpu-z', 'gpu-z', 'hwinfo', 'crystaldisk'
    ]
  }
];

const DEFAULT_CATEGORY = '其他';
const DEFAULT_CATEGORY_ICON = '📦';

class Categories {
  constructor(database) {
    this.database = database;
    this.categoryList = [...DEFAULT_CATEGORIES];
    this.customCategories = []; // 用户自定义的额外分类
  }

  /**
   * 根据进程名自动匹配分类
   */
  matchCategory(processName) {
    const lower = processName.toLowerCase();
    for (const cat of this.categoryList) {
      for (const keyword of cat.keywords) {
        if (lower.includes(keyword.toLowerCase())) {
          return cat.name;
        }
      }
    }
    // 也检查自定义分类
    for (const cat of this.customCategories) {
      for (const keyword of cat.keywords) {
        if (lower.includes(keyword.toLowerCase())) {
          return cat.name;
        }
      }
    }
    return DEFAULT_CATEGORY;
  }

  /**
   * 获取所有可用分类列表
   */
  getAllCategories() {
    const cats = this.categoryList.map(c => ({
      name: c.name,
      icon: c.icon,
      isDefault: true
    }));
    // 添加自定义分类
    for (const cc of this.customCategories) {
      cats.push({
        name: cc.name,
        icon: cc.icon,
        isDefault: false
      });
    }
    // 始终包含"其他"
    if (!cats.find(c => c.name === DEFAULT_CATEGORY)) {
      cats.push({
        name: DEFAULT_CATEGORY,
        icon: DEFAULT_CATEGORY_ICON,
        isDefault: true
      });
    }
    return cats;
  }

  /**
   * 获取分类图标
   */
  getCategoryIcon(categoryName) {
    for (const cat of this.categoryList) {
      if (cat.name === categoryName) return cat.icon;
    }
    for (const cc of this.customCategories) {
      if (cc.name === categoryName) return cc.icon;
    }
    if (categoryName === DEFAULT_CATEGORY) return DEFAULT_CATEGORY_ICON;
    return DEFAULT_CATEGORY_ICON;
  }

  /**
   * 添加自定义分类
   */
  addCustomCategory(name, icon, keywords) {
    // 不能和已有分类重名
    const allNames = [...this.categoryList.map(c => c.name), ...this.customCategories.map(c => c.name)];
    if (allNames.includes(name)) return false;

    this.customCategories.push({
      name,
      icon: icon || '📌',
      keywords: keywords || []
    });
    return true;
  }

  /**
   * 删除自定义分类
   */
  removeCustomCategory(name) {
    const idx = this.customCategories.findIndex(c => c.name === name);
    if (idx >= 0) {
      this.customCategories.splice(idx, 1);
      return true;
    }
    return false;
  }

  /**
   * 更新应用分类
   */
  updateAppCategory(appId, category) {
    this.database.updateAppCategory(appId, category);
  }

  /**
   * 更新应用显示名
   */
  updateAppName(appId, displayName) {
    this.database.updateAppName(appId, displayName);
  }

  /**
   * 自动分类所有未分类的应用
   */
  async autoClassifyApps() {
    const apps = await this.database.getAllApps();
    for (const app of apps) {
      if (app.category === DEFAULT_CATEGORY || app.category === '其他') {
        const matched = this.matchCategory(app.process_name);
        if (matched !== DEFAULT_CATEGORY && matched !== '其他') {
          this.database.updateAppCategory(app.id, matched);
        }
      }
    }
  }
}

module.exports = { Categories };
