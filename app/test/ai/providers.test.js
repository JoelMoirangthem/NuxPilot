const test = require('node:test');
const assert = require('node:assert');
const providers = require('../../ai/providers');
const createAI = require('../../ai');
const { fakes } = require('../../shared/contracts');
const { fakeServer, PNG } = require('./fake');

const PATHS = { openai: '/v1/chat/completions', anthropic: '/v1/messages', gemini: '/v1/models/m:streamGenerateContent?alt=sse' };

test('each provider gets its own headers and body, streams tokens and sends images', async (t) => {
  const server = await fakeServer(t);
  for (const id of Object.keys(providers.PROVIDERS)) {
    server.use(id);
    const cfg = { provider: id, key: 'k-secret', url: server.url, model: 'm' };
    const tokens = [];
    const out = await providers.stream(cfg, { system: 's', turns: [{ role: 'user', content: 'u' }], images: [PNG], onToken: (x) => tokens.push(x) });
    assert.equal(out, 'Hello world', id);
    assert.deepEqual(tokens, ['Hello', ' world'], id);
    const { url, headers, body } = server.seen.at(-1);
    assert.equal(url, PATHS[id] || PATHS.openai, id);
    const data = PNG.split(',')[1];
    assert.ok(JSON.stringify(body).includes(data), `${id} image`);
    if (id === 'anthropic') {
      assert.equal(headers['x-api-key'], 'k-secret');
      assert.equal(headers['anthropic-version'], '2023-06-01');
      assert.equal(headers.authorization, undefined);
      assert.equal(body.messages[0].content[0].type, 'image');
      assert.equal(body.stream, true);
    } else if (id === 'gemini') {
      assert.equal(headers['x-goog-api-key'], 'k-secret');
      assert.equal(headers.authorization, undefined);
      assert.equal(body.contents[0].parts[0].inlineData.mimeType, 'image/png');
    } else {
      assert.equal(headers.authorization, 'Bearer k-secret', id);
      assert.equal(body.stream, true);
      assert.equal(body.messages[1].content[1].image_url.url, PNG);
      assert.equal(id === 'openai' ? body.max_completion_tokens : body.max_tokens, 1024, id);
    }
  }
});

test('cancel stops a stream within 0.5 s for every wire format', async (t) => {
  const server = await fakeServer(t);
  server.hang = true;
  for (const id of ['openai', 'anthropic', 'gemini']) {
    server.use(id);
    const stop = new AbortController(), tokens = [];
    let at;
    const run = providers.stream({ provider: id, key: 'k', model: 'm' }, {
      turns: [{ role: 'user', content: 'u' }], signal: stop.signal,
      onToken: (x) => { tokens.push(x); setImmediate(() => { at = Date.now(); stop.abort(); }); },
    });
    await assert.rejects(run, { name: 'AbortError' }, id);
    assert.ok(Date.now() - at < 500, id);
    assert.deepEqual(tokens, ['Hello'], id);
  }
});

test('cut-off streams fail, and errors never repeat the key', async (t) => {
  const server = await fakeServer(t);
  server.use('groq');
  const ask = () => providers.stream({ provider: 'groq', key: 'gsk_secret', model: 'm' }, { turns: [{ role: 'user', content: 'u' }] });
  server.cut = true;
  await assert.rejects(ask(), /cut off/);
  for (const status of [401, 500]) {
    server.status = status;
    await assert.rejects(ask(), (e) => !e.message.includes('gsk_secret') && e.message.includes(String(status)));
  }
});

test('custom addresses: https or this computer, no credentials in the URL', () => {
  const ok = (u) => providers.baseUrl('custom', u);
  assert.throws(() => ok('http://example.com/v1'));
  assert.throws(() => ok('http://127.0.0.1.example.com/v1'));
  assert.throws(() => ok('https://u:p@example.com/v1'));
  assert.throws(() => ok('https://example.com/v1?key=1'));
  assert.equal(ok('http://localhost:1234/v1/'), 'http://localhost:1234/v1');
});

test('info reports vision, and images are refused without it', async () => {
  const settings = fakes.settings();
  const ai = createAI(settings);
  settings.save({ provider: 'groq', model: 'llama-3.3-70b-versatile' });
  assert.equal(ai.info().vision, false);
  await assert.rejects(ai.stream({ turns: [], images: ['data:image/png;base64,AA=='] }), { code: 'unsupported' });
  settings.save({ provider: 'ollama', model: 'qwen3-vl:235b-cloud' });
  assert.deepEqual([ai.info().vision, ai.info().local], [true, false]);
});
