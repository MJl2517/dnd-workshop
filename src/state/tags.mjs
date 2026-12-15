import { nonemptyText } from './validation.mjs';

export const tagLimits = { count: 12, length: 36, total: 320 };
export const cleanTag = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ');
export const tagKey = value => cleanTag(value).toLocaleLowerCase('ru');

export function knownTags(items) {
  const known = new Map();
  for (const { tags } of items) {
    for (const tag of tags) {
      const key = tagKey(tag);
      if (key && !known.has(key)) known.set(key, cleanTag(tag));
    }
  }
  return known;
}

export function readTags(value, catalog) {
  const text = nonemptyText(value ?? '', tagLimits.total);
  const tags = new Map();
  for (const tag of text.split(/[,;]+/).map(cleanTag).filter(Boolean)) {
    const key = tagKey(tag);
    if (tags.has(key)) continue;
    if (tag.length > tagLimits.length || tags.size >= tagLimits.count) throw new Error('Добавьте до 12 тегов, каждый до 36 символов.');
    tags.set(key, catalog.get(key) ?? tag);
  }
  return [...tags.values()];
}
