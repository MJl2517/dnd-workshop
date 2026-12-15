import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTimer, effectEnd, effectTiming, moveTurn, turnClock } from '../src/features/battle/turns.mjs';
import { battleExperience } from '../src/features/battle/experience.mjs';
import { publicCombat } from '../src/features/battle/public-view.mjs';
import { initialState } from '../src/state/workshop.mjs';
import { applyEncounterAction, hitDiceFormula, readEncounter, startEncounter } from '../src/features/battle/encounters.mjs';
import { applyInitiativeExchanges, initiativeRoll } from '../src/features/battle/initiative.mjs';

test('Tracker traits use the selected d20 and exchange initiative once with an eligible ally', () => {
  const high = [2, 8, 3];
  assert.deepEqual(initiativeRoll(4, 'advantage', true, () => high.shift()),
    { total: 7, dice: [2, 8], selected: 8, repeated: 3, applied: 3 });
  const low = [17, 7, 14];
  assert.equal(initiativeRoll(1, 'disadvantage', true, () => low.shift()).total, 15);
  const good = [3, 10, 4];
  assert.equal(initiativeRoll(2, 'advantage', true, () => good.shift()).total, 12);
  assert.equal(good.length, 1);
  const rows = [
    { id: 0, name: 'Бдительный', side: 'player', alert: true, initiative: 9 },
    { id: 1, name: 'Союзник', side: 'ally', initiative: 17 },
    { id: 2, name: 'Противник', side: 'enemy', initiative: 12 },
    { id: 3, name: 'Выбывший', side: 'ally', defeated: true, initiative: 5 }
  ];
  assert.throws(() => applyInitiativeExchanges(rows, [{ source: 0, target: 2 }]), /дееспособным союзником/);
  assert.throws(() => applyInitiativeExchanges(rows, [{ source: 0, target: 3 }]), /дееспособным союзником/);
  applyInitiativeExchanges(rows, [{ source: 0, target: 1 }]);
  assert.deepEqual([rows[0].initiative, rows[1].initiative], [17, 9]);
  assert.throws(() => applyInitiativeExchanges(rows, [{ source: 0, target: 1 }]), /один раз/);
});

test('Current hero choices and display preferences follow new and resumed fights', () => {
  const state = initialState();
  const campaignId = state.context.campaign;
  const profile = state.profiles[campaignId];
  const act = action => applyEncounterAction(state, { campaignId, ...action });
  profile.partyDetails = { main: { portraitId: 'current-avatar', initiative: { alert: true, alwaysReady: true, modifier: 4 } } };
  const group = (name, side, extra = {}) => ({ block: { name, hp: 10, armor: 12, speeds: '30 фт., полёт 60 фт.' },
    side, quantity: 1, initiative: 2, ...extra });
  const id = act({ type:'save-encounter', id:null, fields: { name:'Бой', levels:[3], groups:[
    group('Герой', 'player', { memberId:'main' }), group('Союзник', 'ally'), group('Враг', 'enemy')
  ] } });
  const launch = () => act({ type:'launch-encounter', id, entries:[{id:0,initiative:9},{id:1,initiative:15},{id:2,initiative:20}],
    exchanges:[{source:0,target:1}] });
  launch();
  let hero = profile.battle.order.find(row => row.name === 'Герой');
  assert.deepEqual([hero.initiative, hero.bonus, hero.alertUsed, hero.alwaysReady, hero.portraitId], [15, 4, true, true, 'current-avatar']);
  act({type:'battle-display-options', fields:{armor:true,speeds:true,playerHp:true,enemyNames:true}});
  const first = profile.battle.id;
  launch();
  assert.equal(profile.battle.publicOptions.armor, true);
  assert.equal(publicCombat(profile.battle).fighters[0].speeds, '30 фт., полёт 60 фт.');
  act({type:'battle-display-options', fields:{armor:false,speeds:true,playerHp:true,enemyNames:true}});
  act({type:'resume-fight', id:first});
  assert.equal(profile.battle.publicOptions.armor, false);
  assert.equal(profile.battle.publicOptions.speeds, true);
});

