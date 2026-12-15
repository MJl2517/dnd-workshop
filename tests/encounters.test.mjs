import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../src/state/workshop.mjs';
import { srd } from '../src/features/bestiary/srd-data.mjs';
import { applyCreatureAction, hasCombatStats, localBestiary, readBlock } from '../src/features/bestiary/model.mjs';
import { encounterBudget } from '../src/features/battle/budget.mjs';
import { applyEncounterAction, readEncounter, startEncounter } from '../src/features/battle/encounters.mjs';
import { applyBattleAction } from '../src/features/battle/model.mjs';
import { publicCombat } from '../src/features/battle/public-view.mjs';
import { detailResult } from '../src/features/reference/catalog.mjs';

const wolf = srd.find(item => item.id === 'srd:wolf');
const lich = srd.find(item => item.id === 'srd:lich');
const group = (block = wolf, options = {}) => ({ block, side: 'enemy', quantity: 1, ...options });

test('SRD 5.2.1 offline data has validated combat fields and preserves blocks across columns', () => {
  assert.equal(srd.length, 330);
  assert.equal(new Set(srd.map(item => item.id)).size, 330);
  for (const card of srd) {
    assert(hasCombatStats(readBlock(card)));
    assert.equal(Object.keys(card.abilities).length, 6);
    assert(Number.isInteger(card.xp));
  }
  assert.deepEqual([wolf.armor, wolf.hp, wolf.cr, wolf.xp, wolf.abilities.dex], [12, 11, '1/4', 50, 15]);
  assert.match(wolf.actions, /Bite/);
  assert.match(lich.reactions, /Protective Magic/);
  assert.match(lich.legendary, /Legendary Action Uses/);
  assert.match(srd.find(item => item.id === 'srd:aboleth').actions, /Dominate Mind/);
  assert.equal(srd.find(item => item.id === 'srd:gold-dragon-wyrmling').xp, 700);
});

test('2024 XP spends exact per-hero ceilings for mixed levels and flags unknown XP', () => {
  const mixed = [1, 3, 5];
  assert.deepEqual(encounterBudget(mixed, []).budgets, [700, 1050, 1600]);
  const run = xp => encounterBudget(mixed, [group({ xp })]);
  assert.equal(run(700).difficulty, 'Низкая');
  assert.equal(run(701).difficulty, 'Умеренная');
  assert.equal(run(1050).difficulty, 'Умеренная');
  assert.equal(run(1051).difficulty, 'Высокая');
  assert.equal(run(1600).difficulty, 'Высокая');
  assert.equal(run(1601).difficulty, 'Выше высокого бюджета');
  assert.equal(run(undefined).unknown, 1);
  assert.equal(encounterBudget(mixed, [group({ xp: 0 })]).unknown, 0);
  assert.equal(encounterBudget(mixed, [group(lich, { side: 'ally' }), group(wolf, { quantity: 3 })]).xp, 150);
  assert.throws(() => encounterBudget([0], []), /уровни/);
});

test('setting bestiary shares custom copies between siblings and leaves the original alone', () => {
  const state = initialState();
  const first = state.context.campaign;
  const sibling = state.campaigns.find(item => item.id !== first).id;
  const original = JSON.stringify(wolf);
  const id = applyCreatureAction(state, { type: 'save-creature', settingId: state.context.setting, id: null,
    fields: { ...wolf, name: 'Пробный волк', reactions: 'Пробная реакция' }, from: wolf.id });
  assert.equal(localBestiary(state)[0].copiedFrom, wolf.id);
  state.context.campaign = sibling;
  assert.equal(localBestiary(state)[0].id, id);
  const clone = applyCreatureAction(state, { type: 'save-creature', settingId: state.context.setting, id: null,
    fields: { ...localBestiary(state)[0], name: 'Вторая копия' }, from: id });
  assert.notEqual(clone, id);
  assert.equal(JSON.stringify(wolf), original);
  assert.throws(() => applyCreatureAction(state, { type: 'remove-creature', settingId: 'other', id }), /Сеттинг/);
});

