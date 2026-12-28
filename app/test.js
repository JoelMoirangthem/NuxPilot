const test = require('node:test');
const assert = require('node:assert');
const guide = require('./guide');
const { baseUrl } = require('./providers');

const controls = [{ id: 0, type: 'button', name: 'Seven' }, { id: 1, type: 'button', name: 'Delete' }];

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
test('keys only go over https or to this computer', () => {
  assert.throws(() => baseUrl('custom', 'http://example.com/v1'));
  assert.equal(baseUrl('custom', 'http://localhost:1234/v1/'), 'http://localhost:1234/v1');
});