test('Hit dice parse TTG and Latin notation, roll each member and leave fixed or missing hit points intact', () => {
  assert.deepEqual(hitDiceFormula('11к8 + 22'), { count: 11, sides: 8, modifier: 22 });
  assert.deepEqual(hitDiceFormula('2K6 − 9'), { count: 2, sides: 6, modifier: -9 });
  for (const invalid of ['0d8', '2d6 + 4 + 1', '1d2 + 99999', '1d101', '1d1']) assert.equal(hitDiceFormula(invalid), null);
  const rolls = [0, .9, .25, 0];
  const group = (name, hitDice, extra = {}) => ({ block: { name, hp: 11, armor: 12, hitDice },
    side: 'enemy', grouped: true, initiative: 10, quantity: 1, hpMode: 'random', ...extra });
  const template = readEncounter({ name: 'Проверка', levels: [1], groups: [
    group('Группа', '1d8 + 2', { quantity: 3 }), group('Минимум', '1к4 - 10'),
    group('Средние', ''), group('Фиксированные', '1d6', { hpMode: 'fixed', hpFixed: 27 })
  ] });
  const preview = startEncounter(template, () => 10, undefined, undefined, { preview: true, rollHp: () => assert.fail() });
  assert.deepEqual(preview.order.map(fighter => fighter.hp), [11, 11, 11, 11, 11, 27]);
  const battle = startEncounter(template, () => 10, undefined, undefined, { rollHp: () => rolls.shift() });
  assert.deepEqual(battle.order.map(fighter => [fighter.hp, fighter.max]), [[3,3],[10,10],[5,5],[1,1],[11,11],[27,27]]);
  const average = { ...template, groups: [group('Противник', '2d6', { hpMode: 'average' }),
    group('Герой', '2d6', { hpMode: 'average', side: 'player' })] };
  assert.deepEqual(startEncounter(average, () => 10).order.map(fighter => fighter.hp), [11,11]);
  assert.deepEqual(startEncounter(average, () => 10, undefined, undefined, { rollMonsters: true, rollHp: () => 0 })
    .order.map(fighter => fighter.hp), [2,11]);
});

test('Start, end, round and legacy timers expire at their own boundaries', () => {
  const first = { id: 1, name: 'Герой', effects: [] };
  const second = { id: 2, name: 'Цель', effects: [] };
  const battle = { order: [first, second], turn: 0, round: 1 };
  second.effects = [
    { key: 'start', ...effectEnd(battle, 1, 'start', 2) },
    { key: 'end', ...effectEnd(battle, 1, 'end', 2) },
    { key: 'round', ...effectEnd(battle, 1, 'round') },
    { key: 'legacy', expiresIn: 2 }, { key: 'until removed' }
  ];
  assert.deepEqual(effectTiming(battle, second.effects[0]), { remaining: 1, end: 'начало хода · Цель · раунд 1' });
  assert.equal(moveTurn(battle, -1), false);
  moveTurn(battle, 1);
  assert.deepEqual(second.effects.map(effect => effect.key), ['end', 'round', 'legacy', 'until removed']);
  moveTurn(battle, 1);
  assert.deepEqual(second.effects.map(effect => effect.key), ['legacy', 'until removed']);
  assert.equal(second.effects[0].expiresIn, 1);
  moveTurn(battle, -1);
  moveTurn(battle, 1);
  assert.equal(second.effects[0].expiresIn, 1);
  moveTurn(battle, 1, 'end');
  assert.deepEqual(second.effects.map(effect => effect.key), ['until removed']);
});

test('A paused turn is serializable and clock/portraits of hidden fighters stay out of public state', () => {
  const profile = { battle: { order: [{ id: 0, side: 'player', name: 'Герой', hp: 18, max: 18, portraitId: 'player' },
    { id: 1, side: 'enemy', name: 'Скрытый', hp: 10, max: 10, hidden: true, portraitId: 'secret' }], turn: 0, round: 1 },
  combatTimer: { enabled: true, seconds: 10, skipNpc: true } };
  const battle = profile.battle;
  turnClock(battle, profile.combatTimer, 1000);
  applyTimer(profile, 'battle-clock-toggle', undefined, 3100);
  assert.deepEqual(battle.clock, { paused: 7900 });
  applyTimer(profile, 'battle-clock-toggle', undefined, 4100);
  assert.deepEqual(battle.clock, { deadline: 12000 });
  moveTurn(battle, 1);
  turnClock(battle, profile.combatTimer, 5000);
  assert.deepEqual(battle.clock, { unlimited: true });
  const read = [];
  const publicView = publicCombat(battle, id => { read.push(id); return 'sample'; });
  assert.deepEqual(read, ['player']);
  assert.equal(publicView.clock, undefined);
  assert.equal(publicView.fighters.length, 1);
  assert(!JSON.stringify(publicView).includes('secret'));
});

