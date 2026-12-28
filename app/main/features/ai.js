// Provider settings and local install. Owned by WP A.
'use strict';
const { shell } = require('electron');
const providers = require('../../ai/providers');
const local = require('../../ai/local');
const stt = require('../../voice/stt');

exports.register = ({ handle, settings, ai, onQuit }) => {
  const view = () => {
    const s = settings.load();
    return {
      providers: Object.entries(providers.PROVIDERS).map(([id, p]) => ({ id, name: p.name, needsKey: !!p.key })),
      provider: s.provider, url: s.url, model: s.models[s.provider] || '',
      hasKey: !!settings.keyFor(s, s.provider), localInstalled: local.installed(), voiceInstalled: stt.installed(),
      secure: providers.PROVIDERS[s.provider].key ? settings.secure() : true,
    };
  };
  let installing = false;
  handle('settings.get', view);
  handle('settings.save', (a) => { settings.save(a); return view(); });
  handle('connect.models', async (a) => {
    const s = settings.save(a);
    if (s.provider === 'local') { await local.start(); return { models: ['local'], ...view() }; }
    const models = await ai.listModels(settings.config(s));
    if (!s.models[s.provider] && models.length === 1) settings.save({ provider: s.provider, url: s.url, model: models[0] });
    return { ...view(), models };
  });
  handle('connect.install', async () => {
    if (installing) return { error: 'Already downloading.' };
    installing = true;
    try { await local.install(); return view(); } finally { installing = false; }
  });
  handle('connect.keypage', (a) => { const u = providers.PROVIDERS[a.provider]?.key; if (typeof u === 'string') shell.openExternal(u); return {}; });
  onQuit(local.stop);
};
