const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const c = require('../../shared/contracts');
const createSettings = require('../../main/settings');
const createIpc = require('../../main/ipc');
const loadFeatures = require('../../main/features');
const createAI = require('../../ai');
const createDesktop = require('../../desktop/client');

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-test-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const noWallet = { isEncryptionAvailable: () => false, getSelectedStorageBackend: () => 'basic_text' };

test('fakes and real implementations provide every contract method', (t) => {
  const real = { ai: createAI(c.fakes.settings()), desktop: createDesktop(), store: c.memoryStore(), commands: c.commandRegistry(), settings: createSettings(tmp(t), noWallet) };
  for (const [name, methods] of Object.entries(c.CONTRACTS)) {
    for (const m of methods) {
      assert.equal(typeof c.fakes[name]()[m], 'function', `fake ${name}.${m}`);
      if (real[name]) assert.equal(typeof real[name][m], 'function', `${name}.${m}`);
    }
  }
});

test('features load from the folder, a broken one is skipped, duplicate channels are refused', (t) => {
  const dir = tmp(t), seen = [];
  fs.writeFileSync(path.join(dir, 'a.js'), "exports.register = (ctx) => ctx.handle('x', () => 1);");
  fs.writeFileSync(path.join(dir, 'b.js'), "exports.register = (ctx) => ctx.handle('x', () => 2);");
  fs.writeFileSync(path.join(dir, 'c.js'), 'exports.register = () => {};');
  const ipc = createIpc({ handle: () => {} }, () => null);
  assert.deepEqual(loadFeatures(dir, { handle: ipc.handle, log: (...a) => seen.push(a) }), ['a', 'c']);
  assert.equal(seen[0][1], 'b.js');
});

test('ipc answers only the panel and turns errors into text', async () => {
  let fn;
  const panel = { webContents: {} };
  createIpc({ handle: (_n, f) => { fn = f; } }, () => panel).handle('x', () => { throw new Error('nope'); });
  assert.deepEqual(await fn({ sender: {} }), { error: 'refused' });
  assert.deepEqual(await fn({ sender: panel.webContents }), { error: 'nope' });
});

test('settings keep keys out of the file and drop them when the custom URL changes', (t) => {
  const dir = tmp(t), s = createSettings(dir, noWallet);
  s.save({ provider: 'custom', url: 'https://a.example/v1', key: 'sk-secret', model: 'm' });
  assert.equal(s.config().key, 'sk-secret');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), /sk-secret/);
  s.save({ provider: 'custom', url: 'https://b.example/v1' });
  assert.equal(s.config().key, '');
  s.set('voice', { on: true });
  assert.deepEqual(s.get('voice'), { on: true });
});

test('commands run before anything else and report no match', async () => {
  const r = c.commandRegistry();
  r.register({ match: (t) => (t === 'hi' ? {} : null), run: () => ({ instruction: 'hello' }) });
  assert.deepEqual(await r.run('hi', {}), { instruction: 'hello' });
  assert.equal(await r.run('press seven', {}), undefined);
});
