/* ============================================================
   WebOS Pro — script.js
   Modular ES6 architecture
   ============================================================ */

'use strict';

/* ============================================================
   UTILITY HELPERS
   ============================================================ */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
const el = (tag, cls = '', attrs = {}) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  Object.assign(e, attrs);
  return e;
};
const clamp = (v, mn, mx) => Math.max(mn, Math.min(mx, v));
const uid = () => Math.random().toString(36).slice(2, 10);

/* ============================================================
   STORAGE
   ============================================================ */
class Storage {
  static get(key, def = null) {
    try { const v = localStorage.getItem('wos_' + key); return v !== null ? JSON.parse(v) : def; }
    catch { return def; }
  }
  static set(key, val) { try { localStorage.setItem('wos_' + key, JSON.stringify(val)); } catch {} }
  static remove(key) { localStorage.removeItem('wos_' + key); }
}

/* ============================================================
   NOTIFICATION SYSTEM
   ============================================================ */
class NotificationSystem {
  constructor() { this.container = $('#notifications-container'); }

  show(title, msg = '', type = 'info', duration = 4000) {
    const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
    const n = el('div', `notification ${type}`);
    n.innerHTML = `
      <div class="notif-icon">${icons[type] || 'ℹ️'}</div>
      <div class="notif-body">
        <div class="notif-title">${title}</div>
        ${msg ? `<div class="notif-msg">${msg}</div>` : ''}
      </div>
      <div class="notif-close">✕</div>`;
    this.container.appendChild(n);
    n.querySelector('.notif-close').onclick = () => this.dismiss(n);
    if (duration > 0) setTimeout(() => this.dismiss(n), duration);
    return n;
  }

  dismiss(n) {
    n.classList.add('fade-out');
    setTimeout(() => n.remove(), 300);
  }
}

/* ============================================================
   VIRTUAL FILE SYSTEM
   ============================================================ */
class FileSystem {
  constructor() {
    this.tree = Storage.get('vfs', this._defaultTree());
    this.recycleBin = Storage.get('recycleBin', []);
  }

  _defaultTree() {
    return {
      id: 'root', name: 'Root', type: 'folder', children: [
        { id: uid(), name: 'Desktop', type: 'folder', children: [] },
        { id: uid(), name: 'Documents', type: 'folder', children: [
          { id: uid(), name: 'Welcome.txt', type: 'file', content: 'Welcome to WebOS Pro!\n\nThis is your virtual file system.\nYou can create, edit, and organize files here.', created: Date.now() }
        ]},
        { id: uid(), name: 'Pictures', type: 'folder', children: [] },
        { id: uid(), name: 'Music', type: 'folder', children: [] },
        { id: uid(), name: 'Downloads', type: 'folder', children: [] },
      ]
    };
  }

  save() {
    Storage.set('vfs', this.tree);
    Storage.set('recycleBin', this.recycleBin);
  }

  getNode(id, node = this.tree) {
    if (node.id === id) return node;
    if (node.children) for (const c of node.children) { const r = this.getNode(id, c); if (r) return r; }
    return null;
  }

  getParent(id, node = this.tree, parent = null) {
    if (node.id === id) return parent;
    if (node.children) for (const c of node.children) { const r = this.getParent(id, c, node); if (r) return r; }
    return null;
  }

  getPath(id, node = this.tree, path = []) {
    if (node.id === id) return [...path, node];
    if (node.children) for (const c of node.children) {
      const r = this.getPath(id, c, [...path, node]); if (r) return r;
    }
    return null;
  }

  createFolder(parentId, name) {
    const parent = this.getNode(parentId);
    if (!parent || parent.type !== 'folder') return null;
    const node = { id: uid(), name, type: 'folder', children: [], created: Date.now() };
    parent.children.push(node); this.save(); return node;
  }

  createFile(parentId, name, content = '') {
    const parent = this.getNode(parentId);
    if (!parent || parent.type !== 'folder') return null;
    const node = { id: uid(), name, type: 'file', content, created: Date.now() };
    parent.children.push(node); this.save(); return node;
  }

  rename(id, newName) {
    const node = this.getNode(id); if (!node) return;
    node.name = newName; this.save();
  }

  delete(id) {
    const parent = this.getParent(id);
    const node = this.getNode(id);
    if (!parent || !node) return;
    parent.children = parent.children.filter(c => c.id !== id);
    this.recycleBin.push({ ...node, deletedAt: Date.now(), originalParentId: parent.id });
    this.save();
  }

  updateFileContent(id, content) {
    const node = this.getNode(id); if (node) { node.content = content; this.save(); }
  }

  restoreFromBin(id) {
    const idx = this.recycleBin.findIndex(i => i.id === id);
    if (idx === -1) return;
    const item = this.recycleBin[idx];
    let parent = this.getNode(item.originalParentId);
    if (!parent) parent = this.tree.children[0];
    parent.children.push({ ...item, deletedAt: undefined, originalParentId: undefined });
    this.recycleBin.splice(idx, 1);
    this.save();
  }

  permanentDelete(id) {
    this.recycleBin = this.recycleBin.filter(i => i.id !== id);
    this.save();
  }

  emptyBin() { this.recycleBin = []; this.save(); }

  search(query) {
    const results = []; const q = query.toLowerCase();
    const walk = (node) => {
      if (node.id !== 'root' && node.name.toLowerCase().includes(q)) results.push(node);
      if (node.children) node.children.forEach(walk);
    };
    walk(this.tree); return results;
  }
}

/* ============================================================
   WINDOW MANAGER
   ============================================================ */
class WindowManager {
  constructor() {
    this.container = $('#windows-container');
    this.windows = new Map();
    this.zCounter = 10;
    this.focused = null;
  }

  create({ id, title, icon, content, width = 700, height = 480, x, y, app }) {
    // If window exists, focus it
    if (this.windows.has(id)) { this.focus(id); return this.windows.get(id); }

    const dw = window.innerWidth, dh = window.innerHeight - 48;
    const wx = x !== undefined ? x : clamp(Math.random() * (dw - width - 60) + 30, 20, dw - width - 20);
    const wy = y !== undefined ? y : clamp(Math.random() * (dh - height - 60) + 20, 10, dh - height - 20);

    const win = el('div', 'window');
    win.id = 'win_' + id;
    win.style.cssText = `width:${width}px;height:${height}px;left:${wx}px;top:${wy}px`;

    win.innerHTML = `
      <div class="window-titlebar">
        <span class="window-icon">${icon}</span>
        <span class="window-title">${title}</span>
        <div class="window-controls">
          <button class="win-btn minimize" title="Minimize">━</button>
          <button class="win-btn maximize" title="Maximize">⊡</button>
          <button class="win-btn close" title="Close">✕</button>
        </div>
      </div>
      <div class="window-body"></div>
      <div class="resize-handle"></div>`;

    const body = win.querySelector('.window-body');
    if (typeof content === 'string') body.innerHTML = content;
    else if (content instanceof HTMLElement) body.appendChild(content);

    this.container.appendChild(win);

    const winData = { id, win, minimized: false, maximized: false, title, icon, app };
    this.windows.set(id, winData);

    // Drag
    this._makeDraggable(win, win.querySelector('.window-titlebar'), winData);
    // Resize
    this._makeResizable(win, win.querySelector('.resize-handle'));
    // Controls
    win.querySelector('.win-btn.close').onclick = () => this.close(id);
    win.querySelector('.win-btn.minimize').onclick = () => this.minimize(id);
    win.querySelector('.win-btn.maximize').onclick = () => this.toggleMaximize(id);
    win.querySelector('.window-titlebar').ondblclick = () => this.toggleMaximize(id);

    win.addEventListener('mousedown', () => this.focus(id));

    this.focus(id);
    TaskbarManager.addApp(id, title, icon);
    return winData;
  }

  focus(id) {
    if (this.focused === id) return;
    this.windows.forEach((w, wid) => {
      w.win.classList.toggle('focused', wid === id);
      w.win.style.zIndex = wid === id ? ++this.zCounter : w.win.style.zIndex;
    });
    this.focused = id;
    TaskbarManager.setFocused(id);
    const wd = this.windows.get(id);
    if (wd && wd.minimized) this.restore(id);
  }

  minimize(id) {
    const wd = this.windows.get(id); if (!wd) return;
    wd.win.classList.add('minimized');
    wd.minimized = true;
    TaskbarManager.setMinimized(id, true);
    if (this.focused === id) { this.focused = null; TaskbarManager.setFocused(null); }
  }

  restore(id) {
    const wd = this.windows.get(id); if (!wd) return;
    wd.win.classList.remove('minimized');
    wd.minimized = false;
    TaskbarManager.setMinimized(id, false);
  }

  toggleMinimize(id) {
    const wd = this.windows.get(id); if (!wd) return;
    if (wd.minimized) { this.restore(id); this.focus(id); }
    else if (this.focused === id) this.minimize(id);
    else this.focus(id);
  }

  toggleMaximize(id) {
    const wd = this.windows.get(id); if (!wd) return;
    if (wd.snapped) { wd.win.classList.remove('snapped-left','snapped-right'); wd.snapped = false; }
    if (wd.maximized) {
      wd.win.classList.remove('maximized');
      wd.win.style.cssText = wd.prevStyle || `width:700px;height:480px;left:80px;top:60px`;
      wd.maximized = false;
    } else {
      wd.prevStyle = wd.win.style.cssText;
      wd.win.classList.add('maximized');
      wd.maximized = true;
    }
  }

  close(id) {
    const wd = this.windows.get(id); if (!wd) return;
    wd.win.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    wd.win.style.opacity = '0'; wd.win.style.transform = 'scale(0.9)';
    setTimeout(() => { wd.win.remove(); this.windows.delete(id); }, 200);
    if (this.focused === id) { this.focused = null; }
    TaskbarManager.removeApp(id);
    if (wd.app && wd.app.onClose) wd.app.onClose();
  }

