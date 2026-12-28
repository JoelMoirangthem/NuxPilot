'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const { APP_NAME, commandRegistry, memoryStore, unsupported } = require('../shared/contracts');
const createSettings = require('./settings');
const createIpc = require('./ipc');
const { createPanel, createOverlay } = require('./windows');
const loadFeatures = require('./features');
const createAI = require('../ai');
const createDesktop = require('../desktop/client');
const createA11y = require('../desktop/a11y');
const createPause = require('../desktop/pause');

const { app, ipcMain, safeStorage } = electron;
let panel, desktop, a11y, quitting = false;
let controller = new AbortController();
const cancelFns = [], quitFns = [];
const log = (...args) => console.log(`[${APP_NAME}]`, ...args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))));

// keep/store.js (WP K) and voice/index.js (WP V) replace these when they exist.
const optional = (file, fallback) => (fs.existsSync(path.join(__dirname, file)) ? require(file)() : fallback());
const noVoice = () => ({
  start: async () => { throw unsupported('Voice capture'); },
  stop: async () => { throw unsupported('Voice capture'); },
  speak: async () => { throw unsupported('Speech'); },
  on() {},
});

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  let ipc;
  desktop = createPause(createDesktop({ log }), { onPause: (paused) => ipc.emit('state', paused ? 'paused' : 'acting') });
  a11y = createA11y(desktop, path.join(app.getPath('userData'), 'a11y-restore.json'));
  await a11y.enable().catch((e) => log('accessibility', e.message));

  const settings = createSettings(app.getPath('userData'), safeStorage);
  // While a task runs, Esc works from any app and the mouse pauses the actions.
  let shortcutQueue = Promise.resolve();
  ipc = createIpc(ipcMain, () => panel, (busy) => {
    desktop.reset();
    shortcutQueue = shortcutQueue
      .then(() => desktop.call(busy ? 'hotkey.register' : 'hotkey.unregister', { id: 'stop', preferred: 'Escape' }))
      .catch((e) => log('stop shortcut', e.message));
  });
  desktop.on('hotkey.down', ({ id }) => { if (id === 'stop') ipc.emit('escape'); });
  const ctx = {
    handle: ipc.handle, emit: ipc.emit, settings, desktop, log,
    ai: createAI(settings),
    voice: optional('../voice/index.js', noVoice),
    store: optional('../keep/store.js', memoryStore),
    overlay: createOverlay(electron, log),
    commands: commandRegistry(),
    get signal() { return controller.signal; },
    onCancel: (fn) => cancelFns.push(fn),
    onQuit: (fn) => quitFns.push(fn),
  };
  ipc.handle('cancel', () => {
    controller.abort();
    controller = new AbortController();
    ctx.overlay.clear();
    for (const fn of cancelFns) fn();
    return {};
  });
  log('features', loadFeatures(path.join(__dirname, 'features'), ctx));

  await createPanel(electron, (w) => { panel = w; }, desktop, log);
  panel.on('closed', () => app.quit());
  const ask = app.commandLine.getSwitchValue('ask');
  if (ask) ipc.emit('ask', ask);
});

app.on('window-all-closed', () => {});
app.on('will-quit', (e) => {
  if (quitting || !desktop) return;
  quitting = true;
  e.preventDefault();
  controller.abort();
  for (const fn of quitFns) fn();
  a11y.restore().catch((err) => log('accessibility', err.message)).finally(() => { desktop.close(); app.quit(); });
});
process.on('SIGTERM', () => app.quit());
process.on('SIGINT', () => app.quit());
