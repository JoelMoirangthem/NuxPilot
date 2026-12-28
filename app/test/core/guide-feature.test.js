const test = require('node:test');
const assert = require('node:assert');
const { fakes } = require('../../shared/contracts');
const guide = require('../../main/features/guide');

test('ask rings the chosen control; next continues; cancel stops a late answer', async () => {
  const rect = { x: 10, y: 20, w: 30, h: 40 };
  const handlers = {}, cancel = [];
  let controller = new AbortController();
  const ctx = {
    handle: (n, f) => { handlers[n] = f; }, onCancel: (f) => cancel.push(f), log() {},
    get signal() { return controller.signal; },
    settings: fakes.settings(), commands: fakes.commands(), overlay: fakes.overlay(),
    ai: fakes.ai({ reply: '{"button":"Seven"}' }),
    desktop: fakes.desktop({ windows: [{ pid: 1, title: 'Calc', rect }], controls: [{ name: 'Seven', rect }] }),
  };
  ctx.settings.save({ provider: 'local', model: 'local' });
  guide.register(ctx);
  assert.equal((await handlers.ask({ text: 'press seven' })).instruction, 'Click "Seven".');
  assert.deepEqual(ctx.overlay.calls.at(-1), ['draw', [{ kind: 'ring', rect }]]);
  await handlers.next();
  assert.match(ctx.ai.calls.at(-1).turns[0].content, /Already clicked: Seven/);
  ctx.ai.stream = async () => { controller.abort(); return '{"button":"Seven"}'; };
  const draws = () => ctx.overlay.calls.filter((c) => c[0] === 'draw').length;
  const before = draws();
  await assert.rejects(handlers.next(), { name: 'AbortError' });
  assert.equal(draws(), before);
  controller = new AbortController();
});