  snap(id, side) {
    const wd = this.windows.get(id); if (!wd) return;
    wd.win.classList.remove('maximized','snapped-left','snapped-right');
    wd.prevStyle = wd.win.style.cssText;
    wd.win.classList.add(side === 'left' ? 'snapped-left' : 'snapped-right');
    wd.snapped = true; wd.maximized = false;
    hideSnapIndicator();
  }

  _makeDraggable(win, handle, winData) {
    let sx, sy, ox, oy, dragging = false;
    handle.addEventListener('mousedown', e => {
      if (e.target.closest('.window-controls')) return;
      dragging = true; sx = e.clientX; sy = e.clientY;
      ox = win.offsetLeft; oy = win.offsetTop;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault();
    });

    const onMove = e => {
      if (!dragging) return;
      if (winData.maximized) {
        winData.win.classList.remove('maximized'); winData.maximized = false;
        win.style.width = '700px'; win.style.height = '480px';
        ox = e.clientX - 350; oy = 10;
      }
      const nx = ox + e.clientX - sx;
      const ny = oy + e.clientY - sy;
      const maxX = window.innerWidth - 80, maxY = window.innerHeight - 88;
      win.style.left = clamp(nx, -win.offsetWidth + 80, maxX) + 'px';
      win.style.top  = clamp(ny, 0, maxY) + 'px';

      // Snap zones
      if (e.clientX < 8) showSnapIndicator('left');
      else if (e.clientX > window.innerWidth - 8) showSnapIndicator('right');
      else hideSnapIndicator();
    };

    const onUp = e => {
      if (!dragging) return; dragging = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (e.clientX < 8) WM.snap(winData.id, 'left');
      else if (e.clientX > window.innerWidth - 8) WM.snap(winData.id, 'right');
      else hideSnapIndicator();
    };
  }

  _makeResizable(win, handle) {
    let resizing = false, sx, sy, sw, sh;
    handle.addEventListener('mousedown', e => {
      resizing = true; sx = e.clientX; sy = e.clientY;
      sw = win.offsetWidth; sh = win.offsetHeight;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault(); e.stopPropagation();
    });
    const onMove = e => {
      if (!resizing) return;
      win.style.width  = clamp(sw + e.clientX - sx, 300, window.innerWidth) + 'px';
      win.style.height = clamp(sh + e.clientY - sy, 200, window.innerHeight - 48) + 'px';
    };
    const onUp = () => { resizing = false; document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
  }
}

/* Snap indicator helper */
let snapInd = null;
function getSnapIndicator() {
  if (!snapInd) { snapInd = document.createElement('div'); snapInd.id='snap-indicator'; document.body.appendChild(snapInd); }
  return snapInd;
}
function showSnapIndicator(side) {
  const ind = getSnapIndicator(); ind.style.display = 'block';
  const h = window.innerHeight - 48;
  if (side === 'left') Object.assign(ind.style, { left:'4px', top:'4px', width:'calc(50% - 8px)', height:h-8+'px' });
  else Object.assign(ind.style, { left:'50%', top:'4px', width:'calc(50% - 8px)', height:h-8+'px' });
}
function hideSnapIndicator() { const ind = getSnapIndicator(); ind.style.display = 'none'; }

/* ============================================================
   TASKBAR MANAGER
   ============================================================ */
const TaskbarManager = {
  bar: null,
  apps: new Map(),

  init() { this.bar = $('#taskbar-apps'); },

  addApp(id, title, icon) {
    if (this.apps.has(id)) return;
    const btn = el('button', 'taskbar-app-btn running');
    btn.title = title;
    btn.innerHTML = `<span>${icon}</span><span class="app-label">${title.length > 12 ? title.slice(0,12)+'…' : title}</span>`;
    btn.onclick = () => WM.toggleMinimize(id);
    this.bar.appendChild(btn);
    this.apps.set(id, btn);
  },

  removeApp(id) {
    const btn = this.apps.get(id); if (btn) { btn.remove(); this.apps.delete(id); }
  },

  setFocused(id) {
    this.apps.forEach((btn, bid) => btn.classList.toggle('focused', bid === id));
  },

  setMinimized(id, v) {
    const btn = this.apps.get(id); if (btn) btn.classList.toggle('minimized', v);
  }
};

/* ============================================================
   DESKTOP ICONS MANAGER
   ============================================================ */
class DesktopIconsManager {
  constructor() {
    this.container = $('#desktop-icons-container');
    this.icons = Storage.get('desktopIcons', this._defaultIcons());
    this.selected = null;
    this.dragIcon = null;
    this.render();
    this._setupSelectionBox();
  }

  _defaultIcons() {
    return [
      { id: 'file-explorer', label: 'File Explorer', icon: '📁', x: 20, y: 20, app: 'fileExplorer' },
      { id: 'notes', label: 'Notes', icon: '📝', x: 20, y: 130, app: 'notes' },
      { id: 'calculator', label: 'Calculator', icon: '🔢', x: 20, y: 240, app: 'calculator' },
      { id: 'terminal', label: 'Terminal', icon: '💻', x: 20, y: 350, app: 'terminal' },
      { id: 'settings', label: 'Settings', icon: '⚙️', x: 20, y: 460, app: 'settings' },
      { id: 'music', label: 'Music', icon: '🎵', x: 110, y: 20, app: 'music' },
      { id: 'image-viewer', label: 'Images', icon: '🖼️', x: 110, y: 130, app: 'imageViewer' },
      { id: 'text-editor', label: 'Text Editor', icon: '✏️', x: 110, y: 240, app: 'textEditor' },
      { id: 'recycle-bin', label: 'Recycle Bin', icon: '🗑️', x: 110, y: 350, app: 'recycleBin' },
    ];
  }

  save() { Storage.set('desktopIcons', this.icons); }

  render() {
    this.container.innerHTML = '';
    this.icons.forEach(ic => this._renderIcon(ic));
  }