test('battle snapshots, grouped initiative, ties, temp HP, durations and a filtered public projection', () => {
  const encounter = readEncounter({ name: 'Лес', levels: [1, 3], groups: [
    group(wolf, { quantity: 2, grouped: true }),
    group({ ...lich, notes: 'Секрет' }, { initiative: 9, hidden: true }),
    group({ ...wolf, name: 'Герой' }, { side: 'player', initiative: 15 })
  ] });
  let rolls = 0;
  const battle = startEncounter(encounter, () => { rolls++; return 13; });
  assert.equal(rolls, 1);
  assert.deepEqual(battle.order.map(row => row.initiative), [15, 15, 15, 9]);
  const state = initialState();
  const campaignId = state.context.campaign;
  const profile = state.profiles[campaignId];
  profile.battle = battle;
  const [first, second, hero] = battle.order;
  const campaign = state.campaigns.find(item => item.id === campaignId);
  const send = (type, options = {}) => applyEncounterAction(state, { type, campaignId, ...options });
  send('tie-fighter', { id: first.id, direction: 1 });
  assert.deepEqual(battle.order.slice(0, 2).map(item => item.id), [second.id, first.id]);
  assert.equal(battle.order[battle.turn].id, first.id);
  send('update-fighter', { id: battle.order.at(-1).id, fields: { initiative: 5 } });
  assert.deepEqual(battle.order.slice(0, 2).map(item => item.id), [second.id, first.id]);
  send('update-fighter', { id: first.id, fields: { temp: 4, armor: 14, speeds: '35 футов' } });
  applyBattleAction(campaign, profile, { type: 'hp', id: first.id, delta: -6 });
  assert.equal(first.hp, 9);
  assert.equal(first.temp, 0);
  assert.equal(encounter.groups[0].block.hp, 11);
  send('add-fighter-effect', { id: first.id, label: 'Публичный эффект', rounds: 1, visible: true });
  send('add-fighter-effect', { id: first.id, label: 'Тайный эффект', visible: false });
  send('battle-display-options', { fields: { enemyNames: false, playerHp: true } });
  const snapshot = publicCombat(battle);
  assert.equal(snapshot.fighters.length, 3);
  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /Лич|Lich|Тайный|Секрет|"(?:armor|speeds|block|id)":/);
  assert.match(serialized, /Публичный эффект/);
  assert.equal(snapshot.fighters.find(row => row.side === 'player').hp, hero.hp);
  assert.equal(snapshot.fighters.some(row => row.side === 'enemy' && 'hp' in row), false);
  while (battle.round === 1) applyBattleAction(campaign, profile, { type: 'advance' });
  assert.deepEqual(first.effects.map(effect => effect.label), ['Тайный эффект']);
  const saved = send('save-encounter', { id: null, fields: encounter });
  send('launch-encounter', { id: saved });
  assert.notEqual(profile.battle.id, battle.id);
  send('resume-fight', { id: battle.id });
  assert.equal(profile.battle.id, battle.id);
  assert.equal(profile.battle.round, 2);
  assert.equal(profile.battle.order.find(item => item.id === first.id).hp, 9);
});

test('TTG details parse actual field encodings and distinguish incomplete cards', () => {
  const fixture = { url: 'fixture', srdVersion: '5.2', name: { rus: 'Пример', eng: 'Fixture' },
    header: 'Маленькая фея, хаотичная нейтральная', ac: '17', hit: { hit: 21, formula: '6к6' },
    initiative: { label: '12', value: '+2' }, speed: '30 фт.', cr: '1 (Опыт 200; БМ +2)',
    abilities: Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'chr'].map(key => [key, { value: 10, sav: '+0' }])),
    actions: [{ name: { rus: 'Удар' }, description: ['{@damage 1к6} <b>текст</b>'] }]
  };
  const result = detailResult(fixture, 'bestiary', 'fixture').creature;
  assert.equal(result.preview, false);
  assert.deepEqual([result.edition, result.armor, result.hp, result.xp, result.abilities.cha], ['2024', 17, 21, 200, 10]);
  assert.match(result.actions, /Удар 1к6 текст/);
  assert.doesNotMatch(result.actions, /<b>/);
  assert.equal(detailResult({ ...fixture, srdVersion: undefined, actions: [] }, 'bestiary', 'fixture').creature.preview, true);
});
