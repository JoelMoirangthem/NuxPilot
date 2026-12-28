const test = require('node:test');
const assert = require('node:assert');
const guide = require('../../guide/pointing');

const controls = [{ ref: 'a', role: 'button', name: 'Seven' }, { ref: 'b', role: 'button', name: 'Delete' }];

test('picks a listed control, even inside code fences', () => {
  assert.equal(guide.parse('```json\n{"button":"Seven"}\n```', controls).target.name, 'Seven');
});
test('unknown names and junk never point anywhere', () => {
  assert.equal(guide.parse('{"button":"Format"}', controls).target, null);
  assert.equal(guide.parse('no idea', controls), null);
});
test('warns before a risky control', () => {
  assert.match(guide.parse('{"button":"Delete"}', controls).instruction, /"Delete".*undoable/);
});