  _renderIcon(ic) {
    const div = el('div', 'desktop-icon');
    div.dataset.id = ic.id;
    div.style.left = ic.x + 'px'; div.style.top = ic.y + 'px';
    div.innerHTML = `<div class="icon-image">${ic.icon}</div><div class="icon-label">${ic.label}</div>`;

    // Click
    div.addEventListener('click', e => { e.stopPropagation(); this.select(ic.id); });
    // Double click
    div.addEventListener('dblclick', e => { e.stopPropagation(); AppLauncher.launch(ic.app); });
    // Right click
    div.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); this.select(ic.id); showIconContextMenu(e, ic.id); });
    // Drag
    this._makeDraggable(div, ic);
    this.container.appendChild(div);
  }

  _makeDraggable(div, ic) {
    let dragging = false, sx, sy, ox, oy, moved = false;
    div.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      dragging = true; moved = false;
      sx = e.clientX; sy = e.clientY;
      ox = ic.x; oy = ic.y;
      div.classList.add('dragging');
      e.stopPropagation();
      const onMove = e2 => {
        if (!dragging) return;
        const dx = e2.clientX - sx, dy = e2.clientY - sy;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        ic.x = clamp(ox + dx, 0, window.innerWidth - 90);
        ic.y = clamp(oy + dy, 0, window.innerHeight - 140);
        div.style.left = ic.x + 'px'; div.style.top = ic.y + 'px';
      };
      const onUp = () => {
        dragging = false;
        div.classList.remove('dragging');
        if (moved) this.save();
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

  select(id) {
    $$('.desktop-icon', this.container).forEach(d => d.classList.remove('selected'));
    this.selected = id;
    const div = this.container.querySelector(`[data-id="${id}"]`);
    if (div) div.classList.add('selected');
  }

  deselect() {
    $$('.desktop-icon', this.container).forEach(d => d.classList.remove('selected'));
    this.selected = null;
  }

  renameIcon(id) {
    const ic = this.icons.find(i => i.id === id); if (!ic) return;
    const div = this.container.querySelector(`[data-id="${id}"]`); if (!div) return;
    const labelEl = div.querySelector('.icon-label');
    const inp = el('input', 'icon-rename-input');
    inp.value = ic.label;
    labelEl.replaceWith(inp);
    inp.focus(); inp.select();
    const done = () => {
      const v = inp.value.trim() || ic.label;
      ic.label = v; inp.replaceWith(labelEl); labelEl.textContent = v; this.save();
    };
    inp.onblur = done;
    inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = ic.label; inp.blur(); } };
  }

  deleteIcon(id) {
    this.icons = this.icons.filter(i => i.id !== id);
    this.render(); this.save();
  }

  sortIcons() {
    let col = 20, row = 20;
    this.icons.forEach((ic, i) => {
      ic.x = col; ic.y = row;
      row += 110;
      if (row > window.innerHeight - 180) { row = 20; col += 90; }
    });
    this.render(); this.save();
    Notif.show('Icons sorted', '', 'success', 2000);
  }

  addIcon(label, icon, app) {
    const id = uid();
    this.icons.push({ id, label, icon, x: 200, y: 200, app });
    this.render(); this.save();
  }

  _setupSelectionBox() {
    const sel = el('div', ''); sel.id = 'selection-box'; document.body.appendChild(sel);
    let sx, sy, drawing = false;
    this.container.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target !== this.container) return;
      drawing = true; sx = e.clientX; sy = e.clientY;
      sel.style.cssText = `display:block;left:${sx}px;top:${sy}px;width:0;height:0`;
      this.deselect();
    });
    document.addEventListener('mousemove', e => {
      if (!drawing) return;
      const x = Math.min(e.clientX, sx), y = Math.min(e.clientY, sy);
      const w = Math.abs(e.clientX - sx), h = Math.abs(e.clientY - sy);
      sel.style.cssText = `display:block;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    });
    document.addEventListener('mouseup', () => { drawing = false; sel.style.display = 'none'; });
  }
}

/* ============================================================
   THEME MANAGER
   ============================================================ */
const ThemeManager = {
  current: Storage.get('theme', 'dark'),

  init() {
    document.body.className = this.current + '-theme';
    $('#theme-toggle-btn').onclick = () => this.toggle();
  },

  toggle() {
    this.current = this.current === 'dark' ? 'light' : 'dark';
    document.body.className = this.current + '-theme';
    Storage.set('theme', this.current);
    Notif.show(`${this.current === 'dark' ? 'Dark' : 'Light'} theme applied`, '', 'success', 2000);
  },

  set(theme) {
    this.current = theme;
    document.body.className = theme + '-theme';
    Storage.set('theme', theme);
  }
};

/* ============================================================
   WALLPAPER MANAGER
   ============================================================ */
const WallpaperManager = {
  wallpapers: [
    { id: 'w1', label: 'Deep Space', class: 'wp-gradient-1' },
    { id: 'w2', label: 'Nebula', class: 'wp-gradient-2' },
    { id: 'w3', label: 'Ocean Depths', class: 'wp-gradient-3' },
    { id: 'w4', label: 'Midnight Blue', class: 'wp-gradient-4' },
    { id: 'w5', label: 'Aurora', class: 'wp-gradient-5' },
    { id: 'w6', label: 'Sunset', class: 'wp-gradient-6' },
    { id: 'w7', label: 'Starfield', class: 'wp-gradient-7' },
    { id: 'w8', label: 'Steel', class: 'wp-gradient-8' },
  ],
  current: Storage.get('wallpaper', 'w1'),

  init() {
    this.apply(this.current);
    $('#wallpaper-modal-close').onclick = () => $('#wallpaper-modal').classList.add('hidden');
    $('#wallpaper-upload').onchange = e => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => { this.setCustom(ev.target.result); };
      reader.readAsDataURL(file);
    };
  },

  apply(id) {
    const layer = $('#wallpaper-layer');
    const custom = Storage.get('customWallpaper');
    if (id === 'custom' && custom) {
      layer.style.backgroundImage = `url('${custom}')`;
      layer.className = '';
      layer.style.backgroundSize = 'cover';
      this.current = 'custom'; Storage.set('wallpaper', 'custom');
      return;
    }
    const wp = this.wallpapers.find(w => w.id === id);
    if (!wp) return;
    layer.style.backgroundImage = '';
    layer.className = wp.class;
    this.current = id; Storage.set('wallpaper', id);
  },

  setCustom(dataUrl) {
    Storage.set('customWallpaper', dataUrl);
    this.apply('custom');
    Notif.show('Wallpaper updated', '', 'success', 2000);
  },

  openPicker() {
    const modal = $('#wallpaper-modal');
    const grid = $('#wallpaper-grid');
    grid.innerHTML = '';
    this.wallpapers.forEach(wp => {
      const d = el('div', 'wp-option ' + wp.class + (this.current === wp.id ? ' selected' : ''));
      d.innerHTML = `<div class="wp-option-label">${wp.label}</div>`;
      d.onclick = () => { this.apply(wp.id); $$('.wp-option').forEach(x => x.classList.remove('selected')); d.classList.add('selected'); Notif.show('Wallpaper changed', wp.label, 'success', 2000); };
      grid.appendChild(d);
    });
    modal.classList.remove('hidden');
  }
};

/* ============================================================
   CLOCK
   ============================================================ */
const Clock = {
  init() { this.update(); setInterval(() => this.update(), 1000); },
  update() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2,'0');
    const m = String(now.getMinutes()).padStart(2,'0');
    $('#clock-time').textContent = `${h}:${m}`;
    $('#clock-date').textContent = now.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
  }
};

/* ============================================================
   START MENU
   ============================================================ */
const StartMenu = {
  apps: [
    { id: 'fileExplorer', name: 'File Explorer', icon: '📁' },
    { id: 'notes', name: 'Notes', icon: '📝' },
    { id: 'calculator', name: 'Calculator', icon: '🔢' },
    { id: 'terminal', name: 'Terminal', icon: '💻' },
    { id: 'settings', name: 'Settings', icon: '⚙️' },
    { id: 'music', name: 'Music', icon: '🎵' },
    { id: 'imageViewer', name: 'Image Viewer', icon: '🖼️' },
    { id: 'textEditor', name: 'Text Editor', icon: '✏️' },
    { id: 'recycleBin', name: 'Recycle Bin', icon: '🗑️' },
  ],
  recent: Storage.get('recentApps', []),
  open: false,

  init() {
    const grid = $('#start-apps-grid');
    this.apps.forEach(app => {
      const d = el('div', 'start-app-item');
      d.innerHTML = `<span class="start-app-icon">${app.icon}</span><span class="start-app-name">${app.name}</span>`;
      d.onclick = () => { AppLauncher.launch(app.id); this.close(); };
      grid.appendChild(d);
    });
    this._renderRecent();
    $('#start-search').addEventListener('input', e => this._filterApps(e.target.value));
    $$('.power-btn').forEach(btn => btn.addEventListener('click', e => this._power(btn.dataset.action)));
    $('#start-btn').addEventListener('click', e => { e.stopPropagation(); this.toggle(); });
  },

  toggle() {
    this.open = !this.open;
    const menu = $('#start-menu');
    if (this.open) {
      menu.classList.remove('hidden');
      setTimeout(() => menu.classList.add('visible'), 10);
      closeAllPanels(['start-menu']);
      $('#start-btn').classList.add('active');
    } else this.close();
  },

  close() {
    const menu = $('#start-menu');
    menu.classList.remove('visible');
    setTimeout(() => menu.classList.add('hidden'), 300);
    $('#start-btn').classList.remove('active');
    this.open = false;
  },

  addRecent(id) {
    const app = this.apps.find(a => a.id === id); if (!app) return;
    this.recent = [app, ...this.recent.filter(r => r.id !== id)].slice(0, 5);
    Storage.set('recentApps', this.recent);
    this._renderRecent();
  },

  _renderRecent() {
    const list = $('#recent-apps-list'); list.innerHTML = '';
    this.recent.forEach(app => {
      const d = el('div', 'recent-app-item');
      d.innerHTML = `<span class="icon">${app.icon}</span><span class="name">${app.name}</span>`;
      d.onclick = () => { AppLauncher.launch(app.id); this.close(); };
      list.appendChild(d);
    });
  },

  _filterApps(q) {
    const items = $$('.start-app-item');
    items.forEach(item => {
      const name = item.querySelector('.start-app-name').textContent.toLowerCase();
      item.style.display = name.includes(q.toLowerCase()) ? '' : 'none';
    });
  },

  _power(action) {
    const actions = { sleep: 'System going to sleep...', restart: 'Restarting system...', shutdown: 'Shutting down...' };
    Notif.show(actions[action] || 'Power action', '', 'info', 2000);
    if (action === 'restart') { setTimeout(() => location.reload(), 1500); }
    if (action === 'shutdown') {
      setTimeout(() => {
        document.body.innerHTML = `<div style="background:#000;height:100vh;display:flex;align-items:center;justify-content:center;color:#333;font-size:20px;font-family:sans-serif">System shut down. Refresh page to restart.</div>`;
      }, 1500);
    }
  }
};

/* ============================================================
   APP LAUNCHER
   ============================================================ */
const AppLauncher = {
  launch(appId) {
    StartMenu.addRecent(appId);
    const launchers = {
      fileExplorer: () => Apps.FileExplorer.open(),
      notes: () => Apps.Notes.open(),
      calculator: () => Apps.Calculator.open(),
      terminal: () => Apps.Terminal.open(),
      settings: () => Apps.Settings.open(),
      music: () => Apps.Music.open(),
      imageViewer: () => Apps.ImageViewer.open(),
      textEditor: () => Apps.TextEditor.open(),
      recycleBin: () => Apps.RecycleBin.open(),
    };
    if (launchers[appId]) launchers[appId]();
    else Notif.show('App not found', appId, 'error');
  }
};

/* ============================================================
   APPLICATIONS
   ============================================================ */
const Apps = {};

/* ----- FILE EXPLORER ----- */
Apps.FileExplorer = {
  currentPath: ['root'],
  selectedItem: null,

  open() {
    const body = this._buildUI();
    WM.create({ id: 'fileExplorer', title: 'File Explorer', icon: '📁', content: body, width: 780, height: 520 });
    this._navigate('root');
  },

  _buildUI() {
    const div = el('div', 'file-explorer');
    div.innerHTML = `
      <div class="fe-toolbar">
        <button class="fe-btn" id="fe-back">◀</button>
        <button class="fe-btn" id="fe-up">▲ Up</button>
        <div class="fe-breadcrumb" id="fe-breadcrumb"></div>
        <button class="fe-btn" id="fe-new-folder">+ Folder</button>
        <button class="fe-btn" id="fe-new-file">+ File</button>
        <button class="fe-btn" id="fe-delete-btn">🗑</button>
        <input class="fe-search" type="text" id="fe-search" placeholder="Search...">
      </div>
      <div class="fe-body">
        <div class="fe-sidebar" id="fe-sidebar"></div>
        <div class="fe-content"><div class="fe-grid" id="fe-grid"></div></div>
      </div>
      <div class="fe-status" id="fe-status">Ready</div>`;

    div.querySelector('#fe-back').onclick = () => { if (this.currentPath.length > 1) { this.currentPath.pop(); this._navigate(this.currentPath[this.currentPath.length-1]); } };
    div.querySelector('#fe-up').onclick = () => { if (this.currentPath.length > 1) { this.currentPath.pop(); this._navigate(this.currentPath[this.currentPath.length-1]); } };
    div.querySelector('#fe-new-folder').onclick = () => this._newFolder(div);
    div.querySelector('#fe-new-file').onclick = () => this._newFile(div);
    div.querySelector('#fe-delete-btn').onclick = () => this._deleteSelected(div);
    div.querySelector('#fe-search').oninput = e => this._search(e.target.value, div);

    this._buildSidebar(div);
    return div;
  },

  _buildSidebar(div) {
    const sidebar = div.querySelector('#fe-sidebar');
    const quickAccess = [
      { name: 'Desktop', id: null, icon: '🖥️' },
      { name: 'Documents', id: null, icon: '📄' },
      { name: 'Pictures', id: null, icon: '🖼️' },
      { name: 'Music', id: null, icon: '🎵' },
      { name: 'Downloads', id: null, icon: '⬇️' },
    ];
    const root = VFS.tree;
    quickAccess.forEach(qa => {
      const folder = root.children.find(c => c.name === qa.name);
      if (!folder) return;
      const item = el('div', 'sidebar-item');
      item.innerHTML = `<span>${qa.icon}</span><span>${qa.name}</span>`;
      item.onclick = () => { this.currentPath = ['root', folder.id]; this._navigate(folder.id, div); $$('.sidebar-item', div).forEach(s => s.classList.remove('active')); item.classList.add('active'); };
      sidebar.appendChild(item);
    });
  },

  _navigate(nodeId, div) {
    if (!div) div = document.querySelector('.file-explorer'); if (!div) return;
    const node = VFS.getNode(nodeId); if (!node) return;
    const grid = div.querySelector('#fe-grid'); grid.innerHTML = '';
    const path = VFS.getPath(nodeId);
    const breadcrumb = div.querySelector('#fe-breadcrumb');
    breadcrumb.innerHTML = '';
    if (path) path.forEach((n, i) => {
      const s = el('span', 'breadcrumb-part');
      s.textContent = n.name === 'Root' ? '💻 PC' : n.name;
      s.onclick = () => { this.currentPath = path.slice(0, i+1).map(p => p.id); this._navigate(n.id, div); };
      breadcrumb.appendChild(s);
      if (i < path.length - 1) { const sep = el('span'); sep.textContent = ' › '; breadcrumb.appendChild(sep); }
    });

    if (node.children && node.children.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text-dim);font-size:13px">📂 Empty folder</div>`;
    }

    (node.children || []).forEach(child => {
      const item = el('div', 'fe-item');
      item.dataset.id = child.id;
      item.innerHTML = `<span class="item-icon">${child.type === 'folder' ? '📁' : this._fileIcon(child.name)}</span><span class="item-name">${child.name}</span>`;
      item.onclick = () => { $$('.fe-item', div).forEach(i => i.classList.remove('selected')); item.classList.add('selected'); this.selectedItem = child.id; };
      item.ondblclick = () => {
        if (child.type === 'folder') { this.currentPath.push(child.id); this._navigate(child.id, div); }
        else { Apps.TextEditor.openFile(child); }
      };
      item.oncontextmenu = e => {
        e.preventDefault();
        this._showItemMenu(e, child, div);
      };
      grid.appendChild(item);
    });

    div.querySelector('#fe-status').textContent = `${(node.children||[]).length} items`;
  },

  _fileIcon(name) {
    const ext = name.split('.').pop().toLowerCase();
    const icons = { txt: '📄', js: '📜', html: '🌐', css: '🎨', json: '📋', md: '📝', png: '🖼️', jpg: '🖼️', mp3: '🎵', mp4: '🎬', pdf: '📰' };
    return icons[ext] || '📄';
  },

  _newFolder(div) {
    const name = prompt('Folder name:'); if (!name) return;
    const parentId = this.currentPath[this.currentPath.length - 1];
    VFS.createFolder(parentId, name);
    this._navigate(parentId, div);
    Notif.show('Folder created', name, 'success', 2000);
  },

  _newFile(div) {
    const name = prompt('File name (e.g. note.txt):'); if (!name) return;
    const parentId = this.currentPath[this.currentPath.length - 1];
    VFS.createFile(parentId, name);
    this._navigate(parentId, div);
    Notif.show('File created', name, 'success', 2000);
  },

  _deleteSelected(div) {
    if (!this.selectedItem) { Notif.show('Select an item first', '', 'warning', 2000); return; }
    if (!confirm('Move to Recycle Bin?')) return;
    VFS.delete(this.selectedItem);
    this.selectedItem = null;
    this._navigate(this.currentPath[this.currentPath.length-1], div);
    Notif.show('Moved to Recycle Bin', '', 'success', 2000);
  },

  _search(q, div) {
    if (!q) { this._navigate(this.currentPath[this.currentPath.length-1], div); return; }
    const results = VFS.search(q);
    const grid = div.querySelector('#fe-grid'); grid.innerHTML = '';
    results.forEach(node => {
      const item = el('div', 'fe-item');
      item.innerHTML = `<span class="item-icon">${node.type === 'folder' ? '📁' : this._fileIcon(node.name)}</span><span class="item-name">${node.name}</span>`;
      grid.appendChild(item);
    });
    if (!results.length) grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text-dim)">No results for "${q}"</div>`;
  },

  _showItemMenu(e, node, div) {
    const menu = el('div', '');
    menu.style.cssText = `position:fixed;left:${e.clientX}px;top:${e.clientY}px;z-index:600;background:var(--surface2);backdrop-filter:blur(20px);border:1px solid var(--glass-border);border-radius:8px;padding:4px;min-width:160px;box-shadow:var(--shadow);animation:ctxAppear .15s ease`;
    const items = [
      { label: node.type==='folder' ? '📂 Open' : '✏️ Open', fn: () => { if(node.type==='folder'){this.currentPath.push(node.id);this._navigate(node.id,div);}else{Apps.TextEditor.openFile(node);} } },
      { label: '✏️ Rename', fn: () => { const n=prompt('New name:',node.name);if(n){VFS.rename(node.id,n);this._navigate(this.currentPath[this.currentPath.length-1],div);} } },
      { label: '🗑️ Delete', fn: () => { if(confirm('Move to Recycle Bin?')){VFS.delete(node.id);this._navigate(this.currentPath[this.currentPath.length-1],div);Notif.show('Moved to Recycle Bin','','success',2000);} } },
    ];
    items.forEach(item => {
      const d = el('div', 'ctx-item'); d.textContent = item.label;
      d.onclick = () => { item.fn(); menu.remove(); };
      menu.appendChild(d);
    });
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener('click', () => menu.remove(), { once: true }), 0);
  }
};

