// Provider settings and local install. Owned by WP A.
'use strict';
const { shell } = require('electron');
const providers = require('../../ai/providers');
const connect = require('../../ai/connect');
const local = require('../../ai/local');
const stt = require('../../voice/stt');

exports.register = (ctx) => {
  const { handle, settings, ai, onQuit } = ctx;
  const view = () => {
    const s = settings.load();
    return {
      providers: Object.entries(providers.PROVIDERS).map(([id, p]) => ({ id, name: p.name, needsKey: !!p.key })),
      provider: s.provider, url: s.url, model: s.models[s.provider] || '',
      hasKey: !!settings.keyFor(s, s.provider), vision: ai.info().vision, localInstalled: local.installed(), voiceInstalled: stt.installed(),
      secure: providers.PROVIDERS[s.provider].key ? settings.secure() : true,
    };
  };
  let installing = false;
  handle('settings.get', view);
  handle('settings.save', (a) => { settings.save(a); return view(); });

  // The key to use for a connect request. A saved custom key only goes to the address it was saved for.
  function config(a) {
    const s = settings.load();
    const provider = String(a.provider || s.provider);
    if (!Object.hasOwn(providers.PROVIDERS, provider)) throw new Error('Unknown provider');
    const url = provider === 'custom' ? String(a.url || '').trim() : '';
    let key = String(a.key || '').trim();
    if (a.fromEnv) {
      if (a.confirmed !== true || connect.ENV[a.fromEnv] !== provider) throw new Error('Confirm before using this key.');
      key = process.env[a.fromEnv] || '';
    } else if (!key && (provider !== 'custom' || url === s.url)) key = settings.keyFor(s, provider);
    const model = String(a.model || s.models[provider] || '');
    return { provider, url, key, model: provider === 'local' ? 'local' : model, typed: !!(a.key || a.fromEnv), chosen: !!a.model };
  }

  // A pasted key that looks like another provider's is not sent without a yes.
  function mismatch(cfg, a) {
    const guess = a.key && connect.suggest(a.key);
    if (!guess || guess === cfg.provider || cfg.provider === 'custom' || a.confirmed === true) return null;
    const name = providers.PROVIDERS[guess].name;
    return { confirm: { provider: guess, name }, error: `This looks like a key for ${name}. Choose that provider, or confirm to send it to ${providers.PROVIDERS[cfg.provider].name}.` };
  }

  // Lists models, preselects one and tries it. Settings change only on success.
  handle('connect.models', async (a) => {
    const signal = ctx.signal;
    const cfg = config(a);
    const stop = mismatch(cfg, a);
    if (stop) return stop;
    if (providers.PROVIDERS[cfg.provider].key && cfg.provider !== 'custom' && !cfg.key) throw new Error('Paste your API key first.');
    let listed = [], models = ['local'], test;
    if (cfg.provider !== 'local') {
      listed = await providers.modelData(cfg, { signal });
      models = listed.map((m) => m.id).sort();
      if (!models.length) throw new Error('No models found there. With Ollama, run "ollama pull" first.');
    }
    // Some listed models are not usable with every account, so try a few.
    const usable = cfg.provider === 'local' || models.includes(cfg.model);
    const tries = cfg.chosen || usable ? [cfg.model] : connect.candidates(cfg.provider, models).slice(0, 3);
    for (const model of tries) {
      cfg.model = model;
      test = await ai.test(cfg, { signal, listed });
      if (test.ok || ![400, 404, 410].includes(test.status)) break;
    }
    signal.throwIfAborted();
    if (test?.ok) settings.save({ provider: cfg.provider, url: cfg.url, model: cfg.model, key: cfg.typed ? cfg.key : undefined });
    return { ...view(), models, test, ...(test && !test.ok && { error: test.error }) };
  });
  handle('connect.suggest', (a) => {
    const provider = connect.suggest(a.key);
    return { provider, name: provider ? providers.PROVIDERS[provider].name : null };
  });
  handle('connect.detect', async () => ({
    ollama: await connect.detectOllama(), env: connect.envKeys(), local: { installed: local.installed() },
  }));
  handle('connect.test', async (a) => ai.test(config(a), { signal: ctx.signal }));
  handle('connect.install', async () => {
    if (installing) return { error: 'Already downloading.' };
    installing = true;
    try { await local.install(); return view(); } finally { installing = false; }
  });
  handle('connect.keypage', (a) => { const u = providers.PROVIDERS[a.provider]?.key; if (typeof u === 'string') shell.openExternal(u); return {}; });
  onQuit(local.stop);
};
