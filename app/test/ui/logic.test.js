'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const logic = require('../../ui/panel/logic');

test('only https or loopback addresses are accepted', () => {
  assert.ok(logic.safeUrl('https://a.example/v1'));
  assert.ok(logic.safeUrl('http://127.0.0.1:1/v1'));
  for (const bad of ['http://a.example', 'http://127.0.0.1.example', 'file:///x', 'nonsense']) assert.equal(logic.safeUrl(bad), false, bad);
});
test('panel rests at top left, centre or right', () => {
  const area = { x: 0, y: 0, width: 1920 };
  assert.deepEqual(logic.snap(100, 440, area), { corner: 'left', x: 8, y: 8 });
  assert.equal(logic.snap(700, 440, area).x, 740);
  assert.equal(logic.snap(1600, 440, area).x, 1472);
});
test('clear command, double Esc', () => {
  assert.ok(logic.isClear('Clear the drawings.'));
  assert.equal(logic.isClear('clear my browser history'), false);
  const tap = logic.doubleTap();
  assert.equal(tap(0), false); assert.equal(tap(2000), false); assert.equal(tap(2500), true); assert.equal(tap(2600), false);
});
