// Node side of desktop/helper.py (protocol in shared/contracts.js).
'use strict';
const { spawn, execFile } = require('child_process');
const path = require('path');
const readline = require('readline');

const A11Y = ['org.a11y.Bus', '/org/a11y/bus', 'org.a11y.Status', 'IsEnabled'];
const busctl = (...args) => new Promise((resolve, reject) => {
  execFile('busctl', ['--user', ...args], { timeout: 20000 }, (err, out) => (err ? reject(err) : resolve(out)));
});

module.exports = function createDesktop({ log = () => {}, helper = path.join(__dirname, 'helper.py') } = {}) {
  let child = null, nextId = 0;
  const pending = new Map(), listeners = new Map();
  const shortcuts = new Map(); // registered again if the helper is restarted

  function start() {
    const c = spawn('python3', ['-B', helper], { stdio: ['pipe', 'pipe', 'pipe'] });
    const fail = (why) => {
      if (child !== c) return;
      child = null;
      for (const p of pending.values()) p.reject(new Error(why));
      pending.clear();
    };
    c.on('error', (e) => fail(`Desktop helper failed: ${e.message}`));
    c.on('exit', () => fail('Desktop helper stopped.'));
    c.stdin.on('error', () => {});
    c.stderr.on('data', (d) => log('helper', String(d).trim()));
    readline.createInterface({ input: c.stdout }).on('line', (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.event) { for (const fn of listeners.get(m.event) || []) fn(m.data); return; }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
      else p.resolve(m.result);
    });
    for (const params of shortcuts.values()) c.stdin.write(JSON.stringify({ id: ++nextId, method: 'hotkey.register', params }) + '\n');
    return c;
  }

  // The first input call may wait for the user to answer the portal's permission dialog.
  function send(method, params = {}, { signal, timeout = method.startsWith('input.') ? 130000 : 20000 } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      child ||= start();
      const id = ++nextId;
      const done = (fn) => (value) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); pending.delete(id); fn(value); };
      const p = { resolve: done(resolve), reject: done(reject) };
      // The helper must drop what it has queued, or it types after Stop once a dialog closes.
      const abort = () => {
        if (method.startsWith('input.')) child?.stdin.write(JSON.stringify({ method: 'input.cancel', params: { upTo: id } }) + '\n');
        p.reject(signal.reason);
      };
      const timer = setTimeout(() => {
        p.reject(new Error(`Desktop helper timed out on ${method}.`));
        child?.kill(); // it handles one request at a time, so a stuck one blocks the rest
      }, timeout);
      signal?.addEventListener('abort', abort, { once: true });
      pending.set(id, p);
      child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  // Text goes in short pieces so that Stop takes effect while typing.
  async function call(method, params = {}, options = {}) {
    const chars = method === 'input.text' && typeof params.text === 'string' ? [...params.text] : [];
    if (chars.length <= 20) {
      const reply = await send(method, params, options);
      if (method === 'hotkey.register') shortcuts.set(params.id, params);
      if (method === 'hotkey.unregister') shortcuts.delete(params.id);
      return reply;
    }
    let result;
    for (let i = 0; i < chars.length; i += 20) {
      options.signal?.throwIfAborted();
      result = await send(method, { ...params, text: chars.slice(i, i + 20).join('') }, options);
    }
    return result;
  }

  return {
    call,
    on(event, fn) {
      listeners.set(event, [...(listeners.get(event) || []), fn]);
      if (event === 'window.changed') call('window.watch').catch((e) => log('helper', e.message));
    },
    activeWindow: (params) => call('window.active', params),
    windows: (params) => call('window.list', params),
    controls: (window) => call('controls', { window }),
    a11yGet: async () => (await busctl('get-property', ...A11Y)).includes('true'),
    a11ySet: async (on) => { await busctl('set-property', ...A11Y, 'b', String(!!on)); },
    close() { child?.stdin.end(); },
  };
};
