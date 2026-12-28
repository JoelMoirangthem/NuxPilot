// Frozen after M0. Interfaces between core, features and packages, each with a fake.
// Only WP0 edits this file.
'use strict';

const APP_NAME = 'NuxPilot'; // the only place it is written

// Method names every implementation must provide.
const CONTRACTS = {
  ai: ['stream', 'info', 'listModels', 'test'],
  desktop: ['call', 'on', 'activeWindow', 'windows', 'controls', 'a11yGet', 'a11ySet', 'close'],
  voice: ['start', 'stop', 'speak', 'on'],
  overlay: ['draw', 'clear'],
  store: ['get', 'put', 'delete'],
  commands: ['register', 'run'],
  settings: ['load', 'save', 'config', 'keyFor', 'secure', 'get', 'set'],
};

// ai.stream({system, turns:[{role:'user'|'assistant', content}], images?, schema?, maxTokens, signal, onToken}) -> Promise<string>
// ai.info() -> {provider, model, local, vision}
// ai.listModels(cfg) -> [id]        cfg = {provider, key, url, model}
// ai.test(cfg) -> {ok, ms, error}
//
// Helper protocol (desktop/helper.py), JSON lines on stdio:
//   request {id, method, params}   reply {id, result} | {id, error:{code, message}}   event {event, data}
const HELPER_METHODS = ['window.active', 'window.list', 'controls', 'text', 'capture', 'control.act',
  'input.pointer', 'input.drag', 'input.key', 'input.text', 'hotkey.register', 'cursor.position'];
const HELPER_EVENTS = ['hotkey.down', 'hotkey.up', 'window.changed'];
// Window  = {id, pid, title, app, rect:{x,y,w,h}}
// Control = {ref, role, name, rect:{x,y,w,h}, states:[string], sensitive:boolean}
// Rects are screen logical pixels. A missing capability rejects with error.code 'unsupported'.
//
// voice.start(); voice.stop() -> text; events 'voice:level', 'voice:partial'; voice.speak(text, signal)
// overlay.draw([{kind:'ring'|'box'|'underline'|'arrow', rect, label?}]); overlay.clear()
// store.get(collection, id) / put(collection, id, value) / delete(collection, id)
// command = {match(text) -> intent|null, run(intent, ctx) -> result}   tried before any model
// Feature module: {register(ctx)}, ctx = {handle(channel, fn), emit(channel, data), settings, ai,
//   desktop, voice, overlay, store, commands, log, signal, onCancel(fn), onQuit(fn)}
const UI_INVOKE = ['ask', 'cancel', 'next', 'confirm', 'connect.*', 'settings.*', 'history.*', 'voice.*'];
const UI_EVENTS = ['ask', 'state', 'token', 'step', 'consent', 'error', 'voice:level', 'voice:partial'];

const unsupported = (what) => Object.assign(new Error(`${what} is not available yet.`), { code: 'unsupported' });

function commandRegistry() {
  const list = [];
  return {
    register(c) { list.push(c); },
    // Returns undefined when no command matches.
    async run(text, ctx) {
      for (const c of list) {
        const intent = c.match(text);
        if (intent != null) return (await c.run(intent, ctx)) ?? {};
      }
      return undefined;
    },
  };
}

function memoryStore() {
  const data = new Map();
  const k = (c, id) => JSON.stringify([c, id]);
  return {
    get: async (c, id) => data.get(k(c, id)),
    put: async (c, id, v) => { data.set(k(c, id), v); },
    delete: async (c, id) => { data.delete(k(c, id)); },
    clear: async () => { data.clear(); },
  };
}

// Fakes for unit tests. Each records what was called in `.calls`.
const fakes = {
  ai({ reply = '{"button":"none"}' } = {}) {
    const calls = [];
    return {
      calls,
      async stream(req) { calls.push(req); req.signal?.throwIfAborted(); req.onToken?.(reply); return reply; },
      info: () => ({ provider: 'fake', model: 'fake', local: true, vision: false }),
      listModels: async () => ['fake'],
      test: async () => ({ ok: true, ms: 0, error: null }),
    };
  },
  desktop({ windows = [], controls = [] } = {}) {
    const calls = [];
    let a11y = false;
    return {
      calls,
      async call(method) { calls.push(method); throw unsupported(method); },
      on() {},
      activeWindow: async () => windows[0] || null,
      windows: async () => windows,
      controls: async () => controls,
      a11yGet: async () => a11y,
      a11ySet: async (on) => { a11y = on; },
      close() {},
    };
  },
  voice({ text = '' } = {}) {
    const calls = [];
    return {
      calls,
      start: async () => { calls.push('start'); },
      stop: async () => { calls.push('stop'); return text; },
      speak: async (t) => { calls.push(['speak', t]); },
      on() {},
    };
  },
  overlay() {
    const calls = [];
    return { calls, draw: (items) => calls.push(['draw', items]), clear: () => calls.push(['clear']) };
  },
  store: memoryStore,
  commands: commandRegistry,
  settings() {
    let s = { provider: 'local', models: {}, keys: {}, url: '' };
    const extra = {}, keys = {};
    return {
      load: () => s,
      save: ({ provider, url = '', key, model }) => {
        s = { ...s, provider, url, models: model ? { ...s.models, [provider]: model } : s.models };
        if (key) keys[provider] = key;
        return s;
      },
      keyFor: (_s, id) => keys[id] || '',
      config: (v = s) => ({ provider: v.provider, key: keys[v.provider] || '', url: v.url, model: v.models[v.provider] }),
      secure: () => false,
      get: (section) => extra[section],
      set: (section, value) => { extra[section] = value; },
    };
  },
};

module.exports = { APP_NAME, CONTRACTS, HELPER_METHODS, HELPER_EVENTS, UI_INVOKE, UI_EVENTS, unsupported, commandRegistry, memoryStore, fakes };
