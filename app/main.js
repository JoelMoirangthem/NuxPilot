'use strict';
const { app, BrowserWindow, ipcMain, safeStorage, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const providers = require('./providers');
const guide = require('./guide');
const desktop = require('./desktop');
const local = require('./local');

let panel, ring, a11yWas = null, goal = '', history = [], busy = false;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const secure = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend() !== 'basic_text';

function load() {
  try { return { provider: 'local', models: {}, keys: {}, url: '', ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return { provider: 'local', models: {}, keys: {}, url: '' }; }
}
// Keys stay in the main process. They are encrypted with the desktop wallet, or
// kept in memory only when no wallet is available.
const memoryKeys = {};
function keyFor(s, id) {
  if (memoryKeys[id]) return memoryKeys[id];
  try { return s.keys[id] ? safeStorage.decryptString(Buffer.from(s.keys[id], 'base64')) : ''; } catch { return ''; }
}
function save({ provider, key, url, model }) {
  if (!Object.hasOwn(providers.PROVIDERS, provider)) throw new Error('Unknown provider');
  const s = load();
  // A key saved for one custom address must not be sent to a different one.
  if (provider === 'custom' && url !== s.url) { delete s.keys.custom; delete memoryKeys.custom; }
  s.provider = provider;
  if (provider === 'custom') s.url = String(url || '');
  if (model) s.models[provider] = String(model);
  if (key) {
    memoryKeys[provider] = String(key);
    if (secure()) s.keys[provider] = safeStorage.encryptString(String(key)).toString('base64');
  }
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2), { mode: 0o600 });
  return s;
}
function config(s) {
  const id = s.provider;
  return { provider: id, key: keyFor(s, id), url: s.url, model: id === 'local' ? 'local' : s.models[id] };
}
const view = () => {
  const s = load();
  return {
    providers: Object.entries(providers.PROVIDERS).map(([id, p]) => ({ id, name: p.name, needsKey: !!p.key })),
    provider: s.provider, url: s.url, model: s.models[s.provider] || '',
    hasKey: !!keyFor(s, s.provider), localInstalled: local.installed(), voiceInstalled: local.voiceInstalled(), secure: providers.PROVIDERS[s.provider].key ? secure() : true,
  };
};

function hideRing() { if (ring && !ring.isDestroyed()) ring.destroy(); ring = null; }
function showRing(x, y, width, height) {
  hideRing();
  const size = Math.round(Math.max(width, height) + 30);
  ring = new BrowserWindow({
    x: Math.round(x + width / 2 - size / 2), y: Math.round(y + height / 2 - size / 2), width: size, height: size,
    frame: false, transparent: true, hasShadow: false, focusable: false, resizable: false, skipTaskbar: true, show: false,
  });
  ring.setAlwaysOnTop(true, 'screen-saver');
  ring.setIgnoreMouseEvents(true);
  ring.loadFile('ring.html');
  const mine = ring;
  mine.once('ready-to-show', () => { if (!mine.isDestroyed()) mine.showInactive(); });
}

async function step() {
  hideRing();
  const s = load();
  const cfg = config(s);
  if (!cfg.model) throw new Error('Choose a model first: open Settings and press Connect.');
  if (cfg.provider === 'local') await local.start();
  const win = await desktop.targetWindow(process.pid);
  if (!win) throw new Error('No other window is open.');
  const controls = await desktop.controls(win);
  if (!controls.length) throw new Error(`"${win.title}" exposes no buttons. Try restarting that app while this one is running.`);
  const req = guide.request(goal, win.title, controls, history);
  const reply = guide.parse(await providers.complete(cfg, req.system, req.user, req.schema), controls);
  if (!reply) throw new Error('The model did not give a usable answer. Try again or pick another model.');
  const t = reply.target;
  if (t) { showRing(win.x + t.x, win.y + t.y, t.width, t.height); history.push(t.name); }
  return { instruction: reply.instruction, found: !!t, window: win.title };
}

// Only our own page may call these; errors come back as plain text.
function handle(name, fn) {
  ipcMain.handle(name, async (event, arg) => {
    if (!panel || event.sender !== panel.webContents) return { error: 'refused' };
    try { return await fn(arg || {}); } catch (e) { return { error: e.message }; }
  });
}

async function guarded(fn) {
  if (busy) return { error: 'Still working on the last request.' };
  busy = true;
  try { return await fn(); } finally { busy = false; }
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  a11yWas = await desktop.a11yGet();
  if (!a11yWas) await desktop.a11ySet(true);

  handle('state', () => view());
  handle('connect', async (a) => {
    const s = save(a);
    if (s.provider === 'local') { await local.start(); return { models: ['local'], ...view() }; }
    const models = await providers.listModels(config(s));
    if (!s.models[s.provider] && models.length === 1) save({ provider: s.provider, url: s.url, model: models[0] });
    return { ...view(), models };
  });
  handle('save', (a) => { save(a); return view(); });
  handle('install', () => guarded(async () => { await local.install(); return view(); }));
  handle('ask', (a) => guarded(() => { goal = String(a.goal || '').slice(0, 300); history = []; return step(); }));
  handle('transcribe', (a) => guarded(async () => {
    if (!(a.wav instanceof Uint8Array) || a.wav.length > 2e6) return { error: 'Recording too long.' };
    return { text: await local.transcribe(Buffer.from(a.wav)) };
  }));
  handle('next', () => guarded(step));
  handle('stop', () => { hideRing(); goal = ''; history = []; return {}; });
  handle('keypage', (a) => { const u = providers.PROVIDERS[a.provider]?.key; if (typeof u === 'string') shell.openExternal(u); return {}; });

  const area = screen.getPrimaryDisplay().workArea;
  panel = new BrowserWindow({
    width: 380, height: 460, x: area.x + area.width - 400, y: area.y + area.height - 480,
    title: 'Nus for Linux', autoHideMenuBar: true, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // The microphone is the only permission granted, and only to our panel.
  panel.webContents.session.setPermissionRequestHandler((wc, permission, done, details) => {
    done(wc === panel.webContents && permission === 'media' && !(details.mediaTypes || []).includes('video'));
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (e) => e.preventDefault());
  await panel.loadFile('index.html');
  panel.on('closed', () => app.quit());

  const ask = app.commandLine.getSwitchValue('ask');
  if (ask) panel.webContents.send('ask', ask);
});

app.on('window-all-closed', () => {});
app.on('will-quit', (e) => {
  local.stop();
  if (a11yWas === false) {
    e.preventDefault();
    a11yWas = null;
    desktop.a11ySet(false).finally(() => app.quit());
  }
});
process.on('SIGTERM', () => app.quit());
process.on('SIGINT', () => app.quit());
