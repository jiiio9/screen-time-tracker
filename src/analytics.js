class Analytics {
  constructor(database) {
    this.database = database;
  }

  /**
   * 获取今日完整数据
   */
  async getTodayData() {
    const today = this._today();
    const sessions = await this.database.getTodaySessionsWithAppInfo();

    // 按应用汇总
    const appMap = {};
    let totalSeconds = 0;

    for (const s of sessions) {
      const key = s.app_id;
      if (!appMap[key]) {
        appMap[key] = {
          app_id: s.app_id,
          process_name: s.process_name,
          display_name: s.display_name,
          category: s.category,
          total_seconds: 0,
          session_count: 0
        };
      }
      appMap[key].total_seconds += s.duration_seconds;
      appMap[key].session_count += 1;
      totalSeconds += s.duration_seconds;
    }

    const apps = Object.values(appMap).sort((a, b) => b.total_seconds - a.total_seconds);

    // 按分类汇总
    const categoryMap = {};
    for (const app of apps) {
      const cat = app.category || '其他';
      if (!categoryMap[cat]) {
        categoryMap[cat] = { category: cat, total_seconds: 0, app_count: 0 };
      }
      categoryMap[cat].total_seconds += app.total_seconds;
      categoryMap[cat].app_count += 1;
    }
    const categories = Object.values(categoryMap).sort((a, b) => b.total_seconds - a.total_seconds);

    return {
      date: today,
      total_seconds: totalSeconds,
      total_formatted: this._formatDuration(totalSeconds),
      app_count: apps.length,
      top_app: apps.length > 0 ? apps[0].display_name : '无',
      apps: apps,
      categories: categories
    };
  }

  /**
   * 获取每日统计（过去 N 天）
   */
  async getDailyStats(days = 7) {
    const endDate = this._today();
    const startDate = this._daysAgo(days - 1);

    const totals = await this.database.getDailyTotals(startDate, endDate);
    const sessionsByDate = await this.database.getSessionsByDateRange(startDate, endDate);

    // 按日期组织数据
    const dateMap = {};
    for (const t of totals) {
      dateMap[t.date] = { date: t.date, total_seconds: t.total_seconds };
    }

    // 确保所有日期都有数据
    const result = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = this._daysAgo(i);
      result.push({
        date: date,
        total_seconds: dateMap[date] ? dateMap[date].total_seconds : 0,
        total_formatted: this._formatDuration(dateMap[date] ? dateMap[date].total_seconds : 0),
        day_label: this._dayLabel(date)
      });
    }

    // 每日的 top 应用
    const dailyApps = {};
    for (const s of sessionsByDate) {
      // sessionsByDate 是按 app_id 汇总的，不包含日期信息
      // 需要重新查询每日明细
    }

    return result;
  }

  /**
   * 获取每周统计（过去 N 周）
   */
  async getWeeklyStats(weeks = 4) {
    const weeklyTotals = await this.database.getWeeklyTotals(weeks);
    // 反转顺序（最早在前）
    return weeklyTotals.reverse().map(w => ({
      week: w.week,
      week_start: w.week_start,
      week_end: w.week_end,
      total_seconds: w.total_seconds,
      total_formatted: this._formatDuration(w.total_seconds),
      active_days: w.active_days,
      label: `${w.week_start} ~ ${w.week_end}`
    }));
  }

  /**
   * 获取每月统计（过去 N 个月）
   */
  async getMonthlyStats(months = 6) {
    const monthlyTotals = await this.database.getMonthlyTotals(months);
    return monthlyTotals.reverse().map(m => ({
      month: m.month,
      month_start: m.month_start,
      month_end: m.month_end,
      total_seconds: m.total_seconds,
      total_formatted: this._formatDuration(m.total_seconds),
      active_days: m.active_days,
      label: m.month
    }));
  }

  /**
   * 获取每小时使用分布
   */
  async getDailyByCategory(days) {
    var end = this._today();
    var start = this._daysAgo(days - 1);
    return await this.database.getDailyByCategory(start, end);
  }

  async getWeeklyByCategory(weeks) {
    return await this.database.getWeeklyByCategory(weeks || 4);
  }

  async getMonthlyByCategory(months) {
    return await this.database.getMonthlyByCategory(months || 6);
  }

  async getHourlyByApp(date) {
    return await this.database.getHourlyByApp(date || this._today());
  }

  async getHourlyDistribution(date) {
    const dateToUse = date || this._today();
    const hours = await this.database.getHourlyDistribution(dateToUse);

    // 生成完整的 24 小时数组
    const result = [];
    const hourMap = {};
    for (const h of hours) {
      hourMap[h.hour] = h.total_seconds;
    }

    for (let i = 0; i < 24; i++) {
      result.push({
        hour: i,
        label: `${i.toString().padStart(2, '0')}:00`,
        total_seconds: hourMap[i] || 0,
        total_minutes: Math.floor((hourMap[i] || 0) / 60)
      });
    }

    return result;
  }

  /**
   * 获取某天的详细记录
   */
  async getDayDetail(date) {
    const sessions = await this.database.getDayDetail(date);

    // 按应用汇总
    const appMap = {};
    for (const s of sessions) {
      if (!appMap[s.app_id]) {
        appMap[s.app_id] = {
          app_id: s.app_id,
          process_name: s.process_name,
          display_name: s.display_name,
          category: s.category,
          total_seconds: 0,
          sessions: []
        };
      }
      appMap[s.app_id].total_seconds += s.duration_seconds;
      appMap[s.app_id].sessions.push({
        start_time: s.start_time,
        end_time: s.end_time,
        duration_seconds: s.duration_seconds,
        duration_formatted: this._formatDuration(s.duration_seconds)
      });
    }

    return {
      date: date,
      apps: Object.values(appMap).sort((a, b) => b.total_seconds - a.total_seconds)
    };
  }

  /**
   * 获取对比数据
   * type: 'daily' | 'weekly' | 'monthly'
   */
  async getComparisonData(type, startDate, endDate) {
    const sessions = await this.database.getSessionsByDateRange(startDate, endDate);
    const totals = await this.database.getDailyTotals(startDate, endDate);

    // 按日期分组
    const dateMap = {};
    for (const t of totals) {
      dateMap[t.date] = t.total_seconds;
    }

    // 按分类汇总
    const categoryMap = {};
    for (const s of sessions) {
      const cat = s.category || '其他';
      if (!categoryMap[cat]) {
        categoryMap[cat] = { category: cat, total_seconds: 0 };
      }
      categoryMap[cat].total_seconds += s.total_seconds;
    }

    const grandTotal = Object.values(categoryMap).reduce((sum, c) => sum + c.total_seconds, 0);

    return {
      start_date: startDate,
      end_date: endDate,
      total_seconds: grandTotal,
      total_formatted: this._formatDuration(grandTotal),
      categories: Object.values(categoryMap).sort((a, b) => b.total_seconds - a.total_seconds),
      daily_totals: Object.entries(dateMap).map(([date, secs]) => ({
        date,
        total_seconds: secs,
        total_formatted: this._formatDuration(secs)
      })).sort((a, b) => a.date.localeCompare(b.date))
    };
  }

  // --- 工具方法 ---

  _today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }

  _daysAgo(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }

  _dayLabel(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.floor((today - d) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return '今天';
    if (diffDays === 1) return '昨天';
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return days[d.getDay()];
  }

  _formatDuration(totalSeconds) {
    if (!totalSeconds || totalSeconds <= 0) return '0 分钟';

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (hours > 0) {
      return `${hours} 小时 ${minutes > 0 ? minutes + ' 分钟' : ''}`;
    }
    return `${minutes} 分钟`;
  }

  _formatDurationShort(totalSeconds) {
    if (!totalSeconds || totalSeconds <= 0) return '0m';
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  }
}

module.exports = { Analytics };
