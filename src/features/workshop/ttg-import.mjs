import {readPack,packLabel} from '../supplies/inventory.mjs';
import { integer } from '../../state/validation.mjs';
import { partyLists } from './party-model.mjs';
import { getStat, setStat, statFields } from './party-stats.mjs';
import { calculateTtgStats } from './ttg-stats.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const proficiencies = ['none', 'half', 'proficient', 'expertise'];
const labels = {
  name: 'Имя персонажа', characterClass: 'Класс', level: 'Уровень',
  maxHp: 'Макс. ОЗ, записанный в листе', armorClass: 'Класс доспеха',
  perception: 'Пассивная Внимательность', ...Object.fromEntries(partyLists)
};
const nameKey = name => name.normalize('NFC').trim().toLocaleLowerCase('ru');

function invalidSheet() {
  throw new Error('Файл не соответствует JSON-экспорту листа D&D 2024 из TTG Club.');
}

function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidSheet();
  return value;
}

function plainLabel(value, limit = 90) {
  if (typeof value !== 'string' || value.length > limit || !value.trim() || /[<>\u0000-\u001f]/u.test(value)) invalidSheet();
  return value.trim();
}

function items(value) {
  if (!Array.isArray(value) || value.length > 200) invalidSheet();
  return value;
}

function uniqueLabels(values) {
  const found = new Map();
  for (const value of values) {
    const key = nameKey(value);
    if (!found.has(key)) found.set(key, value);
  }
  const result = [...found.values()];
  if (result.join(',').length > 600) invalidSheet();
  return result;
}

// core-app@fdebe277b22bf098ce04b0fa3a95e3c5e2eb1e3b: downloadCharacterJson,
// Character in model/types.ts, and parseCharacterSheetDetail in model/character-schema.ts.
export function parseTtgExport(text) {
  let sheet;
  try {
    sheet = JSON.parse(text);
  } catch {
    throw new Error('Файл не удалось прочитать как JSON.');
  }
  record(sheet);
  if (typeof sheet.id !== 'string' || !uuid.test(sheet.id) ||
      (sheet.avatarUrl != null && (typeof sheet.avatarUrl !== 'string' || !sheet.avatarUrl.startsWith('data:image/'))) ||
      !['level', 'characterClass', 'health', 'skills', 'proficiencies'].some(key => Object.hasOwn(sheet, key))) invalidSheet();
  return readFields(sheet, sheet.id, sheet.name);
}

// In the public DTO the outer UUID is authoritative, as it is in core-app's sheet loader.
export function parseTtgShared(payload) {
  const { id, name, data } = record(payload);
  if (typeof id !== 'string' || !uuid.test(id)) invalidSheet();
  plainLabel(name);
  const sheet = record(data);
  if (!['level', 'characterClass', 'health', 'skills', 'proficiencies'].some(key => Object.hasOwn(sheet, key))) invalidSheet();
  return readFields(sheet, id, sheet.name ?? name);
}

function readFields(sheet, sourceId, name) {
  const fields = { name: plainLabel(name) };
  if (Object.hasOwn(sheet, 'level')) {
    if (!integer(sheet.level, 1, 20)) invalidSheet();
    fields.level = sheet.level;
  }

  const classes = [];
  if (Object.hasOwn(sheet, 'characterClass') && sheet.characterClass !== null) classes.push(record(sheet.characterClass));
  if (Object.hasOwn(sheet, 'additionalClasses')) classes.push(...items(sheet.additionalClasses).map(record));
  if (classes.length) fields.characterClass = plainLabel(classes.map(item => plainLabel(item.name)).join(' + '));

  if (Object.hasOwn(sheet, 'health')) {
    const { max } = record(sheet.health);
    if (max !== undefined) {
      if (!integer(max, 0, 999)) invalidSheet();
      if (max > 0) fields.maxHp = max;
    }
  }
  if (Object.hasOwn(sheet, 'skills')) {
    const skills = [];
    for (const entry of items(sheet.skills)) {
      const { name, proficiency } = record(entry);
      const label = plainLabel(name);
      if (!proficiencies.includes(proficiency)) invalidSheet();
      if (proficiency === 'proficient' || proficiency === 'expertise') skills.push(label);
    }
    fields.skills = uniqueLabels(skills);
  }
  if (Object.hasOwn(sheet, 'proficiencies')) {
    const { languages, tools } = record(sheet.proficiencies);
    if (languages !== undefined) fields.languages = uniqueLabels(items(languages).map(value => plainLabel(value)));
    if (tools !== undefined) fields.tools = uniqueLabels(items(tools).map(tool => plainLabel(record(tool).name)));
  }
  const { stats, armorClass, perception, initiative } = calculateTtgStats(sheet);
  if (armorClass !== undefined) fields.armorClass = armorClass;
  if (perception !== undefined) fields.perception = perception;
  const feats = Array.isArray(sheet.features) ? sheet.features.slice(0, 200) : [];
  const has = (name, pattern) => feats.some(feat => (typeof feat?.name === 'string' && feat.name.trim().toLowerCase() === name) ||
    (typeof feat?.id === 'string' && pattern.test(feat.id)));
  return { sourceId: sourceId.toLowerCase(), fields, stats, pack:readPack(sheet,stats),
    avatar: typeof sheet.avatarUrl === 'string' && sheet.avatarUrl.length <= 1_398_200 ? sheet.avatarUrl : undefined,
    initiative: {
      ...(integer(initiative, -30, 50) ? { sourceModifier: initiative } : {}),
      ...(has('бдительный', /(?:^|:)alert(?:-|$)/i) ? { alert: true } : {}),
      ...(has('всегда начеку', /always-ready|vsegda-nacheku|vsegda-naceku/i) ? { alwaysReady: true } : {})
    }
  };
}

