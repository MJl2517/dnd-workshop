import { randomUUID } from 'node:crypto';
import { nonemptyText } from '../../state/validation.mjs';
import { collections, levels, choices, selection, contextNameKey } from './context.mjs';

// Resolve links in the active parent's collection and clear descendants together.
export function selectContext(state, level, id) {
  if (!Object.hasOwn(collections, level) || (id !== null && !choices(state, level).some(item => item.id === id))) {
    throw new Error('Эта запись недоступна в выбранной ветке');
  }
  state.context[level] = id;
  for (const child of levels.slice(levels.indexOf(level) + 1)) state.context[child] = null;
}

export function createContext(state, action) {
  const { level } = action;
  if (!Object.hasOwn(collections, level)) throw new Error('Неизвестный уровень');
  const { system, setting } = selection(state);
  const parent = level === 'setting' ? system : level === 'campaign' ? setting : null;
  if (level !== 'system' && (!parent || parent.id !== action.parent)) throw new Error('Сначала выберите родительский уровень');
  const entry = { id: randomUUID(), name: nonemptyText(action.name, 90, true) };
  if (level === 'system') entry.edition = nonemptyText(action.detail, 48);
  else {
    entry[level === 'setting' ? 'systemId' : 'settingId'] = parent.id;
    entry.description = nonemptyText(action.detail, 500);
  }
  if (choices(state, level).some(item => contextNameKey(item) === contextNameKey(entry))) throw new Error('Запись с таким названием уже есть');
  state[collections[level]].push(entry);
  selectContext(state, level, entry.id);
  return entry;
}

export function toggleFavorite(state, id) {
  const settingId = state.context.setting;
  if (!choices(state, 'campaign').some(item => item.id === id)) throw new Error('Кампания недоступна в этой ветке');
  if (state.favorites[settingId] === id) delete state.favorites[settingId];
  else state.favorites[settingId] = id;
}
