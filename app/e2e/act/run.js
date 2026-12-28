// Hands on the real desktop: the typed sums in KCalc, and Delete behind a consent card.
// No model is used. Uses a throwaway profile; screenshots are cropped to the test windows.
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const createDesktop = require('../../desktop/client');
const startFixture = require('../fixtures/start');

const APP = path.join(__dirname, '../..'), OUT = path.join(APP, 'e2e/out/act');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nux-act-'));
const desktop = createDesktop();
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };
async function until(fn, ms, what) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const v = await fn(); if (v) return v; }
  throw new Error(`Timed out waiting for ${what}`);
}
const kcalcs = () => { try { return execFileSync('pgrep', ['-x', 'kcalc']).toString().split('\n').filter(Boolean).map(Number); } catch { return []; } };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const before = await desktop.a11yGet(), already = kcalcs();
  let app, fixture, ws;
  try {
    app = spawn(path.join(APP, 'node_modules/electron/dist/electron'), ['.', '--ozone-platform=x11', '--password-store=basic',
      `--user-data-dir=${path.join(tmp, 'profile')}`, '--remote-debugging-port=0'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '', out = '';
    app.stderr.on('data', (d) => { err += d; });
    app.stdout.on('data', (d) => { out += d; });
    const port = await until(() => err.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1], 20000, 'DevTools');
    const page = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.endsWith('/panel/index.html')), 20000, 'panel');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
    const js = (expression) => new Promise((r) => { waiting.set(++id, (m) => r(m.result?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
    await sleep(1500);
    const say = async (text, done) => {
      await js(`document.getElementById('answer').textContent = ''; document.getElementById('goal').value = ${JSON.stringify(text)}; document.getElementById('askform').requestSubmit()`);
      return until(async () => { const a = await js("document.getElementById('answer').textContent"); return done.test(a) && a; }, 30000, `the answer to "${text}"`)
        .catch(async (e) => { throw new Error(`${e.message}; panel says "${await js("document.getElementById('answer').textContent")}"\n${out.slice(-1500)}`); });
    };
    const display = async () => {
      const win = (await desktop.windows()).find((w) => /kcalc/i.test(w.app));
      return win && (await desktop.call('text', { window: win })).text.split('\n')[0];
    };

    for (const [text, expected] of [['4 + 6', '10'], ['what is 4 plus 6 in the calculator', '10'], ['open calculator and add 4 and 6', '10'], ['12.5 * 4 - 8 / 2', '46']]) {
      const answer = await say(text, /read from KCalc|could not|stopped|no result/i);
      const shown = await display();
      check(`"${text}"`, shown === expected && answer.includes(`= ${expected}`), `display "${shown}", panel "${answer}"`);
    }
    try { // evidence only: spectacle can fail to write on a busy session
      const win = (await desktop.windows()).find((w) => /kcalc/i.test(w.app));
      const full = path.join(tmp, 'full.png');
      execFileSync('spectacle', ['-b', '-n', '-f', '-o', full], { stdio: 'ignore', timeout: 30000 });
      execFileSync('python3', ['-B', path.join(APP, 'e2e/m0/crop.py'), full, path.join(OUT, 'kcalc.png'), ...[win.rect.x, win.rect.y, win.rect.w, win.rect.h].map(String)]);
      fs.rmSync(full);
    } catch (e) { console.log(`no screenshot: ${e.message.split('\n')[0]}`); }

    fixture = await startFixture(desktop);
    const clicked = (name) => fixture.events.some((e) => e.event === 'clicked' && e.name === name);
    for (const yes of [false, true]) {
      await js("document.getElementById('goal').value = 'press delete'; document.getElementById('askform').requestSubmit()");
      await until(() => js("!document.getElementById('consent').hidden"), 15000, 'the consent card').catch(async (e) => {
        const front = (await desktop.windows()).at(-1);
        throw new Error(`${e.message}; panel "${await js("document.getElementById('answer').textContent")}"; front ${front?.app} "${front?.title}"; ${out.split('\n').slice(-6).join(' | ')}`);
      });
      await sleep(800); // the panel ignores a Yes that arrives with the card
      check('Delete waits for an answer', !clicked('Delete'));
      await js(`document.getElementById('${yes ? 'yes' : 'no'}').click()`);
      await sleep(1500);
      check(yes ? 'after Yes, Delete is pressed' : 'after No, Delete is not pressed', clicked('Delete') === yes,
        await js("document.getElementById('answer').textContent"));
    }
  } catch (e) {
    check('run completed', false, e.message);
  } finally {
    ws?.close();
    await fixture?.stop().catch(() => {});
    if (app && app.exitCode === null) { const done = new Promise((r) => app.on('exit', r)); app.kill('SIGTERM'); await Promise.race([done, sleep(5000)]); app.kill('SIGKILL'); }
    for (const pid of kcalcs().filter((p) => !already.includes(p))) process.kill(pid);
    await desktop.a11ySet(before).catch(() => {});
    desktop.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(failed ? `FAIL: ${failed} check(s)` : 'PASS: Hands');
    process.exitCode = failed ? 1 : 0;
  }
})();
