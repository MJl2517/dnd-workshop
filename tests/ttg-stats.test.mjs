import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPartyAction } from '../src/features/workshop/party-model.mjs';
import { passiveReport, publicPartyReport } from '../src/features/workshop/party-stats.mjs';
import { applyTtgImport, parseTtgExport, parseTtgShared, planTtgImport } from '../src/features/workshop/ttg-import.mjs';

const id = 'a50a987b-6e5c-4246-862b-6cab2ca2ed4c';
const sheet = { id, avatarUrl: null, name: 'Пробный персонаж', level: 5 };
const pair = input => {
  const data = { ...sheet, ...input };
  const exported = parseTtgExport(JSON.stringify(data));
  assert.deepEqual(parseTtgShared({ id, name: sheet.name, data }), exported);
  return exported;
};
const armor = (baseArmorClass, dexterityMod = 'full', shield = false) => ({
  equipped: true, armor: { baseArmorClass, dexterityMod, shield }
});
const skill = (name, ability, proficiency) => ({ name, ability, proficiency, bonuses: [] });
const save = (key, proficient = false) => ({ key, ability: key, proficient, bonuses: [] });

test('four anonymized comparisons cover light and heavy armor, +3 shield, tuned equipment, multiclass and passives', () => {
  const cases = [
    { dex: 14, int: 10, ranks: ['expertise', 'proficient', 'proficient'], inventory: [armor(11)], expected: [13, 17, 14, 13] },
    { dex: 8, int: 8, ranks: ['proficient', 'proficient', 'none'],
      characterClass: { name: 'Паладин', level: 4 }, additionalClasses: [{ name: 'Колдун', level: 1 }],
      inventory: [armor(16, 'none'), armor(3, 'full', true), armor(2, 'full', true)], expected: [19, 14, 14, 9] },
    { dex: 18, int: 14, ranks: ['proficient', 'none', 'proficient'], inventory: [
      armor(12), { equipped: true, requiresAttunement: true, attuned: true, armorClassBonus: 1,
        bonuses: [{ kind: 'saving-throw', key: 'dexterity', value: 1, mode: 'add', priority: 20 }] },
      { equipped: true, bonusActivation: 'manual', active: false, requiresAttunement: true, attuned: true,
        bonuses: [{ kind: 'all-saving-throws', value: 1, mode: 'add' }] }
    ], expected: [17, 14, 11, 15], saveDex: 8 },
    { dex: 15, int: 10, ranks: ['none', 'none', 'proficient'], inventory: [armor(12)], expected: [14, 11, 11, 13] }
  ];
  for (const { dex, int, ranks, expected, saveDex, ...input } of cases) {
    const { fields, stats } = pair({
      ...input, abilities: { dexterity: dex, intelligence: int, wisdom: 12, strength: 8 },
      armorClass: { base: 10, custom: false, abilities: ['dexterity'] },
      skills: [skill('Внимательность', 'wisdom', ranks[0]), skill('Проницательность', 'wisdom', ranks[1]),
        skill('Анализ', 'intelligence', ranks[2]), skill('Атлетика', 'strength', 'half')],
      savingThrows: [save('dexterity', true)]
    });
    assert.deepEqual([fields.armorClass, fields.perception, stats.skills.insight.passive, stats.skills.investigation.passive], expected);
    assert.equal(stats.skills.athletics.bonus, 0);
    assert.equal(stats.abilities.strength.modifier, -1);
    if (saveDex !== undefined) assert.equal(stats.saves.dexterity.bonus, saveDex);
  }
});

