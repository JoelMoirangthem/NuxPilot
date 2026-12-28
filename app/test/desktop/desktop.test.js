const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const createDesktop = require('../../desktop/client');
const createA11y = require('../../desktop/a11y');
const { fakes, HELPER_METHODS } = require('../../shared/contracts');

test('the real helper answers, and unbuilt methods say unsupported', async (t) => {
  const d = createDesktop();
  t.after(() => d.close());
  const built = ['window.active', 'window.list', 'controls'];
  for (const m of [...HELPER_METHODS.filter((x) => !built.includes(x)), 'nope']) {
    await assert.rejects(d.call(m), { code: 'unsupported' }, m);
  }
  await assert.rejects(d.call('controls', {}), { code: 'failed' });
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
