import { randomUUID } from 'node:crypto';
import { nonemptyText } from '../../state/validation.mjs';
import { cleanTag, knownTags, readTags, tagKey, tagLimits } from '../../state/tags.mjs';
import { saveSession } from './model.mjs';
import { chronicleKey, chronicleRecords, chronicleTags } from './chronicle-records.mjs';

function deleteRecords(profile, kind, ids) {
  const removed = new Set(ids);
  const details = profile.sessionDetails ??= {};
  if (kind === 'session') {
    profile.sessions = profile.sessions.filter(row => !removed.has(row.id));
    for (const id of removed) delete details[id];
    for (const event of profile.chronicleEvents ?? []) {
      if (removed.has(event.sessionId)) event.sessionId = null;
    }
  } else profile.chronicleEvents = profile.chronicleEvents.filter(row => !removed.has(row.id));
  const links = new Set(ids.map(id => kind + '-' + id));
  if (profile.chronicleAttachments) {
    for (const key of links) delete profile.chronicleAttachments[key];
  }
  for (const record of [...Object.values(details), ...(profile.chronicleEvents ?? [])]) {
    if (record.links?.some(key => links.has(key))) record.links = record.links.filter(key => !links.has(key));
  }
}

function updateTags(profile, { operation, oldName, name, direction }) {
  const tags = chronicleTags(profile);
  const index = typeof oldName === 'string' ? tags.findIndex(tag => tagKey(tag) === tagKey(oldName)) : -1;
  if (operation !== 'add' && index < 0) throw new Error('Тег недоступен.');
  if (operation === 'move') {
    const other = index + direction;
    if (![1,-1].includes(direction) || other < 0 || other >= tags.length) throw new Error('Тег уже на краю списка.');
    [tags[index],tags[other]] = [tags[other],tags[index]];
  } else if (['add','rename','remove'].includes(operation)) {
    const replacement = operation === 'remove' ? '' : cleanTag(nonemptyText(name,tagLimits.length,true));
    if (/[,;]/u.test(replacement) || (replacement && tags.some((tag,i)=>i!==index && tagKey(tag)===tagKey(replacement)))) {
      throw new Error('Укажите уникальный тег без запятой.');
    }
    if (operation === 'add') {
      if (tags.length >= 1000) throw new Error('В хронике уже 1000 тегов.');
      tags.push(replacement);
    } else {
      const old = tagKey(tags[index]);
      const records = [...Object.values(profile.sessionDetails ?? {}), ...(profile.chronicleEvents ?? [])];
      for (const record of records) {
        if (record.tags?.some(tag => tagKey(tag) === old)) {
          record.tags = record.tags.map(tag => tagKey(tag) === old ? replacement : tag).filter(Boolean);
        }
      }
      if (replacement) tags[index] = replacement;
      else tags.splice(index,1);
    }
  } else throw new Error('Неизвестное действие с тегом.');
  profile.chronicleTags = tags;
}

export function applyChronicle(profile, action, materials = []) {
  const { type, kind, id, fields } = action;
  if (type === 'set-chronicle-tags') return updateTags(profile,action);
  if (type === 'remove-chronicles') {
    if (!Array.isArray(action.ids) || action.ids.length > profile.sessions.length) throw new Error('Проверьте выбранные сессии кампании.');
    const ids = [...new Set(action.ids)];
    if (!ids.length || ids.some(id => !profile.sessions.some(row => row.id === id))) throw new Error('Проверьте выбранные сессии кампании.');
    return deleteRecords(profile,'session',ids);
  }
  if (!['session', 'event'].includes(kind)) throw new Error('Проверьте вид записи.');
  const target = kind === 'session' ? profile.sessions : profile.chronicleEvents ??= [];
  const index = target.findIndex(item => item.id === id);
  if (id !== null && index < 0) throw new Error('Запись недоступна в этой кампании.');
  const details = profile.sessionDetails ??= {};
  if (type === 'remove-chronicle') {
    if (index < 0) throw new Error('Выберите запись.');
    return deleteRecords(profile,kind,[id]);
  }
  if (!fields || typeof fields !== 'object') throw new Error('Проверьте запись.');
  const key = id ?? randomUUID();
  const records = chronicleRecords(profile);
  const materialKeys = new Set(materials.map(chronicleKey));
  const allowed = new Set([...records.map(chronicleKey), ...materialKeys]);
  if (!Array.isArray(fields.links) || fields.links.length > 30 ||
      fields.links.some(link => !allowed.has(link) || link === kind + '-' + key)) {
    throw new Error('Выберите ссылки на другие записи этой кампании.');
  }
  const links = [...new Set(fields.links)];
  const attachments = links.filter(value => materialKeys.has(value));
  const properties = {
    title: nonemptyText(fields.title, 90, true),
    planned: nonemptyText(fields.planned ?? '', 12000),
    happened: nonemptyText(fields.happened ?? '', 12000),
    tags: readTags(fields.tags, knownTags([{ tags:chronicleTags(profile) }])),
    links: links.filter(value => !materialKeys.has(value))
  };
  // Keep the material references outside records edited by Workshop 0.2.24.
  function recordAttachments(key) {
    if (attachments.length) (profile.chronicleAttachments ??= {})[key] = attachments;
    else if (profile.chronicleAttachments) delete profile.chronicleAttachments[key];
    return key;
  }
  if (kind === 'session') {
    const number = fields.number;
    if (!Number.isSafeInteger(number) || number < 0 || number > 99999 ||
        Object.entries(details).some(([other, data]) => other !== key && data.number === number)) {
      throw new Error('Укажите уникальный номер сессии от 0 до 99999.');
    }
    // Keep the journal rows readable and editable by Workshop 0.2.23.
    const saved = saveSession(profile, { id, ...properties, status: fields.status,
      date: fields.date, prep: fields.prep, play: fields.play });
    details[saved] = { ...properties, number };
    return recordAttachments('session-' + saved);
  }
  const sessionId = fields.sessionId || null;
  if (sessionId !== null && !profile.sessions.some(item => item.id === sessionId)) throw new Error('Выберите сессию этой кампании.');
  const event = { ...properties, id: key, sessionId };
  if (index < 0) target.push(event);
  else target[index] = event;
  return recordAttachments('event-' + key);
}
