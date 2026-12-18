import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,roster,summary,publicSupplies,overdue,updateSupply} from '../src/features/supplies/model.mjs';
import {parseTtgExport,parseTtgShared,planTtgImport,applyTtgImport} from '../src/features/workshop/ttg-import.mjs';
import {applyJourney,initialJourney} from '../src/features/pointcrawl/journey.mjs';
import {updateGameTime} from '../src/features/game-calendar/model.mjs';

const profile=()=>({party:[{name:'Лис',id:'h'}],partyDetails:{h:{pets:[{name:'Сова',id:'p'}]}}});
const edit=(p,id,f)=>updateSupply(p,{command:'edit',id,fields:{mode:'dynamic',diet:'food',...f}});
const add=(p,id,good,amount)=>updateSupply(p,{command:'add',id,fields:{good,amount}});
test('TTG: physical vs load size, coins, adoption, no duplicate after refresh',()=>{
  const id=crypto.randomUUID(),data={id,name:'Руна',level:5,abilities:{strength:16},size:'Средний',
    carryingCapacity:{size:'Большой',custom:null,bonus:0},
    currency:{gold:50,copper:0,silver:0,platinum:0,electrum:0},inventory:[{id:'food',weight:2,quantity:4,name:'Рационы'}]};
  const a=parseTtgExport(JSON.stringify(data)),b=parseTtgShared({id,name:data.name,data});
  assert.deepEqual(a.pack,b.pack);
  const p={};const hero=applyTtgImport(p,planTtgImport(p,null,a));
  assert.equal(roster(p)[0].capacity,480);assert.equal(roster(p)[0].portion,1);
  const adopt={command:'adopt',id:hero.id,fields:{index:0,good:'food'}};
  updateSupply(p,adopt);assert.equal(roster(p)[0].total,9);
  updateSupply(p,{command:'use',id:hero.id,fields:{good:'food',amount:2}});
  applyTtgImport(p,planTtgImport(p,hero.id,b));
  assert.equal(roster(p)[0].total,7);assert.throws(()=>updateSupply(p,adopt));
  assert.equal(summary(p).totals.food,6);
});
test('Sizes, mount feed, pets, exemptions, active roster and reserved load',()=>{
  const p=profile();
  for(const [size,value] of [.25,1,1,4,16,64].entries()){
    edit(p,'p',{size});assert.equal(roster(p)[1].water,value);
  }
  edit(p,'p',{size:0});edit(p,'h',{dry:true,diet:'none',base:80,reserve:20,mode:'reserved'});
  add(p,'h','food',21);assert.equal(roster(p)[0].free,-1);assert.equal(roster(p)[0].total,80);
  edit(p,null,{kind:'companion',name:'Конь',size:3,diet:'feed',ration:10});
  assert.deepEqual(summary(p).needs,{food:.25,feed:10,water:4.25});
  assert.deepEqual(assess(roster(p)[2],4,4,null).notes,[]);
  p.partyDetails.h.present=false;assert.equal(summary(p).totals.food,0);
  assert.equal(publicSupplies(p),null);updateSupply(p,{command:'publish'});
  assert.ok(!JSON.stringify(publicSupplies(p)).includes('Конь'));
});
test('Hunger and dehydration boundaries and recovery restrictions',()=>{
  const actor={portion:1,water:1,health:{}};
  assert.deepEqual(assess(actor,.5,.5).notes,[]);
  assert.deepEqual(assess(actor,.25,.25,9).notes,['голод','жажда']);
  assert.deepEqual(assess(actor,.25,.5,10).notes,[]);
  for(let i=1;i<=6;i++){
    const {h,notes}=assess(actor,0,1);actor.health=h;assert.equal(notes.length,i>=5?1:0);
  }
  assert.equal(assess(actor,.5,1).h.hunger,true);assert.equal(assess(actor,1,1).h.hunger,false);
});
test('Midnight, missed days, undo, no double settlement or deductions on declined preview',()=>{
  const p=profile();
  updateGameTime(p,{command:'set',date:'2024-02-28',time:'23:55'});
  updateSupply(p,{command:'start'});add(p,'h','food',4);add(p,'p','water',6);
  updateGameTime(p,{command:'advance',seconds:600});assert.equal(overdue(p),1);
  updateGameTime(p,{command:'advance',seconds:86400});assert.equal(overdue(p),2);
  const a={command:'settle',day:p.supplies.day,fields:{h:{food:1,water:1},p:{food:1,water:1,outsideWater:true}}};
  updateSupply(p,a);assert.equal(summary(p).totals.food,2);assert.equal(summary(p).totals.water,5);
  assert.throws(()=>updateSupply(p,a));updateSupply(p,{command:'undo'});
  assert.equal(summary(p).totals.food,4);assert.equal(overdue(p),2);
});
test('Individual 16 hour cooldown, interruptions, special durations',()=>{
  const p=profile(),map={id:'map',nodes:[],regions:[]};
  const rest=(hours,interruptions=0)=>applyJourney(p,map,{command:'rest',long:true,confirmed:['h'],seconds:hours*3600,interruptions,revision:p.pointcrawl?.revision??0},crypto.randomUUID);
  p.pointcrawl=initialJourney();assert.throws(()=>rest(7));assert.throws(()=>rest(8,1));
  p.pointcrawl=rest(9,1);assert.throws(()=>rest(8));p.pointcrawl.world+=16*3600-1;
  assert.throws(()=>rest(8));p.pointcrawl.world++;edit(p,'h',{rest:4});assert.ok(rest(4));
});
test('Two empty skins and a gallon weigh 10 pounds. Limits checked before deposit',()=>{
  const p=profile();edit(p,'h',{skins:2});add(p,'h','water',1);
  assert.equal(roster(p)[0].total,10);
  assert.throws(()=>add(p,'h','water',.125));assert.equal(summary(p).totals.water,1);
});
test('Purchases, independent storage, retrieval and idempotent harvest',()=>{
  const p=profile();add(p,'h','gold',1);
  for(const good of ['food','feed'])updateSupply(p,{command:'buy',id:'h',fields:{amount:1,good,cost:''}});
  assert.equal(summary(p).totals.gold,.45);assert.equal(summary(p).totals.feed,10);assert.equal(summary(p).totals.food,2);
  edit(p,null,{kind:'store',name:'Стоянка',away:true,mode:'separate'});
  updateSupply(p,{command:'transfer',id:'h',fields:{to:p.supplies.extras[0].id,good:'food',amount:1}});
  assert.equal(summary(p).totals.food,1);
  p.pointcrawl={history:[{kind:'forage',harvestId:'a',rows:[{food:2,water:4}]}]};
  const h={command:'harvest',id:'h',harvestId:'a'};
  updateSupply(p,h);assert.throws(()=>updateSupply(p,h));assert.equal(summary(p).totals.water,4);
});