/* ----- NOTES APP ----- */
Apps.Notes = {
  notes: Storage.get('notes', [{ id: 'default', title: 'Welcome', content: 'Start writing your notes here!', created: Date.now() }]),
  currentNote: null,

  open() {
    const body = this._buildUI();
    WM.create({ id: 'notes', title: 'Notes', icon: '📝', content: body, width: 700, height: 500 });
    if (this.notes.length) this._loadNote(this.notes[0].id);
  },

  _buildUI() {
    const div = el('div', 'notes-app');
    div.innerHTML = `
      <div class="notes-sidebar">
        <div class="notes-toolbar">
          <button class="fe-btn" id="notes-new">+ New</button>
          <button class="fe-btn" id="notes-delete">🗑</button>
        </div>
        <input class="note-search" type="text" placeholder="Search notes..." id="note-search">
        <div class="notes-list" id="notes-list"></div>
      </div>
      <div class="notes-editor">
        <div class="notes-editor-toolbar">
          <button class="fmt-btn" title="Bold" onclick="document.execCommand('bold')"><b>B</b></button>
          <button class="fmt-btn" title="Italic" onclick="document.execCommand('italic')"><i>I</i></button>
          <button class="fmt-btn" title="Underline" onclick="document.execCommand('underline')"><u>U</u></button>
          <button class="fmt-btn" title="Bullet list" onclick="document.execCommand('insertUnorderedList')">≡</button>
          <span style="flex:1"></span>
          <span id="note-saved-status" style="font-size:11px;color:var(--text-dim)"></span>
        </div>
        <input class="note-title-input" type="text" id="note-title" placeholder="Note title..." value="">
        <div class="note-content-area" id="note-content" contenteditable="true" spellcheck="true"></div>
      </div>`;

    div.querySelector('#notes-new').onclick = () => this._newNote(div);
    div.querySelector('#notes-delete').onclick = () => this._deleteNote(div);
    div.querySelector('#note-search').oninput = e => this._filterNotes(e.target.value, div);

    const titleInp = div.querySelector('#note-title');
    const contentEl = div.querySelector('#note-content');
    const savedStatus = div.querySelector('#note-saved-status');
    let saveTimer;
    const autosave = () => {
      if (!this.currentNote) return;
      const note = this.notes.find(n => n.id === this.currentNote);
      if (!note) return;
      note.title = titleInp.value || 'Untitled';
      note.content = contentEl.innerHTML;
      note.updated = Date.now();
      Storage.set('notes', this.notes);
      savedStatus.textContent = 'Saved ✓';
      setTimeout(() => savedStatus.textContent = '', 2000);
      this._renderNoteList(div);
    };
    titleInp.oninput = () => { clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 500); };
    contentEl.oninput = () => { clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 500); };

    this._renderNoteList(div);
    return div;
  },

  _renderNoteList(div, filter = '') {
    const list = div.querySelector('#notes-list'); if (!list) return;
    list.innerHTML = '';
    const notes = filter ? this.notes.filter(n => n.title.toLowerCase().includes(filter) || n.content.toLowerCase().includes(filter)) : this.notes;
    notes.forEach(note => {
      const item = el('div', 'note-item' + (note.id === this.currentNote ? ' active' : ''));
      const preview = note.content.replace(/<[^>]+>/g,'').slice(0,40);
      item.innerHTML = `<div class="note-item-title">${note.title || 'Untitled'}</div><div class="note-item-preview">${preview || 'Empty note'}</div>`;
      item.onclick = () => this._loadNote(note.id);
      list.appendChild(item);
    });
  },

  _loadNote(id) {
    this.currentNote = id;
    const note = this.notes.find(n => n.id === id); if (!note) return;
    const div = document.querySelector('.notes-app'); if (!div) return;
    div.querySelector('#note-title').value = note.title;
    div.querySelector('#note-content').innerHTML = note.content;
    this._renderNoteList(div);
  },

  _newNote(div) {
    const note = { id: uid(), title: 'New Note', content: '', created: Date.now() };
    this.notes.unshift(note);
    Storage.set('notes', this.notes);
    this._renderNoteList(div);
    this._loadNote(note.id);
  },

  _deleteNote(div) {
    if (!this.currentNote) return;
    if (!confirm('Delete this note?')) return;
    this.notes = this.notes.filter(n => n.id !== this.currentNote);
    Storage.set('notes', this.notes);
    this.currentNote = this.notes.length ? this.notes[0].id : null;
    this._renderNoteList(div);
    if (this.currentNote) this._loadNote(this.currentNote);
    else { div.querySelector('#note-title').value = ''; div.querySelector('#note-content').innerHTML = ''; }
    Notif.show('Note deleted', '', 'success', 2000);
  },

  _filterNotes(q, div) { this._renderNoteList(div, q.toLowerCase()); }
};

