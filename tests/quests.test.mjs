import assert from 'node:assert/strict';
import test from 'node:test';
import {gameTime,updateGameTime} from '../src/features/game-calendar/model.mjs';
import {deadlineFor,publicQuests,questProgress,questTiming,updateQuest} from '../src/features/quests/model.mjs';
import {hubLayout,publicHub,updateHubLayout,updateHubPanel} from '../src/features/game-calendar/hub-layout.mjs';

const start=()=> {
  const profile={};
  updateGameTime(profile,{command:'set',date:'2024-02-28',time:'23:55'});
  return profile;
};
const save=(profile,fields={},id=null)=>updateQuest(profile,{type:'save-quest',id,
  fields:{title:'Старый тракт',description:'Открытый текст',notes:'GM_SECRET',tasks:[],deadline:{mode:'none'},...fields}});

test('quest deadlines use the civil game clock and the same absolute date for both methods',()=>{
  const profile=start();
  const day=deadlineFor(profile,{mode:'duration',unit:'days',amount:1});
  assert.deepEqual(day,deadlineFor(profile,{mode:'date',date:'2024-02-29',time:'23:55'}));
  assert.equal(deadlineFor(profile,{mode:'duration',unit:'weeks',amount:1}).due-day.start,7*86400000);
  assert.equal(deadlineFor(profile,{mode:'duration',unit:'hours',amount:1}).due-day.start,3600000);
  assert.throws(()=>deadlineFor({}, {mode:'duration',unit:'days',amount:1}),/Сначала/);
  assert.throws(()=>deadlineFor({}, {mode:'date',date:'2024-02-29',time:'23:55'}),/Сначала/);
  assert.throws(()=>deadlineFor(profile,{mode:'date',date:'2023-02-29',time:'23:55'}),/Такой даты/);
  assert.throws(()=>deadlineFor(profile,{mode:'duration',unit:'__proto__',amount:1}),/длительность/);
  assert.throws(()=>deadlineFor(profile,{mode:'date',date:'2024-02-28',time:'23:55'}),/позже/);
  const id=save(profile,{tasks:[{description:'Доставить',done:true}],deadline:{mode:'duration',unit:'days',amount:1}});
  const quest=profile.quests.find(row=>row.id===id);
  assert.equal(questTiming(quest,gameTime(profile)).percent,100);
  assert.equal(questTiming(quest,null).status,'unknown');
  updateGameTime(profile,{command:'advance',seconds:86400});
  assert.equal(questTiming(quest,gameTime(profile)).remaining,'Срок истёк');
  updateGameTime(profile,{command:'advance',seconds:600});
  assert.match(questTiming(quest,gameTime(profile)).remaining,/Просрочено на 10 мин/);
  assert.equal(questProgress(quest).percent,100);
});

test('quests keep order and separate player-safe output, campaign settings and completion',()=>{
  const profile=start();
  const id=save(profile,{tasks:[{description:'Первый',done:true},{description:'Второй'}]});
  const privateId=save(profile,{title:'GM_UNPUBLISHED'});
  assert.equal(questProgress(profile.quests[1]).percent,0);
  assert.deepEqual(publicQuests(profile),[]);
  assert.deepEqual(publicQuests({}),[]);
  let [a,b]=profile.quests[0].tasks;
  assert.throws(()=>save(profile,{tasks:[a,a]},id),/Порядок/);
  save(profile,{tasks:[b,a],deadline:{mode:'duration',amount:2,unit:'hours'}},id);
  const old=profile.quests[0].deadline;
  save(profile,{tasks:[b,a],deadline:{mode:'keep'}},id);
  assert.deepEqual(profile.quests[0].deadline,old);
  updateQuest(profile,{type:'check-quest-task',id,taskId:b.id,done:true});
  updateQuest(profile,{type:'publish-quest',id,published:true});
  const [shown]=publicHub(profile).quests;
  assert.equal(shown.progress.percent,100);
  assert.deepEqual(shown.tasks.map(row=>row.description),['Второй','Первый']);
  const emitted=JSON.stringify(publicHub(profile));
  for(const secret of ['GM_SECRET','GM_UNPUBLISHED',privateId,a.id,b.id]) assert.ok(!emitted.includes(secret));
  profile.hubLayout=hubLayout({showQuests:false,questPosition:'outside',clockSize:'small'});
  assert.deepEqual(publicHub(profile).quests,[]);
  assert.equal(profile.hubLayout.questPosition,'top-right');
  assert.equal(profile.hubLayout.clockSize,'small');
  assert.throws(()=>updateQuest({}, {type:'publish-quest',id,published:true}),/не найден/);
  updateQuest(profile,{type:'remove-quest',id});
  assert.deepEqual(profile.quests.map(row=>row.id),[privateId]);
});

test('panel placement belongs to its campaign and survives unrelated display settings',()=>{
  const profile=start();
  updateHubPanel(profile,{panel:'map',state:{x:.5,y:.25,width:720,height:410,collapsed:true,hidden:false,private:'skip'}});
  updateHubPanel(profile,{panel:'quests',state:{x:.8,y:.7,width:330,height:-5,hidden:true}});
  updateHubLayout(profile,{clockPosition:'bottom',questPosition:'top-left'});
  const {panels}=hubLayout(profile.hubLayout);
  assert.deepEqual(panels.map,{x:.5,y:.25,width:720,height:410,collapsed:true,hidden:false});
  assert.deepEqual(panels.quests,{width:330,collapsed:false,hidden:true});
  assert.deepEqual(hubLayout().panels.map,{collapsed:false,hidden:false});
  assert.throws(()=>updateHubPanel(profile,{panel:'clock',state:{}}),/недоступна/);
  updateHubPanel(profile,{panel:'reset'});
  assert.deepEqual(profile.hubLayout.panels,hubLayout().panels);
  assert.equal(profile.hubLayout.clockPosition,'bottom');
});
