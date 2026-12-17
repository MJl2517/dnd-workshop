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

test('Moving an NPC keeps identity and local pins without republishing to sibling campaigns',()=>{
  const state=initialState();
  const [a,b]=state.campaigns;
  const call=(type,id,fields,portrait)=>updateNpc(state,{type,campaignId:state.context.campaign,id,fields},portrait);
  const fields={name:'Мира',scope:'setting',notes:'Личное',tags:'Проводник'};
  const id=call('save-npc',null,fields,true);
  call('favorite-npc',id);
  for(const campaign of [b,a]){
    state.context.campaign=campaign.id;
    call('pin-npc',id,{pinned:true});
  }
  call('encountered-npc',id,{encountered:true});
  assert.throws(()=>call('save-npc',id,{...fields,moveTo:'elsewhere'}));
  call('save-npc',id,{...fields,moveTo:'campaign'});
  const [local]=npcCatalog(state);
  assert.equal(local.scope,'campaign');
  assert.ok(local.pinned&&local.encountered&&local.portrait&&local.favorite);
  state.context.campaign=b.id;
  assert.equal(npcCatalog(state).length,0);
  assert.throws(()=>call('pin-npc',id,{pinned:true}));
  state.context.campaign=a.id;
  call('save-npc',id,{...fields,moveTo:'setting'});
  assert.equal(npcCatalog(state).length,1);
  assert.equal(npcCatalog(state)[0].id,id);
  state.context.campaign=b.id;
  assert.equal(npcCatalog(state)[0].pinned,false);
  assert.equal(npcCatalog(state)[0].encountered,false);
  call('remove-npc',id);
  assert.deepEqual(state.profiles[a.id].pinnedNpcs,[]);
});
