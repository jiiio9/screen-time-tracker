/**
 * 图表管理器 - 创建和更新所有 Chart.js 实例
 */
const ChartManager = {
  charts: {},

  /**
   * 获取当前主题色生成的 N 个同色系颜色
   */
  _colors(n) {
    var accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4A90D9';
    return this._monoPalette(accent, n);
  },

  /**
   * 获取 Chart.js 默认配置
   */
  _getDefaults(extra = {}) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            color: ThemeManager.getChartTextColor(),
            font: { size: 12, family: 'inherit' },
            padding: 16,
            usePointStyle: true
          }
        },
        tooltip: {
          backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--text-primary').trim(),
          titleFont: { size: 13, family: 'inherit' },
          bodyFont: { size: 12, family: 'inherit' },
          padding: 10,
          cornerRadius: 6
        }
      },
      ...extra
    };
  },

  /**
   * 创建今日柱状图
   */
  createTodayBar(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const apps = data.apps.slice(0, 10);
    const labels = apps.map(a => a.display_name);
    const values = apps.map(a => Math.round(a.total_seconds / 60));
    const colors = this._colors(apps.length);

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: '使用时长 (分钟)',
          data: values,
          backgroundColor: colors,
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 48
        }]
      },
      options: this._getDefaults({
        indexAxis: 'x',
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              callback: v => v + ' 分钟'
            },
            grid: { color: ThemeManager.getChartGridColor() }
          },
          x: {
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              maxRotation: 45,
              minRotation: 0
            },
            grid: { display: false }
          }
        }
      })
    });
  },

  /**
   * 创建今日饼图
   */
  createTodayPie(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const categories = data.categories;
    const labels = categories.map(c => c.category);
    const values = categories.map(c => c.total_seconds);
    const colors = this._colors(categories.length);

    this.charts[canvasId] = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: getComputedStyle(document.documentElement).getPropertyValue('--bg-secondary').trim(),
          borderWidth: 2,
          hoverBorderWidth: 3
        }]
      },
      options: this._getDefaults({
        cutout: '60%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 12, family: 'inherit' },
              padding: 12,
              usePointStyle: true,
              generateLabels: function(chart) {
                const data = chart.data;
                return data.labels.map((label, i) => {
                  const value = data.datasets[0].data[i];
                  const total = data.datasets[0].data.reduce((a, b) => a + b, 0);
                  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
                  return {
                    text: `${label} (${pct}%)`,
                    fillStyle: data.datasets[0].backgroundColor[i],
                    strokeStyle: data.datasets[0].borderColor,
                    index: i
                  };
                });
              }
            }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                const pct = total > 0 ? Math.round((ctx.raw / total) * 100) : 0;
                const mins = Math.round(ctx.raw / 60);
                const hrs = Math.floor(mins / 60);
                const remainMin = mins % 60;
                const timeStr = hrs > 0 ? `${hrs}h ${remainMin}m` : `${remainMin}m`;
                return ` ${ctx.label}: ${timeStr} (${pct}%)`;
              }
            }
          }
        }
      })
    });
  },

  /**
   * 创建每日柱状图
   */
  createDailyBar(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const labels = data.map(d => d.day_label);
    const values = data.map(d => Math.round(d.total_seconds / 3600 * 10) / 10);
    const colors = this._colors(1);

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: '使用时长 (小时)',
          data: values,
          backgroundColor: values.map((v, i) => {
            const max = Math.max(...values, 1);
            const alpha = 0.4 + (v / max) * 0.6;
            return colors[0].replace(')', `, ${alpha})`).replace('rgb', 'rgba');
          }),
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 56
        }]
      },
      options: this._getDefaults({
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              callback: v => v + ' 小时'
            },
            grid: { color: ThemeManager.getChartGridColor() }
          },
          x: {
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 }
            },
            grid: { display: false }
          }
        }
      })
    });
  },

  /**
   * 创建每小时柱状图（代替热力图）
   */
  createHourlyBar(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const labels = data.map(d => d.label);
    const values = data.map(d => Math.round(d.total_seconds / 60));
    const maxVal = Math.max(...values, 1);
    const color = this._colors(1)[0];

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: '使用时长 (分钟)',
          data: values,
          backgroundColor: values.map(v => {
            const alpha = 0.3 + (v / maxVal) * 0.7;
            return color.replace(')', `, ${alpha})`).replace('rgb', 'rgba');
          }),
          borderRadius: 4,
          borderSkipped: false,
          maxBarThickness: 32
        }]
      },
      options: this._getDefaults({
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.raw} 分钟`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 10 },
              callback: v => v + 'm',
              stepSize: 15
            },
            grid: { color: ThemeManager.getChartGridColor() }
          },
          x: {
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 10 },
              maxRotation: 0,
              autoSkip: true,
              callback: (val, idx) => idx % 3 === 0 ? labels[idx] : ''
            },
            grid: { display: false }
          }
        }
      })
    });
  },

  /**
   * 创建分段堆叠每小时柱状图（每段一个应用）
   */
  createStackedHourly(canvasId, hourlyData) {
    this._destroyIfExists(canvasId);
    var ctx = document.getElementById(canvasId);
    if (!ctx) return;

    var appMap = {}, appOrder = [];
    hourlyData.forEach(function(d) {
      if (!appMap[d.app_id]) {
        appMap[d.app_id] = { name: d.display_name || d.process_name, category: d.category };
        appOrder.push(d.app_id);
      }
    });
    var appTotals = {};
    hourlyData.forEach(function(d) { appTotals[d.app_id] = (appTotals[d.app_id] || 0) + d.total_seconds; });
    appOrder.sort(function(a, b) { return (appTotals[b] || 0) - (appTotals[a] || 0); });
    var topApps = appOrder.slice(0, 8);
    var otherApps = appOrder.slice(8);

    // 从当前主题色生成同色系明快渐变
    var monoColors = this._colors(topApps.length);

    var datasets = [];
    topApps.forEach(function(appId, i) {
      var data = [];
      for (var h = 0; h < 24; h++) {
        var found = null;
        for (var j = 0; j < hourlyData.length; j++) {
          if (hourlyData[j].hour === h && hourlyData[j].app_id === appId) { found = hourlyData[j]; break; }
        }
        var mins = found ? Math.round(found.total_seconds / 60) : 0;
        data.push(Math.min(mins, 60));
      }
      datasets.push({
        label: appMap[appId].name,
        data: data,
        backgroundColor: monoColors[i],
        borderColor: 'rgba(255,255,255,0.6)',
        borderWidth: 1,
        borderRadius: 2,
        borderSkipped: false,
        barPercentage: 0.95,
        categoryPercentage: 1.0
      });
    });

    if (otherApps.length > 0) {
      var otherData = [];
      for (var h = 0; h < 24; h++) {
        var sum = 0;
        for (var j = 0; j < hourlyData.length; j++) {
          if (hourlyData[j].hour === h && otherApps.indexOf(hourlyData[j].app_id) >= 0) sum += hourlyData[j].total_seconds;
        }
        otherData.push(Math.min(Math.round(sum / 60), 60));
      }
      datasets.push({
        label: '其他', data: otherData,
        backgroundColor: '#D5DAE0',
        borderColor: 'rgba(255,255,255,0.6)',
        borderWidth: 1, borderRadius: 2, borderSkipped: false
      });
    }

    var labels = [];
    for (var h = 0; h < 24; h++) labels.push(h + ':00');

    // 确保每小时各段总和不超过 60 分钟
    for (var h = 0; h < 24; h++) {
      var sum = 0;
      for (var i = 0; i < datasets.length; i++) sum += datasets[i].data[h];
      if (sum > 60) {
        var scale = 60 / sum;
        for (var i = 0; i < datasets.length; i++) datasets[i].data[h] = Math.round(datasets[i].data[h] * scale);
      }
    }

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: this._getDefaults({
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 10, family: 'inherit' },
              padding: 6,
              usePointStyle: true,
              boxWidth: 7,
              boxHeight: 7
            }
          },
          tooltip: {
            callbacks: {
              label: function(ctx) { return ctx.dataset.label + ': ' + ctx.raw + ' min'; }
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 10 },
              maxRotation: 0,
              callback: function(val, idx) { return idx % 3 === 0 ? labels[idx] : ''; }
            },
            grid: { display: false }
          },
          y: {
            stacked: true,
            max: 60,
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 10 },
              stepSize: 15,
              callback: function(v) { return v + 'm'; }
            },
            grid: { color: ThemeManager.getChartGridColor() }
          }
        }
      })
    });
  },

  /**
   * 创建分类分段堆叠柱状图（每周/每月用，细柱）
   */
  createStackedCategory(canvasId, data, unit) {
    this._destroyIfExists(canvasId);
    var ctx = document.getElementById(canvasId);
    if (!ctx) return;

    var categories = {};
    var periods = [];
    data.forEach(function(d) {
      var p = d.week || d.month;
      categories[d.category] = true;
      if (periods.indexOf(p) < 0) periods.push(p);
    });
    periods.sort();
    var catKeys = Object.keys(categories);
    if (catKeys.length > 8) {
      var ct = {};
      data.forEach(function(d) { ct[d.category] = (ct[d.category] || 0) + d.total_seconds; });
      catKeys.sort(function(a, b) { return (ct[b] || 0) - (ct[a] || 0); });
      catKeys = catKeys.slice(0, 8);
    }

    var monoColors = this._colors(catKeys.length);

    var catData = {};
    catKeys.forEach(function(c) { catData[c] = {}; });
    data.forEach(function(d) {
      var p = d.week || d.month;
      if (catData[d.category]) catData[d.category][p] = (catData[d.category][p] || 0) + d.total_seconds;
    });

    var labels = periods.map(function(p) { return p.length > 7 ? p.substring(5) : p; });

    var datasets = catKeys.map(function(cat, i) {
      return {
        label: cat,
        data: periods.map(function(p) { return Math.round((catData[cat][p] || 0) / 3600 * 10) / 10; }),
        backgroundColor: monoColors[i],
        borderColor: 'rgba(255,255,255,0.6)',
        borderWidth: 1,
        borderRadius: 3,
        borderSkipped: false,
        maxBarThickness: 40
      };
    });

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: this._getDefaults({
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: ThemeManager.getChartTextColor(), font: { size: 11, family: 'inherit' }, padding: 8, usePointStyle: true, boxWidth: 8 }
          },
          tooltip: { callbacks: { label: function(ctx) { return ctx.dataset.label + ': ' + ctx.raw + ' ' + unit; } } }
        },
        scales: {
          x: { stacked: true, ticks: { color: ThemeManager.getChartTextColor(), font: { size: 11 } }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { color: ThemeManager.getChartTextColor(), font: { size: 10 }, callback: function(v) { return v + unit; } }, grid: { color: ThemeManager.getChartGridColor() } }
        }
      })
    });
  },

  /**
   * 创建每日分类分段柱状图
   */
  createDailyStackedCategory(canvasId, data, days) {
    this._destroyIfExists(canvasId);
    var ctx = document.getElementById(canvasId);
    if (!ctx) return;

    // data: [{date, category, total_seconds}, ...]
    var catSet = {}, dates = [];
    data.forEach(function(d) {
      catSet[d.category] = true;
      if (dates.indexOf(d.date) < 0) dates.push(d.date);
    });
    dates.sort();
    var categories = Object.keys(catSet);
    if (categories.length > 8) {
      var ct = {};
      data.forEach(function(d) { ct[d.category] = (ct[d.category] || 0) + d.total_seconds; });
      categories.sort(function(a, b) { return (ct[b] || 0) - (ct[a] || 0); });
      categories = categories.slice(0, 8);
    }

    var monoColors = this._colors(categories.length);

    var catData = {};
    categories.forEach(function(c) { catData[c] = {}; });
    data.forEach(function(d) {
      if (catData[d.category]) catData[d.category][d.date] = (catData[d.category][d.date] || 0) + d.total_seconds;
    });

    var dayLabels = ['周日','周一','周二','周三','周四','周五','周六'];
    var labels = dates.map(function(d) { return dayLabels[new Date(d + 'T00:00:00').getDay()]; });

    var datasets = categories.map(function(cat, i) {
      return {
        label: cat,
        data: dates.map(function(d) { return Math.round((catData[cat][d] || 0) / 3600 * 10) / 10; }),
        backgroundColor: monoColors[i],
        borderColor: 'rgba(255,255,255,0.6)',
        borderWidth: 1,
        borderRadius: 3,
        borderSkipped: false,
        barPercentage: 0.6,
        categoryPercentage: 0.8,
        maxBarThickness: 40
      };
    });

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: this._getDefaults({
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: ThemeManager.getChartTextColor(), font: { size: 11, family: 'inherit' }, padding: 8, usePointStyle: true, boxWidth: 8 }
          },
          tooltip: { callbacks: { label: function(ctx) { return ctx.dataset.label + ': ' + ctx.raw + ' 小时'; } } }
        },
        scales: {
          x: { stacked: true, ticks: { color: ThemeManager.getChartTextColor(), font: { size: 11 } }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { color: ThemeManager.getChartTextColor(), font: { size: 10 }, callback: function(v) { return v + 'h'; } }, grid: { color: ThemeManager.getChartGridColor() } }
        }
      })
    });
  },

  /**
   * 创建每周/每月柱状图
   */
  createPeriodBar(canvasId, data, unit = '小时') {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const labels = data.map(d => d.label);
    const values = data.map(d => Math.round(d.total_seconds / 3600 * 10) / 10);
    const colors = this._colors(1);

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: `使用时长 (${unit})`,
          data: values,
          backgroundColor: colors[0],
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 56
        }]
      },
      options: this._getDefaults({
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              callback: v => v + ` ${unit}`
            },
            grid: { color: ThemeManager.getChartGridColor() }
          },
          x: {
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 }
            },
            grid: { display: false }
          }
        }
      })
    });
  },

  /**
   * 创建对比柱状图
   */
  createCompareBar(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const categories = data.categories;
    const labels = categories.map(c => c.category);
    const values = categories.map(c => Math.round(c.total_seconds / 60));
    const colors = this._colors(categories.length);

    this.charts[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: '使用时长 (分钟)',
          data: values,
          backgroundColor: colors,
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 48
        }]
      },
      options: this._getDefaults({
        indexAxis: 'y',
        scales: {
          x: {
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              callback: v => v + ' 分钟'
            },
            grid: { color: ThemeManager.getChartGridColor() }
          },
          y: {
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 }
            },
            grid: { display: false }
          }
        }
      })
    });
  },

  /**
   * 创建对比饼图
   */
  createComparePie(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const categories = data.categories;
    const labels = categories.map(c => c.category);
    const values = categories.map(c => c.total_seconds);
    const colors = this._colors(categories.length);

    this.charts[canvasId] = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: getComputedStyle(document.documentElement).getPropertyValue('--bg-secondary').trim(),
          borderWidth: 2
        }]
      },
      options: this._getDefaults({
        cutout: '55%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11, family: 'inherit' },
              padding: 10,
              usePointStyle: true
            }
          }
        }
      })
    });
  },

  /**
   * 创建对比趋势线图
   */
  createCompareLine(canvasId, data) {
    this._destroyIfExists(canvasId);
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const dailyTotals = data.daily_totals || [];
    const labels = dailyTotals.map(d => d.date);
    const values = dailyTotals.map(d => Math.round(d.total_seconds / 3600 * 10) / 10);
    const color = this._colors(1)[0];

    this.charts[canvasId] = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: '每日总时长 (小时)',
          data: values,
          borderColor: color,
          backgroundColor: color.replace(')', ', 0.1)').replace('rgb', 'rgba'),
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 4,
          pointBackgroundColor: color
        }]
      },
      options: this._getDefaults({
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              callback: v => v + ' 小时'
            },
            grid: { color: ThemeManager.getChartGridColor() }
          },
          x: {
            ticks: {
              color: ThemeManager.getChartTextColor(),
              font: { size: 11 },
              maxRotation: 45
            },
            grid: { color: ThemeManager.getChartGridColor() }
          }
        }
      })
    });
  },

  /**
   * 刷新所有图表
   */
  refreshAll() {
    Object.values(this.charts).forEach(chart => {
      if (chart && chart.options) {
        // 更新全局字体颜色
        if (chart.options.plugins?.legend?.labels) {
          chart.options.plugins.legend.labels.color = ThemeManager.getChartTextColor();
        }
        if (chart.options.scales) {
          Object.values(chart.options.scales).forEach(scale => {
            if (scale.ticks) scale.ticks.color = ThemeManager.getChartTextColor();
            if (scale.grid) scale.grid.color = ThemeManager.getChartGridColor();
          });
        }
        chart.update();
      }
    });
  },

  _monoPalette(hex, count) {
    // 从 hex 提取 HSL，生成同色系从浅到深的 count 个颜色
    var r = parseInt(hex.slice(1,3), 16) / 255;
    var g = parseInt(hex.slice(3,5), 16) / 255;
    var b = parseInt(hex.slice(5,7), 16) / 255;
    var max = Math.max(r,g,b), min = Math.min(r,g,b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    // 生成浅→深渐变（明度从 75% 到 35%，饱和度从 45% 到 65%）
    var colors = [];
    for (var i = 0; i < count; i++) {
      var t = count > 1 ? i / (count - 1) : 0.5;
      var li = 0.75 - t * 0.40; // 75% → 35%
      var si = 0.45 + t * 0.20; // 45% → 65%
      var c2 = (1 - Math.abs(2 * li - 1)) * si;
      var x = c2 * (1 - Math.abs((h * 6) % 2 - 1));
      var m = li - c2 / 2;
      var rr = 0, gg = 0, bb = 0;
      if (h * 6 < 1) { rr = c2; gg = x; }
      else if (h * 6 < 2) { rr = x; gg = c2; }
      else if (h * 6 < 3) { gg = c2; bb = x; }
      else if (h * 6 < 4) { gg = x; bb = c2; }
      else if (h * 6 < 5) { rr = x; bb = c2; }
      else { rr = c2; bb = x; }
      colors.push('rgb(' + Math.round((rr+m)*255) + ',' + Math.round((gg+m)*255) + ',' + Math.round((bb+m)*255) + ')');
    }
    return colors;
  },

  _destroyIfExists(canvasId) {
    if (this.charts[canvasId]) {
      this.charts[canvasId].destroy();
      delete this.charts[canvasId];
    }
  }
};
