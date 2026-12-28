// The real panel and overlay with a fake backend. Saves pictures of our own windows in e2e/out/ui/.
// Run: node_modules/electron/dist/electron e2e/ui/run.js --ozone-platform=x11 --user-data-dir=$(mktemp -d)
'use strict';
const electron = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const { createPanel, createOverlay } = require('../../main/windows');
const createIpc = require('../../main/ipc');
const { PROVIDERS } = require('../../ai/providers');

const { app, ipcMain, BrowserWindow } = electron;
const OUT = path.join(__dirname, '../out/ui');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); if (!ok) failed++; };

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let panel, saved = { provider: 'local', url: '', model: '' };
  const calls = [];
  const ipc = createIpc(ipcMain, () => panel);
  const view = () => ({
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.name, needsKey: !!p.key })),
    ...saved, hasKey: false, localInstalled: true, voiceInstalled: true, secure: true,
  });
  const fake = (name, fn) => ipc.handle(name, (a) => { calls.push([name, a]); return fn(a); });
  fake('settings.get', view);
  fake('settings.save', (a) => { saved = { ...saved, provider: a.provider, url: a.url || '', model: a.model || '' }; return view(); });
  fake('connect.suggest', () => ({ provider: 'nvidia', name: 'NVIDIA' }));
  fake('connect.detect', () => ({ ollama: { running: true, models: [] }, env: [{ name: 'GROQ_API_KEY', provider: 'groq' }], local: { installed: false } }));
  fake('connect.models', (a) => {
    if (a.provider === 'openai' && !a.confirmed) return { confirm: { provider: 'nvidia', name: 'NVIDIA' }, error: 'This looks like a key for NVIDIA.' };
    saved = { provider: a.provider, url: '', model: 'fake-flash' };
    return { ...view(), models: ['fake-large', 'fake-flash'], test: { ok: true, ms: 5, vision: true } };
  });
  fake('ask', async () => { await sleep(400); ipc.emit('token', 'Press '); await sleep(100); return { instruction: 'Press the Seven button.', found: true }; });
  fake('cancel', () => ({}));
  fake('confirm', () => ({}));

  try {
    const overlay = createOverlay(electron, () => {});
    await createPanel(electron, (w) => { panel = w; });
    const js = (code) => panel.webContents.executeJavaScript(code, true);
    const text = (id) => js(`document.getElementById('${id}').textContent`);
    const hidden = (id) => js(`document.getElementById('${id}').hidden`);
    const click = (id) => js(`document.getElementById('${id}').click()`);
    const shot = async (name) => { await sleep(300); fs.writeFileSync(path.join(OUT, `${name}.png`), (await panel.webContents.capturePage()).toPNG()); };
    await sleep(800);

    check('first run shows setup', !(await hidden('setup')), await text('setuptitle'));
    await shot('setup');
    await click('setupskip');
    await click('back');
    await sleep(600);
    const area = electron.screen.getPrimaryDisplay().workArea, b = panel.getBounds();
    check('panel is at the top centre and fits its content', Math.abs(b.x + b.width / 2 - (area.x + area.width / 2)) < 3 && b.y < area.y + 30 && b.height < 200, JSON.stringify(b));
    check('name comes from the app', await text('name') === 'NuxPilot');
    await shot('idle');

    await js("document.getElementById('goal').value='press seven'; document.getElementById('ask').click()");
    await sleep(100);
    check('looking state while asking', await text('statusword') === 'Looking');
    await sleep(900);
    check('answer and step card', /Seven/.test(await text('answer')) && !(await hidden('card')));
    await shot('step');
    await click('act'); await sleep(200);
    check('a missing channel degrades to a message', /not available/.test(await text('answer')));

    panel.webContents.send('consent', { id: 'c1', action: 'Delete', target: 'report.odt', app: 'Files' });
    await sleep(300);
    check('consent card has no default button', await js('document.activeElement.id') === 'consent');
    await shot('consent');
    panel.webContents.focus();
    panel.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    panel.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await sleep(800);
    await js("(() => { const y = document.getElementById('yes'); y.focus(); })()");
    panel.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    panel.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    panel.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await sleep(300);
    check('Enter does not approve', !calls.some((c) => c[0] === 'confirm') && !(await hidden('consent')));
    await click('yes'); await sleep(200);
    check('clicking Yes confirms', calls.some((c) => c[0] === 'confirm' && c[1].yes === true && c[1].id === 'c1'));

    const esc = () => js("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    const cancels = () => calls.filter((c) => c[0] === 'cancel').length;
    await esc(); check('one Esc does not stop', cancels() === 0);
    await esc(); await sleep(200); check('Esc twice stops', cancels() === 1);

    await click('gear');
    await js("(() => { const k = document.getElementById('key'); k.value='nvapi-fake'; k.dispatchEvent(new Event('input')); })()");
    await sleep(400);
    check('key prefix suggests a provider and sends nothing', /NVIDIA/.test(await text('detected')) && !calls.some((c) => c[0] === 'connect.models'), await text('connect'));
    await shot('settings');
    await click('connect'); await sleep(600);
    check('connect shows the chosen model', await js("document.getElementById('model').value") === 'fake-flash', await text('result'));
    check('detected sources are offered', await js("document.getElementById('sources').children.length") === 2);
    await js("(() => { const s = document.getElementById('provider'); s.value = 'openai'; s.dispatchEvent(new Event('change')); })()");
    await sleep(300);
    await click('connect'); await sleep(300);
    const asked = await text('connect');
    await click('connect'); await sleep(300);
    check('a mismatched key needs a second yes', /anyway/.test(asked) && calls.at(-1)[1].confirmed === true, asked);
    await click('back');

    // Marks, drawn over our own panel so the picture shows nothing else.
    panel.show();
    await sleep(500);
    const p = panel.getContentBounds();
    const at = (x, y, w, h) => ({ x: p.x + x, y: p.y + y, w, h });
    overlay.draw([
      { kind: 'ring', rect: at(380, 46, 44, 30), label: 'Ask' }, { kind: 'box', rect: at(12, 46, 200, 30), label: 'Type here' },
      { kind: 'underline', rect: at(36, 8, 80, 18) }, { kind: 'arrow', rect: at(290, 6, 26, 24), label: 'Mute' },
    ]);
    await sleep(2000);
    const marks = BrowserWindow.getAllWindows().filter((w) => w !== panel);
    const full = marks.find((w) => w.getBounds().width > 100);
    check('one full-screen overlay and an X per mark', marks.length === 5 && !!full, JSON.stringify(full?.getBounds()));
    const xid = full.getNativeWindowHandle().readUInt32LE(0);
    const shape = execFileSync('python3', ['-B', path.join(__dirname, 'inputshape.py'), String(xid)]).toString().trim();
    check('overlay takes no input', shape === 'none' || /^-?\d+,-?\d+,[01],[01]$/.test(shape), `input region: ${shape}`);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-'));
    try {
      const whole = path.join(tmp, 'full.png');
      execFileSync('spectacle', ['-b', '-n', '-f', '-o', whole], { stdio: 'ignore', timeout: 30000 });
      execFileSync('python3', ['-B', path.join(__dirname, '../m0/crop.py'), whole, path.join(OUT, 'marks.png'), ...[p.x, p.y, p.width, p.height].map(String)]);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    marks.find((w) => w !== full).close();
    await sleep(1000);
    check('an X removes its drawing', BrowserWindow.getAllWindows().length === 5);
    await click('clearmarks'); await sleep(300);
    check('Clear drawings removes all', BrowserWindow.getAllWindows().length === 1);
  } catch (e) {
    check('run completed', false, e.stack);
  }
  console.log(failed ? `FAIL: ${failed}` : 'PASS: ui');
  app.exit(failed ? 1 : 0);
});
