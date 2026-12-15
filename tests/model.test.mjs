import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, handleAction } from '../src/state/workshop.mjs';
import { choices } from '../src/features/campaigns/context.mjs';
import { scopeStats } from '../src/features/sessions/statistics.mjs';

test('creates a parent-first branch and preserves the previous campaign profile', () => {
  const legacy = { active: 'ash', profiles: {
    wild: { page: 'battle', battle: { round: 2, turn: 1 }, notes: { scenes: { 0: 'Страж' }, journal: 'У ворот' } },
    ash: { page: null, battle: null, notes: { scenes: {}, journal: '' } }
  } };
  const state = initialState(legacy);
  const act = action => handleAction(state, { campaignId: state.context.campaign, ...action });
  assert.equal(state.context.campaign, 'ash');
  assert.throws(() => act({ type: 'create', level: 'setting', parent: 'other', name: 'Чужой мир', detail: '' }));
  act({ type: 'create', level: 'system', name: 'Новая система', detail: '' });
  assert.equal(state.context.setting, null);
  assert.equal(state.context.campaign, null);
  act({ type: 'create', level: 'setting', parent: state.context.system, name: 'Новый мир', detail: 'Общее' });
  assert.deepEqual(choices(state, 'campaign'), []);
  assert.throws(() => act({ type: 'select', level: 'campaign', id: 'wild' }));
  for (const name of ['Первая', 'Вторая']) {
    act({ type: 'create', level: 'campaign', parent: state.context.setting, name, detail: '' });
  }
  assert.equal(choices(state, 'campaign').length, 2);
  act({ type: 'roster-add', name: 'Дозорный', initiative: 9, max: 18, armor: 12, side: 'enemy' });
  assert.throws(() => act({ type: 'start', initiative: [] }));
  act({ type: 'start', initiative: [11] });
  act({ type: 'hp', id: 0, delta: -35 });
  assert.equal(state.profiles[state.context.campaign].battle.order[0].hp, 0);
  act({ type: 'advance' });
  assert.equal(state.profiles[state.context.campaign].battle.round, 1);
  act({ type: 'select', level: 'campaign', id: choices(state, 'campaign')[0].id });
  assert.equal(state.profiles[state.context.campaign].battle, null);
  assert.deepEqual(state.profiles.wild, { ...legacy.profiles.wild, sessions: [] });
});

test('counts sessions by branch and distinguishes empty time from measured zero', () => {
  const state = initialState();
  const act = action => handleAction(state, { campaignId: state.context.campaign, ...action });
  const stats = level => scopeStats(state, level, '2026-12-01');
  const add = (title, date, status, prep, play) => act({ type: 'save-session', id: null, title, date, status, prep, play });
  assert.equal(stats('campaign').play, null);
  add('Сессия на севере', '2026-11-01', 'done', 0, 60);
  add('Встреча в порту', '2026-11-11', 'done', 35, 90);
  add('План', '2027-01-01', 'plan', null, null);
  add('Старая дата', '2026-11-30', 'plan', null, null);
  assert.deepEqual(stats('campaign'), {
    children: 4, completed: 2, planned: 1, prep: 35, play: 150, frequency: 3.04375
  });
  act({ type: 'select', level: 'campaign', id: 'ash' });
  assert.equal(stats('campaign').completed, 0);
  assert.equal(stats('setting').completed, 2);
  assert.equal(stats('setting').children, 2);
  assert.throws(() => add('Несуществующая дата', '2026-02-31', 'done', 0, 0));
});
