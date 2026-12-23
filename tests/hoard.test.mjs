import test from 'node:test';
import assert from 'node:assert/strict';
import {equipment} from '../src/features/generators/equipment.mjs';
import {tiers,themes,rarity,itemAt,hoard,partyTier,treasure} from '../src/features/generators/hoard.mjs';

test('20 таблиц кладов и 400 исходов редкости',()=>{
  assert.equal(themes.length,4);
  for(const name of themes){
    assert.equal(equipment[name].length,5);
    equipment[name].forEach((rows,i)=>{
      let n=0;
      for(const [end,label] of rows){
        assert.ok(end>n&&label.trim()&&!label.includes('['));
        while(n<end)assert.equal(itemAt(name,i,++n),label);
      }
      assert.equal(n,100);
    });
  }
  assert.equal(itemAt('Вооружение',3,95),'Оружие +3');
  assert.equal(itemAt('Вооружение',4,100),'Меч Головоруб');
  const odds=[[54,37,9,0,0],[30,51,17,2,0],[11,23,36,23,7],[0,0,20,44,36]];
  tiers.forEach((t,i)=>{
    const tally=[0,0,0,0,0];
    for(let n=1;n<=100;n++)tally[rarity(i,n)]++;
    assert.deepEqual(tally,odds[i]);
    assert.equal(t.awards.reduce((a,b)=>a+b),[11,34,30,25][i]);
  });
});

test('Два независимых броска, удвоение и активные уровни',()=>{
  const profile={party:[{id:'a',level:4},{id:'b',level:5},{id:'c',level:20}],partyDetails:{c:{present:false}}};
  assert.deepEqual(partyTier(profile,3),{tier:0,level:4});
  assert.deepEqual(partyTier({},3),{tier:3,level:null});
  const result=hoard({cr:0,mode:'double'},profile,()=>0.5);
  assert.equal(result.gold,1200);assert.equal(result.quantity,4);assert.equal(result.batches.length,1);
  assert.equal(result.batches[0].items[0].theme,'Инструменты');
  let n=0;
  const both=hoard({cr:0,mode:'twice'},profile,()=>n++<3?0:0.999);
  assert.equal(both.gold,1000);assert.equal(both.batches[0].items.length,0);
  assert.equal(both.batches[1].items[0].rank,2);
  assert.equal(both.batches[1].items[0].theme,'Реликвии');
});
test('ПО определяет деньги и число предметов независимо от уровней',()=>{
 for(const [cr,row] of treasure.entries()){
   const make=random=>hoard({cr,mode:'single'},{},()=>random);
   const low=make(0),high=make(.999);
   assert.equal((low.gold+high.gold)/2,[500,4400,36000,330000][cr]);
   assert.equal(low.quantity,[0,1,1,1][cr]);
   assert.equal(high.quantity,[3,3,4,6][cr]);
 }
});