/* ----- CALCULATOR ----- */
Apps.Calculator = {
  expr: '', result: '0', history: [],

  open() {
    const body = this._buildUI();
    WM.create({ id: 'calculator', title: 'Calculator', icon: '🔢', content: body, width: 320, height: 500 });
  },

  _buildUI() {
    const div = el('div', 'calculator');
    div.innerHTML = `
      <div class="calc-display">
        <div class="calc-expr" id="calc-expr"></div>
        <div class="calc-result" id="calc-result">0</div>
      </div>
      <div class="calc-history" id="calc-history"></div>
      <div class="calc-grid" id="calc-grid"></div>`;

    const buttons = [
      {l:'C',c:'danger'},{l:'±',c:'accent'},{l:'%',c:'accent'},{l:'÷',c:'accent'},
      {l:'7'},{l:'8'},{l:'9'},{l:'×',c:'accent'},
      {l:'4'},{l:'5'},{l:'6'},{l:'−',c:'accent'},
      {l:'1'},{l:'2'},{l:'3'},{l:'+',c:'accent'},
      {l:'0',w:true},{l:'.'},{l:'=',c:'equal'},
    ];
    const grid = div.querySelector('#calc-grid');
    buttons.forEach(b => {
      const btn = el('button', 'calc-btn' + (b.c?' '+b.c:''));
      btn.textContent = b.l;
      if (b.w) btn.style.gridColumn = 'span 2';
      btn.onclick = () => this._press(b.l, div);
      grid.appendChild(btn);
    });

    // Keyboard support
    div.addEventListener('keydown', e => this._key(e, div));
    div.tabIndex = 0;

    return div;
  },

  _press(key, div) {
    if (key === 'C') { this.expr = ''; this.result = '0'; }
    else if (key === '=') {
      try {
        const expr = this.expr.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
        const res = Function('"use strict";return(' + expr + ')')();
        this.history.push(`${this.expr} = ${res}`);
        if (this.history.length > 5) this.history.shift();
        this.result = String(+res.toFixed(10));
        this.expr = this.result;
        this._updateHistory(div);
      } catch { this.result = 'Error'; this.expr = ''; }
    }
    else if (key === '±') { this.expr = this.expr ? String(-parseFloat(this.expr)) : '0'; this.result = this.expr; }
    else if (key === '%') { try { this.result = String(parseFloat(this.expr)/100); this.expr = this.result; } catch{} }
    else {
      if (this.result === 'Error' && !['÷','×','−','+'].includes(key)) this.expr = '';
      this.expr += key;
      try {
        const expr = this.expr.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
        this.result = String(+Function('"use strict";return(' + expr + ')')().toFixed(10));
      } catch { this.result = this.expr; }
    }
    div.querySelector('#calc-expr').textContent = this.expr;
    div.querySelector('#calc-result').textContent = this.result;
  },

  _key(e, div) {
    const map = {'Enter':'=','Backspace':'C','+':'+','-':'−','*':'×','/':'÷','%':'%'};
    const k = map[e.key] || (/[\d.]/.test(e.key) ? e.key : null);
    if (k) { e.preventDefault(); this._press(k, div); }
  },

  _updateHistory(div) {
    const h = div.querySelector('#calc-history'); if (!h) return;
    h.innerHTML = this.history.map(l => `<div class="calc-history-item"><span>${l.split('=')[0]}</span><span>${l.split('=')[1]}</span></div>`).join('');
    h.scrollTop = h.scrollHeight;
  }
};

/* ----- TERMINAL ----- */
Apps.Terminal = {
  history: [], histIdx: -1,

  open() {
    const body = this._buildUI();
    WM.create({ id: 'terminal', title: 'Terminal', icon: '💻', content: body, width: 660, height: 420 });
  },

  _buildUI() {
    const div = el('div', 'terminal');
    div.innerHTML = `
      <div class="terminal-output" id="term-out">
        <p class="term-line term-info">WebOS Pro Terminal v1.0</p>
        <p class="term-line term-info">Type 'help' for available commands.</p>
        <p class="term-line"> </p>
      </div>
      <div class="terminal-input-row">
        <span class="term-prompt-label">user@webos:~$</span>
        <input class="terminal-input" type="text" id="term-in" autocomplete="off" spellcheck="false">
      </div>`;
    const inp = div.querySelector('#term-in');
    const out = div.querySelector('#term-out');
    inp.onkeydown = e => {
      if (e.key === 'Enter') { this._run(inp.value.trim(), out); inp.value = ''; }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (this.histIdx < this.history.length-1) { this.histIdx++; inp.value = this.history[this.history.length-1-this.histIdx] || ''; } }
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (this.histIdx > 0) { this.histIdx--; inp.value = this.history[this.history.length-1-this.histIdx] || ''; } else { this.histIdx = -1; inp.value = ''; } }
    };
    div.onclick = () => inp.focus();
    return div;
  },

  _run(cmd, out) {
    if (!cmd) return;
    if (this.history[this.history.length-1] !== cmd) this.history.push(cmd);
    this.histIdx = -1;
    this._print(out, `user@webos:~$ ${cmd}`, 'term-prompt');
    const [c, ...args] = cmd.trim().split(/\s+/);
    const arg = args.join(' ');

    const cmds = {
      help: () => {
        const helpText = [
          'Available commands:',
          '  help        — Show this help',
          '  date        — Show current date',
          '  time        — Show current time',
          '  clear       — Clear terminal',
          '  about       — About WebOS Pro',
          '  ls [path]   — List files',
          '  mkdir <n>   — Create folder',
          '  touch <n>   — Create file',
          '  echo <text> — Print text',
          '  theme dark|light — Change theme',
          '  wallpaper   — Open wallpaper picker',
          '  calc <expr> — Quick calculation',
          '  whoami      — Show user info',
          '  uname       — System info',
        ];
        helpText.forEach(l => this._print(out, l, 'term-output'));
      },
      date: () => this._print(out, new Date().toLocaleDateString('en-US', {weekday:'long',year:'numeric',month:'long',day:'numeric'}), 'term-success'),
      time: () => this._print(out, new Date().toLocaleTimeString(), 'term-success'),
      clear: () => { out.innerHTML = ''; },
      about: () => {
        ['WebOS Pro v1.0.0', 'Built with HTML, CSS & JavaScript', 'Running in: ' + navigator.userAgent.split(')')[0].split('(')[1], '© 2025 WebOS Pro'].forEach(l => this._print(out, l, 'term-info'));
      },
      whoami: () => this._print(out, 'user (WebOS User)', 'term-success'),
      uname: () => this._print(out, `WebOS Pro 1.0 ${navigator.platform || 'Browser'} JavaScript`, 'term-info'),
      ls: () => {
        const node = arg ? VFS.search(arg)[0] : VFS.getNode(VFS.tree.children[0].id);
        const root = VFS.tree;
        root.children.forEach(c => this._print(out, (c.type==='folder'?'📁 ':'📄 ') + c.name, 'term-output'));
      },
      mkdir: () => {
        if (!arg) { this._print(out, 'Usage: mkdir <name>', 'term-error'); return; }
        const parent = VFS.tree.children[0];
        VFS.createFolder(parent.id, arg);
        this._print(out, `Created folder: ${arg}`, 'term-success');
        Notif.show('Folder created', arg, 'success', 2000);
      },
      touch: () => {
        if (!arg) { this._print(out, 'Usage: touch <name>', 'term-error'); return; }
        const parent = VFS.tree.children[0];
        VFS.createFile(parent.id, arg);
        this._print(out, `Created file: ${arg}`, 'term-success');
        Notif.show('File created', arg, 'success', 2000);
      },
      echo: () => this._print(out, arg || '', 'term-output'),
      theme: () => {
        if (arg === 'dark' || arg === 'light') { ThemeManager.set(arg); this._print(out, `Theme set to ${arg}`, 'term-success'); }
        else this._print(out, 'Usage: theme dark|light', 'term-error');
      },
      wallpaper: () => { WallpaperManager.openPicker(); this._print(out, 'Wallpaper picker opened', 'term-info'); },
      calc: () => {
        if (!arg) { this._print(out, 'Usage: calc <expression>', 'term-error'); return; }
        try {
          const res = Function('"use strict";return(' + arg + ')')();
          this._print(out, `${arg} = ${res}`, 'term-success');
        } catch { this._print(out, 'Invalid expression', 'term-error'); }
      },
    };

    if (cmds[c.toLowerCase()]) cmds[c.toLowerCase()]();
    else this._print(out, `Command not found: ${c}. Type 'help' for commands.`, 'term-error');

    this._print(out, '', 'term-output');
    out.scrollTop = out.scrollHeight;
  },

  _print(out, text, cls) {
    const p = el('p', 'term-line ' + cls); p.textContent = text; out.appendChild(p);
  }
};

