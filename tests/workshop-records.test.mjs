import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialState,handleAction} from '../src/state/workshop.mjs';
import {activeCampaign,currentProfile} from '../src/features/campaigns/content.mjs';
import {records} from '../src/features/workshop/records.mjs';
import demo from '../src/demo/campaigns.mjs';

test('Сцены и предметы сохраняют старую заметку и остаются в своей кампании',()=>{
  const state=initialState();
  const campaignId=state.context.campaign;
  const apply=(kind,op,id,fields)=>handleAction(state,{campaignId,type:'workshop-record',kind,op,id,fields});
  const list=kind=>records(activeCampaign(state,demo),currentProfile(state),kind);
  currentProfile(state).notes.scenes[0]='Записка';
  const fields={title:'Ключ',text:'Золотой',notes:'Проклят',tags:' Арт,арт',owner:'Ари',count:0};
  const item=apply('items','save',null,fields);
  assert.deepEqual(list('items')[0].tags,['Арт']);
  assert.throws(()=>apply('items','save',item,{...fields,count:-1}));
  assert.equal(list('items')[0].count,0);
  apply('items','save',item,{...fields,artIds:['a','a','b']});
  apply('items','save',item,fields);
  assert.deepEqual(list('items')[0].artIds,['a','b']);
  for(const artIds of [[null],Array(31).fill('a'),'bad'])
    assert.throws(()=>apply('items','save',item,{...fields,artIds}));

  const scene=apply('scenes','save',null,{...fields,title:'Северная башня'});
  assert.ok(list('scenes').some(row=>row.notes.includes('Записка')));
  apply('scenes','use',scene);
  assert.equal(activeCampaign(state,demo).scene,'Северная башня');
  apply('items','delete',item);
  assert.equal(list('items').length,0);
  apply('scenes','delete',scene);
  assert.notEqual(activeCampaign(state,demo).scene,'Северная башня');
  handleAction(state,{type:'select',level:'campaign',id:state.campaigns[1].id});
  assert.throws(()=>apply('items','save',null,fields));
  assert.equal(list('items').length,0);
});
