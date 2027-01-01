/**
 * 对比标签页组件
 */
const ComparisonView = {
  async init() {
    // 设置默认日期
    var d=new Date(); var today=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    var wd=new Date(Date.now()-7*86400000); var weekAgo=wd.getFullYear()+'-'+String(wd.getMonth()+1).padStart(2,'0')+'-'+String(wd.getDate()).padStart(2,'0');
    document.getElementById('compareEnd').value = today;
    document.getElementById('compareStart').value = weekAgo;

    // 按钮事件
    document.getElementById('btnCompare').addEventListener('click', () => this.render());

    // 初始加载
    this.render();
  },

  async render() {
    const type = document.getElementById('compareType').value;
    let startDate = document.getElementById('compareStart').value;
    let endDate = document.getElementById('compareEnd').value;

    if (!startDate || !endDate) return;

    // 交换日期如果结束早于开始
    if (startDate > endDate) [startDate, endDate] = [endDate, startDate];

    const data = await window.api.getComparisonData(type, startDate, endDate);

    if (data.categories && data.categories.length > 0) {
      ChartManager.createCompareBar('barChartCompare', data);
      ChartManager.createComparePie('pieChartCompare', data);
      ChartManager.createCompareLine('lineChartCompare', data);
    } else {
      ['barChartCompare', 'pieChartCompare', 'lineChartCompare'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.parentElement.innerHTML = '<div class="empty-state"><div class="empty-icon">📋</div><div class="empty-text">该时间段暂无数据</div></div>';
      });
    }
  }
};