/* ----- SETTINGS ----- */
Apps.Settings = {
  open() {
    const body = this._buildUI();
    WM.create({ id: 'settings', title: 'Settings', icon: '⚙️', content: body, width: 680, height: 520 });
  },

  _buildUI() {
    const div = el('div', 'settings-app');
    div.innerHTML = `
      <div class="settings-nav">
        <div class="settings-nav-item active" data-section="appearance">🎨 Appearance</div>
        <div class="settings-nav-item" data-section="personalization">✨ Personalization</div>
        <div class="settings-nav-item" data-section="system">💻 System</div>
        <div class="settings-nav-item" data-section="about">ℹ️ About</div>
      </div>
      <div class="settings-content" id="settings-content">
        <!-- Appearance -->
        <div class="settings-section active" id="sec-appearance">
          <div class="settings-h1">Appearance</div>
          <div class="settings-card">
            <div class="settings-row">
              <div><div class="settings-label">Dark Mode</div><div class="settings-sublabel">Switch between dark and light theme</div></div>
              <div class="toggle-switch ${ThemeManager.current==='dark'?'on':''}" id="dark-mode-toggle"></div>
            </div>
            <div class="settings-row">
              <div><div class="settings-label">Accent Color</div><div class="settings-sublabel">Choose your accent color</div></div>
              <div style="display:flex;gap:6px" id="accent-colors">
                <div style="width:24px;height:24px;border-radius:50%;background:#58a6ff;cursor:pointer;border:2px solid rgba(255,255,255,0.3)" title="Blue"></div>
                <div style="width:24px;height:24px;border-radius:50%;background:#3fb950;cursor:pointer" title="Green"></div>
                <div style="width:24px;height:24px;border-radius:50%;background:#d2a8ff;cursor:pointer" title="Purple"></div>
                <div style="width:24px;height:24px;border-radius:50%;background:#f78166;cursor:pointer" title="Orange"></div>
                <div style="width:24px;height:24px;border-radius:50%;background:#ff7b72;cursor:pointer" title="Red"></div>
              </div>
            </div>
          </div>
        </div>
        <!-- Personalization -->
        <div class="settings-section" id="sec-personalization">
          <div class="settings-h1">Personalization</div>
          <div class="settings-card">
            <div class="settings-label" style="margin-bottom:10px">Wallpaper</div>
            <div class="wp-grid" id="settings-wp-grid"></div>
          </div>
          <div class="settings-card" style="margin-top:10px">
            <button class="btn-primary" id="open-wp-picker">🖼️ Open Wallpaper Picker</button>
          </div>
        </div>
        <!-- System -->
        <div class="settings-section" id="sec-system">
          <div class="settings-h1">System</div>
          <div class="settings-card">
            <div class="settings-row">
              <div class="settings-label">Animations</div>
              <div class="toggle-switch on" id="anim-toggle"></div>
            </div>
            <div class="settings-row">
              <div class="settings-label">Notifications</div>
              <div class="toggle-switch on" id="notif-toggle"></div>
            </div>
          </div>
          <div class="settings-card" style="margin-top:10px">
            <div class="settings-row">
              <div><div class="settings-label">Clear App Data</div><div class="settings-sublabel">Reset all settings and files</div></div>
              <button class="btn-danger" id="clear-data-btn">Clear</button>
            </div>
          </div>
        </div>
        <!-- About -->
        <div class="settings-section" id="sec-about">
          <div class="settings-h1">About WebOS Pro</div>
          <div class="settings-card">
            <div class="sysinfo-row"><span class="sysinfo-key">OS Name</span><span class="sysinfo-val">WebOS Pro</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Version</span><span class="sysinfo-val">1.0.0</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Build</span><span class="sysinfo-val">2025.06</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Browser</span><span class="sysinfo-val" id="browser-info">Detecting...</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Platform</span><span class="sysinfo-val">${navigator.platform||'Browser'}</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Screen</span><span class="sysinfo-val">${screen.width}×${screen.height}</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Language</span><span class="sysinfo-val">${navigator.language}</span></div>
            <div class="sysinfo-row"><span class="sysinfo-key">Storage Used</span><span class="sysinfo-val" id="storage-info">Calculating...</span></div>
          </div>
        </div>
      </div>`;

    // Nav
    div.querySelectorAll('.settings-nav-item').forEach(item => {
      item.onclick = () => {
        div.querySelectorAll('.settings-nav-item').forEach(n => n.classList.remove('active'));
        div.querySelectorAll('.settings-section').forEach(s => s.classList.remove('active'));
        item.classList.add('active');
        div.querySelector('#sec-' + item.dataset.section).classList.add('active');
      };
    });

    // Theme toggle
    const darkToggle = div.querySelector('#dark-mode-toggle');
    darkToggle.onclick = () => { ThemeManager.toggle(); darkToggle.classList.toggle('on', ThemeManager.current === 'dark'); };

    // Wallpaper grid
    const wpGrid = div.querySelector('#settings-wp-grid');
    WallpaperManager.wallpapers.forEach(wp => {
      const thumb = el('div', 'wallpaper-thumb ' + wp.class + (WallpaperManager.current === wp.id ? ' selected' : ''));
      thumb.title = wp.label;
      thumb.onclick = () => { WallpaperManager.apply(wp.id); wpGrid.querySelectorAll('.wallpaper-thumb').forEach(t => t.classList.remove('selected')); thumb.classList.add('selected'); Notif.show('Wallpaper changed', wp.label, 'success', 2000); };
      wpGrid.appendChild(thumb);
    });
    div.querySelector('#open-wp-picker').onclick = () => WallpaperManager.openPicker();
    div.querySelector('#clear-data-btn').onclick = () => { if (confirm('Clear ALL data? This cannot be undone.')) { localStorage.clear(); location.reload(); } };

    // System info
    setTimeout(() => {
      const b = div.querySelector('#browser-info');
      if (b) b.textContent = navigator.userAgent.match(/(Chrome|Firefox|Safari|Edge)\/[\d.]+/)?.[0] || 'Unknown';
      const si = div.querySelector('#storage-info');
      if (si) { let size = 0; for (let k in localStorage) size += (localStorage[k]||'').length; si.textContent = (size/1024).toFixed(1) + ' KB'; }
    }, 100);

    return div;
  }
};

/* ----- MUSIC PLAYER ----- */
Apps.Music = {
  playlist: [],
  currentTrack: -1,
  audio: null,
  playing: false,

  open() {
    const body = this._buildUI();
    WM.create({ id: 'music', title: 'Music Player', icon: '🎵', content: body, width: 340, height: 580 });
  },

  _buildUI() {
    const div = el('div', 'music-player');
    div.innerHTML = `
      <div class="music-cover" id="music-cover">🎵</div>
      <div class="music-info">
        <div class="music-title" id="music-title">No track loaded</div>
        <div class="music-artist" id="music-artist">Load music to start</div>
      </div>
      <div class="music-progress">
        <input type="range" id="music-seek" min="0" max="100" value="0">
        <div class="music-time"><span id="music-cur">0:00</span><span id="music-dur">0:00</span></div>
      </div>
      <div class="music-controls">
        <button class="music-btn" id="music-prev" title="Previous">⏮</button>
        <button class="music-btn play" id="music-play" title="Play/Pause">▶</button>
        <button class="music-btn" id="music-next" title="Next">⏭</button>
      </div>
      <div class="music-volume">
        <span>🔈</span>
        <input type="range" id="music-vol" min="0" max="100" value="70">
        <span>🔊</span>
      </div>
      <label class="music-upload-btn">📁 Load Music Files<input type="file" accept="audio/*" multiple style="display:none" id="music-file-input"></label>
      <div class="music-playlist" id="music-playlist"></div>`;

    div.querySelector('#music-play').onclick = () => this._togglePlay(div);
    div.querySelector('#music-prev').onclick = () => this._prev(div);
    div.querySelector('#music-next').onclick = () => this._next(div);
    div.querySelector('#music-vol').oninput = e => { if (this.audio) this.audio.volume = e.target.value/100; };
    div.querySelector('#music-file-input').onchange = e => this._loadFiles(Array.from(e.target.files), div);

    const seek = div.querySelector('#music-seek');
    seek.oninput = e => { if (this.audio && this.audio.duration) this.audio.currentTime = (e.target.value/100) * this.audio.duration; };

    this._setupAudio(div);
    return div;
  },

  _setupAudio(div) {
    if (!this.audio) this.audio = new Audio();
    this.audio.volume = 0.7;
    this.audio.ontimeupdate = () => {
      if (!this.audio.duration) return;
      const pct = (this.audio.currentTime / this.audio.duration) * 100;
      const seekEl = div.querySelector('#music-seek'); if (seekEl) seekEl.value = pct;
      const curEl = div.querySelector('#music-cur'); if (curEl) curEl.textContent = this._fmt(this.audio.currentTime);
    };
    this.audio.onloadedmetadata = () => {
      const durEl = div.querySelector('#music-dur'); if (durEl) durEl.textContent = this._fmt(this.audio.duration);
    };
    this.audio.onended = () => this._next(div);
  },

  _loadFiles(files, div) {
    files.forEach(f => this.playlist.push({ name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f) }));
    this._renderPlaylist(div);
    if (this.currentTrack === -1) this._loadTrack(0, div);
  },

  _renderPlaylist(div) {
    const pl = div.querySelector('#music-playlist'); if (!pl) return;
    pl.innerHTML = '';
    this.playlist.forEach((t, i) => {
      const item = el('div', 'playlist-item' + (i === this.currentTrack ? ' active' : ''));
      item.innerHTML = `<span class="playlist-item-num">${i+1}</span><span>${t.name}</span>`;
      item.ondblclick = () => this._loadTrack(i, div);
      pl.appendChild(item);
    });
  },

  _loadTrack(idx, div) {
    if (!this.playlist[idx]) return;
    this.currentTrack = idx;
    this.audio.src = this.playlist[idx].url;
    const titleEl = div.querySelector('#music-title'); if (titleEl) titleEl.textContent = this.playlist[idx].name;
    const artistEl = div.querySelector('#music-artist'); if (artistEl) artistEl.textContent = `Track ${idx+1} of ${this.playlist.length}`;
    this._play(div);
    this._renderPlaylist(div);
  },

  _play(div) {
    this.audio.play().catch(()=>{});
    this.playing = true;
    const btn = div.querySelector('#music-play'); if (btn) btn.textContent = '⏸';
    const cover = div.querySelector('#music-cover'); if (cover) cover.classList.add('spinning');
  },

  _pause(div) {
    this.audio.pause();
    this.playing = false;
    const btn = div.querySelector('#music-play'); if (btn) btn.textContent = '▶';
    const cover = div.querySelector('#music-cover'); if (cover) cover.classList.remove('spinning');
  },

  _togglePlay(div) { if (this.playing) this._pause(div); else this._play(div); },
  _prev(div) { if (this.currentTrack > 0) this._loadTrack(this.currentTrack - 1, div); },
  _next(div) { if (this.currentTrack < this.playlist.length - 1) this._loadTrack(this.currentTrack + 1, div); else this._pause(div); },
  _fmt(s) { const m = Math.floor(s/60); return m+':'+String(Math.floor(s%60)).padStart(2,'0'); }
};

