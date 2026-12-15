import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarSessions, monthGrid, reminderKey, reminderPreferences, upcomingSessions } from '../src/features/sessions/calendar-model.mjs';
import { handleAction, initialState } from '../src/state/workshop.mjs';
import { applyChronicle } from '../src/features/sessions/chronicle-model.mjs';
import { chronicleRecords } from '../src/features/sessions/chronicle-records.mjs';

test('calendar separates campaign scope, skips undated records and reminders retain the scheduled date', () => {
  const state = initialState();
  const [a,b] = state.campaigns.map(c=>c.id);
  state.profiles[a].sessions = [
    {id:'plan-a',date:'2026-03-29',status:'plan',title:'Встреча'},
    {id:'undated',date:'',status:'plan',title:'Без даты'},
    {id:'finished',date:'2026-03-28',status:'done',title:'Готово'}
  ];
  state.profiles[b].sessions = [{id:'plan-b',date:'2026-03-28',status:'plan',title:'Другая встреча'}];
  assert.equal(calendarSessions(state,a).length,2);
  assert.equal(calendarSessions(state).length,3);
  const rows = calendarSessions(state);
  const now = new Date(2026,2,28,23,55);
  const prefs = reminderPreferences();
  const order = upcomingSessions(rows,prefs,{},now);
  assert.deepEqual(order.map(row=>[row.id,row.daysUntil]),[['plan-b',0],['plan-a',1]]);
  const dismissed = {[reminderKey(order[0])]:now.getTime()+3000};
  assert.deepEqual(upcomingSessions(rows,prefs,dismissed,now).map(row=>row.id),['plan-a']);
  const moved = {...order[0],date:'2026-03-30'};
  assert.equal(upcomingSessions([moved],prefs,dismissed,now).length,1);
  assert.equal(upcomingSessions(rows,{...prefs,days:0},dismissed,now).length,0);
  assert.equal(monthGrid(2028,1).at(-1),'2028-02-29');
  assert.equal(monthGrid(2028,1).findIndex(Boolean),1);
});

test('chronicle validates linked assets, edits tags and detaches events on bulk session removal', () => {
  const profile = {sessions:[]};
  const fields = {title:'Встреча',number:1,date:'2026-01-02',status:'done',play:null,prep:null,links:['stock-example'],tags:'Причал'};
  assert.throws(()=>applyChronicle(profile,{type:'save-chronicle',kind:'session',id:null,fields}),/ссылки/);
  const id = applyChronicle(profile,{type:'save-chronicle',kind:'session',id:null,fields},[{kind:'stock',id:'example'}]).slice(8);
  assert.deepEqual(profile.sessionDetails[id].links,[]);
  assert.deepEqual(chronicleRecords(profile)[0].links,['stock-example']);
  applyChronicle(profile,{type:'save-chronicle',kind:'event',id:null,fields:{title:'Салют',sessionId:id,links:['session-'+id],tags:'Причал'}});
  applyChronicle(profile,{type:'set-chronicle-tags',operation:'rename',oldName:'причал',name:'Гавань'});
  assert.deepEqual(profile.sessionDetails[id].tags,['Гавань']);
  assert.deepEqual(profile.chronicleEvents[0].tags,['Гавань']);
  assert.throws(()=>applyChronicle(profile,{type:'remove-chronicles',ids:['other']}),/сессии/);
  applyChronicle(profile,{type:'remove-chronicles',ids:[id]});
  assert.equal(profile.sessions.length,0);
  assert.equal(profile.chronicleEvents[0].sessionId,null);
  assert.deepEqual(profile.chronicleEvents[0].links,[]);
  assert.deepEqual(profile.chronicleAttachments,{});
});

test('opening a global calendar record selects its exact campaign branch atomically', () => {
  const state = initialState();
  const initial = {...state.context};
  handleAction(state,{type:'create',level:'system',name:'Другая система',detail:''});
  handleAction(state,{type:'create',level:'setting',parent:state.context.system,name:'Другая земля',detail:''});
  handleAction(state,{type:'create',level:'campaign',parent:state.context.setting,name:'Другая история',detail:''});
  const branch = {...state.context};
  handleAction(state,{type:'select-campaign-path',id:initial.campaign});
  assert.deepEqual(state.context,initial);
  handleAction(state,{type:'select-campaign-path',id:branch.campaign});
  assert.deepEqual(state.context,branch);
  assert.throws(()=>handleAction(state,{type:'select-campaign-path',id:'unknown'}), /недоступна/);
  assert.deepEqual(state.context,branch);
});
