import { selection } from '../campaigns/context.mjs';
import { knownTags, readTags, tagKey } from '../../state/tags.mjs';
import { integer, nonemptyText } from '../../state/validation.mjs';

export const abilityNames = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const statSections = {
  traits: 'Особенности', actions: 'Действия', bonus: 'Бонусные действия',
  reactions: 'Реакции', legendary: 'Легендарные действия'
};
export const statFacts = {
  size: 'Размер', type: 'Тип', alignment: 'Мировоззрение', armorNote: 'Особенности КД',
  hitDice: 'Кости хитов', speeds: 'Скорости', challengeNote: 'Примечание к КО и опыту',
  skills: 'Навыки', saves: 'Спасброски', vulnerabilities: 'Уязвимости', resistances: 'Сопротивления',
  immunities: 'Иммунитеты', conditionImmunities: 'Иммунитеты к состояниям', senses: 'Чувства',
  languages: 'Языки', gear: 'Снаряжение'
};
const challengeXp = {
  '1/8': 25, '1/4': 50, '1/2': 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900,
  8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000,
  17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000,
  25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000
};
export const creatureXp = block => block.xp ?? challengeXp[block.cr] ?? null;

function optionalNumber(value, min, max, label) {
  if (value === '' || value == null) return null;
  if (!integer(value, min, max)) throw new Error(`Проверьте поле «${label}».`);
  return value;
}

export function readBlock(fields, tags = new Map()) {
  const cr = nonemptyText(fields.cr ?? '', 12);
  if (cr && cr !== '0' && !Object.hasOwn(challengeXp, cr)) throw new Error('Проверьте показатель опасности (КО).');
  const edition = fields.edition ?? '2024';
  if (!['2024', '2014', 'unknown'].includes(edition)) throw new Error('Проверьте редакцию статблока.');
  return {
    name: nonemptyText(fields.name, 120, true),
    originalName: nonemptyText(fields.originalName ?? '', 120),
    edition, cr,
    armor: optionalNumber(fields.armor, 0, 99, 'КД'),
    hp: optionalNumber(fields.hp, 1, 9999, 'ОЗ'),
    initiativeMod: optionalNumber(fields.initiativeMod, -30, 50, 'Модификатор инициативы'),
    initiativeScore: optionalNumber(fields.initiativeScore, -20, 70, 'Постоянная инициатива'),
    xp: optionalNumber(fields.xp, 0, 2000000, 'Опыт'),
    tags: readTags(Array.isArray(fields.tags) ? fields.tags.join(', ') : fields.tags, tags),
    habitats: readTags(Array.isArray(fields.habitats) ? fields.habitats.join(', ') : fields.habitats, new Map()),
    abilities: Object.fromEntries(abilityNames.map(key => [key, optionalNumber(fields.abilities?.[key], 1, 30, key)])),
    ...Object.fromEntries(Object.keys(statFacts).map(key => [key, nonemptyText(fields[key] ?? '', 1200)])),
    ...Object.fromEntries(Object.keys(statSections).map(key => [key, nonemptyText(fields[key] ?? '', 30000)])),
    notes: nonemptyText(fields.notes ?? '', 12000)
  };
}

export const hasCombatStats = block => Number.isInteger(block?.hp) && Number.isInteger(block.armor);

export function localBestiary(state) {
  return selection(state).setting?.bestiary ?? [];
}

export function creatureText(block) {
  return tagKey([block.name, block.originalName, block.type, block.subtype, block.size, ...(block.tags ?? []), ...(block.habitats ?? [])].join(' '));
}

export function applyCreatureAction(state, { type, settingId, id, fields, from }) {
  const { setting } = selection(state);
  if (!setting || setting.id !== settingId) throw new Error('Сеттинг сменился. Снова откройте бестиарий.');
  const records = setting.bestiary ??= [];
  const index = records.findIndex(item => item.id === id);
  if (type === 'remove-creature') {
    if (index < 0) throw new Error('Статблок недоступен в этом сеттинге.');
    records.splice(index, 1);
    return;
  }
  if (id !== null && index < 0) throw new Error('Статблок недоступен в этом сеттинге.');
  if (index < 0 && records.length >= 1000) throw new Error('В сеттинге уже тысяча локальных статблоков.');
  const block = readBlock(fields, knownTags(records));
  if (fields.portraitId) block.portraitId = fields.portraitId;
  if (index < 0) {
    const copiedFrom = typeof from === 'string' ? nonemptyText(from, 200) : '';
    const item = { ...block, id: crypto.randomUUID(), source: 'homebrew', copiedFrom };
    records.push(item);
    return item.id;
  }
  Object.assign(records[index], block);
  if (fields.portraitId === '') delete records[index].portraitId;
  return records[index].id;
}
