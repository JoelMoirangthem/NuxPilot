// The ai interface (see shared/contracts.js). Owned by WP A.
'use strict';
const providers = require('./providers');
const local = require('./local');
const { unsupported } = require('../shared/contracts');

async function resolve(cfg) {
  if (cfg.provider !== 'local') return cfg;
  const { url, key } = await local.start();
  return { ...cfg, url, key, model: 'local' };
}

module.exports = function createAI(settings) {
  const listModels = async (cfg) => providers.listModels(await resolve(cfg));
  return {
    async stream({ images, signal, onToken, ...req }) {
      if (images?.length) throw unsupported('Sending images');
      signal?.throwIfAborted();
      const text = await providers.complete(await resolve(settings.config()), { ...req, signal });
      onToken?.(text);
      return text;
    },
    info() {
      const { provider, model } = settings.config();
      return { provider, model, local: provider === 'local' || provider === 'ollama', vision: false };
    },
    listModels,
    async test(cfg) {
      const t = Date.now();
      try { await listModels(cfg); return { ok: true, ms: Date.now() - t, error: null }; }
      catch (e) { return { ok: false, ms: Date.now() - t, error: e.message }; }
    },
  };
};
