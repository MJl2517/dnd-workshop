import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState } from '../src/state/workshop.mjs';
import { npcCatalog, updateNpc } from '../src/features/npcs/model.mjs';

test('NPC records, tags and portraits follow the actual campaign and setting parents', () => {
  const state = initialState();
  const [a, b] = state.campaigns;
  const save = (id, fields, portrait) => updateNpc(state, { type: 'save-npc', campaignId: state.context.campaign, id, fields }, portrait);
  const shared = save(null, { scope: 'setting', name: 'Берта', tags: 'Город, Старая  стража' }, true);
  const only = save(null, { scope: 'campaign', name: 'Нора', tags: 'ГОРОД, старая стража, город', notes: 'Секрет.' });
  assert.deepEqual(npcCatalog(state).map(npc => [npc.id, npc.tags, npc.scope]), [
    [shared, ['Город', 'Старая стража'], 'setting'], [only, ['Город', 'Старая стража'], 'campaign']
  ]);
  state.context.campaign = b.id;
  assert.deepEqual(npcCatalog(state).map(npc => npc.id), [shared]);
  assert.throws(() => save(only, { name: 'Нора' }), /недоступен/);
  updateNpc(state, { type: 'favorite-npc', campaignId: b.id, id: shared });
  save(shared, { scope: 'campaign', name: 'Берта Серая' });
  assert.equal(npcCatalog(state)[0].scope, 'setting');
  assert.equal(npcCatalog(state)[0].portrait, true);
  assert.equal(npcCatalog(state)[0].favorite, true);
  state.context.campaign = a.id;
  assert.equal(npcCatalog(state)[0].name, 'Берта Серая');
  assert.equal(npcCatalog(state)[1].notes, 'Секрет.');
  updateNpc(state, { type: 'remove-npc', campaignId: a.id, id: shared });
  state.context.campaign = b.id;
  assert.deepEqual(npcCatalog(state), []);
  state.context.setting = 'unknown';
  assert.throws(() => save(null, { scope: 'setting', name: 'Гость' }), /текущую кампанию/);
});
