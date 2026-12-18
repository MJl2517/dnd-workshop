import { selection } from '../campaigns/context.mjs';
import { npcCatalog } from '../npcs/model.mjs';
import { nonemptyText } from '../../state/validation.mjs';
import { knownTags, readTags, tagKey } from '../../state/tags.mjs';

export const lore = [
  ['motto', 'Девиз'], ['description', 'Описание'], ['beliefs', 'Убеждения'], ['goals', 'Цели'],
  ['typical_tasks', 'Типичные задания'], ['dm_notes', 'Заметки мастера']
];
export const ladder = [1, 3, 10, 25, 50];
export const steps = [-2, -1, 1, 2];
export const factionActions = ['save-faction', 'remove-renown', 'change-renown', 'archive-faction', 'restore-faction',
  'remove-faction', 'faction-members', 'npc-factions', 'add-faction-presets'];

export function factionsFor(state, includeArchive = false) {
  const { campaign } = selection(state);
  if (!campaign) return [];
  return (state.profiles[campaign.id].reputation ?? [])
    .filter(faction => includeArchive || !faction.archivedAt)
    .toSorted((a, b) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' }));
}

export function factionText(faction) {
  return [faction.name, ...lore.filter(([key]) => key !== 'dm_notes').map(([key]) => faction[key]), ...faction.tags].join(' ');
}

export function rankProgress(renown, ranks) {
  const next = ranks.find(rank => rank.threshold > renown);
  const current = ranks.findLast(rank => rank.threshold <= renown);
  if (!next) return { current, next, percent: current ? 100 : 0 };
  const start = current?.threshold ?? 0;
  const raw = 100 * (renown - start) / (next.threshold - start);
  const round = Math.floor(raw);
  const percent = raw - round === .5 ? round + round % 2 : Math.round(raw);
  return { current, next, percent };
}

function factionName(name) {
  return nonemptyText(name, 160, true);
}

export function readFaction(fields, existing = [], catalog = new Map()) {
  if (!fields || typeof fields !== 'object') throw new Error('Проверьте данные фракции.');
  const source = fields.ranks ?? [];
  if (!Array.isArray(source) || source.length > 100) throw new Error('Проверьте список рангов.');
  const thresholds = new Set();
  const ids = new Set(existing.map(rank => rank.id));
  const retained = new Set();
  const ranks = source.map(rank => {
    if (!rank || !Number.isSafeInteger(rank.threshold) || rank.threshold < 0) throw new Error('Порог ранга должен быть целым числом от нуля.');
    if (thresholds.has(rank.threshold)) throw new Error('Пороги рангов не должны повторяться.');
    thresholds.add(rank.threshold);
    const id = ids.has(rank.id) && !retained.has(rank.id) ? rank.id : crypto.randomUUID();
    retained.add(id);
    return { id, threshold: rank.threshold, title: nonemptyText(rank.title, 160, true), benefits: nonemptyText(rank.benefits ?? '', 12000) };
  });
  return {
    name: factionName(fields.name),
    ...Object.fromEntries(lore.map(([key]) => [key, nonemptyText(fields[key] ?? '', 20000)])),
    tags: readTags(fields.tags, catalog), ranks: ranks.toSorted((a, b) => a.threshold - b.threshold)
  };
}

function newFaction(fields, time) {
  return { ...fields, id: crypto.randomUUID(), revision: 1, score: 0, events: [], memberIds: [],
    createdAt: time, updatedAt: time, archivedAt: null };
}

function requireUnique(items, name, except) {
  if (items.some(faction => faction.id !== except && !faction.archivedAt && tagKey(faction.name) === tagKey(name))) {
    throw new Error('Активная фракция с таким названием уже существует.');
  }
}

export function presetConflict(items, preset) {
  const name = tagKey(preset.name);
  return (preset.presetKey && items.find(item => item.presetKey === preset.presetKey)) ||
    items.find(item => !item.archivedAt && tagKey(item.name) === name) ||
    items.find(item => tagKey(item.name) === name);
}

function checkedIds(values, available) {
  if (!Array.isArray(values) || values.length > available.length || new Set(values).size !== values.length ||
      values.some(id => !available.includes(id))) throw new Error('Проверьте связанные записи текущей кампании.');
  return new Set(values);
}

function revisionMatch(faction, revision) {
  if (!Number.isSafeInteger(revision) || faction.revision !== revision) throw new Error('Фракция уже изменилась. Откройте свежую карточку.');
}

function touch(faction, now) {
  faction.revision++;
  faction.updatedAt = now;
}

export function removeNpcMembership(state, npcId) {
  const now = new Date().toISOString();
  for (const profile of Object.values(state.profiles)) {
    for (const faction of profile.reputation ?? []) {
      if (!faction.memberIds.includes(npcId)) continue;
      faction.memberIds = faction.memberIds.filter(id => id !== npcId);
      touch(faction, now);
    }
  }
}

export function applyReputation(state, action, presets) {
  const { campaign } = selection(state);
  if (!campaign || campaign.id !== action.campaignId) throw new Error('Выберите текущую кампанию.');
  const profile = state.profiles[campaign.id];
  const items = profile.reputation ??= [];
  const { type, id, fields, revision } = action;
  const now = new Date().toISOString();
  if (type === 'add-faction-presets') {
    let installed = 0;
    for (const preset of presets) {
      if (presetConflict(items, preset)) continue;
      const faction = newFaction(readFaction({ ...preset, tags: preset.tags.join(', ') }), now);
      faction.presetKey = preset.presetKey;
      items.push(faction);
      installed++;
    }
    return { installed, skipped: presets.length - installed };
  }
  if (type === 'npc-factions') {
    if (!npcCatalog(state).some(npc => npc.id === id)) throw new Error('NPC недоступен в текущей кампании.');
    const active = items.filter(faction => !faction.archivedAt);
    const selected = checkedIds(action.ids, active.map(faction => faction.id));
    for (const faction of active) {
      const had = faction.memberIds.includes(id);
      const wanted = selected.has(faction.id);
      if (had === wanted) continue;
      faction.memberIds = wanted ? [...faction.memberIds, id] : faction.memberIds.filter(memberId => memberId !== id);
      touch(faction, now);
    }
    return;
  }
  if (type === 'save-faction' && id === null) {
    const next = readFaction(fields, [], knownTags(items));
    requireUnique(items, next.name);
    items.push(newFaction(next, now));
    return;
  }
  const index = items.findIndex(faction => faction.id === id);
  if (index < 0) throw new Error('Фракция недоступна в этой кампании.');
  const faction = items[index];
  revisionMatch(faction, revision);
  if (type === 'remove-faction') {
    if (!faction.archivedAt) throw new Error('Окончательно удалить можно только архивированную фракцию.');
    items.splice(index, 1);
    return;
  }
  if (type === 'archive-faction' || type === 'restore-faction') {
    if (type === 'archive-faction' && faction.archivedAt || type === 'restore-faction' && !faction.archivedAt) return;
    if (type === 'restore-faction') requireUnique(items, faction.name, id);
    faction.archivedAt = type === 'archive-faction' ? now : null;
  } else {
    if (faction.archivedAt) throw new Error('Сначала восстановите фракцию из архива.');
    if (type === 'save-faction') {
      const next = readFaction(fields, faction.ranks, knownTags(items));
      requireUnique(items, next.name, id);
      Object.assign(faction, next);
    } else if (type === 'remove-renown') {
      const event=faction.events.find(row=>row.id===action.eventId);
      if(!event) throw new Error('Изменение не найдено.');
      // Events are newest first. Only later balances depend on the deleted delta.
      const newer=faction.events.slice(0,faction.events.indexOf(event));
      const valid=value=>Number.isSafeInteger(value)&&value>=0;
      if(!valid(faction.score-event.delta)||newer.some(row=>!valid(row.after-event.delta)||!valid(row.before-event.delta)))
        throw new Error('Итог выйдет за допустимые границы. Сначала удалите более позднее изменение.');
      for(const row of newer) {row.before-=event.delta;row.after-=event.delta;}
      faction.score-=event.delta;
      faction.events.splice(newer.length,1);
    } else if (type === 'change-renown') {
      const { delta } = action;
      if (!Number.isSafeInteger(delta) || delta === 0) throw new Error('Укажите ненулевое целое изменение славы.');
      const reason = nonemptyText(action.reason, 1000);
      if (!reason) throw new Error('Укажите причину изменения славы.');
      const next = faction.score + delta;
      if (next < 0 || !Number.isSafeInteger(next)) throw new Error('Слава должна быть целым числом от нуля.');
      faction.events.unshift({ id: crypto.randomUUID(), delta, before: faction.score, after: next, reason, date: now });
      faction.score = next;
    } else if (type === 'faction-members') {
      faction.memberIds = [...checkedIds(action.ids, npcCatalog(state).map(npc => npc.id))];
    } else throw new Error('Неизвестное действие с репутацией.');
  }
  touch(faction, now);
}
