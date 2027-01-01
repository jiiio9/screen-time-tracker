/**
 * 主题管理系统
 */
const ThemeManager = {
  themes: ['default-light', 'default-dark', 'ocean', 'green', 'purple', 'orange', 'rose'],
  currentTheme: 'default-light',

  async init() {
    // 从设置加载主题
    const saved = await window.api.getSetting('theme');
    if (saved && this.themes.includes(saved)) {
      this.currentTheme = saved;
    }
    this.apply(this.currentTheme);

    // 也加载自定义颜色
    const customColor = await window.api.getSetting('custom_theme_color');
    if (customColor) {
      document.getElementById('customColor').value = customColor;
    }
  },

  apply(themeName) {
    this.currentTheme = themeName;
    document.documentElement.setAttribute('data-theme', themeName);

    // 更新主题按钮状态
    document.querySelectorAll('.theme-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === themeName);
    });

    // 更新图表
    if (typeof ChartManager !== 'undefined' && ChartManager.charts) {
      Object.values(ChartManager.charts).forEach(chart => {
        this._updateChartColors(chart);
      });
    }
  },

  async setTheme(themeName) {
    this.apply(themeName);
    await window.api.setSetting('theme', themeName);
    this._reloadCharts();
  },

  async setCustomColor(color) {
    const root = document.documentElement;
    root.style.setProperty('--accent', color);
    root.style.setProperty('--accent-hover', this._darken(color, 0.1));
    root.style.setProperty('--accent-light', this._alpha(color, 0.1));
    root.style.setProperty('--accent-medium', this._alpha(color, 0.2));

    const chartColors = this._generateChartColors(color, 10);
    root.style.setProperty('--chart-colors', chartColors.join(' '));
    root.style.setProperty('--chart-pie-colors', chartColors.join(' '));

    root.style.setProperty('--heatmap-low', this._alpha(color, 0.2));
    root.style.setProperty('--heatmap-mid', this._alpha(color, 0.5));
    root.style.setProperty('--heatmap-high', this._alpha(color, 0.8));
    root.style.setProperty('--heatmap-max', this._alpha(color, 0.95));

    await window.api.setSetting('custom_theme_color', color);
    this._reloadCharts();
  },

  _reloadCharts() {
    // 销毁所有图表并重新渲染
    if (typeof ChartManager !== 'undefined') {
      Object.keys(ChartManager.charts).forEach(k => {
        if (ChartManager.charts[k]) { ChartManager.charts[k].destroy(); delete ChartManager.charts[k]; }
      });
    }
    if (typeof App !== 'undefined') App.loadTab(App.currentTab);
  },

  getChartColors(count = 10) {
    const colorsStr = getComputedStyle(document.documentElement)
      .getPropertyValue('--chart-colors').trim();
    const colors = colorsStr.split(/\s+/);
    while (colors.length < count) {
      colors.push(...colors.slice(0, count - colors.length));
    }
    return colors.slice(0, count);
  },

  getPieColors(count = 10) {
    const colorsStr = getComputedStyle(document.documentElement)
      .getPropertyValue('--chart-pie-colors').trim();
    const colors = colorsStr.split(/\s+/);
    while (colors.length < count) {
      colors.push(...colors.slice(0, count - colors.length));
    }
    return colors.slice(0, count);
  },

  getChartTextColor() {
    return getComputedStyle(document.documentElement).getPropertyValue('--chart-text').trim();
  },

  getChartGridColor() {
    return getComputedStyle(document.documentElement).getPropertyValue('--chart-grid').trim();
  },

  _updateChartColors(chart) {
    if (!chart) return;
    const textColor = this.getChartTextColor();
    const gridColor = this.getChartGridColor();

    if (chart.options.scales) {
      Object.values(chart.options.scales).forEach(scale => {
        if (scale.ticks) scale.ticks.color = textColor;
        if (scale.grid) scale.grid.color = gridColor;
      });
    }
    if (chart.options.plugins?.legend?.labels) {
      chart.options.plugins.legend.labels.color = textColor;
    }
    chart.update();
  },

  _generateChartColors(baseHex, count) {
    // 从基础色相出发，生成一组色相分布均匀的多色方案
    const base = this._hexToRgb(baseHex);
    const baseHue = this._rgbToHue(base);
    const colors = [];
    for (let i = 0; i < count; i++) {
      // 色相均匀分布围绕色环，每个相差 ~30°
      const hue = (baseHue + i * 36) % 360;
      const rgb = this._hslToRgb(hue, 55 + (i % 3) * 10, 50 + (i % 4) * 8);
      colors.push(`rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
    }
    return colors;
  },

  _rgbToHue(rgb) {
    const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0;
    if (max === min) h = 0;
    else if (max === r) h = 60 * (((g - b) / (max - min)) % 6);
    else if (max === g) h = 60 * ((b - r) / (max - min) + 2);
    else h = 60 * ((r - g) / (max - min) + 4);
    return Math.round((h + 360) % 360);
  },

  _hslToRgb(h, s, l) {
    s /= 100; l /= 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  },

  _hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : { r: 74, g: 144, b: 217 };
  },

  _darken(hex, amount) {
    const rgb = this._hexToRgb(hex);
    const r = Math.round(rgb.r * (1 - amount));
    const g = Math.round(rgb.g * (1 - amount));
    const b = Math.round(rgb.b * (1 - amount));
    return `rgb(${r}, ${g}, ${b})`;
  },

  _alpha(hex, alpha) {
    const rgb = this._hexToRgb(hex);
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  }
};
