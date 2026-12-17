import assert from 'node:assert/strict';
import test from 'node:test';
import { handleAction, initialState } from '../src/state/workshop.mjs';
import {readyActors} from '../src/features/pointcrawl/journey.mjs';
import { summarizeParty } from '../src/features/workshop/party-model.mjs';

test('party updates are local to the campaign and preserve unknown values and the battle', () => {
  const state = initialState();
  const campaignId = state.context.campaign;
  const profile = state.profiles[campaignId];
  profile.battle = { round: 3 };
  const save = (fields, id = null) => handleAction(state, { type: 'save-party-member', campaignId, id, fields }, key => key === 4);
  save({ name: 'Эла', level: 7, perception: 0, ttgLinkId: 4, languages: 'Общий, эльфийский', skills: 'Магия' });
  save({ name: 'Орн', level: 3, languages: 'общий;дварфский', skills: 'магия' });
  save({ name: 'Гость' });
  assert.deepEqual(summarizeParty(profile.party), {
    count: 3, levelsKnown: 2, min: 3, max: 7, skills: ['Магия'], languages: ['дварфский', 'Общий', 'эльфийский'], tools: []
  });
  assert.equal(profile.party[0].perception, 0);
  assert.equal(profile.party[2].perception, null);
  const party = structuredClone(profile.party);
  assert.throws(() => save({ name: 'Дубль', ttgLinkId: 4 }), /уже привязан/);
  assert.throws(() => save({ name: 'Чужой лист', ttgLinkId: 99 }), /этой кампании/);
  assert.throws(() => save({ name: 'Неверный уровень', level: -1 }), /Уровень/);
  assert.deepEqual(profile.party, party);
  const { id } = profile.party[0];
  const presence=present=>handleAction(state,{type:'party-presence',campaignId,id,fields:{present}});
  assert.throws(()=>presence('false'));
  presence(false);
  assert.deepEqual(readyActors(profile).map(row=>row.name),['Орн','Гость']);
  assert.deepEqual(profile.party,party);
  assert.equal(profile.battle.round,3);
  presence(true);
  assert.equal(readyActors(profile)[0].name,'Эла');
  save({ name: 'Эла II', ttgLinkId: 4 }, id);
  handleAction(state, { type: 'remove-party-member', campaignId, id });
  save({ name: 'Лист снова свободен', ttgLinkId: 4 });
  assert.equal(profile.party.length, 3);
  assert.deepEqual(profile.battle, { round: 3 });
  const otherId = state.campaigns.find(item => item.id !== campaignId).id;
  handleAction(state, { type: 'select', level: 'campaign', id: otherId });
  assert.throws(() => save({ name: 'Устаревшая форма' }), /Выберите кампанию/);
  assert.equal(state.profiles[otherId].party, undefined);
});
