// What a row works with: the app under test, a fake model server, target apps and checks.
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), http = require('http'), path = require('path');
const safety = require('./safety');

const APP = path.join(__dirname, '../..');
const FIXTURES = path.join(APP, 'e2e/fixtures');
const OUT = path.join(APP, 'e2e/out/accept');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const v = await fn(); if (v) return v; }
  throw new Error(`Timed out waiting for ${what}`);
}

// Scripted replies. Each script entry is an object, or a function of the prompt that returns one.
async function fakeModel() {
  const state = { script: [], requests: [], aborted: 0 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    res.on('close', () => { if (!res.writableEnded) state.aborted++; });
    req.on('end', async () => {
      if (!req.url.endsWith('/chat/completions')) return res.end('{"data":[{"id":"fake"}]}');
      const messages = JSON.parse(body).messages;
      const prompt = messages.at(-1).content;
      state.requests.push(prompt);
      const next = state.script.shift() || { action: 'fail', say: 'the script ran out', button: 'none' };
      const reply = typeof next === 'function' ? await next(prompt) : next;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return Object.assign(state, { url: `http://127.0.0.1:${server.address().port}/v1`, close: () => { server.closeAllConnections(); server.close(); } });
}

// The id of a control in the Hands prompt, by name.
const idOf = (prompt, name, role) => {
  for (const m of prompt.matchAll(/^(\d+) (.+?) ("(?:[^"\\]|\\.)*")/gm)) {
    if (name.test(JSON.parse(m[3]).replace(/&/g, '')) && (!role || role.test(m[2]))) return Number(m[1]);
  }
  throw new Error(`no control ${name} in the prompt`);
};

async function devtools(port, match) {
  const list = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const target = await until(async () => (await list()).find((t) => match.test(t.url)), 20000, `page ${match}`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
  const send = (method, params) => new Promise((resolve) => { waiting.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, userGesture: true })).result?.result?.value;
  return { send, js, list, close: () => ws.close() };
}

function createHarness({ id, desktop, portal }) {
  const { home, env } = safety.sandbox(id);
  const evidence = [];
  const closers = [];
  const t = { id, home, env, portal, desktop, evidence, sleep, until, idOf, fixtures: FIXTURES };
  t.note = (text) => evidence.push(String(text).replace(new RegExp(home, 'g'), '$T'));
  t.check = (ok, what) => { t.note(`${ok ? 'ok' : 'NOT OK'}: ${what}`); if (!ok) throw Object.assign(new Error(what), { check: true }); };
  t.skip = (why) => { throw Object.assign(new Error(why), { skip: true }); };
  t.needsPortal = () => { if (!portal) t.skip('types or presses keys through the portal, which a person must approve: rerun with --portal'); };

  t.spawn = (command, args = []) => {
    const child = spawn(command, args, { env, cwd: home, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', () => {});
    closers.push(() => child.kill());
    return child;
  };
  t.windowOf = (match, ms = 20000) => until(async () => (await desktop.windows()).find((w) => safety.owned(w.pid) && match(w)), ms, 'a test window');
  t.byApp = (name, ms) => t.windowOf((w) => safety.TARGETS[name].test(w.app || ''), ms);
  // Starts a target app of our own and waits until it shows controls.
  t.target = async (name, args = []) => {
    t.spawn(name === 'firefox' ? 'firefox-esr' : name, args);
    const win = await t.byApp(name);
    await until(async () => (await desktop.controls(win)).length, 15000, `${name}'s controls`);
    return win;
  };
  t.firefox = async () => {
    const profile = path.join(home, 'ff');
    fs.mkdirSync(profile);
    fs.writeFileSync(path.join(profile, 'user.js'), ['browser.shell.checkDefaultBrowser', 'datareporting.policy.dataSubmissionEnabled', 'browser.aboutwelcome.enabled']
      .map((p) => `user_pref("${p}", false);`).join('\n') + '\nuser_pref("browser.startup.homepage_override.mstone", "ignore");\n');
    env.GNOME_ACCESSIBILITY = '1';
    const win = await t.target('firefox', ['--no-remote', '--profile', profile, path.join(FIXTURES, 'page.html')]);
    await t.windowOf((w) => /fixture page/.test(w.title));
    await until(async () => (await desktop.controls(win)).some((c) => c.name === 'Show details'), 20000, 'the fixture page');
    return t.windowOf((w) => /fixture page/.test(w.title));
  };
  t.fixture = async (label) => {
    const child = t.spawn('python3', ['-B', path.join(FIXTURES, 'window.py'), `NuxPilot fixture ${id}`, ...(label ? [label] : [])]);
    const events = [];
    let rest = '';
    child.stdout.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); events.push(...lines.map((l) => JSON.parse(l))); });
    const win = await t.windowOf((w) => w.title === `NuxPilot fixture ${id}`);
    await until(async () => (await desktop.controls(win)).length, 10000, 'fixture controls');
    return { win, events, clicked: (name) => events.some((e) => e.event === 'clicked' && e.name === name), text: () => events.filter((e) => e.name === 'Name').at(-1)?.text || '' };
  };
  // A test window of our own in front, for rows that open none before their first request.
  t.front = async () => {
    const { win } = await t.fixture();
    await desktop.call('window.activate', { id: win.id });
  };
  t.text = async (win) => (await desktop.call('text', { window: win })).text || '';

  // The app under test, with a throwaway profile pointed at the fake model.
  t.app = async (extra = []) => {
    const fake = await fakeModel();
    closers.push(fake.close);
    const profile = path.join(home, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ provider: 'custom', url: fake.url, models: { custom: 'fake' }, keys: {} }));
    const child = spawn(path.join(APP, 'node_modules/electron/dist/electron'), ['.', '--ozone-platform=x11', '--password-store=basic',
      `--user-data-dir=${profile}`, '--remote-debugging-port=0', ...extra],
    { cwd: APP, env: { ...env, ...(portal ? {} : { NUXPILOT_NO_PORTAL: '1' }) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    closers.push(async () => {
      if (child.exitCode === null && !child.signalCode) { const done = new Promise((r) => child.on('exit', r)); child.kill('SIGTERM'); await Promise.race([done, sleep(5000)]); child.kill('SIGKILL'); }
      fs.writeFileSync(path.join(OUT, `${id}.log`), `${out}\n--- requests ---\n${fake.requests.join('\n---\n')}\n`.replace(new RegExp(home, 'g'), '$T'));
    });
    const port = await until(() => err.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1], 20000, 'DevTools');
    const page = await devtools(port, /\/panel\/index\.html$/);
    await until(() => page.js("!!window.app && document.getElementById('name').textContent !== ''"), 10000, 'the panel');
    const $ = (el) => `document.getElementById('${el}')`;
    const app = {
      fake, page, pid: child.pid, port,
      draws: () => out.split('\n').filter((l) => / overlay\.draw /.test(l)).map((l) => JSON.parse(l.slice(l.indexOf('[', 1 + l.indexOf('overlay.draw'))))),
      marks: async (file = 'overlay') => (await page.list()).filter((p) => p.url.includes(`/overlay/${file}.html`)),
      answer: () => page.js(`${$('answer')}.textContent`),
      click: (el) => page.js(`${$(el)}.click()`),
      visible: (el) => page.js(`!${$(el)}.hidden`),
      // The front window (our panel aside) must be one this run started, or the request is not sent.
      async guard() {
        const front = await desktop.activeWindow({ excludePid: child.pid });
        if (front && !safety.owned(front.pid)) throw new Error(`the front window (${front.app}) is not a test window, so nothing was sent`);
      },
      async send(text) {
        await app.guard();
        t.note(`request: ${text}`);
        await page.js(`${$('answer')}.textContent = ''; ${$('goal')}.value = ${JSON.stringify(text)}; ${$('askform')}.requestSubmit()`);
      },
      async reply(match, ms = 30000) {
        const text = await until(async () => { const a = await app.answer(); return match.test(a) && a; }, ms, `an answer matching ${match}`)
          .catch(async (e) => { throw new Error(`${e.message}; panel says "${await app.answer()}"`); });
        t.note(`panel: ${text}`);
        return text;
      },
      async say(text, match, ms) { await app.send(text); return app.reply(match, ms); },
      async card() { await until(() => app.visible('consent'), 20000, 'the consent card'); await sleep(800); t.note(`card: ${await page.js(`${$('caction')}.textContent`)}`); },
      escape: () => page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }),
    };
    closers.push(() => page.close());
    return app;
  };

  // Keeps only the test window's rectangle; the full screenshot is deleted at once.
  t.shot = async (win) => {
    const full = path.join(home, 'full.png');
    try {
      execFileSync('spectacle', ['-b', '-n', '-f', '-o', full], { stdio: 'ignore', timeout: 30000 });
      const r = win.rect;
      execFileSync('python3', ['-B', path.join(APP, 'e2e/m0/crop.py'), full, path.join(OUT, `${id}.png`), ...[r.x, r.y, r.w, r.h].map((n) => String(Math.round(n)))]);
      t.note(`screenshot: ${id}.png`);
    } finally { fs.rmSync(full, { force: true }); }
  };
  t.close = async () => {
    for (const close of closers.reverse()) await close();
    await safety.killOwned();
    fs.rmSync(home, { recursive: true, force: true });
  };
  return t;
}

module.exports = { createHarness, OUT, until, sleep };
