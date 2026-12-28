'use strict';
const test = require('node:test');
const assert = require('node:assert');
const rules = require('../../act/rules');
const catalog = require('../../act/catalog');
const { needed, createConsent } = require('../../act/consent');
const { calculate, execute } = require('../../act/actions');
const agent = require('../../act/agent');

test('arithmetic phrasings', () => {
  for (const t of ['4 + 6', '4+6=', 'what is 4 plus 6 in the calculator', 'open calculator and add 4 and 6', 'What is four plus six?']) {
    assert.deepStrictEqual(rules.arithmetic(t), { tokens: ['4', '+', '6'], value: 10 }, t);
  }
  assert.strictEqual(rules.arithmetic('12.5 * 4 - 8 / 2').value, 46);
  assert.strictEqual(rules.arithmetic('subtract 3 from 10').value, 7);
  assert.strictEqual(rules.arithmetic('7 x 8').value, 56);
  for (const t of ['open calculator', 'add milk and eggs', 'how do I add 2 rows', '42']) assert.strictEqual(rules.arithmetic(t), null, t);
});

test('routing', () => {
  assert.strictEqual(rules.openRequest('Open the calculator.'), 'calculator');
  assert.strictEqual(rules.openRequest('open kate and type hi'), null);
  assert.strictEqual(rules.pressRequest('press the number seven'), 'seven');
  assert.ok(rules.isAction('type hello'));
  for (const t of ['where is the save button', 'how do I send this', 'clear']) assert.ok(!rules.isAction(t), t);
  const apps = [{ id: 'org.kde.kcalc', name: 'KCalc', generic: 'Scientific Calculator', wmClass: '' }];
  assert.strictEqual(catalog.find('calculator', apps), apps[0]);
  assert.ok(catalog.owns(apps[0], { app: 'org.kde.kcalc' }));
});

const overlay = { draw() {}, clear() {} };
// A calculator that behaves like KCalc's display. wrong: what Equals shows instead.
function calc(wrong) {
  let shown = '';
  const names = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Add', 'Equals', 'All clear'];
  return {
    windows: async () => [{ id: 'w', app: 'org.kde.kcalc' }],
    controls: async () => names.map((name) => ({ ref: name, name, role: 'button' })),
    async call(method, p) {
      if (method === 'text') return { text: `${shown}\nNORM` };
      if (method === 'window.activate') return {};
      if (method === 'window.active') return { id: 'w' };
      const i = names.indexOf(p.ref);
      if (p.ref === 'All clear') shown = '';
      else if (p.ref === 'Equals') shown = wrong ?? String(shown.split('+').reduce((a, b) => a + Number(b), 0));
      else shown += p.ref === 'Add' ? '+' : i;
      return { ok: true };
    },
  };
}
const apps = [{ id: 'org.kde.kcalc', name: 'KCalc', generic: '', wmClass: '' }];

test('a result is claimed only when the display shows it', async () => {
  const sum = rules.arithmetic('4 + 6');
  const ok = await calculate({ desktop: calc(), overlay }, sum, { apps });
  assert.deepStrictEqual([ok.verified, ok.display], [true, '10']);
  const bad = await calculate({ desktop: calc('11'), overlay }, sum, { apps });
  assert.strictEqual(bad.verified, false);
  assert.match(bad.instruction, /shows 11.*expected 10/);
});

const window = { id: 'w', title: 'Fixture' };
function fixture(controls, screen = () => '') {
  const calls = [];
  return {
    calls, activeWindow: async () => window, windows: async () => [window], controls: async () => controls,
    async call(method, p) { if (method === 'text') return { text: screen(calls) }; calls.push([method, p]); return method === 'window.active' ? window : {}; },
  };
}
const del = { ref: 'd', name: 'Delete', role: 'push button' };
const pass = { ref: 'p', name: 'Password field', role: 'password text', sensitive: true };

test('delete needs a yes, passwords are refused', async () => {
  const desktop = fixture([del, pass]);
  const ctx = { desktop, overlay };
  const seen = { window, controls: [del, pass], screen: '' };
  const cards = [];
  const consent = createConsent((_c, card) => { cards.push(card); setImmediate(() => consent.answer(card.id, false)); });
  assert.deepStrictEqual(await execute(ctx, { action: 'click', id: 0 }, seen, { consent }), { declined: true });
  await assert.rejects(execute(ctx, { action: 'type', id: 1, text: 'x' }, seen, { consent }), /password/i);
  await assert.rejects(execute(ctx, { action: 'click', id: 1 }, seen, { consent }), /password/i);
  assert.strictEqual(desktop.calls.length, 0);
  assert.strictEqual(cards.length, 1);
  assert.ok(needed({ action: 'click' }, { control: { name: 'OK' }, window: { title: 'Delete file?' } }));
  assert.ok(needed({ action: 'key', key: 'shift+delete' }, { window }));
  assert.ok(!needed({ action: 'click' }, { control: { name: 'Seven' }, window }));
});

test('Stop while a card is open means no', async () => {
  const stop = new AbortController();
  const consent = createConsent(() => stop.abort());
  assert.strictEqual(await consent.ask({}, stop.signal), false);
});

const scripted = (replies, local = false) => ({ info: () => ({ local }), stream: async () => JSON.stringify(replies.shift() || replies.last) });

