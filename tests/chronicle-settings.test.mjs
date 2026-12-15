import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAction, initialState } from '../src/state/workshop.mjs';
import { chronicleRecords } from '../src/features/sessions/chronicle-records.mjs';
import { npcCatalog, updateNpc } from '../src/features/npcs/model.mjs';
import { scopeStats } from '../src/features/sessions/statistics.mjs';

test('chronicle links stay in campaign; deleting a session preserves the old note and events', () => {
  const state = initialState();
  const campaignId = state.context.campaign;
  const profile = state.profiles[campaignId];
  profile.notes.journal = 'Старая запись';
  const act = fields => handleAction(state, { campaignId, ...fields });
  const session = act({ type:'save-chronicle', kind:'session', id:null, fields:{
    title:'Переправа', number:1, date:'2026-01-02', status:'done', prep:20, play:30, links:[]
  } });
  const sessionId = session.slice('session-'.length);
  const event = act({ type:'save-chronicle', kind:'event', id:null, fields:{
    title:'Гонг', happened:'Тревога', links:[session], sessionId, tags:'Дозор, ДОЗОР'
  } });
  assert.deepEqual(chronicleRecords(profile)[1].tags,['Дозор']);
  assert.throws(() => act({ type:'save-chronicle', kind:'event', id:null,
    fields:{title:'Чужая ссылка',links:['event-unknown']} }), /ссылки/);
  act({ type:'remove-chronicle',kind:'session',id:sessionId });
  assert.equal(chronicleRecords(profile).length,1);
  assert.equal(chronicleRecords(profile)[0].id,event.slice('event-'.length));
  assert.equal(chronicleRecords(profile)[0].sessionId,null);
  assert.deepEqual(chronicleRecords(profile)[0].links,[]);
  assert.equal(profile.notes.journal,'Старая запись');
});

test('NPC meetings are independent and a stats baseline subtracts time across the selected branch', () => {
  const state = initialState();
  const campaign = state.context.campaign;
  const sibling = state.campaigns.find(row => row.id !== campaign).id;
  const id = updateNpc(state,{ type:'save-npc', campaignId:campaign,id:null, fields:{ scope:'setting',name:'Смотритель' } });
  updateNpc(state,{ type:'encountered-npc', campaignId:campaign,id,fields:{ encountered:true } });
  assert.equal(npcCatalog(state)[0].encountered,true);
  state.context.campaign = sibling;
  assert.equal(npcCatalog(state)[0].encountered,false);
  state.context.campaign = campaign;
  const profiles = state.profiles;
  profiles[campaign].sessions.push({ id:'old',status:'done',date:'2026-01-01',prep:10,play:null });
  profiles[sibling].sessions.push({ id:'sibling',status:'done',date:'2026-01-02',prep:20,play:null });
  profiles[campaign].statisticsBaseline = { sessions:['old'],timing:{prep:60000} };
  const timed = { [campaign]:{ prep:120000 } };
  assert.equal(scopeStats(state,'campaign','2026-01-02',timed).prep,1);
  assert.equal(scopeStats(state,'campaign','2026-01-02',timed).completed,0);
  assert.equal(scopeStats(state,'setting','2026-01-02',timed).prep,21);
  assert.equal(scopeStats(state,'system','2026-01-02',timed).completed,1);
});