test('Experience accounts for escape, unknown XP, overrides and selected allies', () => {
  const battle = { order: [{ id: 0, side: 'player' }, { id: 1, side: 'ally' }, { id: 2, side: 'enemy', hp: 0, block: { cr: '1/8' } },
    { id: 3, side: 'enemy', escaped: true, block: { cr: '1/4' } }, { id: 4, side: 'enemy', defeated: true }] };
  assert.deepEqual(battleExperience(battle, { escapedXp: 'half', adjustment: 3, allies: [1, 2] }),
    { total: 53, share: 26, unknown: 1, players: 1, allyCount: 1, defeated: 2, escaped: 1 });
  assert.equal(battleExperience(battle, { pool: 0 }).unknown, 0);
  assert.equal(battleExperience({ order: [{ side: 'enemy', hp: 0, defeated: false, block: { cr: '1' } }] }).total, 0);
});

test('Presentation skips resolved turns and never publishes hidden actors or effect anchors', () => {
  const actor = (id, name, extra) => ({ id, name, side: 'enemy', hp: 10, max: 10, initiative: 18 - id, ...extra });
  const first = actor(0, 'Герой');
  const escaped = actor(1, 'Сбежавший', { escaped: true });
  const hidden = actor(2, 'Тайная цель', { hidden: true });
  const defeated = actor(3, 'Поверженный', { defeated: true });
  const next = actor(4, 'Союзник');
  const battle = { order: [first, escaped, hidden, defeated, next], turn: 0, round: 1 };
  const display = () => publicCombat(battle, () => undefined, id => String(id + 100));
  assert.deepEqual([display().previous, display().current, display().next], [null, '100', '104']);
  next.effects = [{ label: 'Действие', visible: true, ...effectEnd(battle, 1, 'end', hidden.id) }];
  assert.doesNotMatch(JSON.stringify(display()), /Тайная цель|anchorId/);
  moveTurn(battle, 1);
  assert.equal(battle.turn, 2);
  assert.deepEqual([display().previous, display().current, display().next], ['100', null, '104']);
  moveTurn(battle, 1);
  assert.equal(battle.turn, 4);
  assert.deepEqual([display().previous, display().current], ['100', '104']);
  moveTurn(battle, 1);
  assert.equal(battle.round, 2);
  assert.deepEqual([display().previous, display().current], ['104', '100']);
  battle.order.filter(row => row !== first).forEach(row => { row.hidden = true; });
  assert.deepEqual([display().previous, display().current, display().next], [null, '100', null]);
});

test('Tied initiative, exchanges and manual moves keep pets with their owner, even during the pet turn', () => {
  const state = initialState();
  const campaignId = state.context.campaign;
  const profile = state.profiles[campaignId];
  profile.party = [{ id: 'hero' }];
  profile.partyDetails = { hero: { pets: [{ name: 'Шип', hp: 8, armor: 12, speed: 30 },
    { name: 'Пернатый', hp: 6, armor: 11, speed: 40 }] } };
  const group = (name, side, initiative, extra = {}) => ({ block: { name, hp: 10, armor: 15 },
    initiative, side, quantity: 1, ...extra });
  const template = readEncounter({ name: 'Питомцы', levels: [3], groups: [
    group('Герой', 'player', 16, { memberId: 'hero', alert: true }),
    group('Противник', 'enemy', 16),
    group('Союзник', 'ally', 12)
  ] });
  const battle = profile.battle = startEncounter(template, () => 10, undefined, profile);
  const act = action => applyEncounterAction(state, { campaignId, ...action });
  const names = () => battle.order.map(fighter => fighter.name);
  const id = name => battle.order.find(fighter => fighter.name === name).id;
  assert.deepEqual(names(), ['Герой', 'Шип', 'Пернатый', 'Противник', 'Союзник']);
  act({ type: 'battle-set-active', id: id('Шип') });
  act({ type: 'tie-fighter', id: id('Герой'), direction: 1 });
  assert.deepEqual(names(), ['Противник', 'Герой', 'Шип', 'Пернатый', 'Союзник']);
  assert.equal(battle.order[battle.turn].name, 'Шип');
  act({ type: 'battle-exchange', id: id('Герой'), otherId: id('Союзник') });
  assert.deepEqual(names().slice(-3), ['Герой', 'Шип', 'Пернатый']);
  assert.deepEqual(battle.order.slice(-3).map(fighter => fighter.initiative), [12, 12, 12]);
  assert.equal(battle.order[battle.turn].name, 'Шип');
  act({ type: 'update-fighter', id: id('Герой'), fields: { hidden: true } });
  assert.deepEqual(publicCombat(battle).fighters.map(fighter => fighter.name).sort(), ['Противник', 'Союзник']);
});