/* ----- IMAGE VIEWER ----- */
Apps.ImageViewer = {
  scale: 1, rotation: 0,

  open() {
    const body = this._buildUI();
    WM.create({ id: 'imageViewer', title: 'Image Viewer', icon: '🖼️', content: body, width: 680, height: 500 });
  },

  _buildUI() {
    const div = el('div', 'image-viewer');
    div.innerHTML = `
      <div class="iv-toolbar">
        <label class="iv-btn">📂 Open <input type="file" accept="image/*" style="display:none" id="iv-file"></label>
        <button class="iv-btn" id="iv-zin">🔍+</button>
        <button class="iv-btn" id="iv-zout">🔍−</button>
        <button class="iv-btn" id="iv-reset">⊡ Reset</button>
        <button class="iv-btn" id="iv-rotate">↻ Rotate</button>
        <button class="iv-btn" id="iv-fullscreen">⛶ Full</button>
        <span id="iv-info" style="font-size:11px;color:var(--text-dim);margin-left:auto;"></span>
      </div>
      <div class="iv-canvas" id="iv-canvas">
        <div class="iv-empty" id="iv-empty">🖼️<br>Drop an image or click Open</div>
        <img id="iv-img" style="display:none;transform-origin:center;cursor:zoom-in;">
      </div>`;

    div.querySelector('#iv-file').onchange = e => this._load(e.target.files[0], div);
    div.querySelector('#iv-zin').onclick = () => this._zoom(0.2, div);
    div.querySelector('#iv-zout').onclick = () => this._zoom(-0.2, div);
    div.querySelector('#iv-reset').onclick = () => this._resetView(div);
    div.querySelector('#iv-rotate').onclick = () => this._rotate(div);
    div.querySelector('#iv-fullscreen').onclick = () => { const c = div.querySelector('#iv-canvas'); c.requestFullscreen?.(); };

    const img = div.querySelector('#iv-img');
    img.onclick = e => this._zoom(e.ctrlKey ? -0.2 : 0.2, div);

    const canvas = div.querySelector('#iv-canvas');
    canvas.addEventListener('dragover', e => e.preventDefault());
    canvas.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) this._load(e.dataTransfer.files[0], div); });
    return div;
  },

  _load(file, div) {
    const url = URL.createObjectURL(file);
    const img = div.querySelector('#iv-img');
    this.scale = 1; this.rotation = 0;
    img.onload = () => {
      div.querySelector('#iv-empty').style.display = 'none';
      img.style.display = 'block';
      div.querySelector('#iv-info').textContent = `${file.name} — ${img.naturalWidth}×${img.naturalHeight}`;
      this._updateTransform(img);
    };
    img.src = url;
  },

  _zoom(delta, div) { this.scale = clamp(this.scale + delta, 0.1, 5); this._updateTransform(div.querySelector('#iv-img')); },
  _rotate(div) { this.rotation = (this.rotation + 90) % 360; this._updateTransform(div.querySelector('#iv-img')); },
  _resetView(div) { this.scale = 1; this.rotation = 0; this._updateTransform(div.querySelector('#iv-img')); },
  _updateTransform(img) { img.style.transform = `scale(${this.scale}) rotate(${this.rotation}deg)`; }
};

