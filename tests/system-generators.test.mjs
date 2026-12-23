import test from 'node:test';
import assert from 'node:assert/strict';
import {individual,weather,trinket,climates} from '../src/features/generators/system.mjs';

test('Один бросок на группу и средние из таблицы',()=>{
  for(const [cr,each] of [10,90,110,900].entries()){
    const unit=cr<2?'зм':'пм';
    assert.deepEqual(individual(cr,5,true,()=>assert.fail()),{each,total:each*5,dice:[],unit});
    let rolls=0;
    const result=individual(cr,7,false,()=>{rolls++;return .999;});
    assert.equal(result.total,[18,160,200,1600][cr]*7);
    assert.equal(rolls,cr===0?3:2);
    assert.equal(result.unit,unit);
  }
  for(const n of [0,-1,1.5,NaN])assert.throws(()=>individual(0,n,false));
});
test('Три независимых броска погоды и дополнительный к4 только при отклонении',()=>{
  const values=[.7,.6,.85,.999];
  assert.deepEqual(weather('base',()=>values.shift()),{dice:[15,13,18],delta:4,
    temperature:'Холоднее на 40 °F (≈ 22 °C)',breeze:'Лёгкий',precipitation:'Сильный дождь или снег'});
  for(let n=1;n<=20;n++){
    let calls=0;
    const r=weather('base',()=>{calls++;return (n-.5)/20;});
    assert.equal(calls,n<=14?3:4);
    assert.ok(r.temperature.startsWith(n<=14?'Нормальная':n<=17?'Холоднее':'Теплее'));
    assert.equal(r.breeze,n<=12?'Нет':n<=17?'Лёгкий':'Сильный');
    assert.equal(r.precipitation,n<=12?'Нет':(n<=17?'Лёгкий':'Сильный')+' дождь или снег');
  }
  for(const key of Object.keys(climates)){
    const wet=Array.from({length:20},(_,i)=>weather(key,()=>(i+.5)/20)).filter(r=>r.precipitation!=='Нет');
    assert.equal(wet.length,20-climates[key][3][0]);
  }
  assert.equal(weather('desert',()=>.8).precipitation,'Нет');
  assert.equal(weather('jungle',()=>.8).precipitation,'Сильный дождь');
});
test('Все 100 безделушек доступны',()=>{
  const names=Array.from({length:100},(_,i)=>trinket(()=>(i+.5)/100).name);
  assert.ok(names.every(s=>s.trim()));
  assert.equal(new Set(names).size,100);
  assert.equal(names[0],'Мумифицированная ладонь гоблина');
  assert.equal(names[55],'Старый ключ');
  assert.equal(names[99],'Металлическая урна с прахом героя');
});
