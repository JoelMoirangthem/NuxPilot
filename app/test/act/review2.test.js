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
