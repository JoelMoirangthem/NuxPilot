// One test per REVIEW2 finding. No desktop.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { needed } = require('../../act/consent');
const agent = require('../../act/agent');
const { rewrite } = require('../../main/features/rewrite');

const overlay = { draw() {}, clear() {} };

test('2: rewrite sends no keys to a terminal and leaves the clipboard alone', async () => {
  const touched = [];
  const clipboard = new Proxy({}, { get: (_t, k) => () => { touched.push(k); return ''; } });
  const desktop = { activeWindow: async () => ({ id: 'k', title: 'bash — Konsole', app: 'org.kde.konsole' }), call: async (m) => { touched.push(m); return {}; } };
  const r = await rewrite({ desktop, clipboard, overlay }, 'shorten this', { step() {} });
  assert.match(r.instruction, /terminal/);
  assert.deepStrictEqual(touched, []);
});

test('3: only sliders and scroll bars are dragged without a card', () => {
  const why = (role) => needed({ action: 'drag' }, { window: { app: 'dolphin' }, control: { name: '', role } });
  for (const role of ['slider', 'scroll bar']) assert.strictEqual(why(role), null, role);
  for (const role of ['scroll pane', 'split pane', 'list item', 'icon']) assert.ok(why(role), role);
});

test('9: a filler word from the request does not verify a result', async () => {
  const go = async (goal, expect) => {
    let screen = '';
    const controls = [{ ref: 'n', name: 'Next', role: 'push button' }];
    const window = { id: 'w', title: 'Fixture' };
    const desktop = {
      activeWindow: async () => window, windows: async () => [window], controls: async () => controls,
      async call(m) { if (m === 'control.act') screen = 'Go to the page and see the Invoice 42'; return m === 'text' ? { text: screen } : window; },
    };
    const replies = [{ action: 'click', id: 0 }, { action: 'done', expect }];
    const ai = { info: () => ({}), stream: async () => JSON.stringify(replies.shift()) };
    return (await agent.run({ desktop, overlay, ai, log() {} }, goal, { settle: 0 })).verified;
  };
  for (const word of ['the', 'to', 'and', 'go to the', 'page']) assert.strictEqual(await go('go to the page and open invoice 42', word), false, word);
  assert.strictEqual(await go('go to the page and open invoice 42', 'invoice 42'), true);
});

test('4: "make this window full screen" is not a rewrite', () => {
  const { rewriteRequest } = require('../../act/rules');
  for (const t of ['make this window full screen', 'make it louder', 'make this bold', 'make that the default']) assert.strictEqual(rewriteRequest(t), null, t);
  for (const t of ['make this more polite', 'make it shorter', 'make this sound a bit more formal', 'make this email friendlier and shorter'.replace('friendlier', 'friendly'), 'shorten this']) assert.ok(rewriteRequest(t), t);
});
