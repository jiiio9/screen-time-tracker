/**
 * 分类图标映射
 */
const CategoryIcons = {
  '办公工具': '🖥️', '浏览器': '🌐', '开发工具': '💻',
  '社交通讯': '💬', '游戏娱乐': '🎮', '影音媒体': '🎵',
  '系统工具': '📁', '其他': '📦'
};

/**
 * 今日概览
 */
const TodaySummary = {
  async render() {
    const data = await window.api.getTodayData();
    this._updateCards(data);
    this._renderCharts(data);
    this._renderHourlyChart();
  },

  _updateCards(data) {
    const fmt = TimeFmt.fn();
    var hasData = data.total_seconds > 0;
    document.getElementById('todayTotal').textContent = hasData ? fmt(data.total_seconds) : '收集中...';
    document.getElementById('todayAppCount').textContent = data.app_count || 0;
    const topApp = data.apps && data.apps.length > 0 ? data.apps[0] : null;
    if (topApp) {
      document.getElementById('todayTopApp').innerHTML =
        `<span>${CategoryIcons[topApp.category] || '📦'}</span> ${topApp.display_name}`;
    } else {
      document.getElementById('todayTopApp').textContent = '收集中...';
    }
  },

  _renderCharts(data) {
    if (data.apps && data.apps.length > 0) {
      ChartManager.createTodayBar('barChartToday', data);
      ChartManager.createTodayPie('pieChartToday', data);
    } else {
      ['barChartToday', 'pieChartToday'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.parentElement.innerHTML =
          '<div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-text">数据收集中，请稍后...</div></div>';
      });
    }
  },

  async _renderHourlyChart() {
    var data = await window.api.getHourlyByApp();
    if (data && data.length > 0) {
      ChartManager.createStackedHourly('hourlyBarToday', data);
    } else {
      var el = document.getElementById('hourlyBarToday');
      if (el) el.parentElement.innerHTML =
        '<div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-text">数据收集中...</div></div>';
    }
  }
};

/**
 * 时间格式化工具
 */
const TimeFmt = {
  showSeconds: false,

  async init() {
    const v = await window.api.getSetting('show_seconds');
    this.showSeconds = v === 'true';
  },

  fn() {
    const ss = this.showSeconds;
    return (s) => {
      if (!s || s <= 0) return '0 分钟';
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
      if (!ss) {
        if (h > 0) return `${h} 小时 ${m > 0 ? m + ' 分钟' : ''}`;
        return `${m} 分钟`;
      }
      let p = []; if (h > 0) p.push(`${h}h`); if (m > 0 || h > 0) p.push(`${m}m`); p.push(`${sec}s`);
      return p.join(' ');
    };
  },

  short(s) {
    if (!s || s <= 0) return this.showSeconds ? '0s' : '0m';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (this.showSeconds) {
      let p = []; if (h > 0) p.push(`${h}h`); if (m > 0 || h > 0) p.push(`${m}m`); p.push(`${sec}s`); return p.join(' ');
    }
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }
};
