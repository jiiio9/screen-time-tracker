/**
 * 主应用逻辑
 */
const App = {
  currentTab: 'today',
  refreshInterval: null,
  isRefreshing: false,

  async init() {
    await ThemeManager.init();
    await Dashboard.init();
    await TimeFmt.init();
    await SettingsPanel.init();

    // 刷新按钮
    document.getElementById('btnRefresh').addEventListener('click', () => this.manualRefresh());

    // 编辑模式
    document.getElementById('btnEditMode').addEventListener('click', () => Dashboard.toggleEditMode());
    document.getElementById('btnExitEdit').addEventListener('click', () => Dashboard.toggleEditMode());
    document.getElementById('btnResetLayout').addEventListener('click', () => Dashboard.resetLayout());

    // 仪表盘事件委托：拖拽排序
    document.getElementById('dashboard').addEventListener('mousedown', (e) => {
      const header = e.target.closest('.piece-header');
      const piece = e.target.closest('.puzzle-piece');
      if (piece && header) Dashboard.onPieceHeaderDown(e, piece);
    });

    // 标签页切换
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => this.switchTab(tab.dataset.tab));
    });

    // 跟踪器推送
    window.api.onDataUpdated(() => this.loadTab(this.currentTab));

    // 自动刷新
    this.refreshInterval = setInterval(() => this.loadTab(this.currentTab), 30000);

    // 初始加载
    this.loadTab('today');
    ComparisonView.init();
  },

  async manualRefresh() {
    if (this.isRefreshing) return;
    this.isRefreshing = true;
    const btn = document.getElementById('btnRefresh');
    btn.style.animation = 'spin 0.6s ease';
    await this.loadTab(this.currentTab);
    setTimeout(() => {
      btn.style.animation = '';
      this.isRefreshing = false;
    }, 400);
  },

  switchTab(tabName) {
    this.currentTab = tabName;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    document.querySelectorAll('.tab-content').forEach(s => s.classList.toggle('active', s.id === `tab-${tabName}`));
    this.loadTab(tabName);
  },

  async loadTab(tabName) {
    try {
      switch (tabName) {
        case 'today': await TodaySummary.render(); break;
        case 'daily': await BarChartViews.renderDaily(); break;
        case 'weekly': await BarChartViews.renderWeekly(); break;
        case 'monthly': await BarChartViews.renderMonthly(); break;
        case 'comparison': await ComparisonView.render(); break;
      }
    } catch (err) {
      console.error(`加载 "${tabName}" 出错:`, err);
    }
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
