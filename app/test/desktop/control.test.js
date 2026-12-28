const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const createPause = require('../../desktop/pause');
const createSettings = require('../../main/settings');
const createIpc = require('../../main/ipc');
const prefs = require('../../main/features/prefs');
const { memoryStore } = require('../../shared/contracts');

// A desktop whose pointer follows a script of positions, then stays.
function fake(positions) {
  const calls = [];
  let at = 0;
  return {
    calls,
    async call(method, params) {
      if (method === 'cursor.position') { const x = positions.length > 1 ? positions.shift() : positions[0]; at = x; return { x, y: 0 }; }
      calls.push([method, at, params.text]);
      return { ok: true };
    },
  };
}

test('actions wait until the person stops moving the mouse', async () => {
  // rest at 1, then the person moves through 2, 3, 4 and stops at 4
  const d = fake([1, 2, 3, 4, 4]), states = [];
  const p = createPause(d, { onPause: (on) => states.push(on), still: 4, every: 2 });
  await p.call('input.key', { chord: 'enter' }, { check: () => true });
  await p.call('input.key', { chord: 'enter' }, { check: () => true });
  assert.deepEqual(states, [true, false]);
  assert.equal(d.calls[1][1], 4);
});

test('a still pointer never pauses, long text goes in pieces, and Stop ends a pause', async () => {
  const d = fake([1]), states = [];
  const p = createPause(d, { onPause: (on) => states.push(on) });
  await p.call('input.text', { text: 'a'.repeat(45) });
  assert.deepEqual(d.calls.map((c) => c[2].length), [20, 20, 5]);
  assert.deepEqual(states, []);
  let x = 0;
  const moving = createPause({ call: async (m) => (m === 'cursor.position' ? { x: ++x, y: 0 } : {}) }, { every: 5 });
  await moving.call('control.act', {});
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 30);
  await assert.rejects(moving.call('control.act', {}, { signal: stop.signal }), { name: 'AbortError' });
});

test('preferences are stored for features to read, and memory can be erased', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settings = createSettings(dir, { isEncryptionAvailable: () => false }), store = memoryStore(), on = {};
  const ctx = { settings, store, lastGoal: 'x', handle: (name, fn) => { on[name] = fn; } };
  prefs.register(ctx);
  assert.deepEqual(on['settings.prefs'](), { instructions: '', speed: 'balanced' });
  on['settings.prefs.save']({ instructions: 'Answer in French', speed: 'deliberate', extra: 1 });
  on['settings.prefs.save']({ speed: 'warp' });
  assert.deepEqual(createSettings(dir).get('prefs'), { instructions: 'Answer in French', speed: 'deliberate' });
  await store.put('c', 'id', 1);
  await on['history.clear']();
  assert.equal(await store.get('c', 'id'), undefined);
  assert.equal(ctx.lastGoal, '');
});

test('the busy signal spans overlapping tasks only', async () => {
  const handlers = {}, busy = [], sender = {};
  const ipc = createIpc({ handle: (n, fn) => { handlers[n] = fn; } }, () => ({ webContents: sender }), (b) => busy.push(b));
  let release;
  ipc.handle('ask', () => new Promise((r) => { release = r; }));
  ipc.handle('next', () => { throw new Error('no'); });
  ipc.handle('cancel', () => ({}));
  const asking = handlers.ask({ sender });
  await handlers.next({ sender });
  await handlers.cancel({ sender });
  assert.deepEqual(busy, [true]);
  release({});
  await asking;
  assert.deepEqual(busy, [true, false]);
});
