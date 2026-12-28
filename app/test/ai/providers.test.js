const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { baseUrl, complete } = require('../../ai/providers');

test('keys only go over https or to this computer', () => {
  assert.throws(() => baseUrl('custom', 'http://example.com/v1'));
  assert.equal(baseUrl('custom', 'http://localhost:1234/v1/'), 'http://localhost:1234/v1');
});

test('sends each provider its own headers, and a cancel aborts the request', async (t) => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      if (seen.length === 2) return; // never answered
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const cfg = { provider: 'local', url: `http://127.0.0.1:${server.address().port}/v1`, key: 'run-key', model: 'local' };
  const req = { system: 's', turns: [{ role: 'user', content: 'u' }], schema: { type: 'object' } };
  assert.equal(await complete(cfg, req), 'ok');
  assert.equal(seen[0].headers.authorization, 'Bearer run-key');
  assert.equal(seen[0].body.response_format.type, 'json_schema');
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(complete(cfg, { ...req, signal: stop.signal }), { name: 'AbortError' });
});