test('agent verifies done, stops at the limit and aborts', async () => {
  const desktop = () => fixture([{ ref: 'a', name: 'Go', role: 'push button' }], (c) => (c.some(([m]) => m === 'control.act') ? 'Saved ok' : ''));
  const go = (replies, opts) => agent.run({ desktop: desktop(), overlay, ai: scripted(replies), log() {} }, 'go until Saved ok', { settle: 0, consent: { ask: async () => true }, ...opts });
  const click = { action: 'click', id: 0 };
  assert.strictEqual((await go([click, { action: 'done', expect: 'Saved ok' }])).verified, true);
  assert.strictEqual((await go([click, { action: 'done', expect: 'Go' }])).verified, false);
  assert.strictEqual((await go([{ action: 'done', expect: 'x' }])).verified, false);
  assert.match((await go([click, { ...click, id: 0 }], { maxSteps: 2 })).instruction, /limit of 2/);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(go([click], { signal: stop.signal }), { name: 'AbortError' });
});

const instant = require('../../act/instant');
const { rewrite } = require('../../main/features/rewrite');

test('instant requests are understood without a model', () => {
  const kind = (t) => rules.instant(t)?.kind;
  for (const [t, k] of [['scroll down', 'scroll'], ['next tab', 'key'], ['close this tab', 'close'], ['quit the editor', 'close'], ['switch to the text editor', 'switch'],
    ['open the local page http://127.0.0.1:8000/two', 'url'], ['open the Downloads folder', 'folder'], ['double click the Reports folder', 'double_click'],
    ['right click the file', 'right_click'], ['drag the slider to the right', 'drag'], ['press enter', 'press']]) assert.strictEqual(kind(t), k, t);
  for (const t of ['open calculator', 'open notes.txt', 'type hello', 'where is the save button', 'clear the drawings']) assert.strictEqual(rules.instant(t), null, t);
  assert.ok(rules.rewriteRequest('make this more polite'));
  assert.ok(!rules.rewriteRequest('make a folder called Reports'));
});

// A window that changes when input reaches it.
function screenWorld(controls = []) {
  const sent = [];
  const win = { id: 'w', title: 'Doc', app: 'fixture', pid: 1 };
  let version = 0;
  const desktop = {
    activeWindow: async () => win, windows: async () => [win], controls: async () => controls,
    async call(method, p) {
      if (method === 'text') return { text: `v${version}` };
      if (method === 'window.active') return win;
      sent.push(p.chord || p.button || method);
      if (method.startsWith('input.')) version++;
      return {};
    },
  };
  return { sent, desktop, overlay, win };
}

test('scroll, mouse, keys and close are sent and checked on screen', async () => {
  const card = [];
  const consent = { ask: async (c) => { card.push(c.action); return false; } };
  const w = screenWorld([{ ref: 'f', name: 'Reports', role: 'list item', rect: { x: 10, y: 10, w: 20, h: 20 } }]);
  const go = (t) => instant.run(w, rules.instant(t), { consent, pace: 0 });
  for (const t of ['scroll down', 'next tab', 'double click the Reports folder', 'right click Reports']) assert.strictEqual((await go(t)).verified, true, t);
  assert.deepStrictEqual(w.sent.filter((s) => s !== 'window.activate'), ['pagedown', 'ctrl+tab', 'left', 'left', 'right']);
  w.sent.length = 0;
  for (const t of ['close this tab', 'quit the app', 'close the window']) assert.match((await go(t)).instruction, /did not approve/, t);
  assert.deepStrictEqual([card.length, w.sent], [3, []]);
});

test('dragging without a drag primitive says so', async () => {
  const w = screenWorld([{ ref: 'a', name: 'a.txt', role: 'list item', rect: { x: 1, y: 1, w: 5, h: 5 } }, { ref: 'b', name: 'Box', role: 'list item', rect: { x: 9, y: 9, w: 5, h: 5 } }]);
  w.desktop.call = ((call) => async (m, p) => { if (m === 'input.drag') throw Object.assign(new Error('x'), { code: 'unsupported' }); return call(m, p); })(w.desktop.call);
  await assert.rejects(instant.run(w, rules.instant('drag a.txt onto Box'), { consent: { ask: async () => true }, pace: 0 }), /no drag function/);
});

test('rewrite pastes over the selection and gives the clipboard back', async () => {
  let clip = 'mine', doc = 'gimme that';
  const clipboard = {
    readText: () => clip, readHTML: () => '', readRTF: () => '', readImage: () => null,
    clear: () => { clip = ''; }, writeText: (t) => { clip = t; }, write: (d) => { clip = d.text; },
  };
  const win = { id: 'w', title: 'Doc' };
  const ctx = {
    clipboard, ai: { stream: async () => 'Could I have that, please?' },
    desktop: { activeWindow: async () => win, async call(m, p) {
      if (m === 'window.active') return win;
      if (m === 'text') return { text: doc };
      if (p.chord === 'ctrl+c') clip = doc; else doc = clip;
      return {};
    } },
  };
  const r = await rewrite(ctx, 'make this more polite', { step() {} });
  assert.deepStrictEqual([r.verified, doc, clip], [true, 'Could I have that, please?', 'mine']);
});

test('a folder or address counts as open only when a window shows it', async () => {
  const { openTarget } = require('../../act/actions');
  let windows = [];
  const ctx = { desktop: { windows: async () => windows, call: async () => windows[0] } };
  const ok = await openTarget(ctx, 'http://127.0.0.1:9/two', { open: async () => { windows = [{ id: 'b', title: 'Page two', pid: 1 }]; } });
  assert.strictEqual(ok.verified, true);
  assert.strictEqual((await openTarget(ctx, '/tmp', { open: async () => {}, timeout: 0 })).verified, false);
  await assert.rejects(openTarget(ctx, 'file:///etc/passwd', {}), /not a web address/);
});
