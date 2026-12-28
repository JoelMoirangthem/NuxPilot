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
    if (rest === null || at === null || at === rest) return;
    onPause(true);
    for (let quiet = 0; quiet < still; quiet += every) {
      await sleep(every, signal);
      const now = await where();
      if (now !== at) { at = now; quiet = -every; }
    }
    rest = at;
    onPause(false);
  }
  // Long text goes through in short pieces, so the mouse can pause it too.
  async function act(method, params, options) {
    options?.signal?.throwIfAborted();
    await wait(options?.signal);
    options?.signal?.throwIfAborted();
    try { return await desktop.call(method, params, options); }
    finally { rest = await where(); }
  }
  async function call(method, params = {}, options) {
    if (!ACTS.has(method)) return desktop.call(method, params, options);
    const chars = method === 'input.text' && typeof params.text === 'string' ? [...params.text] : [];
    if (chars.length <= 20) return act(method, params, options);
    let result;
    for (let i = 0; i < chars.length; i += 20) result = await act(method, { ...params, text: chars.slice(i, i + 20).join('') }, options);
    return result;
  }
  return { ...desktop, call, reset: () => { rest = null; } };
};
