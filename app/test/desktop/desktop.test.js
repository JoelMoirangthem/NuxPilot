const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const createDesktop = require('../../desktop/client');
const createA11y = require('../../desktop/a11y');
const { fakes } = require('../../shared/contracts');

test('the real helper rejects bad requests before touching the desktop', async (t) => {
  process.env.NUXPILOT_NO_PORTAL = '1';
  const d = createDesktop();
  t.after(() => d.close());
  await assert.rejects(d.call('nope'), { code: 'unsupported' });
  for (const [method, params] of [['controls', {}], ['text', {}], ['capture', { window: 1 }], ['control.act', { ref: 'x' }],
    ['input.pointer', {}], ['input.key', { chord: 'Ctrl+Nope' }], ['input.text', { text: '' }],
    ['hotkey.register', { id: 'x', preferred: 'Space' }]]) {
    await assert.rejects(d.call(method, params), { code: 'failed' }, method);
  }
  await assert.rejects(d.call('input.pointer', { x: 1, y: 1 }), { code: 'unsupported' });
});

test('long text is typed in pieces and stops on abort', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const helper = path.join(dir, 'echo.py'), stop = new AbortController();
  fs.writeFileSync(helper, `import json,sys
for line in sys.stdin:
    r = json.loads(line)
    print(json.dumps({"event": "hotkey.down", "data": len(r["params"]["text"])}), flush=True)
    print(json.dumps({"id": r["id"], "result": True}), flush=True)
`);
  const d = createDesktop({ helper }), sizes = [];
  t.after(() => d.close());
  d.on('hotkey.down', (n) => sizes.push(n));
  await d.call('input.text', { text: 'a'.repeat(45) });
  assert.deepEqual(sizes, [20, 20, 5]);
  d.on('hotkey.down', () => stop.abort());
  await assert.rejects(d.call('input.text', { text: 'a'.repeat(45) }, { signal: stop.signal }));
  assert.equal(sizes.length, 4);
});

test('accessibility goes back to its earlier value, also after a crash', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a11y.json'), d = fakes.desktop();
  await createA11y(d, file).enable();
  assert.equal(await d.a11yGet(), true);
  // crash: no restore. The next run repairs it, then turns it on for itself.
  const next = createA11y(d, file);
  await next.enable();
  await next.restore();
  assert.equal(await d.a11yGet(), false);
  assert.equal(fs.existsSync(file), false);
  // already on by the user's choice: left on
  await d.a11ySet(true);
  await next.enable(); await next.restore();
  assert.equal(await d.a11yGet(), true);
});
