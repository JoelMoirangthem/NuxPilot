'use strict';
const path = require('path');
const { APP_NAME } = require('../shared/contracts');

const ui = (...p) => path.join(__dirname, '..', 'ui', ...p);

// onWindow runs before the page loads, so its first request is already recognised.
async function createPanel(electron, onWindow) {
  const { BrowserWindow, screen } = electron;
  const area = screen.getPrimaryDisplay().workArea;
  const panel = new BrowserWindow({
    width: 380, height: 460, x: area.x + area.width - 400, y: area.y + area.height - 480,
    title: APP_NAME, autoHideMenuBar: true, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // The microphone is the only permission granted, and only to our panel.
  panel.webContents.session.setPermissionRequestHandler((wc, permission, done, details) => {
    done(wc === panel.webContents && permission === 'media' && !(details.mediaTypes || []).includes('video'));
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (e) => e.preventDefault());
  panel.on('page-title-updated', (e) => e.preventDefault());
  onWindow(panel);
  await panel.loadFile(ui('panel', 'index.html'));
  return panel;
}

// One small click-through window per mark. M0 draws every kind as a ring and
// ignores labels; a full-screen overlay (M4) can replace this behind draw/clear.
function createOverlay(electron, log) {
  let marks = [];
  const clear = () => { for (const w of marks) if (!w.isDestroyed()) w.destroy(); marks = []; };
  return {
    clear,
    draw(items) {
      clear();
      for (const { rect } of items) {
        const size = Math.round(Math.max(rect.w, rect.h) + 30);
        const w = new electron.BrowserWindow({
          x: Math.round(rect.x + rect.w / 2 - size / 2), y: Math.round(rect.y + rect.h / 2 - size / 2), width: size, height: size,
          frame: false, transparent: true, hasShadow: false, focusable: false, resizable: false, skipTaskbar: true, show: false,
        });
        w.setAlwaysOnTop(true, 'screen-saver');
        w.setIgnoreMouseEvents(true);
        w.once('ready-to-show', () => { if (!w.isDestroyed()) w.showInactive(); });
        w.loadFile(ui('overlay', 'ring.html'));
        marks.push(w);
      }
      log('overlay.draw', items.map((i) => i.rect));
    },
  };
}

module.exports = { createPanel, createOverlay };
