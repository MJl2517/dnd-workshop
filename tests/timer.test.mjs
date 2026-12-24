import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimer } from '../src/features/timer/model.mjs';
import { scopeStats } from '../src/features/sessions/statistics.mjs';
import { initialState } from '../src/state/workshop.mjs';

function fixture(entries = []) {
  let monotonic = 0;
  let wall = 0;
  let fail = false;
  const writes = [];
  const timer = createTimer({
    entries, clock: () => ({ monotonic, wall }),
    persist(batch) {
      if (fail) throw new Error('test write failure');
      writes.push(structuredClone(batch));
    }
  });
  return {
    timer, writes,
    move(ms, real = ms) { monotonic += ms; wall += real; },
    failWrites(value) { fail = value; }
  };
}

test('both timers follow the master within the campaign without counting time twice', () => {
  for (const [mode, other] of [['play','prep'], ['prep','play']]) {
    const { timer, move } = fixture();
    timer.setContext(mode, 'wild');
    timer.toggle(mode, 'wild');
    move(1000);
    timer.setContext(other, 'wild');
    move(14000);
    assert.deepEqual(timer.checkpoint().running, { mode, campaignId: 'wild' });
    timer.setContext(mode, 'wild');
    move(3000);
    assert.deepEqual(timer.snapshot().totals.wild, { [mode]: 18000 });
    timer.setContext('home', null);
    assert.equal(timer.snapshot().running, null);
  }
});

test('manual pause from another page and campaign isolation', () => {
  const { timer, writes, move } = fixture();
  assert.throws(() => timer.toggle('prep', 'wild'));
  timer.setContext('prep', 'wild');
  assert.equal(timer.snapshot().running, null);
  timer.toggle('prep', 'wild');
  move(6500);
  timer.setContext('prep', 'wild');
  assert.deepEqual(timer.snapshot().running, { mode: 'prep', campaignId: 'wild' });
  assert.equal(writes.length, 0);
  timer.setContext('play', 'wild');
  assert.equal(timer.snapshot().running.mode, 'prep');
  timer.toggle('prep', 'wild');
  assert.equal(timer.snapshot().running, null);
  assert.equal(timer.snapshot().totals.wild.prep, 6500);
  assert.throws(() => timer.toggle('play', 'ash'));
  timer.toggle('play', 'wild');
  move(2300);
  timer.toggle('play', 'wild');
  move(4000);
  timer.toggle('play', 'wild');
  move(1700);
  timer.setContext('play', 'ash');
  assert.deepEqual(timer.snapshot(), { totals: { wild: { prep: 6500, play: 4000 } }, running: null, saveFailed: false });
  assert.equal(writes.at(-1)[0].milliseconds, 4000);
});

test('a suspend records the preceding interval, while resume and missed notifications exclude sleep', () => {
  const { timer, move } = fixture();
  timer.setContext('play', 'wild');
  timer.toggle('play', 'wild');
  move(3000);
  timer.pause();
  move(0, 900_000);
  assert.equal(timer.pause(false).totals.wild.play, 3000);
  timer.toggle('play', 'wild');
  move(15_000);
  timer.checkpoint();
  move(900_000);
  const paused = timer.checkpoint();
  assert.equal(paused.running, null);
  assert.equal(paused.totals.wild.play, 18_000);
});

test('checkpoints and write retries preserve exact totals; a new runtime starts paused', () => {
  const { timer, writes, move, failWrites } = fixture();
  timer.setContext('prep', 'wild');
  timer.toggle('prep', 'wild');
  move(15_000);
  assert.equal(timer.checkpoint().totals.wild.prep, 15_000);
  failWrites(true);
  move(8000);
  assert.equal(timer.pause().saveFailed, true);
  failWrites(false);
  assert.equal(timer.checkpoint().saveFailed, false);
  assert.deepEqual(writes.map(batch => batch[0].milliseconds), [15_000, 23_000]);
  const restored = fixture(writes.at(-1)).timer;
  assert.deepEqual(restored.snapshot(), { totals: { wild: { prep: 23_000 } }, running: null, saveFailed: false });
});

test('measured seconds roll up by level without increasing the number of sessions', () => {
  const state = initialState();
  state.profiles.wild.sessions.push({ date: '2026-11-05', status: 'done', prep: 1, play: null });
  const timing = { wild: { prep: 30_000, play: 45_000 }, ash: { play: 15_000 } };
  const stats = level => scopeStats(state, level, '2026-12-01', timing);
  assert.equal(stats('campaign').prep, 1.5);
  assert.equal(stats('campaign').play, .75);
  for (const level of ['setting', 'system', 'all']) {
    assert.equal(stats(level).play, 1);
    assert.equal(stats(level).completed, 1);
  }
});
