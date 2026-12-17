import { selection } from '../campaigns/context.mjs';
import { knownTags, readTags } from '../../state/tags.mjs';
import { nonemptyText } from '../../state/validation.mjs';

export const npcFields = [
  ['role', 'Роль', 100], ['race', 'Раса', 90], ['age', 'Возраст', 60],
  ['gender', 'Пол', 60], ['factions', 'Фракции', 240], ['description', 'Описание', 4000], ['notes', 'Заметки мастера', 12000]
];
export const npcActions = ['save-npc', 'remove-npc', 'favorite-npc', 'encountered-npc', 'pin-npc'];

export function npcCatalog(state) {
  const { setting, campaign } = selection(state);
  if (!campaign) return [];
  const flags = new Set(state.profiles[campaign.id].encounteredNpcs);
  const pinned = new Set(state.profiles[campaign.id].pinnedNpcs);
  return [
    ...(setting.npcs ?? []).map(npc => ({ ...npc, scope: 'setting', origin: setting.name })),
    ...(state.profiles[campaign.id].npcs ?? []).map(npc => ({ ...npc, scope: 'campaign', origin: campaign.name }))
  ].map(npc => ({ ...npc, encountered: flags.has(npc.id), pinned: pinned.has(npc.id) }));
}

export function npcText(npc) {
  return [npc.name, npc.role, npc.race, npc.factions, npc.description, ...npc.tags].join(' ');
}

export function updateNpc(state, { type, campaignId, id, fields }, portrait) {
  const { setting, campaign } = selection(state);
  if (!campaign || campaign.id !== campaignId) throw new Error('Выберите текущую кампанию.');
  const catalog = npcCatalog(state);
  const record = catalog.find(npc => npc.id === id);
  if (id !== null && !record) throw new Error('Персонаж недоступен в текущей кампании.');
  if (type === 'pin-npc') {
    if (!record || typeof fields?.pinned !== 'boolean') throw new Error('Проверьте публикацию персонажа.');
    const profile = state.profiles[campaign.id];
    const pins = new Set(profile.pinnedNpcs);
    if (fields.pinned) pins.add(id);
    else pins.delete(id);
    profile.pinnedNpcs = [...pins];
    return id;
  }
  if (type === 'encountered-npc') {
    if (!record || typeof fields?.encountered !== 'boolean') throw new Error('Проверьте отметку встречи.');
    const profile = state.profiles[campaign.id];
    const flags = new Set(profile.encounteredNpcs);
    if (fields.encountered) flags.add(id);
    else flags.delete(id);
    profile.encounteredNpcs = [...flags];
    return id;
  }
  const scope = record?.scope ?? fields?.scope;
  if (!['setting', 'campaign'].includes(scope)) throw new Error('Выберите, где хранится персонаж.');
  const parent = scope === 'setting' ? setting : state.profiles[campaign.id];
  const records = parent.npcs ?? [];
  const index = records.findIndex(npc => npc.id === id);
  if (type === 'remove-npc' || type === 'favorite-npc') {
    if (index < 0) throw new Error('Выберите персонажа.');
    if (type === 'remove-npc') {
      records.splice(index, 1);
      for (const profile of Object.values(state.profiles)) {
        if (profile.pinnedNpcs) profile.pinnedNpcs = profile.pinnedNpcs.filter(value => value !== id);
        if (profile.encounteredNpcs?.includes(id)) profile.encounteredNpcs = profile.encounteredNpcs.filter(value => value !== id);
      }
    }
    else records[index].favorite = !records[index].favorite;
    return id;
  }
  if (type !== 'save-npc' || !fields) throw new Error('Проверьте данные NPC.');
  const npc = {
    id: id ?? crypto.randomUUID(),
    name: nonemptyText(fields.name, 90, true),
    ...Object.fromEntries(npcFields.map(([key, , limit]) => [key, nonemptyText(fields[key] ?? '', limit)])),
    tags: readTags(fields.tags, knownTags(catalog)),
    favorite: record?.favorite ?? false,
    portrait: portrait ?? record?.portrait ?? false
  };
  // A move keeps the ID used by portraits, factions, maps and chronicle links.
  if (record && fields.moveTo !== undefined && fields.moveTo !== scope) {
    if (!['setting', 'campaign'].includes(fields.moveTo) || index < 0) throw new Error('Проверьте область хранения.');
    const target = fields.moveTo === 'setting' ? setting : state.profiles[campaign.id];
    if (target.npcs?.some(row => row.id === id)) throw new Error('Персонаж уже есть в этом разделе.');
    records.splice(index, 1);
    (target.npcs ??= []).push(npc);
    // Moving back later must not silently republish a private NPC to other tables.
    for (const [otherId, profile] of Object.entries(state.profiles)) {
      if (otherId !== campaign.id && profile.pinnedNpcs?.includes(id))
        profile.pinnedNpcs = profile.pinnedNpcs.filter(value => value !== id);
    }
    return id;
  }
  if (index < 0) records.push(npc);
  else records[index] = npc;
  parent.npcs = records;
  return npc.id;
}
