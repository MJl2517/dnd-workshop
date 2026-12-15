import { tagKey } from '../../state/tags.mjs';
import { nonemptyText } from '../../state/validation.mjs';
import { readFaction } from './model.mjs';
import { faerun } from './faerun.mjs';

export const maxPresetSelection = 20;

export function parsePresets(text) {
  let data;
  try { data = JSON.parse(text); }
  catch { throw new Error('Файл каталога не читается как JSON.'); }
  if (data?.schema !== 'ogma.reputation.presets.v1' || !Array.isArray(data.factions) ||
      data.factions.length < 1 || data.factions.length > 100) throw new Error('Выберите JSON-каталог фракций Огмы.');
  const ids = new Set();
  const names = new Set();
  const factions = data.factions.map(raw => {
    if (!raw || typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(raw.id) ||
        ids.has(raw.id) || !Array.isArray(raw.ranks) || !raw.ranks.length) throw new Error('Проверьте идентификаторы и ранги пресетов.');
    const tags = Array.isArray(raw.tags) && raw.tags.every(tag => typeof tag === 'string') ? raw.tags.join(', ') : raw.tags;
    const faction = readFaction({ ...raw, tags });
    const key = tagKey(faction.name);
    if (names.has(key)) throw new Error('Названия фракций в каталоге не должны повторяться.');
    ids.add(raw.id);
    names.add(key);
    return { ...faction, id: raw.id, summary: nonemptyText(raw.summary ?? '', 2000) };
  });
  return { title: nonemptyText(data.title ?? 'Каталог фракций', 160, true),
    version: nonemptyText(String(data.version ?? ''), 30), factions };
}

export function catalogEntries(catalog) {
  const title = tagKey(catalog.title);
  return catalog.factions.map(item => {
    // The original Ogma Faerûn file and the built-in edition share an identity.
    const sameFaerun = catalog.key === faerun.key || (title === 'фракции забытых королевств' &&
      faerun.factions.some(reference => reference.id === item.id && tagKey(reference.name) === tagKey(item.name)));
    const scope = sameFaerun ? faerun.key : `json:${title}`;
    return { ...item, presetKey: `${scope}:${item.id}` };
  });
}

export function choosePresets(catalog, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > maxPresetSelection || new Set(ids).size !== ids.length) {
    throw new Error('Выберите от одной до двадцати фракций.');
  }
  const entries = catalog ? catalogEntries(catalog) : [];
  const selected = ids.map(id => entries.find(item => item.id === id));
  if (selected.some(item => !item)) throw new Error('Выбранный пресет больше не доступен.');
  return selected;
}
