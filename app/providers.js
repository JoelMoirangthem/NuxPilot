// Every provider speaks the OpenAI chat format except Anthropic.
'use strict';

const LOCAL_PORT = 8737;
const PROVIDERS = {
  local:      { name: 'Local AI (on this computer)', base: `http://127.0.0.1:${LOCAL_PORT}/v1` },
  ollama:     { name: 'Ollama', base: 'http://127.0.0.1:11434/v1' },
  openai:     { name: 'OpenAI (ChatGPT)', base: 'https://api.openai.com/v1', key: 'https://platform.openai.com/api-keys' },
  anthropic:  { name: 'Anthropic (Claude)', base: 'https://api.anthropic.com/v1', key: 'https://console.anthropic.com' },
  gemini:     { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'https://aistudio.google.com/apikey' },
  nvidia:     { name: 'NVIDIA', base: 'https://integrate.api.nvidia.com/v1', key: 'https://build.nvidia.com' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: 'https://openrouter.ai/keys' },
  groq:       { name: 'Groq', base: 'https://api.groq.com/openai/v1', key: 'https://console.groq.com/keys' },
  custom:     { name: 'Other (OpenAI-compatible URL)', base: '', key: true },
};

function baseUrl(id, custom) {
  const raw = id === 'custom' ? String(custom || '') : PROVIDERS[id].base;
  const url = new URL(raw);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('Use an https:// address (http:// is allowed only for this computer).');
  }
  return raw.replace(/\/+$/, '');
}

function headers(id, key) {
  const h = { 'content-type': 'application/json' };
  if (id === 'anthropic') { h['x-api-key'] = key; h['anthropic-version'] = '2023-06-01'; }
  else if (key) h.authorization = `Bearer ${key}`;
  return h;
}

async function call(url, options) {
  // redirect: 'error' stops a key being forwarded to another host.
  const res = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Provider returned ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

async function listModels({ provider, key, url }) {
  const data = await call(`${baseUrl(provider, url)}/models`, { headers: headers(provider, key) });
  return (data.data || []).map((m) => String(m.id).replace(/^models\//, '')).sort();
}

async function complete({ provider, key, url, model }, system, user, schema) {
  const base = baseUrl(provider, url);
  if (provider === 'anthropic') {
    const data = await call(`${base}/messages`, {
      method: 'POST', headers: headers(provider, key),
      body: JSON.stringify({ model, max_tokens: 1024, system, messages: [{ role: 'user', content: user }] }),
    });
    return data.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
  }
  const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (provider === 'local') {
    // Constrain the small model to valid JSON with a real control id.
    Object.assign(body, {
      temperature: 0, max_tokens: 40, chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_schema', json_schema: { name: 'pick', schema } },
    });
  }
  const data = await call(`${base}/chat/completions`, { method: 'POST', headers: headers(provider, key), body: JSON.stringify(body) });
  return data.choices[0].message.content || '';
}

module.exports = { PROVIDERS, LOCAL_PORT, baseUrl, listModels, complete };
