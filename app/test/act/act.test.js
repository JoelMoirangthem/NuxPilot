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
    calls, activeWindow: async () => window, controls: async () => controls,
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
  const go = (replies, opts) => agent.run({ desktop: desktop(), overlay, ai: scripted(replies), log() {} }, 'g', { settle: 0, ...opts });
  const click = { action: 'click', id: 0 };
  assert.strictEqual((await go([click, { action: 'done', expect: 'Saved ok' }])).verified, true);
  assert.strictEqual((await go([click, { action: 'done', expect: 'Go' }])).verified, false);
  assert.strictEqual((await go([{ action: 'done', expect: 'x' }])).verified, false);
  assert.match((await go([click, { ...click, id: 0 }], { maxSteps: 2 })).instruction, /limit of 2/);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(go([click], { signal: stop.signal }), { name: 'AbortError' });
});
