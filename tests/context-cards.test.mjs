import assert from 'node:assert/strict';
import test from 'node:test';
import { handleAction, initialState } from '../src/state/workshop.mjs';
import { resolveCard } from '../src/features/context-cards/context.mjs';
import { rasterSize, safeDimensions } from '../src/features/context-cards/raster.mjs';

test('rules use the stored campaign parent and never copy to sibling profiles', () => {
  const state = initialState();
  const settingId = state.context.setting;
  const [first, second] = state.campaigns;
  state.settings.push({ id: 'foreign', name: 'Чужой сеттинг', systemId: state.context.system });
  state.campaigns.push({ id: 'other', name: 'Чужая кампания', settingId: 'foreign' });
  state.context.setting = 'foreign';
  state.context.campaign = 'other';
  const profiles = structuredClone(state.profiles);
  const rule = (level, id, type, fields) => handleAction(state, { level, id, type, ...fields });
  rule('setting', settingId, 'save-context-rule', { ruleId: null, name: 'Общее', text: 'Первая строка\nВторая' });
  rule('campaign', first.id, 'save-context-rule', { ruleId: null, name: 'Локальное', text: 'Только первая' });
  const parent = resolveCard(state, 'campaign', first.id).setting;
  assert.equal(parent, resolveCard(state, 'campaign', second.id).setting);
  assert.equal(parent.specialRules[0].text, 'Первая строка\nВторая');
  assert.equal(resolveCard(state, 'setting', settingId).children.length, 2);
  assert.equal(resolveCard(state, 'campaign', 'other').setting.specialRules, undefined);
  assert.equal(second.specialRules, undefined);
  const { id } = parent.specialRules[0];
  rule('setting', settingId, 'save-context-rule', { ruleId: id, name: 'Новое общее', text: 'Обновлено' });
  assert.equal(resolveCard(state, 'campaign', second.id).setting.specialRules[0].name, 'Новое общее');
  rule('setting', settingId, 'remove-context-rule', { ruleId: id });
  assert.equal(resolveCard(state, 'campaign', first.id).setting.specialRules.length, 0);
  assert.equal(first.specialRules[0].name, 'Локальное');
  assert.deepEqual(state.profiles, profiles);
  assert.equal(state.context.campaign, 'other');
  assert.throws(() => rule('campaign', first.id, 'edit-context-card', { name: second.name, description: '' }), /уже есть/);
  assert.throws(() => rule('campaign', 'missing', 'save-context-rule', {}), /не доступна/);
});

test('cover headers reject non-raster files and oversized pixel allocations before decoding', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d494844520000040000000200', 'hex');
  assert.deepEqual(rasterSize(png, '.png'), { width: 1024, height: 512 });
  const jpeg = Buffer.from('ffd8ffc0000b080010002001011100', 'hex');
  assert.deepEqual(rasterSize(jpeg, '.jpg'), { width: 32, height: 16 });
  assert.equal(rasterSize(png, '.jpg'), null);
  assert.equal(rasterSize(Buffer.from('<svg></svg>'), '.png'), null);
  assert.equal(rasterSize(jpeg.subarray(0, -3), '.jpeg'), null);
  assert.equal(safeDimensions({ width: 8192, height: 8192 }), false);
  assert.equal(safeDimensions({ width: 0, height: 12 }), false);
});
