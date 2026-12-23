import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readTable,roll,targetKey,updateGenerators} from '../src/features/generators/model.mjs';
import {generateTable} from '../src/features/generators/codex.mjs';
import {initialState} from '../src/state/workshop.mjs';
import demo from '../src/demo/campaigns.mjs';

const table={title:'Погода',formula:'2к6 − 3',rows:[{range:'-1–3',description:'Снег'},{range:'4-9',description:'Ясно'}]};
test('Генератор учитывает каждый кубик, точные границы и модификатор',()=>{
  const parsed=readTable(table);
  assert.deepEqual(roll(parsed,()=>0),{values:[1,1],total:-1,description:'Снег'});
  assert.equal(roll(parsed,()=>0.999).total,9);
  assert.equal(roll(parsed,()=>0.5).description,'Ясно');
  for(const range of ['3–9','5–9','4-10','4-8','5-4','4d9'])
    assert.throws(()=>readTable({...table,rows:[table.rows[0],{range,description:'Тест'}]}));
  for(const formula of ['0d6','200d10','2d101','d20+eval()'])assert.throws(()=>readTable({...table,formula}));
  assert.equal(readTable({title:'Клад',formula:'d100',rows:[{range:'01-100',description:'Монета'}]}).formula,'1d100');
});
test('Привязки пяти типов и изоляция одноимённых сцен, сеттингов и карт',()=>{
  const state=initialState(),s=state.settings[0],p=state.profiles[state.context.campaign];
  const act=fields=>updateGenerators(state,demo,{settingId:s.id,campaignId:state.context.campaign,...fields});
  p.items=[{id:'one'}];s.npcs=[{id:'one'}];s.bestiary=[{id:'one'}];s.travelScenes=[{id:'map',regions:[{id:'one'}]}];
  const target={kind:'scenes',id:'old-0'};
  const id=act({op:'save',table,id:null,target});
  for(const kind of ['items','npc','monster','region']) {
    const action={op:'link',id,target:{kind,id:'one',mapId:'map'},linked:true};act(action);act(action);
  }
  assert.equal(s.generators[0].links.length,5);
  assert.throws(()=>act({op:'link',id,target:{kind:'region',mapId:'missing',id:'one'}}));
  act({op:'save',table:{...table,title:'Туман'},id});
  state.context.campaign=state.campaigns[1].id;
  assert.ok(!s.generators[0].links.includes(targetKey(state,demo,target)));
  assert.throws(()=>act({op:'link',id,target:{kind:'items',id:'one'}}));
  assert.throws(()=>act({op:'delete',id,settingId:'other'}));
  act({op:'delete',id});assert.equal(s.generators.length,0);assert.equal(p.items.length,1);
});
test('Codex получает только задание и формулу, проверяет черновик, не принимает API-ключ',async()=>{
 const input={prompt:'Награды',formula:'2d6-3'};
 const run=async(exe,args,{cwd,stdin})=>{
   if(args.includes('login'))return {code:0,output:'Logged in using ChatGPT'};
   assert.ok(args.includes('read-only')&&args.includes('--ephemeral'));
   assert.ok(stdin.includes(input.prompt)&&!stdin.includes(demo.world));
   await writeFile(join(cwd,'result.json'),JSON.stringify(table));
   return {code:0,output:'{"type":"turn.completed"}'};
 };
 assert.deepEqual(await generateTable(input,null,run,async()=>'mock'),readTable(table));
 await assert.rejects(generateTable({...input,formula:'d20'},null,run,async()=>'mock'));
 await assert.rejects(generateTable(input,null,async()=>({code:0,output:'API key'}),async()=>'mock'),/ChatGPT/);
});
test('Замок закрывает диапазон в одной кампании и сохраняет веса сумм',()=>{
  const state=initialState(),s=state.settings[0],campaign=state.context.campaign;
  const act=fields=>updateGenerators(state,demo,{settingId:s.id,campaignId:campaign,...fields});
  const id=act({op:'save',table,id:null}),t=s.generators[0];
  act({op:'lock',id,from:-1,locked:true});
  assert.equal(roll(t,()=>0,campaign).total,4);
  assert.equal(roll(t,()=>0,'other').total,-1);
  act({op:'lock',id,from:4,locked:true});
  assert.throws(()=>roll(t,Math.random,campaign),/заблокированы/);
  act({op:'reset',id});
  assert.equal(roll(t,()=>0,campaign).total,-1);
  const two={formula:'2d2',rows:[{from:2,to:3},{from:4,to:4,lockedIn:[campaign]}]};
  assert.equal(roll(two,()=>0.65,campaign).values[0],1);
  assert.equal(roll(two,()=>0.67,campaign).values[0],2);
  const rare={formula:'100d100',rows:[{from:100,to:9999,lockedIn:[campaign]},{from:10000,to:10000}]};
  assert.equal(roll(rare,()=>0,campaign).total,10000);
});
