/**
 * 仪表盘 — 拖拽排序
 */
const Dashboard = {
  editMode: false,
  dragPiece: null,
  gridCols: 6,

  async init() {
    await this._loadLayouts();
    this._applyAllLayouts();
  },

  toggleEditMode() {
    this.editMode = !this.editMode;
    document.getElementById('dashboard').classList.toggle('edit-mode', this.editMode);
    document.getElementById('editToolbar').classList.toggle('visible', this.editMode);
    if (!this.editMode) this._saveAllLayouts();
  },

  onPieceHeaderDown(e, piece) {
    if (!this.editMode || e.button !== 0) return;
    e.preventDefault();
    this.dragPiece = piece;
    piece.classList.add('dragging');
    var grid = piece.closest('.puzzle-grid');

    var onMove = (ev) => {
      if (!this.dragPiece) return;
      var elem = document.elementFromPoint(ev.clientX, ev.clientY);
      var target = elem ? elem.closest('.puzzle-piece') : null;
      document.querySelectorAll('.puzzle-piece.drag-over').forEach(p => p.classList.remove('drag-over'));
      if (target && target !== this.dragPiece && target.closest('.puzzle-grid') === grid) target.classList.add('drag-over');
    };
    var onUp = (ev) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!this.dragPiece) return;
      this.dragPiece.classList.remove('dragging');
      document.querySelectorAll('.puzzle-piece.drag-over').forEach(p => p.classList.remove('drag-over'));
      var elem = document.elementFromPoint(ev.clientX, ev.clientY);
      var target = elem ? elem.closest('.puzzle-piece') : null;
      if (target && target !== this.dragPiece && target.closest('.puzzle-grid') === grid) {
        this._swapPieces(this.dragPiece, target);
      }
      this.dragPiece = null;
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  },

  _swapPieces(a, b) {
    var grid = a.closest('.puzzle-grid');
    if (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) {
      grid.insertBefore(a, b.nextSibling);
    } else { grid.insertBefore(a, b); }
    var aw = a.dataset.w, ah = a.dataset.h, bw = b.dataset.w, bh = b.dataset.h;
    a.dataset.w = bw; a.dataset.h = bh;
    b.dataset.w = aw; b.dataset.h = ah;
  },

  async _saveAllLayouts() {
    var layouts = {};
    document.querySelectorAll('.puzzle-grid').forEach(grid => {
      var tabId = grid.id.replace('grid-', '');
      layouts[tabId] = [...grid.querySelectorAll('.puzzle-piece')].map(piece => ({
        id: piece.dataset.piece,
        w: parseInt(piece.dataset.w) || 2,
        h: parseInt(piece.dataset.h) || 1,
        hidden: piece.classList.contains('hidden-piece')
      }));
    });
    await window.api.setSetting('puzzle_layouts', JSON.stringify(layouts));
  },

  async _loadLayouts() {
    var saved = await window.api.getSetting('puzzle_layouts');
    if (!saved) return;
    try { this._savedLayouts = JSON.parse(saved); } catch (_) { this._savedLayouts = {}; }
  },

  _applyAllLayouts() {
    if (!this._savedLayouts) return;
    Object.entries(this._savedLayouts).forEach(([tabId, order]) => {
      var grid = document.getElementById('grid-' + tabId);
      if (!grid) return;
      order.forEach(item => {
        var piece = grid.querySelector('[data-piece="' + item.id + '"]');
        if (!piece) return;
        piece.dataset.w = item.w; piece.dataset.h = item.h;
        if (item.hidden) piece.classList.add('hidden-piece');
        grid.appendChild(piece);
      });
    });
  },

  resetLayout() {
    var defs = {'today-total':[2,1],'today-count':[2,1],'today-top':[2,1],'today-bar':[3,3],'today-pie':[3,3],'today-hourly':[6,3],'daily-bar':[6,3],'daily-list':[6,3],'weekly-bar':[6,3],'monthly-bar':[6,3],'compare-bar':[3,3],'compare-pie':[3,3],'compare-line':[6,3]};
    var ord = ['today-total','today-count','today-top','today-bar','today-pie','today-hourly','daily-bar','daily-list','weekly-bar','monthly-bar','compare-bar','compare-pie','compare-line'];
    document.querySelectorAll('.puzzle-piece').forEach(p => {
      var d = defs[p.dataset.piece] || [2,1]; p.dataset.w = d[0]; p.dataset.h = d[1]; p.classList.remove('hidden-piece');
    });
    document.querySelectorAll('.puzzle-grid').forEach(g => {
      [...g.querySelectorAll('.puzzle-piece')].sort((a,b)=>ord.indexOf(a.dataset.piece)-ord.indexOf(b.dataset.piece)).forEach(p=>g.appendChild(p));
    });
    this._saveAllLayouts();
    if (typeof App !== 'undefined') App.loadTab(App.currentTab);
  }
};