test('all 18 TTG skill rows and six saves match the anonymized level-five bard', () => {
  const rows = [
    ['acrobatics', 'Акробатика', 'dexterity', 'half', 3],
    ['animal-handling', 'Уход за животными', 'wisdom', 'half', 2],
    ['arcana', 'Аркана', 'intelligence', 'proficient', 3],
    ['athletics', 'Атлетика', 'strength', 'half', 0],
    ['deception', 'Обман', 'charisma', 'proficient', 7],
    ['history', 'История', 'intelligence', 'half', 1],
    ['insight', 'Проницательность', 'wisdom', 'proficient', 4],
    ['intimidation', 'Запугивание', 'charisma', 'half', 5],
    ['investigation', 'Анализ', 'intelligence', 'proficient', 3],
    ['medicine', 'Медицина', 'wisdom', 'proficient', 4],
    ['nature', 'Природа', 'intelligence', 'half', 1],
    ['perception', 'Внимательность', 'wisdom', 'expertise', 7],
    ['performance', 'Выступление', 'charisma', 'half', 5],
    ['persuasion', 'Убеждение', 'charisma', 'expertise', 10],
    ['religion', 'Религия', 'intelligence', 'proficient', 3],
    ['sleight-of-hand', 'Ловкость рук', 'dexterity', 'half', 3],
    ['stealth', 'Скрытность', 'dexterity', 'proficient', 5],
    ['survival', 'Выживание', 'wisdom', 'half', 2]
  ];
  const abilities = { strength: 8, dexterity: 14, constitution: 14, intelligence: 10, wisdom: 12, charisma: 18 };
  const { stats } = pair({ abilities,
    skills: rows.map(([, label, ability, rank]) => skill(label, ability, rank)),
    savingThrows: Object.keys(abilities).map(key => save(key, ['dexterity', 'charisma'].includes(key)))
  });
  assert.equal(Object.keys(stats.skills).length, 18);
  for (const [key, , , , bonus] of rows) assert.deepEqual(stats.skills[key], { bonus, passive: 10 + bonus }, key);
  assert.deepEqual(Object.values(stats.saves).map(row => row.bonus), [-1, 5, 2, 0, 1, 7]);
});

test('known zeroes, explicit totals, custom bonuses, exhaustion and missing rows remain distinct', () => {
  const { fields, stats } = pair({
    health: { exhaustion: 1 }, armorClass: { custom: true, ability: null, base: 0 },
    abilities: { strength: 0, dexterity: 14, intelligence: 10, wisdom: 8 },
    abilityBonuses: { dexterity: [{ kind: 'ability', ability: 'intelligence' }, { kind: 'flat', value: 2 }] },
    settings: { customProficiencyBase: 0, customProficiencyBonuses: [{ kind: 'proficiency' }] },
    skills: [
      { ...skill('Внимательность', 'wisdom', 'expertise'), value: 0, passiveValue: 0 },
      skill('Анализ', 'intelligence', 'none'), skill('Скрытность', 'dexterity', 'expertise'),
      skill('Атлетика', 'strength', 'none'), skill('Убеждение', 'charisma', 'none')
    ],
    commonSavingThrowBonuses: [{ kind: 'flat', value: 1 }],
    savingThrows: [save('wisdom'), { ...save('intelligence'), value: 0 }]
  });
  assert.equal(fields.armorClass, 0);
  assert.equal(fields.perception, 0);
  assert.equal(stats.proficiency, 0);
  assert.deepEqual(stats.abilities.strength, { score: 0, modifier: -5 });
  assert.deepEqual(stats.abilities.dexterity, { score: 16, modifier: 3 });
  assert.deepEqual(stats.skills.investigation, { bonus: -2, passive: 8 });
  assert.deepEqual(stats.skills.athletics, { bonus: -7, passive: 3 });
  assert.deepEqual(stats.skills.stealth, { bonus: 1, passive: 11 });
  assert.equal(stats.skills.persuasion.bonus, undefined);
  assert.equal(stats.saves.wisdom.bonus, -2);
  assert.equal(stats.saves.intelligence.bonus, 0);
  assert.equal(stats.saves.strength, undefined);
  assert.equal(pair({ abilities: { strength: 12 }, savingThrowProficiencies: ['strength'] }).stats.saves.strength.bonus, 4);
});

