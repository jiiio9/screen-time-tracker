function localToday() { var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
/**
 * 每日/每周/每月视图 + 按需日详情
 */
const BarChartViews = {
  selectedDate: null,

  async renderDaily() {
    var stats = await window.api.getDailyStats(7);
    var catData = await window.api.getDailyByCategory(7);
    var today = localToday();
    // 确保今天始终在数据中（即使为0）
    var hasToday = catData.some(function(d) { return d.date === today; });
    if (!hasToday) {
      var cats = {};
      catData.forEach(function(d) { if (!cats[d.category]) cats[d.category] = true; });
      Object.keys(cats).forEach(function(c) {
        catData.push({ date: today, category: c, total_seconds: 0 });
      });
    }
    if (catData && catData.length > 0) {
      ChartManager.createDailyStackedCategory('barChartDaily', catData, 7);
    } else {
      ChartManager.createDailyBar('barChartDaily', stats);
    }
    this._renderDailyList(stats);
    if (this.selectedDate) this._showDayDetail(this.selectedDate);
  },

  async renderWeekly() {
    var data = await window.api.getWeeklyByCategory(4);
    if (data && data.length > 0) {
      ChartManager.createStackedCategory('barChartWeekly', data, 'h');
    }
  },

  async renderMonthly() {
    var data = await window.api.getMonthlyByCategory(6);
    if (data && data.length > 0) {
      ChartManager.createStackedCategory('barChartMonthly', data, 'h');
    }
  },

  _renderDailyList(data) {
    var container = document.getElementById('dailyList');
    if (!container) return;
    var reversed = data.slice().reverse();
    var self = this;

    container.innerHTML = reversed.map(function(d) {
      var cls = (self.selectedDate === d.date) ? ' daily-item selected' : 'daily-item';
      return '<div class="' + cls + '" data-date="' + d.date + '">' +
        '<div class="daily-item-left"><span class="daily-item-date">' + d.date + '</span><span class="daily-item-day">' + d.day_label + '</span></div>' +
        '<div class="daily-item-right">' + TimeFmt.short(d.total_seconds) + '</div></div>';
    }).join('');

    container.querySelectorAll('.daily-item').forEach(function(item) {
      item.addEventListener('click', function() {
        var date = this.dataset.date;
        if (self.selectedDate === date) {
          // 再次点击取消选中，隐藏详情
          self.selectedDate = null;
          self._hideDetail();
        } else {
          self.selectedDate = date;
          self._showDayDetail(date);
        }
        // 更新高亮
        container.querySelectorAll('.daily-item').forEach(function(i) { i.classList.remove('selected'); });
        if (self.selectedDate) this.classList.add('selected');
        // 调整布局
        self._adjustLayout();
      });
    });

    // 默认选中今天
    var today = localToday();
    var todayItem = container.querySelector('[data-date="' + today + '"]');
    if (todayItem) {
      todayItem.click();
    } else {
      this._hideDetail();
      this._adjustLayout();
    }
  },

  _adjustLayout() {
    var listPiece = document.querySelector('[data-piece="daily-list"]');
    var detailPiece = document.getElementById('dailyDetailPiece');
    if (!listPiece || !detailPiece) return;

    if (this.selectedDate) {
      // 有详情：列表 3 列，详情 3 列
      listPiece.dataset.w = '3';
      detailPiece.style.display = '';
    } else {
      // 无详情：列表占满 6 列，详情隐藏
      listPiece.dataset.w = '6';
      detailPiece.style.display = 'none';
    }
  },

  _hideDetail() {
    var detailPiece = document.getElementById('dailyDetailPiece');
    if (detailPiece) detailPiece.style.display = 'none';
    var container = document.getElementById('dailyList');
    if (container) {
      container.querySelectorAll('.daily-item').forEach(function(i) { i.classList.remove('selected'); });
    }
  },

  async _showDayDetail(date) {
    document.getElementById('dailyDetailTitle').textContent = '🔍 ' + date;
    var body = document.getElementById('dailyDetailBody');
    body.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted)">加载中...</div>';

    try {
      var detail = await window.api.getDayDetail(date);
      var hourly = await window.api.getHourlyDistribution(date);

      if (!detail || !detail.apps || detail.apps.length === 0) {
        body.innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><div class="empty-text">该日无记录</div></div>';
        return;
      }

      var total = detail.apps.reduce(function(s, a) { return s + a.total_seconds; }, 0);

      var html = '<div style="font-size:20px;font-weight:700;color:var(--accent);text-align:center;padding:4px 0">' + TimeFmt.fn()(total) + '</div>';
      html += '<div style="margin-top:6px;font-size:12px;font-weight:600;color:var(--text-secondary)">Top 应用</div>';
      html += '<div style="max-height:150px;overflow-y:auto">';
      detail.apps.slice(0, 8).forEach(function(app, i) {
        var icon = (typeof CategoryIcons !== 'undefined' && CategoryIcons[app.category]) ? CategoryIcons[app.category] : '📦';
        html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border-light);font-size:12px">' +
          '<span>' + icon + ' ' + (i+1) + '. ' + (app.display_name || app.process_name) + '</span>' +
          '<span style="color:var(--accent);font-weight:600">' + TimeFmt.short(app.total_seconds) + '</span></div>';
      });
      html += '</div>';

      html += '<div style="margin-top:8px;font-size:12px;font-weight:600;color:var(--text-secondary)">按小时分布</div>';
      html += '<div class="chart-wrap" style="height:140px"><canvas id="hourlyDetailCanvas"></canvas></div>';
      body.innerHTML = html;

      setTimeout(function() {
        ChartManager.createHourlyBar('hourlyDetailCanvas', hourly);
      }, 100);
    } catch (err) {
      body.innerHTML = '<div class="empty-state"><div class="empty-icon">⚠️</div><div class="empty-text">加载失败</div></div>';
    }
  }
};
