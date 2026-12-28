// Request building and token streaming. Anthropic and Gemini use their own
// formats (Gemini's OpenAI-compatible path has rejected the newer "AQ." keys);
// everything else speaks the OpenAI chat format.
'use strict';
const fs = require('fs');

const PROVIDERS = {
  local:      { name: 'Local AI (on this computer)', base: '' },
  ollama:     { name: 'Ollama', base: 'http://127.0.0.1:11434/v1' },
  openai:     { name: 'OpenAI (ChatGPT)', base: 'https://api.openai.com/v1', key: 'https://platform.openai.com/api-keys' },
  anthropic:  { name: 'Anthropic (Claude)', base: 'https://api.anthropic.com/v1', key: 'https://console.anthropic.com' },
  gemini:     { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta', key: 'https://aistudio.google.com/apikey' },
  nvidia:     { name: 'NVIDIA', base: 'https://integrate.api.nvidia.com/v1', key: 'https://build.nvidia.com' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: 'https://openrouter.ai/keys' },
  groq:       { name: 'Groq', base: 'https://api.groq.com/openai/v1', key: 'https://console.groq.com/keys' },
  custom:     { name: 'Other (OpenAI-compatible URL)', base: '', key: true },
};

const IDLE_MS = 120000;
const isLoopback = (host) => host === 'localhost' || host === '[::1]' || /^127(\.\d+){3}$/.test(host);

function baseUrl(id, custom) {
  if (!Object.hasOwn(PROVIDERS, id)) throw new Error('Unknown provider');
  // The local server's address changes every run, so it arrives like a custom one.
  const raw = id === 'custom' || id === 'local' ? String(custom || '') : PROVIDERS[id].base;
  let url;
  try { url = new URL(raw); } catch { throw new Error('Enter a full address, like https://example.com/v1'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) {
    throw new Error('Use an https:// address (http:// is allowed only for this computer).');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('The address must not contain a password, "?" or "#". Put the key in the key field.');
  }
  return raw.replace(/\/+$/, '');
}

function headers(id, key) {
  const h = { 'content-type': 'application/json' };
  if (id === 'anthropic') { h['x-api-key'] = key; h['anthropic-version'] = '2023-06-01'; }
  else if (id === 'gemini') h['x-goog-api-key'] = key;
  else if (key) h.authorization = `Bearer ${key}`;
  return h;
}

// Error text for the person. It must never carry the key.
async function failure(res, id, key) {
  const page = typeof PROVIDERS[id].key === 'string' ? ` Get a new one: ${PROVIDERS[id].key}` : '';
  let body = await res.text().catch(() => '');
  if (res.status === 401 || res.status === 403 || (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(body))) {
    return `Key rejected (${res.status}).${page}`;
  }
  if (key) body = body.split(key).join('***');
  body = body.replace(/\s+/g, ' ').slice(0, 200);
  if (res.status === 429) return `The provider says too many requests or no credit left (429). ${body}`;
  return `Provider returned ${res.status}: ${body}`;
}

// Runs `read(response)` with a timeout that restarts whenever data arrives.
async function request(url, { id, key, signal, ...options }, read) {
  const idle = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => idle.abort(new Error('The provider stopped responding.')), IDLE_MS); };
  const all = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
  try {
    alive();
    let res;
    try {
      // redirect: 'error' stops a key being forwarded to another host.
      res = await fetch(url, { ...options, headers: headers(id, key), redirect: 'error', signal: all });
    } catch (e) {
      all.throwIfAborted();
      throw new Error(`Could not reach ${new URL(url).host}. Check the address and your connection.`, { cause: e });
    }
    if (!res.ok) throw Object.assign(new Error(await failure(res, id, key)), { status: res.status });
    return await read(res, alive);
  } finally { clearTimeout(timer); }
}

const json = (url, options) => request(url, options, (res) => res.json());

async function listModels({ provider, key, url }, { signal } = {}) {
  return (await modelData({ provider, key, url }, { signal })).map((m) => m.id).sort();
}

