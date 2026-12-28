// After a mouse pause nothing is sent unless the target is still there (REVIEW2 1, first review 7).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const createPause = require('../../desktop/pause');
const { execute, pointer, drag } = require('../../act/actions');

const overlay = { draw() {}, clear() {} };
const rect = { x: 10, y: 10, w: 20, h: 20 };
const entry = { ref: 'e', name: 'Name', role: 'entry', rect, states: [] };

// The person moves the mouse before `method`, and `change` happens while it waits.
function world(method, change) {
  const w = { win: { id: 'w', title: 'Fixture', app: 'fixture', rect: { x: 0, y: 0, w: 500, h: 500 } }, controls: [{ ...entry }], screen: 'Draft', sent: [], x: 0 };
  let moved = false, reads = 0;
  w.move = () => { moved = true; reads = 0; };
  const raw = {
    activeWindow: async () => w.win, windows: async () => [w.win], controls: async () => w.controls,
    async call(m, p) {
      if (m === 'cursor.position') {
        if (moved && ++reads === 1) w.x++;
        else if (moved) { moved = false; change?.(w); }
        return { x: w.x, y: 0 };
      }
      if (m === 'window.active') return w.win;
      if (m === 'text') return { text: w.screen };
      if (m !== 'window.activate') w.sent.push(m);
      if (m === method && w.after) w.after();
      return {};
    },
  };
  w.desktop = createPause(raw, { still: 2, every: 1 });
  return w;
}
const changes = {
  'another window': (w) => { w.win = { ...w.win, id: 'other' }; },
  'moved window': (w) => { w.win = { ...w.win, rect: { ...w.win.rect, x: 50 } }; },
  'moved control': (w) => { w.controls = [{ ...entry, rect: { ...rect, y: 90 } }]; },
  'other text': (w) => { w.screen = 'Delete account?'; },
};
// The first action leaves a resting place for the pointer; the pause comes before the next one.
async function prime(w) { await w.desktop.call('window.activate', {}); w.sent.length = 0; w.move(); }
const seen = (w) => ({ window: w.win, controls: w.controls, screen: w.screen });
const run = (w, action) => execute({ desktop: w.desktop, overlay }, action, seen(w), { consent: { ask: async () => true }, pace: 0 });

test('keys, clicks and drags are dropped when the target changed during a pause', async () => {
  const acts = {
    key: (w) => run(w, { action: 'key', key: 'enter' }),
    pointer: (w) => pointer({ desktop: w.desktop, overlay }, w.win, w.controls[0], 'right_click', { pace: 0 }),
    drag: (w) => drag({ desktop: w.desktop, overlay }, w.win, w.controls[0], w.controls[0], { pace: 0 }),
  };
  for (const [name, act] of Object.entries(acts)) {
    for (const [what, change] of Object.entries(changes)) {
      if (name === 'key' && what === 'moved control') continue; // keys aim at no control
      const w = world(null, null);
      await prime(w);
      // aim() raises the window first; change things only once the guard has looked.
      const call = w.desktop.call;
      w.desktop.call = (m, p, o) => { if (m.startsWith('input.')) { w.move(); change(w); } return call(m, p, o); };
      await assert.rejects(act(w), { code: 'refused' }, `${name}: ${what}`);
      assert.deepStrictEqual(w.sent, [], `${name}: ${what}`);
    }
  }
});

test('a pause over an unchanged window still sends', async () => {
  const w = world(null, null);
  await prime(w);
  await run(w, { action: 'key', key: 'enter' });
  assert.deepStrictEqual(w.sent, ['input.key']);
});

test('long text stops at the chunk where the person clicked elsewhere', async () => {
  const w = world('input.text', changes['another window']);
  w.after = () => w.move();
  await assert.rejects(run(w, { action: 'type', id: 0, text: 'a'.repeat(50) }), { code: 'refused' });
  assert.deepStrictEqual(w.sent, ['control.act', 'input.text']);
});

test('input with no way to check the target is not sent after a pause', async () => {
  const w = world(null, null);
  await prime(w);
  await assert.rejects(w.desktop.call('input.key', { chord: 'a' }), { code: 'refused' });
});
