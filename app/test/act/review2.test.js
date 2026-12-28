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

// A window that only changes when it is raised; the drag itself does nothing.
function still(controls, keys = []) {
  const window = { id: 'w', title: 'Fixture', rect: { x: 0, y: 0, w: 99, h: 99 } };
  let raised = false;
  return {
    window, activeWindow: async () => window, windows: async () => [window],
    controls: async () => controls.map((c) => ({ ...c, states: [...(c.states || []), ...(raised ? ['active'] : [])] })),
    async call(m) {
      if (m === 'window.activate') raised = true;
      if (m.startsWith('input.')) keys.push(m);
      return m === 'text' ? { text: '' } : window;
    },
  };
}
const rect = { x: 1, y: 1, w: 2, h: 2 };

test('5: a drag or click that does nothing is not reported as a change', async () => {
  const { drag, pointer } = require('../../act/actions');
  const controls = [{ ref: 'a', name: 'a.txt', role: 'icon', rect }, { ref: 'b', name: 'Box', role: 'icon', rect }];
  for (const act of [(d) => drag({ desktop: d, overlay }, d.window, ...controls, { pace: 0 }).then((r) => r.verified), (d) => pointer({ desktop: d, overlay }, d.window, controls[0], 'right_click', { pace: 0 })]) {
    assert.strictEqual(await act(still(controls)), false);
  }
  const instant = require('../../act/instant');
  const d = still(controls), cards = [];
  const r = await instant.run({ desktop: d, overlay }, { kind: 'drag', name: 'a.txt', to: null, direction: 'left' }, { consent: { ask: async (c) => cards.push(c) }, apps: [] });
  assert.match(r.instruction, /not a slider/);
  assert.strictEqual(cards.length, 0);
});

function editor(after, formats = ['text/plain']) {
  let text = 'Teh cat sat. It was warm.', clip = 'old';
  const window = { id: 'w', title: 'Doc', app: 'kate' }, keys = [];
  const clipboard = {
    availableFormats: () => formats, readText: () => clip, readHTML: () => '', readRTF: () => '', readImage: () => null,
    writeText: (t) => { clip = t; }, write: (d) => { clip = d.text; }, clear: () => { clip = ''; },
  };
  const desktop = {
    activeWindow: async () => window,
    async call(m, p) {
      if (m === 'input.key') { keys.push(p.chord); if (p.chord === 'ctrl+c') clip = text; else text = after(text, clip); }
      return m === 'text' ? { text } : window;
    },
  };
  const ai = { stream: async () => 'Teh cat sat. It was hot.' };
  return { keys, clip: () => clip, run: () => rewrite({ desktop, clipboard, ai, overlay }, 'rewrite this', { step() {} }) };
}

test('6: a paste that did nothing is not verified, one that worked is', async () => {
  // The first 60 characters of the reply differ only at the end.
  const same = editor((t) => t);
  assert.strictEqual((await same.run()).verified, false);
  assert.strictEqual((await editor((_t, pasted) => pasted).run()).verified, true);
});

test('7: copied files on the clipboard are left alone', async () => {
  const e = editor((t) => t, ['text/plain', 'text/uri-list']);
  assert.match((await e.run()).instruction, /could not put back/);
  assert.deepStrictEqual([e.keys, e.clip()], [[], 'old']);
});

test('10: scrolling sends no keys while a value control has the focus', async () => {
  const instant = require('../../act/instant');
  for (const role of ['combo box', 'spin button', 'slider']) {
    const keys = [], d = still([{ ref: 'z', name: 'Zoom', role, states: ['focused'] }], keys);
    const r = await instant.run({ desktop: d, overlay }, { kind: 'scroll', direction: 'down', little: true }, { apps: [] });
    assert.match(r.instruction, /change its value/);
    assert.deepStrictEqual(keys, [], role);
  }
});