test('AC alternatives, gear activation and targeted effects use one source of truth', () => {
  const input = {
    abilities: { dexterity: 14, constitution: 16, wisdom: 14 },
    inventory: [armor(2, 'full', true), { ...armor(18, 'none'), quantity: 0 }],
    armorClass: { custom: false, abilities: ['dexterity', 'constitution'] },
    features: [{ modifiers: { armorClassBonus: 1 } }]
  };
  assert.equal(pair(input).fields.armorClass, 18);
  const change = { key: 'armorClass', mode: 'upgrade', value: '10 + @mod.dex + @mod.con', condition: 'self.armor === "none"' };
  const unarmored = { ...input, armorClass: { custom: false, abilities: ['dexterity'] }, activeEffects: [{ changes: [change] }] };
  assert.equal(pair(unarmored).fields.armorClass, 18);
  assert.equal(pair({ ...unarmored, inventory: [armor(16, 'none'), armor(3, 'full', true)] }).fields.armorClass, 20);
  assert.equal(pair({ ...unarmored, activeEffects: [{ changes: [{ ...change, value: 'max(16, 20)' }] }] }).fields.armorClass, undefined);
  assert.equal(pair({ ...input, armorClass: { custom: true, abilities: [], base: 14 } }).fields.armorClass, 15);
  const snapshot = { kind: 'skill', key: 'Внимательность', value: 2 };
  const changeSkill = { key: 'skill.perception', mode: 'add', value: '2' };
  const { fields } = pair({ ...input, skills: [skill('Внимательность', 'wisdom', 'none')],
    features: [{ bonuses: [snapshot], activeEffects: [{ changes: [changeSkill] }] }],
    activeEffects: [{ changes: [changeSkill] }]
  });
  assert.equal(fields.perception, 16);
});

test('TTG applies equal-priority snapshots before live effects and keeps missing armor conditions unknown', () => {
  const input = {
    abilities: { wisdom: 14 }, skills: [skill('Внимательность', 'wisdom', 'none')],
    activeEffects: [{ changes: [
      { key: 'skill.perception', mode: 'add', value: '@mod.wis', condition: 'self.armor === "none"' },
      { key: 'skill.perception', mode: 'override', value: '5' }
    ] }]
  };
  assert.equal(pair({ ...input, inventory: [] }).fields.perception, 17);
  assert.equal(pair(input).fields.perception, undefined);
});

test('partial updates preserve manual fields and report both leaders, including zero and absent characters', () => {
  const profile = { battle: { round: 4 } };
  const initial = pair({ abilities: { wisdom: 8 }, skills: [skill('Внимательность', 'wisdom', 'none')] });
  const member = applyTtgImport(profile, planTtgImport(profile, null, initial));
  applyPartyAction(profile, { type: 'save-party-member', id: member.id, fields: {
    name: member.name, player: 'Игрок', notes: 'Заметки', perception: 9, stats: { 'skills.insight.passive': 0 }
  } });
  const update = planTtgImport(profile, member.id, pair({ level: 6, abilities: { wisdom: 12 } }));
  assert(update.statChanges.some(item => item.label === 'Мудрость: значение'));
  applyTtgImport(profile, update);
  const [updated] = profile.party;
  assert.equal(updated.id, member.id);
  assert.equal(updated.notes, 'Заметки');
  assert.equal(updated.player, 'Игрок');
  assert.equal(updated.perception, 9);
  const details = profile.partyDetails;
  details.tied = { stats: { skills: { insight: { passive: 0 } } } };
  details.absent = { present: false };
  const { rows, best } = passiveReport([updated, { id: 'tied', perception: 9 }, { id: 'unknown' },
    { id: 'absent', perception: 30 }], details);
  assert.equal(best.perception, 9);
  assert.equal(best.insight, 0);
  assert.equal(rows.filter(row => row.values.insight === best.insight).length, 2);
  assert.equal(rows.at(-1).values.perception, undefined);
  assert.deepEqual(profile.battle, { round: 4 });
});

test('Сводка комнаты учитывает только активных, не публикует лист и сохраняет ничьи',()=>{
  const party=[
    {id:'a',name:'А',perception:14,languages:['Общий'],tools:['Лютня'],player:'private',notes:'private'},
    {id:'b',name:'Б',perception:14,languages:['общий'],tools:['Кузнечные инструменты']},
    {id:'c',name:'private',perception:19,languages:['private'],tools:['private']}
  ];
  const report=publicPartyReport(party,{a:{stats:{skills:{history:{passive:0}}}},c:{present:false}});
  assert.equal(report.passives.length,18);
  assert.deepEqual(report.passives[0].names,['А','Б']);
  assert.equal(report.passives.find(row=>row.label==='История').value,0);
  assert.deepEqual(report.languages,[{label:'Общий',names:['А','Б']}]);
  assert.doesNotMatch(JSON.stringify(report),/private/);
  assert.equal(publicPartyReport([]).passives.every(row=>row.value===null&&!row.names.length),true);
});
