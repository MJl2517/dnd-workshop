import assert from 'node:assert/strict';
import {test} from 'node:test';
import {gameTime,publicGameTime,updateGameTime} from '../src/features/game-calendar/model.mjs';
import {applyJourney,initialJourney} from '../src/features/pointcrawl/journey.mjs';

const set=(profile,date,time)=>updateGameTime(profile,{command:'set',date,time});
const advance=(profile,seconds)=>updateGameTime(profile,{command:'advance',seconds});

test('ordinary Gregorian dates cross February, midnight and the civil-time DST boundary',()=>{
  const profile={};
  assert.equal(gameTime(profile),null);
  assert.throws(()=>advance(profile,600),/задайте/);
  for(const date of ['1900-02-29','2023-02-29','2024-04-31','0000-01-01','2024-13-01']) {
    assert.throws(()=>set(profile,date,'11:00'));
  }
  assert.throws(()=>set(profile,'2024-10-27','24:01'));
  set(profile,'2024-02-28','23:55');
  advance(profile,600);
  assert.equal(gameTime(profile).date,'2024-02-29');
  assert.equal(gameTime(profile).time,'00:05');
  advance(profile,86400);
  assert.equal(gameTime(profile).date,'2024-03-01');
  set(profile,'2024-03-31','01:30');
  advance(profile,3600);
  assert.equal(gameTime(profile).time,'02:30');
  assert.deepEqual(Object.keys(publicGameTime(profile)),['label','time']);
  set(profile,'9999-12-31','23:55');
  assert.throws(()=>advance(profile,600),/пределы/);
});

test('date changes leave the active trip and counters intact; clock advances survive travel undo',()=>{
  const snapshot={...initialJourney(),world:100,walked:20,checks:{actor:0}};
  const profile={pointcrawl:{...snapshot,world:200,walked:120,revision:1,previous:[snapshot],
    active:{mapId:'map',navigation:{d6:4,success:false},phase:'camp'},exhaustion:{actor:1}}};
  const original=structuredClone(profile.pointcrawl);
  set(profile,'2024-02-29','10:15');
  assert.deepEqual(profile.pointcrawl,original);
  advance(profile,600);
  assert.equal(profile.pointcrawl.world,800);
  assert.equal(profile.pointcrawl.walked,original.walked);
  assert.deepEqual(profile.pointcrawl.active,original.active);
  assert.deepEqual(profile.pointcrawl.checks,original.checks);
  profile.pointcrawl=applyJourney(profile,{id:'map'},{command:'undo',revision:2});
  assert.equal(profile.pointcrawl.world,700);
  assert.equal(gameTime(profile).time,'10:23');
});

test('Харптос · праздники, Встреча Щитов и границы года',()=>{
  const p={};
  const at=date=>updateGameTime(p,{command:'set',calendar:'harptos',date,time:'23:55'});
  at('1492-07-30'); advance(p,600);
  assert.match(publicGameTime(p).label,/Середина лета/);
  advance(p,86400);assert.match(gameTime(p).label,/Встреча Щитов/);
  advance(p,86400);assert.equal(gameTime(p).date,'1492-08-01');
  assert.throws(()=>at('1493-25-01'));
  assert.throws(()=>at('1493-02-31'));
  at('1493-07-30');advance(p,86400);advance(p,86400);
  assert.equal(gameTime(p).date,'1493-08-01');
  at('1492-12-30');advance(p,600);assert.equal(gameTime(p).date,'1493-01-01');
  at('1500-01-30');advance(p,600);assert.match(gameTime(p).label,/Середина зимы/);
});

test('Отмотка до начала счётчика, через полночь и праздник Харптоса',()=>{
  const p={pointcrawl:{...initialJourney(),world:90,walked:90,previous:[initialJourney()]}};
  set(p,'2024-03-01','00:00');
  advance(p,-60);
  assert.equal(gameTime(p).date,'2024-02-29');
  assert.equal(gameTime(p).time,'23:59');
  assert.equal(p.pointcrawl.walked,90);
  assert.equal(p.pointcrawl.previous[0].world,0);
  assert.throws(()=>advance(p,-86400));
  updateGameTime(p,{command:'set',calendar:'harptos',date:'1492-08-01',time:'00:05'});
  advance(p,-600);
  assert.match(gameTime(p).label,/Встреча Щитов/);
  set(p,'0001-01-01','00:00');
  assert.throws(()=>advance(p,-3600),/пределы/);
});
