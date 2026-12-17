import { integer, nonemptyText } from '../../state/validation.mjs';
import { number, setStat, statFields } from './party-stats.mjs';

export const partyNumbers = [
  ['level', 'Уровень', 1], ['armorClass', 'КД', 0],
  ['maxHp', 'Макс. ОЗ', 1], ['perception', 'Пассивная Внимательность', -999]
];
export const partyLists = [['skills', 'Навыки'], ['languages', 'Языки'], ['tools', 'Инструменты']];

function uniqueNames(values) {
  const found = new Map();
  for (const value of values) {
    const key = value.toLocaleLowerCase('ru');
    if (key && !found.has(key)) found.set(key, value);
  }
  return [...found.values()];
}

export function summarizeParty(party) {
  const levels = party.map(member => member.level).filter(Number.isInteger).sort((a, b) => a - b);
  const lists = Object.fromEntries(partyLists.map(([key]) => [
    key, uniqueNames(party.flatMap(member => member[key] ?? [])).sort((a, b) => a.localeCompare(b, 'ru'))
  ]));
  return { count: party.length, levelsKnown: levels.length, min: levels[0] ?? null, max: levels.at(-1) ?? null, ...lists };
}

export function applyPartyAction(profile, { type, id, fields }, sheetExists) {
  const party = profile.party ?? [];
  const index = party.findIndex(member => member.id === id);
  if (id !== null && index < 0) throw new Error('Персонаж не найден в этой кампании.');
  if (type === 'party-presence') {
    if (index < 0 || typeof fields?.present !== 'boolean') throw new Error('Проверьте участие персонажа.');
    const detail = (profile.partyDetails ??= {})[id] ??= {};
    detail.present = fields.present;
    return;
  }
  if (type === 'remove-party-member') {
    if (index < 0) throw new Error('Выберите персонажа.');
    party.splice(index, 1);
    if (profile.ttgCharacterIds) delete profile.ttgCharacterIds[id];
    if (profile.partyDetails) delete profile.partyDetails[id];
    return;
  }

  if (!fields || typeof fields !== 'object') throw new Error('Проверьте данные персонажа.');
  const { ttgLinkId = null } = fields;
  if (ttgLinkId !== null) {
    if (!Number.isSafeInteger(ttgLinkId) || ttgLinkId < 1 || !sheetExists(ttgLinkId)) {
      throw new Error('Выберите сохранённый лист этой кампании.');
    }
    if (party.some(member => member.id !== id && member.ttgLinkId === ttgLinkId)) {
      throw new Error('Этот лист уже привязан к персонажу группы.');
    }
  }
  const member = {
    id: id ?? crypto.randomUUID(),
    name: nonemptyText(fields.name, 90, true),
    player: nonemptyText(fields.player ?? '', 90),
    characterClass: nonemptyText(fields.characterClass ?? '', 90),
    notes: nonemptyText(fields.notes ?? '', 4000),
    ttgLinkId
  };
  for (const [key, label, min] of partyNumbers) {
    const value = fields[key] ?? null;
    if (value !== null && !integer(value, min, 999)) throw new Error(`${label}: укажите целое число от ${min} до 999.`);
    member[key] = value;
  }
  for (const [key] of partyLists) {
    const text = nonemptyText(fields[key] ?? '', 600);
    member[key] = uniqueNames(text.split(/[,;\r\n]+/).map(value => value.trim().replace(/\s+/g, ' ')));
  }
  // Expanded details stay outside the legacy member record so a rollback can
  // edit existing fields without discarding the new ones.
  if (fields.present !== undefined && typeof fields.present !== 'boolean') throw new Error('Проверьте участие в сводке.');
  const detail = structuredClone(profile.partyDetails?.[member.id] ?? {});
  if (fields.present !== undefined) detail.present = fields.present;
  if (fields.portraitId !== undefined && (fields.portraitId || '') !== (detail.portraitId || '')) {
    if (fields.portraitId) detail.portraitId = fields.portraitId;
    else delete detail.portraitId;
    detail.portraitSource = 'manual';
  }
  if (fields.initiative !== undefined) {
    const { modifier, alert, alwaysReady } = fields.initiative;
    if (!(modifier === null || integer(modifier, -30, 50)) || typeof alert !== 'boolean' || typeof alwaysReady !== 'boolean') {
      throw new Error('Проверьте свойства инициативы.');
    }
    detail.initiative = { ...detail.initiative, modifier, alert, alwaysReady };
  }
  if (fields.stats !== undefined) {
    if (!fields.stats || typeof fields.stats !== 'object' || Array.isArray(fields.stats)) throw new Error('Проверьте характеристики.');
    for (const [path, label] of statFields) {
      if (!Object.hasOwn(fields.stats, path)) continue;
      const value = fields.stats[path];
      if (value !== null && number(value) === undefined) throw new Error(`${label}: укажите целое число от −999 до 999.`);
      if (value === null && !detail.stats) continue;
      setStat(detail.stats ??= {}, path, value);
    }
  }
  if (Object.keys(detail).length) (profile.partyDetails ??= {})[member.id] = detail;
  else if (profile.partyDetails) delete profile.partyDetails[member.id];
  if (index < 0) party.push(member);
  else party[index] = member;
  // Keep the new field optional so older saved profiles and rollback share the same state format.
  profile.party = party;
}