// [{id, vision?}] with vision set only when the provider says so.
async function modelData({ provider, key, url }, { signal } = {}) {
  const base = baseUrl(provider, url);
  const query = provider === 'anthropic' ? '?limit=1000' : provider === 'gemini' ? '?pageSize=1000' : '';
  const data = await json(`${base}/models${query}`, { id: provider, key, signal });
  if (provider === 'gemini') {
    return (data.models || []).filter((m) => m.supportedGenerationMethods?.includes('generateContent') ?? true)
      .map((m) => ({ id: String(m.name).replace(/^models\//, '') }));
  }
  return (data.data || []).map((m) => {
    const inputs = m.architecture?.input_modalities; // OpenRouter
    const said = m.capabilities?.image_input?.supported; // Anthropic
    return { id: String(m.id), vision: inputs ? inputs.includes('image') : said };
  });
}

// Accepts a data: URL, PNG/JPEG bytes, or {path} (a helper capture).
function image(input) {
  if (typeof input === 'string') {
    const m = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(input);
    if (m) return { mime: m[1], data: m[2] };
  } else {
    const bytes = input?.path ? fs.readFileSync(input.path) : input;
    if (bytes instanceof Uint8Array) {
      const b = Buffer.from(bytes);
      const mime = b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : '';
      if (mime) return { mime, data: b.toString('base64') };
    }
  }
  throw new Error('Unsupported image. Use a PNG or JPEG.');
}

// Images go with the last user turn.
function withImages(turns, images, plain, rich) {
  const pics = (images || []).map(image);
  const at = pics.length ? turns.map((t) => t.role).lastIndexOf('user') : -1;
  if (pics.length && at < 0) throw new Error('An image needs a user message.');
  return turns.map((t, i) => (i === at ? rich(t, pics) : plain(t)));
}

// Each builder returns {path, body, parse(event) -> {text, done}, whole(reply) -> text}.
function anthropic({ model }, { system, turns, images, maxTokens }) {
  const messages = withImages(turns, images, (t) => t, (t, pics) => ({
    role: t.role,
    content: [...pics.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } })), { type: 'text', text: t.content }],
  }));
  return {
    path: '/messages',
    body: { model, max_tokens: maxTokens, system, messages, stream: true },
    parse: (e) => ({ text: e.type === 'content_block_delta' && e.delta.type === 'text_delta' ? e.delta.text : '', done: e.type === 'message_stop' }),
    whole: (d) => d.content.filter((c) => c.type === 'text').map((c) => c.text).join(''),
  };
}

function gemini({ model }, { system, turns, images, maxTokens }) {
  const turn = (t, parts = []) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [...parts, { text: t.content }] });
  const contents = withImages(turns, images, (t) => turn(t), (t, pics) => turn(t, pics.map((p) => ({ inlineData: { mimeType: p.mime, data: p.data } }))));
  const text = (d) => (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  return {
    path: `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    body: { ...(system && { systemInstruction: { parts: [{ text: system }] } }), contents, generationConfig: { maxOutputTokens: maxTokens } },
    parse: (e) => {
      if (e.promptFeedback?.blockReason) throw new Error(`The provider blocked this request (${e.promptFeedback.blockReason}).`);
      return { text: text(e), done: !!e.candidates?.[0]?.finishReason };
    },
    whole: text,
  };
}

function openai({ provider, model }, { system, turns, images, schema, maxTokens }) {
  const messages = withImages(turns, images, (t) => t, (t, pics) => ({
    role: t.role,
    content: [{ type: 'text', text: t.content }, ...pics.map((p) => ({ type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.data}` } }))],
  }));
  const body = { model, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages], stream: true };
  // OpenAI's reasoning models refuse max_tokens and very small limits.
  if (provider === 'openai') body.max_completion_tokens = Math.max(maxTokens, 16);
  else body.max_tokens = maxTokens;
  if (provider === 'local') {
    // Keep the small model short, and constrain it to valid JSON when a schema is given.
    Object.assign(body, { temperature: 0, max_tokens: schema ? Math.min(maxTokens, 40) : maxTokens, chat_template_kwargs: { enable_thinking: false } });
    if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'reply', schema } };
  }
  return {
    path: '/chat/completions',
    body,
    parse: (e) => ({ text: e.choices?.[0]?.delta?.content || '', done: !!e.choices?.[0]?.finish_reason }),
    whole: (d) => d.choices[0].message.content || '',
  };
}

async function stream(cfg, { maxTokens = 1024, signal, onToken, ...req }) {
  signal?.throwIfAborted();
  const { provider, key, url } = cfg;
  const build = provider === 'anthropic' ? anthropic : provider === 'gemini' ? gemini : openai;
  const api = build(cfg, { ...req, maxTokens });
  const options = { id: provider, key, signal, method: 'POST', body: JSON.stringify(api.body) };
  return request(baseUrl(provider, url) + api.path, options, async (res, alive) => {
    let full = '';
    const emit = (text) => {
      signal?.throwIfAborted();
      if (text) { full += text; onToken?.(text); }
    };
    // Some compatible servers ignore stream:true and answer in one piece.
    if (res.headers.get('content-type')?.includes('application/json')) {
      emit(api.whole(await res.json()));
      return full;
    }
    const decoder = new TextDecoder();
    let buffer = '', done = false;
    // Returns true when the server says there is nothing more.
    const line = (l) => {
      if (!l.startsWith('data:')) return false;
      const data = l.slice(5).trim();
      if (data === '[DONE]') { done = true; return true; }
      let event;
      try { event = JSON.parse(data); } catch { return false; }
      if (event.error) {
        const message = String(event.error.message || event.error).slice(0, 200);
        throw new Error(`Provider error: ${key ? message.split(key).join('***') : message}`);
      }
      const r = api.parse(event);
      emit(r.text);
      if (r.done) done = true;
      return event.type === 'message_stop';
    };
    reading: for await (const chunk of res.body) {
      alive();
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const l of lines) if (line(l.trimEnd())) break reading; // leaving the loop closes the connection
    }
    line(buffer.trimEnd());
    signal?.throwIfAborted();
    if (!done) throw new Error('The answer was cut off. Try again.');
    return full;
  });
}

module.exports = { PROVIDERS, baseUrl, headers, listModels, modelData, stream, json };
