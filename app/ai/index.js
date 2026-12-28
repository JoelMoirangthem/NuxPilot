// The ai interface (see shared/contracts.js). Owned by WP A.
'use strict';
const providers = require('./providers');
const connect = require('./connect');
const local = require('./local');
const { unsupported } = require('../shared/contracts');

// Starting the local server can take a while; a cancel must not wait for it.
function orAbort(promise, signal) {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function resolve(cfg, signal) {
  if (cfg.provider !== 'local') return cfg;
  const { url, key } = await orAbort(local.start(), signal);
  return { ...cfg, url, key, model: 'local' };
}

module.exports = function createAI(settings) {
  const seen = () => settings.get('ai')?.vision || {};
  const slot = (cfg) => `${cfg.provider} ${cfg.url && cfg.provider === 'custom' ? cfg.url : ''} ${cfg.model}`;
  const remember = (cfg, vision) => settings.set('ai', { ...settings.get('ai'), vision: { ...seen(), [slot(cfg)]: vision } });
  const visionOf = (cfg) => cfg.provider !== 'local' && (seen()[slot(cfg)] ?? connect.visionByName(cfg.provider, cfg.model));

  return {
    async stream({ signal, onToken, ...req }) {
      const cfg = settings.config();
      if (req.images?.length && !visionOf(cfg)) throw unsupported('Sending images to this model');
      return providers.stream(await resolve(cfg, signal), { ...req, signal, onToken });
    },
    info() {
      const cfg = settings.config();
      const { provider, model } = cfg;
      // Ollama's "-cloud" models run on Ollama's servers.
      const local = provider === 'local' || (provider === 'ollama' && !/[-:]cloud$/.test(model || ''));
      return { provider, model, local, vision: !!visionOf(cfg) };
    },
    async listModels(cfg, { signal } = {}) {
      return providers.listModels(await resolve(cfg, signal), { signal });
    },
    // One-token request. Also records whether the model takes images.
    async test(cfg, { signal, listed } = {}) {
      const started = Date.now();
      try {
        const real = await resolve(cfg, signal);
        await providers.stream(real, { turns: [{ role: 'user', content: 'Hi' }], maxTokens: 1, signal });
        const ms = Date.now() - started;
        const vision = cfg.provider !== 'local' && await connect.vision(cfg, cfg.model, listed);
        if (cfg.provider !== 'local') remember(cfg, vision);
        return { ok: true, ms, error: null, vision };
      } catch (e) {
        signal?.throwIfAborted();
        return { ok: false, ms: Date.now() - started, error: e.message, status: e.status, vision: false };
      }
    },
  };
};
