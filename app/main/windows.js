'use strict';
const fs = require('fs');
const path = require('path');
const { APP_NAME } = require('../shared/contracts');
const { snap } = require('../ui/panel/logic');

const ui = (...p) => path.join(__dirname, '..', 'ui', ...p);
const WIDTH = 440;
const DEFAULT_SHORTCUT = 'Control+Space';
let clearMarks = () => {};
// Electron's names for modifiers, as KGlobalAccel wants them.
const chord = (accelerator) => accelerator.replace('Control', 'Ctrl').replace('Super', 'Meta');

// onWindow runs before the page loads, so its first request is already recognised.
async function createPanel(electron, onWindow, desktop, log) {
  const { app, BrowserWindow, screen, globalShortcut, Tray, Menu, nativeImage } = electron;
  // Window placement and shortcut only. Nothing secret.
  const file = path.join(app.getPath('userData'), 'window.json');
  let prefs = {};
  try { prefs = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const remember = (change) => {
    Object.assign(prefs, change);
    try { fs.writeFileSync(file, JSON.stringify(prefs), { mode: 0o600 }); } catch { /* not fatal */ }
  };

  const area = () => screen.getPrimaryDisplay().workArea;
  const spot = (corner) => {
    const a = area();
    return snap(corner === 'left' ? a.x : corner === 'right' ? a.x + a.width : a.x + (a.width - WIDTH) / 2, WIDTH, a);
  };
  const start = spot(prefs.corner);
  const icon = nativeImage.createFromPath(ui('icon.png'));
  const panel = new BrowserWindow({
    width: WIDTH, height: 180, x: start.x, y: start.y, useContentSize: true,
    title: APP_NAME, icon, frame: false, hasShadow: false, resizable: false, maximizable: false, fullscreenable: false,
    autoHideMenuBar: true, alwaysOnTop: true, backgroundColor: '#14161f',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // The microphone is the only permission granted, and only to our panel.
  panel.webContents.session.setPermissionRequestHandler((wc, permission, done, details) => {
    done(wc === panel.webContents && permission === 'media' && !(details.mediaTypes || []).includes('video'));
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (e) => e.preventDefault());
  panel.on('page-title-updated', (e) => e.preventDefault());

  const show = () => { if (panel.isMinimized()) panel.restore(); panel.show(); panel.focus(); };
  const toggle = () => (panel.isMinimized() || !panel.isVisible() || !panel.isFocused() ? show() : panel.minimize());

  let settle;
  const moveTo = (corner) => { const s = spot(corner); panel.setPosition(s.x, s.y); remember({ corner: s.corner }); };
  // After a drag, rest in the nearest of the three top positions.
  panel.on('move', () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (panel.isDestroyed() || panel.isMinimized()) return;
      const [x, y] = panel.getPosition();
      const s = snap(x, WIDTH, area());
      if (s.x !== x || s.y !== y) moveTo(s.corner);
    }, 350);
  });

  // KGlobalAccel (through the helper) works from every app. Electron's own
  // shortcut, which Wayland apps do not see, is the fallback.
  let shortcut = '', viaElectron = false;
  const release = async () => {
    if (!shortcut) return;
    if (viaElectron) globalShortcut.unregister(shortcut);
    else await desktop.call('hotkey.unregister', { id: 'toggle' }).catch((e) => log('shortcut', e.message));
    shortcut = '';
  };
  const bind = async (accelerator) => {
    await release();
    try {
      await desktop.call('hotkey.register', { id: 'toggle', preferred: chord(accelerator) });
      viaElectron = false;
    } catch (e) {
      log('shortcut', e.message);
      try { if (!globalShortcut.register(accelerator, toggle)) return false; } catch { return false; }
      viaElectron = true;
    }
    shortcut = accelerator;
    return true;
  };
  desktop.on('hotkey.down', ({ id }) => { if (id === 'toggle' && !panel.isDestroyed()) toggle(); });
  const bound = bind(prefs.shortcut || DEFAULT_SHORTCUT);

  let tray;
  try {
    tray = new Tray(icon.resize({ width: 22, height: 22 }));
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show', click: show }, { label: 'Quit', click: () => app.quit() }]));
    tray.on('click', toggle);
  } catch { /* no tray: the taskbar entry remains */ }
  panel.on('closed', () => { clearTimeout(settle); globalShortcut.unregisterAll(); tray?.destroy(); });

  // Window matters only, scoped to the panel's own web contents.
  const local = panel.webContents.ipc;
  const info = () => ({ name: APP_NAME, shortcut: prefs.shortcut || DEFAULT_SHORTCUT, registered: !!shortcut, tray: !!tray });
  local.handle('window.info', async () => { await bound; return info(); });
  local.handle('window.minimise', () => { panel.minimize(); return {}; });
  local.handle('window.show', () => { show(); return {}; });
  local.handle('window.corner', (_e, a) => { moveTo(a?.corner); return {}; });
  local.handle('window.resize', (_e, a) => {
    const height = Math.min(Math.max(Math.round(Number(a?.height)) || 0, 90), area().height - 16);
    panel.setContentSize(WIDTH, height);
    return {};
  });
  local.handle('window.shortcut', async (_e, a) => {
    const next = String(a?.shortcut || '');
    if (!/^((Control|Alt|Shift|Super)\+)+([A-Z0-9]|Space|F\d{1,2})$/.test(next)) return { error: 'Use a modifier and a key, for example Control+Space.' };
    const previous = shortcut;
    if (!await bind(next)) { if (previous) await bind(previous); return { error: 'That shortcut is taken or not allowed here.' }; }
    remember({ shortcut: next });
    return info();
  });
  local.handle('window.clearMarks', () => { clearMarks(); return {}; });

  onWindow(panel);
  await panel.loadFile(ui('panel', 'index.html'));
  return panel;
}

// A click-through window covering the screen draws the marks. Each mark also has a
// tiny clickable window for its X, because a click-through window cannot see hover.
function createOverlay(electron, log) {
  let windows = [], items = [];
  const destroy = () => {
    const old = windows;
    windows = []; // emptied first, so a 'closed' we cause is not taken for the X
    for (const w of old) if (!w.isDestroyed()) w.destroy();
  };
  const clear = () => { items = []; destroy(); };

  function open(bounds, page, data, clickThrough) {
    const w = new electron.BrowserWindow({
      ...bounds, type: clickThrough ? 'notification' : 'toolbar', title: APP_NAME + ' marks',
      frame: false, transparent: true, hasShadow: false, focusable: false, resizable: false, movable: false,
      skipTaskbar: true, show: false, enableLargerThanScreen: true,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    if (clickThrough) w.setIgnoreMouseEvents(true);
    windows.push(w);
    w.once('ready-to-show', () => {
      if (w.isDestroyed()) return;
      w.showInactive();
      w.setBounds(bounds);
    });
    // The window manager may have moved the window, so the page is told where it really is.
    w.loadFile(ui('overlay', page), { hash: encodeURIComponent(JSON.stringify(data)) });
    return w;
  }

  function render() {
    destroy();
    if (!items.length) return;
    const first = items[0].rect;
    const { bounds } = electron.screen.getDisplayMatching({
      x: Math.round(first.x), y: Math.round(first.y), width: Math.max(1, Math.round(first.w)), height: Math.max(1, Math.round(first.h)),
    });
    open(bounds, 'overlay.html', { origin: { x: bounds.x, y: bounds.y }, items }, true);
    items.forEach((item, i) => {
      if (item.kind === 'cursor') return;
      const { x, y, w, h } = item.rect;
      const reach = item.kind === 'ring' || !item.kind ? (Math.max(w, h) + 30) / 2 : null;
      const cx = reach ? x + w / 2 + reach * 0.72 : x + w + 2, cy = reach ? y + h / 2 - reach * 0.72 : y - 2;
      const close = open({
        x: Math.round(Math.min(Math.max(cx, bounds.x), bounds.x + bounds.width - 24)),
        y: Math.round(Math.min(Math.max(cy - 22, bounds.y), bounds.y + bounds.height - 24)), width: 24, height: 24,
      }, 'close.html', {}, false);
      // The page's window.close() emits 'closed' but not 'close'.
      close.on('closed', () => {
        if (!windows.includes(close)) return;
        items = items.filter((_, n) => n !== i);
        setImmediate(render);
      });
    });
  }

  clearMarks = clear;
  return {
    clear,
    draw(next) {
      items = next.map(({ kind, rect, label }) => ({ kind, rect, label }));
      render();
      log('overlay.draw', next.map((i) => i.rect));
    },
  };
}

module.exports = { createPanel, createOverlay };
