// Actions wait while the person is using the mouse. The pointer is compared with
// where our last action left it; keyboard-only use cannot be seen from here.
'use strict';

const ACTS = new Set(['input.pointer', 'input.drag', 'input.key', 'input.text', 'control.act', 'window.activate']);

module.exports = function createPause(desktop, { onPause = () => {}, still = 1500, every = 250 } = {}) {
  let rest = null;
  const where = () => desktop.call('cursor.position').then((p) => `${p.x},${p.y}`, () => null);
  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    const done = () => { signal?.removeEventListener('abort', stop); resolve(); };
    const timer = setTimeout(done, ms);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    signal?.addEventListener('abort', stop, { once: true });
  });
  async function wait(signal) {
    let at = await where();
    if (rest === null || at === null || at === rest) { rest = at; return false; }
    onPause(true);
    for (let quiet = 0; quiet < still; quiet += every) {
      await sleep(every, signal);
      const now = await where();
      if (now !== at) { at = now; quiet = -every; }
    }
    rest = at;
    onPause(false);
    return true;
  }
  // Long text goes through in short pieces, so the mouse can pause it too.
  // After a pause the person may have clicked elsewhere or moved things, so input goes out only if
  // options.check(sent) still recognises the target. Without a check, nothing is sent.
  async function act(method, params, options, sent = false) {
    options?.signal?.throwIfAborted();
    if (await wait(options?.signal) && method !== 'window.activate' && !await options?.check?.(sent)) {
      throw Object.assign(new Error('You used the mouse and what I was aiming at may have changed, so I stopped.'), { code: 'refused' });
    }
    options?.signal?.throwIfAborted();
    try { return await desktop.call(method, params, options); }
    // Only our own pointer actions move the resting place. A move during typing is the person's.
    finally { if (method === 'input.pointer' || method === 'input.drag') rest = await where(); }
  }
  async function call(method, params = {}, options) {
    if (!ACTS.has(method)) return desktop.call(method, params, options);
    const chars = method === 'input.text' && typeof params.text === 'string' ? [...params.text] : [];
    if (chars.length <= 20) return act(method, params, options);
    let result;
    for (let i = 0; i < chars.length; i += 20) result = await act(method, { ...params, text: chars.slice(i, i + 20).join('') }, options, i > 0);
    return result;
  }
  return { ...desktop, call, reset: () => { rest = null; } };
};
