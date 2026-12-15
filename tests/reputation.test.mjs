import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../src/state/workshop.mjs';
import { applyReputation, factionsFor, presetConflict, rankProgress, removeNpcMembership } from '../src/features/reputation/model.mjs';
import { parsePresets, choosePresets } from '../src/features/reputation/presets.mjs';
import { faerun } from '../src/features/reputation/faerun.mjs';
import { renderProse } from '../src/features/reputation/prose.mjs';

test('renown changes keep history, enforce revisions and stay within the campaign', () => {
  const state = initialState();
  const first = state.context.campaign;
  const second = state.campaigns.find(item => item.id !== first && item.settingId === state.context.setting).id;
  const run = (type, options = {}) => applyReputation(state, { type, campaignId: state.context.campaign, ...options });
  const create = (name = 'Смотрители') => run('save-faction', { id: null, fields: {
    name, ranks: [{ title: 'Вестник', threshold: 1 }, { title: 'Дозорный', threshold: 9 }]
  } });
  create();
  const [faction] = factionsFor(state);
  const act = (type, extra) => run(type, { id: faction.id, revision: faction.revision, ...extra });
  assert.throws(() => create('смотрители'), /существует/);
  assert.throws(() => act('change-renown', { delta: -1, reason: 'Проверка' }), /от нуля/);
  assert.throws(() => act('change-renown', { delta: 2, reason: ' ' }), /Укажите причину/);
  assert.throws(() => act('change-renown', { delta: 2, reason: 'Проверка', revision: 0 }), /уже изменилась/);
  act('change-renown', { delta: 2, reason: 'Помощь дозору' });
  assert.equal(rankProgress(faction.score, faction.ranks).percent, 12);
  act('change-renown', { delta: -1, reason: 'Задание сорвано' });
  assert.deepEqual(faction.events.map(({ before, after }) => [before, after]), [[2, 1], [0, 2]]);
  act('archive-faction');
  assert.equal(factionsFor(state).length, 0);
  assert.throws(() => act('change-renown', { delta: 1, reason: 'Архив' }), /восстановите/);
  create();
  assert.throws(() => act('restore-faction'), /существует/);
  state.context.campaign = second;
  assert.equal(factionsFor(state, true).length, 0);
  assert.throws(() => act('remove-faction'), /недоступна/);
  create();
  assert.equal(factionsFor(state)[0].score, 0);
  state.context.campaign = first;
  act('remove-faction');
  assert.equal(factionsFor(state, true).length, 1);
});

test('local Ogma catalog imports only selected factions, copies neither history nor member links', () => {
  const blob = { schema: 'ogma.reputation.presets.v1', title: 'Проверка', factions: [{
    id: 'wardens', name: 'Стража', tags: ['Дозор'], ranks: [{ threshold: 1, title: 'Посыльный' }]
  }] };
  const catalog = parsePresets(JSON.stringify(blob));
  assert.deepEqual(catalog.factions[0].tags, ['Дозор']);
  assert.throws(() => choosePresets(catalog, ['wardens', 'wardens']), /двадцати/);
  blob.factions[0].ranks.push({ threshold: 1, title: 'Другое звание' });
  assert.throws(() => parsePresets(JSON.stringify(blob)), /повторяться/);
  const state = initialState();
  const action = { type: 'add-faction-presets', campaignId: state.context.campaign };
  const selected = choosePresets(catalog, ['wardens']);
  assert.deepEqual(applyReputation(state, action, selected), { installed: 1, skipped: 0 });
  assert.deepEqual(applyReputation(state, action, selected), { installed: 0, skipped: 1 });
  const [faction] = factionsFor(state);
  state.profiles[action.campaignId].npcs = [{ id: 'npc', name: 'Сторож' }];
  applyReputation(state, { type: 'faction-members', campaignId: action.campaignId,
    id: faction.id, revision: faction.revision, ids: ['npc'] });
  assert.deepEqual(faction.memberIds, ['npc']);
  removeNpcMembership(state, 'npc');
  assert.deepEqual(faction.memberIds, []);
  assert.equal(faction.score, 0);
});

test('lore displays Markdown and resolves local links without loading external HTML or images', () => {
  const html = renderProse('**Звание** [[faction:example|Дозор]] [сайт](https://example.com) <img src=x>', [{ id: 'example', name: 'Сторож' }]);
  assert.match(html, /<strong>Звание<\/strong>/);
  assert.match(html, /data-faction-open="example"/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /href="https|<img/);
});

test('Faerûn imports keep identity after rename and skip same-name or archived records', () => {
  const state = initialState();
  const home = state.context.campaign;
  const neighbor = state.campaigns.find(campaign => campaign.id !== home && campaign.settingId === state.context.setting).id;
  const action = (type, options = {}, presets) => applyReputation(state,
    { type, campaignId: state.context.campaign, ...options }, presets);
  const keys = faerun.factions.map(item => item.id);
  assert.deepEqual(keys, ['harpers', 'order-of-the-gauntlet', 'emerald-enclave', 'lords-alliance', 'zhentarim']);
  for (const faction of faerun.factions) {
    assert.deepEqual(faction.ranks.map(rank => rank.threshold), [1, 3, 10, 25, 50]);
    assert(faction.description && faction.beliefs && faction.goals);
  }
  const orderName = 'орден латной рукавицы';
  action('save-faction', { id: null, fields: { name: orderName, dm_notes: 'Оставить как есть' } });
  const [order] = factionsFor(state);
  action('archive-faction', { id: order.id, revision: order.revision });
  const installed = action('add-faction-presets', {}, choosePresets(faerun, ['harpers', 'order-of-the-gauntlet']));
  assert.deepEqual(installed, { installed: 1, skipped: 1 });
  const [harpers] = factionsFor(state);
  assert.equal(harpers.presetKey, 'faerun:harpers');
  action('save-faction', { id: harpers.id, revision: harpers.revision, fields: { ...harpers, tags: '', name: 'Певцы', dm_notes: 'Секрет' } });
  action('change-renown', { id: harpers.id, revision: harpers.revision, delta: 4, reason: 'Поручение' });
  const unchanged = structuredClone(harpers);
  const catalog = parsePresets(JSON.stringify({
    schema: 'ogma.reputation.presets.v1', title: 'Фракции Забытых Королевств', factions: [faerun.factions[0]]
  }));
  const original = choosePresets(catalog, ['harpers']);
  assert.equal(presetConflict(factionsFor(state, true), original[0]), harpers);
  assert.deepEqual(action('add-faction-presets', {}, original), { installed: 0, skipped: 1 });
  assert.deepEqual(harpers, unchanged);
  assert.equal(order.dm_notes, 'Оставить как есть');
  assert.ok(order.archivedAt);
  state.context.campaign = neighbor;
  assert.deepEqual(action('add-faction-presets', {}, original), { installed: 1, skipped: 0 });
  assert.equal(factionsFor(state)[0].score, 0);
  assert.notEqual(factionsFor(state)[0].id, harpers.id);
});
