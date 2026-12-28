// Helpers for "connect in one paste". Nothing here sends a pasted key anywhere.
'use strict';
const providers = require('./providers');

const PREFIXES = [['sk-ant-', 'anthropic'], ['sk-or-', 'openrouter'], ['gsk_', 'groq'], ['nvapi-', 'nvidia'], ['AIza', 'gemini'], ['AQ.', 'gemini'], ['sk-', 'openai']];
const suggest = (key) => PREFIXES.find(([p]) => String(key || '').trim().startsWith(p))?.[1] || null;

const ENV = { OPENAI_API_KEY: 'openai', ANTHROPIC_API_KEY: 'anthropic', GEMINI_API_KEY: 'gemini', GOOGLE_API_KEY: 'gemini',
  NVIDIA_API_KEY: 'nvidia', OPENROUTER_API_KEY: 'openrouter', GROQ_API_KEY: 'groq' };
// Names only; values stay in the main process until the person agrees.
const envKeys = (env = process.env) => Object.entries(ENV).filter(([name]) => env[name]).map(([name, provider]) => ({ name, provider }));

async function detectOllama() {
  try {
    const models = await providers.listModels({ provider: 'ollama' }, { signal: AbortSignal.timeout(1000) });
    return { running: true, models };
  } catch { return { running: false, models: [] }; }
}

// A guess from the model's name, used when the provider does not say.
function visionByName(provider, model = '') {
  const m = model.toLowerCase();
  if (provider === 'local') return false;
  if (provider === 'anthropic') return /claude/.test(m);
  if (provider === 'gemini') return /gemini|gemma-[34]/.test(m);
  return /vision|(^|[-_/:.\d])vl([-_:.\d]|$)|llava|pixtral|paligemma|multimodal|neva|vila|llama-4|gemma-?[34]|gpt-4o|gpt-4\.1|gpt-[5-9]|(^|\/)o[34]|claude|gemini/.test(m)
    && !/gemma-?3:1b|gemma-3-1b|o3-mini/.test(m);
}

async function vision(cfg, model, listed) {
  if (cfg.provider === 'ollama') {
    try {
      const root = providers.baseUrl('ollama').replace(/\/v1$/, '');
      const info = await providers.json(`${root}/api/show`, { id: 'ollama', method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(3000) });
      if (info.capabilities) return info.capabilities.includes('vision');
    } catch { /* older Ollama: fall back to the name */ }
  }
  return listed?.find((m) => m.id === model)?.vision ?? visionByName(cfg.provider, model);
}

const PREFER = {
  openai: [/^gpt-[\d.]+-mini$/, /^gpt-4o-mini$/, /^gpt-[\d.]+o?$/],
  anthropic: [/sonnet/, /haiku/],
  gemini: [/^gemini-[\d.]+-flash$/, /flash/],
  groq: [/llama-4/, /llama.*versatile/, /llama/],
  nvidia: [/llama-3\.2-\d+b-vision/, /llama-4/, /gemma-[34].*it$/, /llama-3\.\d-\d+b-instruct/],
  openrouter: [/^openai\/gpt-[\d.]+-mini$/, /^anthropic\/claude.*sonnet/, /^google\/gemini.*flash$/],
  ollama: [/vision|llava|vl|gemma[34]/],
};
const NOT_CHAT = /embed|rerank|whisper|tts|audio|realtime|transcribe|moderation|guard|safety|dall-e|image|imagen|veo|sora|search|reward|parse|translate|clip/i;

// Likely choices, best first. Newest version first within a pattern.
function candidates(provider, ids) {
  const chat = ids.filter((id) => !NOT_CHAT.test(id));
  const newest = [...chat].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return [...new Set([...(PREFER[provider] || []).flatMap((re) => newest.filter((id) => re.test(id))), ...chat])];
}

module.exports = { suggest, ENV, envKeys, detectOllama, vision, visionByName, candidates };
