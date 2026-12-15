import { randomUUID } from 'node:crypto';
import { integer, nonemptyText } from '../../state/validation.mjs';
import { today } from './statistics.mjs';

export function saveSession(profile, action) {
  const { id, status, date, prep, play } = action;
  const index = id === null ? -1 : profile.sessions.findIndex(item => item.id === id);
  if (id !== null && index < 0) throw new Error('Сессия не найдена в этой кампании');
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || (status === 'done' && date > today())) {
    throw new Error('Проверьте дату сессии. Проведённая встреча не может быть в будущем');
  }
  if (!['plan', 'done'].includes(status) || ![prep, play].every(value => value === null || integer(value, 0, 10080))) {
    throw new Error('Укажите длительность в целых минутах от 0 до 10080');
  }
  const entry = { id: id ?? randomUUID(), title: nonemptyText(action.title, 90, true), date, status, prep, play };
  if (index < 0) profile.sessions.push(entry);
  else profile.sessions[index] = entry;
  return entry.id;
}
