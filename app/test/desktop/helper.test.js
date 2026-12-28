const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const createDesktop = require('../../desktop/client');

test('Stop, password and window checks in the Python helper', () => {
  execFileSync('python3', ['-B', path.join(__dirname, 'helper_checks.py')], { stdio: 'pipe' });
});

test('Stop tells the helper to drop queued input, past the request it is busy with', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = path.join(dir, 'log'), helper = path.join(dir, 'slow.py'), stop = new AbortController();
  fs.writeFileSync(helper, `import sys
for line in sys.stdin:
    open(${JSON.stringify(log)}, "a").write(line)
`);
  const d = createDesktop({ helper });
  t.after(() => d.close());
  const typing = d.call('input.text', { text: 'x' }, { signal: stop.signal });
  stop.abort();
  await assert.rejects(typing);
  for (let i = 0; i < 100 && !(fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('cancel')); i++) await new Promise((r) => setTimeout(r, 20));
  const [first, second] = fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(second.method, 'input.cancel');
  assert.equal(second.params.upTo, first.id);
});
