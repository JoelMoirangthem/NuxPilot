// Run with: npx electron e2e/ai/run.js  (no window; fake server, real wallet, real local model if installed)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { app, safeStorage } = require('electron');
const createSettings = require('../../main/settings');
const createAI = require('../../ai');
const local = require('../../ai/local');
const feature = require('../../main/features/ai');
const { fakeServer } = require('../../test/ai/fake');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nux-e2e-ai-'));
app.setPath('userData', dir);
let failed = 0;
const check = (ok, what) => { console.log(ok ? 'PASS' : 'FAIL', what); if (!ok) failed++; };
const cleanups = [];

app.whenReady().then(async () => {
  const server = await fakeServer({ after: (fn) => cleanups.push(fn) });
  server.use('nvidia');
  const settings = createSettings(dir, safeStorage), ai = createAI(settings), handlers = {};
  feature.register({ handle: (n, f) => { handlers[n] = f; }, settings, ai, signal: new AbortController().signal, onQuit: (fn) => cleanups.push(fn) });
  const r = await handlers['connect.models']({ provider: 'nvidia', key: 'nvapi-e2e-secret', confirmed: true });
  check(r.test?.ok, 'connect through Electron fetch');
  const saved = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
  console.log('wallet backend:', safeStorage.getSelectedStorageBackend(), 'usable:', settings.secure());
  check(!saved.includes('nvapi-e2e-secret'), 'no plain key in settings');
  server.hang = true;
  const stop = new AbortController();
  let at;
  await ai.stream({ turns: [{ role: 'user', content: 'u' }], signal: stop.signal, onToken: () => { at = Date.now(); stop.abort(); } }).catch(() => {});
  check(Date.now() - at < 500, `cancel took ${Date.now() - at} ms`);
  if (local.installed()) {
    settings.save({ provider: 'local' });
    const tokens = [];
    const out = await ai.stream({ system: 'Be brief.', turns: [{ role: 'user', content: 'Count from 1 to 5.' }], maxTokens: 30, onToken: (x) => tokens.push(x) });
    check(tokens.length > 1 && out === tokens.join(''), `real local model streamed ${tokens.length} tokens`);
    const c = new AbortController();
    let n = 0;
    await ai.stream({ turns: [{ role: 'user', content: 'Write a long story.' }], maxTokens: 500, signal: c.signal, onToken: () => { n++; at = Date.now(); c.abort(); } }).catch(() => {});
    check(n === 1 && Date.now() - at < 500, 'real local model cancels');
  }
}).catch((e) => check(false, e.stack)).finally(() => {
  for (const fn of cleanups) fn();
  fs.rmSync(dir, { recursive: true, force: true });
  app.exit(failed ? 1 : 0);
});