/* ----- TEXT EDITOR ----- */
Apps.TextEditor = {
  open() {
    const body = this._buildUI();
    WM.create({ id: 'textEditor', title: 'Text Editor', icon: '✏️', content: body, width: 680, height: 500 });
  },

  openFile(node) {
    const wd = WM.windows.get('textEditor');
    if (wd) {
      WM.focus('textEditor');
      this._setContent(node.name, node.content, node.id);
      return;
    }
    const body = this._buildUI(node.name, node.content, node.id);
    WM.create({ id: 'textEditor', title: 'Text Editor', icon: '✏️', content: body, width: 680, height: 500 });
  },

  _buildUI(filename = 'untitled.txt', content = '', fileId = null) {
    const div = el('div', 'text-editor');
    div.innerHTML = `
      <div class="te-toolbar">
        <label class="te-btn">📂 Open<input type="file" accept=".txt,.js,.html,.css,.json,.md" style="display:none" id="te-open"></label>
        <button class="te-btn" id="te-save">💾 Save</button>
        <button class="te-btn" id="te-new">+ New</button>
        <button class="te-btn" id="te-download">⬇ Download</button>
        <input class="te-filename" type="text" id="te-filename" value="${filename}">
        <span style="margin-left:auto;font-size:11px;color:var(--text-dim)" id="te-status"></span>
      </div>
      <textarea class="te-textarea" id="te-textarea" spellcheck="true">${content}</textarea>
      <div class="te-statusbar">
        <span id="te-chars">0 chars</span>
        <span id="te-lines">0 lines</span>
        <span id="te-words">0 words</span>
      </div>`;

    const textarea = div.querySelector('#te-textarea');
    const fileIdHolder = { id: fileId };

    textarea.oninput = () => this._updateStatus(div);
    textarea.onkeydown = e => { if (e.key === 'Tab') { e.preventDefault(); const s = textarea.selectionStart; textarea.setRangeText('  ', s, s, 'end'); } };

    div.querySelector('#te-save').onclick = () => {
      const fn = div.querySelector('#te-filename').value;
      const txt = textarea.value;
      if (fileIdHolder.id) { VFS.updateFileContent(fileIdHolder.id, txt); Notif.show('Saved', fn, 'success', 2000); }
      else {
        const parent = VFS.tree.children.find(c => c.name === 'Documents') || VFS.tree.children[0];
        const node = VFS.createFile(parent.id, fn, txt);
        fileIdHolder.id = node.id;
        Notif.show('Saved to Documents', fn, 'success', 2000);
      }
      div.querySelector('#te-status').textContent = 'Saved ✓';
      setTimeout(() => div.querySelector('#te-status').textContent = '', 2000);
    };

    div.querySelector('#te-new').onclick = () => { textarea.value = ''; div.querySelector('#te-filename').value = 'untitled.txt'; fileIdHolder.id = null; this._updateStatus(div); };

    div.querySelector('#te-open').onchange = e => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => { textarea.value = ev.target.result; div.querySelector('#te-filename').value = file.name; fileIdHolder.id = null; this._updateStatus(div); };
      reader.readAsText(file);
    };

    div.querySelector('#te-download').onclick = () => {
      const fn = div.querySelector('#te-filename').value;
      const blob = new Blob([textarea.value], { type: 'text/plain' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fn; a.click();
    };

    this._updateStatus(div);
    return div;
  },

  _setContent(filename, content, fileId) {
    const div = document.querySelector('.text-editor'); if (!div) return;
    div.querySelector('#te-filename').value = filename;
    div.querySelector('#te-textarea').value = content;
    this._updateStatus(div);
  },

  _updateStatus(div) {
    const t = div.querySelector('#te-textarea').value;
    div.querySelector('#te-chars').textContent = t.length + ' chars';
    div.querySelector('#te-lines').textContent = t.split('\n').length + ' lines';
    div.querySelector('#te-words').textContent = (t.match(/\S+/g)||[]).length + ' words';
  }
};

/* ----- RECYCLE BIN ----- */
Apps.RecycleBin = {
  open() {
    const body = this._buildUI();
    WM.create({ id: 'recycleBin', title: 'Recycle Bin', icon: '🗑️', content: body, width: 580, height: 420 });
  },

  _buildUI() {
    const div = el('div', 'recycle-bin');
    div.innerHTML = `
      <div class="rb-toolbar">
        <button class="fe-btn" id="rb-restore">♻️ Restore</button>
        <button class="fe-btn" id="rb-delete">🗑 Delete</button>
        <button class="btn-danger" id="rb-empty" style="margin-left:auto">Empty Bin</button>
      </div>
      <div class="rb-list" id="rb-list"></div>`;

    this._render(div);
    div.querySelector('#rb-restore').onclick = () => this._restore(div);
    div.querySelector('#rb-delete').onclick = () => this._permaDelete(div);
    div.querySelector('#rb-empty').onclick = () => { if (confirm('Permanently delete all items?')) { VFS.emptyBin(); this._render(div); Notif.show('Recycle Bin emptied', '', 'success', 2000); } };
    return div;
  },

  _render(div) {
    const list = div.querySelector('#rb-list'); list.innerHTML = '';
    if (VFS.recycleBin.length === 0) { list.innerHTML = '<div class="rb-empty-msg">🗑️<br>Recycle Bin is empty</div>'; return; }
    VFS.recycleBin.forEach(item => {
      const d = el('div', 'rb-item');
      d.dataset.id = item.id;
      d.innerHTML = `<span class="rb-item-icon">${item.type==='folder'?'📁':'📄'}</span><div class="rb-item-info"><div class="rb-item-name">${item.name}</div><div class="rb-item-meta">Deleted ${new Date(item.deletedAt).toLocaleDateString()}</div></div>`;
      d.onclick = () => { $$('.rb-item').forEach(i => i.classList.remove('selected')); d.classList.add('selected'); };
      list.appendChild(d);
    });
  },

  _getSelected(div) { return div.querySelector('.rb-item.selected')?.dataset.id; },

  _restore(div) {
    const id = this._getSelected(div); if (!id) { Notif.show('Select an item first','','warning',2000); return; }
    VFS.restoreFromBin(id); this._render(div); Notif.show('Item restored','','success',2000);
  },

  _permaDelete(div) {
    const id = this._getSelected(div); if (!id) { Notif.show('Select an item first','','warning',2000); return; }
    if (!confirm('Permanently delete?')) return;
    VFS.permanentDelete(id); this._render(div); Notif.show('Permanently deleted','','success',2000);
  }
};

/* ============================================================
   CONTEXT MENUS
   ============================================================ */
function showIconContextMenu(e, iconId) {
  const menu = $('#icon-context-menu');
  menu.classList.remove('hidden');
  menu.style.left = clamp(e.clientX, 0, window.innerWidth - 160) + 'px';
  menu.style.top = clamp(e.clientY, 0, window.innerHeight - 140) + 'px';
  menu.dataset.iconId = iconId;
}

function setupContextMenus() {
  document.addEventListener('contextmenu', e => {
    const iconEl = e.target.closest('.desktop-icon');
    if (iconEl) return; // handled by icon itself
    e.preventDefault();
    closeAllMenus();
    const menu = $('#context-menu');
    menu.classList.remove('hidden');
    menu.style.left = clamp(e.clientX, 0, window.innerWidth - 200) + 'px';
    menu.style.top = clamp(e.clientY, 0, window.innerHeight - 240) + 'px';
  });

  $('#context-menu').addEventListener('click', e => {
    const action = e.target.closest('.ctx-item')?.dataset.action; if (!action) return;
    closeAllMenus();
    const actions = {
      'new-folder': () => { const n=prompt('Folder name:'); if(n){DIM.addIcon(n,'📁','fileExplorer');Notif.show('Desktop icon added',n,'success',2000);} },
      'new-file': () => { const n=prompt('File name:'); if(n){DIM.addIcon(n,'📄','textEditor');Notif.show('Desktop icon added',n,'success',2000);} },
      'refresh': () => { DIM.render(); Notif.show('Desktop refreshed','','success',1500); },
      'sort-icons': () => DIM.sortIcons(),
      'settings': () => Apps.Settings.open(),
      'change-wallpaper': () => WallpaperManager.openPicker(),
      'toggle-theme': () => ThemeManager.toggle(),
    };
    if (actions[action]) actions[action]();
  });

  $('#icon-context-menu').addEventListener('click', e => {
    const action = e.target.closest('.ctx-item')?.dataset.action;
    const iconId = $('#icon-context-menu').dataset.iconId;
    closeAllMenus();
    if (!action || !iconId) return;
    if (action === 'open-icon') { const ic = DIM.icons.find(i => i.id === iconId); if(ic) AppLauncher.launch(ic.app); }
    else if (action === 'rename-icon') DIM.renameIcon(iconId);
    else if (action === 'delete-icon') { DIM.deleteIcon(iconId); Notif.show('Icon removed','','success',1500); }
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('#context-menu') && !e.target.closest('#icon-context-menu')) closeAllMenus();
    if (!e.target.closest('#start-menu') && !e.target.closest('#start-btn')) StartMenu.close();
    if (!e.target.closest('#search-panel') && !e.target.closest('#search-btn')) closePanel('search-panel');
    if (!e.target.closest('#quick-settings-panel') && !e.target.closest('#quick-settings-btn')) closePanel('quick-settings-panel');
  });
}

function closeAllMenus() { $$('#context-menu, #icon-context-menu').forEach(m => m.classList.add('hidden')); }
function closePanel(id) { const p = $('#'+id); p.classList.remove('visible'); setTimeout(() => p.classList.add('hidden'), 300); }
function closeAllPanels(except = []) { ['search-panel','quick-settings-panel','start-menu'].forEach(id => { if (!except.includes(id)) closePanel(id); }); }

/* ============================================================
   SEARCH SYSTEM
   ============================================================ */
function setupSearch() {
  $('#search-btn').onclick = e => {
    e.stopPropagation();
    closeAllPanels(['search-panel']);
    const p = $('#search-panel');
    p.classList.remove('hidden');
    setTimeout(() => { p.classList.add('visible'); $('#global-search').focus(); }, 10);
  };

  $('#global-search').addEventListener('input', e => {
    const q = e.target.value.trim();
    const results = $('#search-results'); results.innerHTML = '';
    if (!q) return;

    const allApps = StartMenu.apps.filter(a => a.name.toLowerCase().includes(q.toLowerCase()));
    const vfsResults = VFS.search(q);

    allApps.forEach(app => {
      const d = el('div', 'search-result-item');
      d.innerHTML = `<span class="icon">${app.icon}</span><div class="meta"><div class="meta-name">${app.name}</div><div class="meta-type">Application</div></div>`;
      d.onclick = () => { AppLauncher.launch(app.id); closePanel('search-panel'); };
      results.appendChild(d);
    });

    vfsResults.forEach(node => {
      const d = el('div', 'search-result-item');
      d.innerHTML = `<span class="icon">${node.type==='folder'?'📁':'📄'}</span><div class="meta"><div class="meta-name">${node.name}</div><div class="meta-type">${node.type==='folder'?'Folder':'File'}</div></div>`;
      d.onclick = () => { if(node.type==='file') Apps.TextEditor.openFile(node); closePanel('search-panel'); };
      results.appendChild(d);
    });

    if (!allApps.length && !vfsResults.length) {
      results.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-dim);font-size:13px">No results for "${q}"</div>`;
    }
  });
}

/* ============================================================
   QUICK SETTINGS
   ============================================================ */
function setupQuickSettings() {
  $('#quick-settings-btn').onclick = e => {
    e.stopPropagation();
    closeAllPanels(['quick-settings-panel']);
    const p = $('#quick-settings-panel');
    p.classList.remove('hidden');
    setTimeout(() => p.classList.add('visible'), 10);
  };

  $$('.qs-toggle').forEach(btn => btn.onclick = () => btn.classList.toggle('active'));

  $('#brightness-slider').oninput = e => {
    document.body.style.filter = `brightness(${e.target.value/100})`;
    $('#brightness-val').textContent = e.target.value + '%';
  };
  $('#volume-slider').oninput = e => { $('#volume-val').textContent = e.target.value + '%'; };
  $('#theme-toggle-btn').onclick = () => ThemeManager.toggle();
}

/* ============================================================
   BOOT SEQUENCE
   ============================================================ */
function boot() {
  const bootScreen = $('#boot-screen');
  const desktop = $('#desktop');

  setTimeout(() => {
    bootScreen.classList.add('fade-out');
    setTimeout(() => {
      bootScreen.remove();
      desktop.classList.remove('hidden');
      desktop.style.opacity = '0';
      setTimeout(() => { desktop.style.transition = 'opacity 0.6s ease'; desktop.style.opacity = '1'; }, 50);
      initOS();
    }, 600);
  }, 2200);
}

/* ============================================================
   MAIN INIT
   ============================================================ */
let WM, DIM, Notif;
let VFS;

function initOS() {
  // Initialize core systems
  VFS = new FileSystem();
  WM = new WindowManager();
  Notif = new NotificationSystem();
  DIM = new DesktopIconsManager();

  TaskbarManager.init();
  ThemeManager.init();
  WallpaperManager.init();
  Clock.init();
  StartMenu.init();

  setupContextMenus();
  setupSearch();
  setupQuickSettings();

  // Notification button
  $('#notif-btn').onclick = e => {
    e.stopPropagation();
    Notif.show('No new notifications', 'You\'re all caught up!', 'info', 3000);
  };

  // Welcome notification
  setTimeout(() => Notif.show('Welcome to WebOS Pro! 🎉', 'Double-click icons to open apps', 'success', 5000), 800);

  // Keyboard shortcut: Win key simulation
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { StartMenu.close(); closeAllPanels(); closeAllMenus(); }
  });

  console.log('%cWebOS Pro Loaded ✓', 'color:#58a6ff;font-size:20px;font-weight:bold');
}

/* ============================================================
   ENTRY POINT
   ============================================================ */
// Fix: VFS class name conflict — re-declare as global after class definition workaround
window.addEventListener('DOMContentLoaded', () => {
  // Patch: VFS re-init after boot (class reference captured)
  boot();
});