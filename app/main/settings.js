'use strict';
const fs = require('fs');
const path = require('path');
const { PROVIDERS } = require('../ai/providers');

// safeStorage is passed in so this runs under plain node in tests.
module.exports = function createSettings(dir, safeStorage) {
  const file = path.join(dir, 'settings.json');
  const defaults = () => ({ provider: 'local', models: {}, keys: {}, url: '' });
  const secure = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend() !== 'basic_text';
  const load = () => {
    try { return { ...defaults(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return defaults(); }
  };
  const write = (s) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(s, null, 2), { mode: 0o600 });
  };
  // Keys stay in the main process. They are encrypted with the desktop wallet, or
  // kept in memory only when no wallet is available.
  const memoryKeys = {};
  const keyFor = (s, id) => {
    if (memoryKeys[id]) return memoryKeys[id];
    try { return s.keys[id] ? safeStorage.decryptString(Buffer.from(s.keys[id], 'base64')) : ''; } catch { return ''; }
  };
  return {
    load, keyFor, secure,
    save({ provider, key, url, model }) {
      if (!Object.hasOwn(PROVIDERS, provider)) throw new Error('Unknown provider');
      const s = load();
      // A key saved for one custom address must not be sent to a different one.
      if (provider === 'custom' && url !== s.url) { delete s.keys.custom; delete memoryKeys.custom; }
      s.provider = provider;
      if (provider === 'custom') s.url = String(url || '');
      if (model) s.models[provider] = String(model);
      if (key) {
        memoryKeys[provider] = String(key);
        if (secure()) s.keys[provider] = safeStorage.encryptString(String(key)).toString('base64');
      }
      write(s);
      return s;
    },
    config(s = load()) {
      const id = s.provider;
      return { provider: id, key: keyFor(s, id), url: s.url, model: id === 'local' ? 'local' : s.models[id] };
    },
    // Per-feature preferences. Never put secrets here.
    get: (section) => load().features?.[section],
    set(section, value) { const s = load(); s.features = { ...s.features, [section]: value }; write(s); },
  };
};
