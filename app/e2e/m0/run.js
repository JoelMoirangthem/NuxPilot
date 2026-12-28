// M0 on the real desktop: starts KCalc and the app, prints PASS/FAIL, saves crops in e2e/out/m0/.
// Uses a throwaway profile, so the user's settings and wallet are not touched.
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const createDesktop = require('../../desktop/client');
const { APP_NAME } = require('../../shared/contracts');

const APP = path.join(__dirname, '../..');
const OUT = path.join(APP, 'e2e/out/m0');
const SPEECH = '/usr/share/sounds/alsa/Front_Center.wav'; // a recorded voice saying "front center"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-e2e-'));
const desktop = createDesktop();
const report = [];
let failed = 0;
function check(name, ok, detail = '') {
  const line = `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`;
  console.log(line); report.push(line); if (!ok) failed++;
}
async function until(fn, ms = 30000, what = 'condition') {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    const v = await fn(); if (v) return v;
  }
  throw new Error(`Timed out waiting for ${what}`);
}
const alive = (pid) => { try { return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8')); } catch { return false; } };
const descendants = (pid) => {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid=']).toString().trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const found = [pid];
  for (const p of found) for (const [child, parent] of rows) if (parent === p) found.push(child);
  return found.slice(1);
};

let running = [];
async function launch(profile, extra = []) {
  const child = spawn(path.join(APP, 'node_modules/electron/dist/electron'), ['.', '--ozone-platform=x11',
    '--password-store=basic', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${SPEECH}%noloop`, ...extra], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'] });
  const run = { child, out: '', err: '', done: new Promise((r) => child.on('exit', r)) };
  child.stdout.on('data', (d) => { run.out += d; });
  child.stderr.on('data', (d) => { run.err += d; });
  running.push(run);
  run.lines = (tag) => run.out.split('\n').filter((l) => l.startsWith(`[${APP_NAME}] ${tag} `))
    .map((l) => JSON.parse(l.slice(`[${APP_NAME}] ${tag} `.length)));
  return run;
}

// Drive our own panel through the DevTools protocol.
async function devtools(run) {
  const port = await until(() => run.err.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1], 20000, 'DevTools');
  const page = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json())
    .find((t) => t.url.endsWith('/panel/index.html')), 20000, 'panel');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
  const js = (expression) => new Promise((resolve) => {
    waiting.set(++id, (m) => resolve(m.result?.result?.value));
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: true } }));
  });
  return { js, close: () => ws.close() };
}

function screenshot(name, rect, ring) {
  const full = path.join(tmp, 'full.png');
  try {
    execFileSync('spectacle', ['-b', '-n', '-f', '-o', full], { stdio: 'ignore', timeout: 30000 });
    const circle = ring ? [ring.x, ring.y, ring.r] : [];
    return Number(execFileSync('python3', ['-B', path.join(__dirname, 'crop.py'), full, path.join(OUT, name),
      ...[rect.x, rect.y, rect.w, rect.h, ...circle].map(String)]).toString() || 0);
  } finally { fs.rmSync(full, { force: true }); } // the rest of the screen is private
}

const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const before = await desktop.a11yGet();
  let kcalc, server;
  const requests = [];
  try {
    await desktop.a11ySet(true); // so that KCalc starts with accessibility on
    kcalc = spawn('kcalc', [], { stdio: 'ignore' });
    await desktop.a11ySet(before);
    const profile = path.join(tmp, 'profile');
    const app = await launch(profile, ['--ask=press the number seven']);
    const dev = await devtools(app);

    const ring = await until(() => app.lines('overlay.draw')[0]?.[0], 90000, 'the ring');
    check('accessibility is on while the app runs', await desktop.a11yGet());
    const kwin = await until(async () => (await desktop.windows()).find((w) => w.pid === kcalc.pid), 10000, 'KCalc');
    const seven = (await desktop.controls(kwin)).find((c) => c.name === 'Seven');
    check('"press the number seven" rings KCalc\'s 7', !!seven && inside(seven.rect, ...centre(ring)), `ring ${JSON.stringify(ring)} button ${JSON.stringify(seven?.rect)}`);
    await sleep(1000);
    const [cx, cy] = centre(ring);
    const red = screenshot('kcalc-seven.png', kwin.rect, { x: cx, y: cy, r: (Math.max(ring.w, ring.h) + 30) / 2 });
    check('the ring is visible on screen', red > 100, `${red} ring-coloured pixels`);
    const windows = await desktop.windows();
    const panel = windows.find((w) => w.title === APP_NAME);
    check(`the panel is titled ${APP_NAME}`, !!panel);
    if (panel) screenshot('panel.png', panel.rect);

    const llama = descendants(app.child.pid).find((p) => fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('llama-server'));
    // Children inherit Electron's DevTools socket, so skip ports the app itself holds.
    const listening = execFileSync('ss', ['-ltnpH']).toString().split('\n');
    const port = listening.find((l) => l.includes(`pid=${llama},`) && !l.includes(`pid=${app.child.pid},`))?.match(/127\.0\.0\.1:(\d+)/)?.[1];
    const status = port && (await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', body: '{}' })).status;
    check('local model uses a free port and refuses requests without the run key', !!port && port !== '8737' && status === 401, `port ${port}, status ${status}`);

    const listed = await dev.js("document.getElementById('provider').options.length");
    check('the panel shows the provider settings at start', listed > 5, `${listed} providers`);

    // Voice button: the fake microphone plays a recorded voice.
    await dev.js("document.getElementById('mic').click()");
    await sleep(2500);
    await dev.js("document.getElementById('mic').click()");
    const heard = await until(() => dev.js("/front|cent/i.test(document.getElementById('goal').value) && document.getElementById('goal').value"), 40000, 'speech text').catch(() => '');
    check('voice button records and transcribes', !!heard, JSON.stringify(heard || await dev.js("document.getElementById('answer').textContent")));
    await until(() => dev.js("!document.getElementById('ask').disabled"), 40000, 'idle panel');

    // Provider settings, against a fake server on this computer.
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        requests.push({ url: req.url, auth: req.headers.authorization, body });
        res.end(JSON.stringify(req.url === '/v1/models' ? { data: [{ id: 'fake-a' }, { id: 'fake-b' }] } : { choices: [{ message: { content: '{"button":"Eight"}' } }] }));
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/v1`;
    const set = (el, value) => dev.js(`(() => { const e = document.getElementById('${el}'); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('change')); })()`);
    await set('provider', 'custom');
    await until(() => dev.js("!document.getElementById('url').hidden"), 5000, 'URL field');
    await dev.js(`document.getElementById('url').value = '${url}'; document.getElementById('key').value = 'sk-e2e-fake'; document.getElementById('connect').click()`);
    await until(() => dev.js("document.getElementById('model').options.length === 3"), 10000, 'model list').catch(async (e) => {
      throw new Error(`${e.message}: answer=${await dev.js("document.getElementById('answer').textContent")} requests=${JSON.stringify(requests.map((r) => r.url))}`);
    });
    await set('model', 'fake-b');
    await until(() => dev.js("document.getElementById('current').textContent.includes('fake-b')"), 5000, 'saved model');
    const draws = app.lines('overlay.draw').length;
    await dev.js("document.getElementById('goal').value = 'press eight'; document.getElementById('ask').click()");
    const answer = await until(() => dev.js("/Eight/.test(document.getElementById('answer').textContent) && document.getElementById('answer').textContent"), 30000, 'answer').catch(() => '');
    const chat = requests.find((r) => r.url === '/v1/chat/completions');
    check('provider settings: connect, choose model, ask with the key', !!answer && chat?.auth === 'Bearer sk-e2e-fake' && JSON.parse(chat.body).model === 'fake-b' && app.lines('overlay.draw').length === draws + 1, answer);
    check('the key is in no file or log', !fs.readFileSync(path.join(profile, 'settings.json'), 'utf8').includes('sk-e2e') && !(app.out + app.err).includes('sk-e2e'));

    const rings = async () => (await desktop.windows()).filter((w) => w.pid === panel.pid && w.title !== APP_NAME).length;
    await dev.js("document.getElementById('stop').click()");
    await sleep(800);
    check('Clear removes the ring', await rings() === 0);
    dev.close();

    const pids = descendants(app.child.pid);
    app.child.kill('SIGTERM');
    await app.done;
    await until(() => !pids.some(alive), 10000, 'child processes to exit').catch(() => {});
    check('quit restores accessibility and leaves no process', await desktop.a11yGet() === before && !pids.some(alive), `was ${before}`);

    if (!before) {
      const crash = await launch(profile);
      await until(() => desktop.a11yGet(), 20000, 'accessibility on');
      await (await devtools(crash)).close();
      const orphans = descendants(crash.child.pid);
      crash.child.kill('SIGKILL');
      await crash.done;
      const stuck = await desktop.a11yGet();
      const next = await launch(profile);
      (await devtools(next)).close();
      next.child.kill('SIGTERM');
      await next.done;
      await until(() => !orphans.some(alive), 10000, 'orphans').catch(() => {});
      check('after a crash, the next start restores accessibility', stuck && await desktop.a11yGet() === false && !orphans.some(alive));
    } else console.log('SKIP crash recovery: accessibility was already on');
  } catch (e) {
    check('run completed', false, e.message);
    console.log(running.map((r) => `${r.out}\n${r.err}`).join('\n').slice(-2000));
  } finally {
    for (const r of running) if (r.child.exitCode === null && !r.child.signalCode) { r.child.kill('SIGTERM'); await Promise.race([r.done, sleep(5000)]); r.child.kill('SIGKILL'); }
    kcalc?.kill();
    server?.closeAllConnections(); server?.close();
    await desktop.a11ySet(before).catch(() => {});
    desktop.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    report.push(failed ? `FAIL: ${failed} check(s)` : 'PASS: M0');
    console.log(report.at(-1));
    fs.writeFileSync(path.join(OUT, 'report.txt'), report.join('\n') + '\n');
    process.exitCode = failed ? 1 : 0;
  }
})();
