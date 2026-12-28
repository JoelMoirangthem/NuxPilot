const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const createAI = require('../../ai');
const connect = require('../../ai/connect');
const createSettings = require('../../main/settings');
const feature = require('../../main/features/ai');
const { fakeServer } = require('./fake');

function app(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nux-ai-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const wallet = { isEncryptionAvailable: () => false, getSelectedStorageBackend: () => 'basic_text' };
  const settings = createSettings(dir, wallet), handlers = {};
  feature.register({ handle: (n, f) => { handlers[n] = f; }, settings, ai: createAI(settings), signal: new AbortController().signal, onQuit() {} });
  return { handlers, settings, file: () => { try { return fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'); } catch { return ''; } } };
}

test('key prefixes suggest a provider', () => {
  const cases = { 'sk-ant-x': 'anthropic', 'sk-or-x': 'openrouter', gsk_x: 'groq', 'nvapi-x': 'nvidia', AIzax: 'gemini', 'AQ.x': 'gemini', 'sk-proj-x': 'openai', hello: null };
  for (const [key, want] of Object.entries(cases)) assert.equal(connect.suggest(key), want, key);
});

test('pasting an NVIDIA key: suggest sends nothing, one confirm connects', async (t) => {
  const server = await fakeServer(t);
  server.use('nvidia');
  server.models = ['nvidia/nv-embed', 'meta/llama-3.1-8b-instruct', 'meta/llama-3.2-11b-vision-instruct'];
  const { handlers, settings, file } = app(t);
  assert.equal(handlers['connect.suggest']({ key: 'nvapi-secret' }).provider, 'nvidia');
  assert.equal(server.seen.length, 0);
  const r = await handlers['connect.models']({ provider: 'nvidia', key: 'nvapi-secret', confirmed: true });
  assert.equal(r.model, 'meta/llama-3.2-11b-vision-instruct');
  assert.deepEqual([r.test.ok, r.test.vision, r.vision, r.hasKey], [true, true, true, true]);
  assert.equal(server.seen.at(-1).body.max_tokens, 1);
  assert.equal(settings.config().key, 'nvapi-secret');
  assert.doesNotMatch(file() + JSON.stringify(r), /nvapi-secret/);
});

test('another provider\'s key is not sent without a yes; a bad key is not saved', async (t) => {
  const server = await fakeServer(t);
  server.use('openai');
  const { handlers, file } = app(t);
  const r = await handlers['connect.models']({ provider: 'openai', key: 'sk-ant-secret' });
  assert.equal(r.confirm.provider, 'anthropic');
  assert.equal(server.seen.length, 0);
  server.status = 401;
  await assert.rejects(handlers['connect.models']({ provider: 'openai', key: 'sk-bad' }), /Key rejected/);
  assert.equal(file(), '');
});

test('a saved custom key never follows to a new address; env keys need a yes', async (t) => {
  const server = await fakeServer(t);
  const { handlers } = app(t);
  await handlers['connect.models']({ provider: 'custom', url: server.url, key: 'first-key' });
  await handlers['connect.models']({ provider: 'custom', url: server.url.replace('127.0.0.1', 'localhost') });
  assert.equal(server.seen.at(-1).headers.authorization, undefined);
  process.env.GROQ_API_KEY = 'gsk_env';
  t.after(() => delete process.env.GROQ_API_KEY);
  server.use('groq');
  await assert.rejects(handlers['connect.models']({ provider: 'groq', fromEnv: 'GROQ_API_KEY' }), /Confirm/);
  await assert.rejects(handlers['connect.models']({ provider: 'openai', fromEnv: 'GROQ_API_KEY', confirmed: true }), /Confirm/);
  await handlers['connect.models']({ provider: 'groq', fromEnv: 'GROQ_API_KEY', confirmed: true });
  assert.equal(server.seen.at(-1).headers.authorization, 'Bearer gsk_env');
});

test('a running Ollama on its own port is detected, with its vision flag', async (t) => {
  let server;
  try { server = await fakeServer(t, { port: 11434 }); } catch { return t.skip('port 11434 is in use'); }
  server.vision = true;
  const { handlers } = app(t);
  assert.deepEqual((await handlers['connect.detect']({})).ollama, { running: true, models: ['m'] });
  const r = await handlers['connect.models']({ provider: 'ollama' });
  assert.equal(r.vision, true);
});
