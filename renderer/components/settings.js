/**
 * 设置面板 - 含右键菜单
 */
const SettingsPanel = {
  open: false,
  ctxAppId: null,
  ctxAppHidden: false,

  async init() {
    document.getElementById('btnSettings').addEventListener('click', () => this.toggle(true));
    document.getElementById('btnCloseSettings').addEventListener('click', () => this.toggle(false));
    document.getElementById('settingsOverlay').addEventListener('click', () => this.toggle(false));

    // 主题按钮
    document.querySelectorAll('.theme-btn').forEach(btn => {
      btn.addEventListener('click', () => ThemeManager.setTheme(btn.dataset.theme));
    });
    document.getElementById('customColor').addEventListener('input', (e) => {
      ThemeManager.setCustomColor(e.target.value);
    });

    // 空闲阈值
    var thr = document.getElementById('idleThreshold');
    thr.addEventListener('change', async () => { await window.api.setSetting('idle_threshold', thr.value); });
    var t = await window.api.getSetting('idle_threshold');
    if (t) thr.value = t;

    // 开机自启
    var as = document.getElementById('autoStart');
    var asv = await window.api.getAutoStart();
    as.checked = asv;
    as.addEventListener('change', async () => {
      await window.api.setAutoStart(as.checked);
    });

    // 秒级精度
    var ss = document.getElementById('showSeconds');
    var sss = await window.api.getSetting('show_seconds');
    if (sss === 'true') { ss.checked = true; TimeFmt.showSeconds = true; }
    ss.addEventListener('change', async () => {
      TimeFmt.showSeconds = ss.checked;
      await window.api.setSetting('show_seconds', ss.checked ? 'true' : 'false');
      if (typeof App !== 'undefined') App.loadTab(App.currentTab);
    });

    // === 应用搜索 ===
    var searchInput = document.getElementById('appSearch');
    var searchTimer = null;
    searchInput.addEventListener('input', function() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function() { SettingsPanel._loadAppList(); }, 200);
    });

    // === 右键菜单 ===
    this._initContextMenu();
  },

  toggle(show) {
    this.open = show !== undefined ? show : !this.open;
    document.getElementById('settingsPanel').classList.toggle('open', this.open);
    document.getElementById('settingsOverlay').classList.toggle('open', this.open);
    if (this.open) this._loadAppList();
  },

  // 右键菜单
  _initContextMenu() {
    var menu = document.getElementById('contextMenu');

    // 点击菜单外部才隐藏（在捕获阶段判断）
    document.addEventListener('click', (e) => {
      if (!menu.contains(e.target)) menu.style.display = 'none';
    }, true);

    // 菜单项点击
    menu.addEventListener('click', (e) => {
      var item = e.target.closest('[data-action]');
      if (!item) return;
      e.stopPropagation();
      var action = item.dataset.action;
      menu.style.display = 'none';

      if (action === 'hide') {
        window.api.setAppHidden(this.ctxAppId, true).then(() => this._reloadAfterAction());
      } else if (action === 'show') {
        window.api.setAppHidden(this.ctxAppId, false).then(() => this._reloadAfterAction());
      } else if (action === 'rename') {
        // 使用 Electron 原生的 dialog 而非 prompt
        var piece = document.querySelector('[data-piece="today-total"]');
        var input = document.createElement('input');
        input.type = 'text';
        input.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:300;padding:8px 12px;font-size:14px;border:2px solid var(--accent);border-radius:6px;background:var(--bg-secondary);color:var(--text-primary);width:260px;outline:none;';
        input.placeholder = '输入新名称，回车确认';
        document.body.appendChild(input);
        input.focus();
        input.addEventListener('keydown', async (ev) => {
          if (ev.key === 'Enter') {
            var name = input.value.trim();
            input.remove();
            if (name) {
              await window.api.updateAppName(this.ctxAppId, name);
              this._reloadAfterAction();
            }
          } else if (ev.key === 'Escape') {
            input.remove();
          }
        });
        input.addEventListener('blur', () => { setTimeout(() => { if (input.parentNode) input.remove(); }, 100); });
      }
    });
  },

  async _reloadAfterAction() {
    await window.api.refreshTracker();
    this._loadAppList();
    if (typeof App !== 'undefined') App.loadTab(App.currentTab);
  },

  _showContextMenu(e, appId, hidden) {
    e.preventDefault();
    var menu = document.getElementById('contextMenu');
    this.ctxAppId = appId;
    this.ctxAppHidden = hidden;
    // 根据隐藏状态显示对应菜单项
    menu.querySelector('[data-action="hide"]').style.display = hidden ? 'none' : '';
    menu.querySelector('[data-action="show"]').style.display = hidden ? '' : 'none';
    menu.style.display = 'block';
    menu.style.left = Math.min(e.clientX, window.innerWidth - 180) + 'px';
    menu.style.top = Math.min(e.clientY, window.innerHeight - 120) + 'px';
  },

  async _loadAppList() {
    var apps = await window.api.getAllApps();
    var categories = await window.api.getCategories();
    var catNames = categories.map(c => c.name);
    var hiddenApps = await window.api.getHiddenApps();

    // 主应用列表（未隐藏的），支持搜索过滤
    var container = document.getElementById('appList');
    var searchTerm = (document.getElementById('appSearch').value || '').toLowerCase().trim();
    var visible = apps.filter(function(a) {
      if (a.hidden) return false;
      if (!searchTerm) return true;
      return (a.display_name || '').toLowerCase().indexOf(searchTerm) >= 0 ||
             (a.process_name || '').toLowerCase().indexOf(searchTerm) >= 0 ||
             (a.category || '').toLowerCase().indexOf(searchTerm) >= 0 ||
             (a.exe_path || '').toLowerCase().indexOf(searchTerm) >= 0;
    });
    if (visible.length === 0) {
      container.innerHTML = '<div class="empty-state" style="padding:16px"><div class="empty-icon">🔍</div><div class="empty-text">' +
        (searchTerm ? '没有匹配 "' + this._esc(searchTerm) + '" 的应用' : '暂无应用') + '</div></div>';
      document.getElementById('hiddenAppsSection').style.display = 'none';
      return;
    }

    container.innerHTML = visible.map(app => `
      <div class="app-list-item" data-app-id="${app.id}">
        <div class="app-info">
          <span class="app-display-name">${this._esc(app.display_name)}</span>
          <span class="app-process-name">${this._esc(app.process_name)}.exe</span>
          ${app.exe_path ? '<span class="app-path" title="'+this._esc(app.exe_path)+'">📁 '+this._esc(app.exe_path)+'</span>' : ''}
        </div>
        <select data-app-id="${app.id}" class="app-category-select">
          ${catNames.map(c => `<option value="${this._esc(c)}" ${app.category===c?'selected':''}>${this._esc(c)}</option>`).join('')}
        </select>
      </div>
    `).join('');

    // 绑定分类更改
    container.querySelectorAll('.app-category-select').forEach(sel => {
      sel.addEventListener('change', async (e) => {
        await window.api.updateAppCategory(parseInt(e.target.dataset.appId), e.target.value);
        await window.api.refreshTracker();
        if (typeof App !== 'undefined') App.loadTab('today');
      });
    });

    // 绑定右键菜单
    container.querySelectorAll('.app-list-item').forEach(item => {
      item.addEventListener('contextmenu', (e) => {
        var id = parseInt(item.dataset.appId);
        this._showContextMenu(e, id, false);
      });
    });

    // 已隐藏应用列表
    var hiddenSection = document.getElementById('hiddenAppsSection');
    var hiddenContainer = document.getElementById('hiddenAppList');
    if (hiddenApps.length > 0) {
      hiddenSection.style.display = '';
      hiddenContainer.innerHTML = hiddenApps.map(app => `
        <div class="app-list-item" data-app-id="${app.id}" style="opacity:0.6">
          <div class="app-info">
            <span class="app-display-name">🙈 ${this._esc(app.display_name)}</span>
            <span class="app-process-name">${this._esc(app.process_name)}.exe</span>
          </div>
          <span style="font-size:11px;color:var(--text-muted)">已隐藏</span>
        </div>
      `).join('');
      // 右键取消隐藏
      hiddenContainer.querySelectorAll('.app-list-item').forEach(item => {
        item.addEventListener('contextmenu', (e) => {
          var id = parseInt(item.dataset.appId);
          this._showContextMenu(e, id, true);
        });
      });
    } else {
      hiddenSection.style.display = 'none';
    }
  },

  _esc(s) { return s ? s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;') : ''; }
};