export function planTtgImport(profile, id, { sourceId, fields, stats, initiative, pack }) {
  const party = profile.party ?? [];
  const sources = profile.ttgCharacterIds ?? {};
  const target = id === null ? null : party.find(member => member.id === id);
  if (id !== null && !target) throw new Error('Карточка больше не доступна в этой кампании.');
  const knownId = target && sources[target.id];
  if (knownId && knownId !== sourceId) throw new Error('JSON принадлежит другому персонажу TTG Club.');
  if (party.some(member => member.id !== id && sources[member.id] === sourceId)) {
    throw new Error('Этот персонаж уже есть в группе. Обновите JSON на его карточке.');
  }
  if (target && !knownId && nameKey(target.name) !== nameKey(fields.name)) {
    throw new Error('Имя в JSON отличается от имени на карточке. Выберите карточку этого персонажа или сначала уточните её имя.');
  }

  const differences = [];
  for (const [key, value] of Object.entries(fields)) {
    const before = target?.[key] ?? null;
    if (target && JSON.stringify(before) === JSON.stringify(value)) continue;
    differences.push({ label: labels[key], before, after: value });
  }
  const previous = profile.partyDetails?.[id]?.stats;
  const statChanges = statFields.flatMap(([path, label]) => {
    const after = getStat(stats, path);
    const before = getStat(previous, path) ?? null;
    return after === undefined || before === after ? [] : [{ path, label, before, after }];
  });
  const previousInitiative = profile.partyDetails?.[id]?.initiative ?? {};
  const initiativeChanges = Object.fromEntries(Object.entries(initiative ?? {}).filter(([key, value]) =>
    key === 'sourceModifier' ? previousInitiative[key] !== value : previousInitiative[key] === undefined));
  const initiativeLabels = { sourceModifier: 'Модификатор инициативы в листе', alert: 'Бдительный', alwaysReady: 'Всегда начеку' };
  for (const [key, after] of Object.entries(initiativeChanges)) {
    differences.push({ label: initiativeLabels[key], before: previousInitiative[key] ?? null, after: after === true ? 'Да' : after });
  }
  const oldPack=profile.partyDetails?.[id]?.pack;
  if(pack&&JSON.stringify(pack)!==JSON.stringify(oldPack)){
    differences.push({label:'Инвентарь TTG · личные вещи и монеты, без пополнения общих запасов',before:packLabel(oldPack),after:packLabel(pack)});
  }
  return { id, sourceId, fields, ...(pack?{pack}:{}), differences, statChanges, initiativeChanges, firstLink: Boolean(target && !knownId) };
}

export function applyTtgImport(profile, plan) {
  const party = profile.party ??= [];
  const { id, fields, sourceId, statChanges, initiativeChanges } = plan;
  const member = id === null ? {
    id: crypto.randomUUID(), player: '', notes: '', ttgLinkId: null, characterClass: '',
    level: null, armorClass: null, maxHp: null, perception: null, skills: [], languages: [], tools: []
  } : party.find(item => item.id === id);
  Object.assign(member, fields);
  if (id === null) party.push(member);
  (profile.ttgCharacterIds ??= {})[member.id] = sourceId;
  if (statChanges.length || Object.keys(initiativeChanges ?? {}).length) {
    const details = profile.partyDetails ??= {};
    const detail = details[member.id] ??= {};
    if (statChanges.length) {
      const stats = detail.stats ??= {};
      for (const { path, after } of statChanges) setStat(stats, path, after);
    }
    if (Object.keys(initiativeChanges ?? {}).length) Object.assign(detail.initiative ??= {}, initiativeChanges);
  }
  if(plan.pack) ((profile.partyDetails??={})[member.id]??={}).pack=plan.pack;
  return member;
}
