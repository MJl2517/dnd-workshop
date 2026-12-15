import { facetOption, parseCr } from './facets.mjs';

const enumOption = /^[A-Z][A-Z_]{1,63}$/;
const sourceOption = /^[a-z0-9+._-]{1,28}$/i;
const editionOption = /^5\.[12](?:\.\d{1,2})?$/;
const labelOption = /^[\p{L}\p{N} ()+_.-]{1,80}$/u;
const apiFacets = { type: 'type', habitat: 'habitat', size: 'size', tags: 'tag', edition: 'srdVersion' };
const choice = (label, value) => ({ ...facetOption(label), value });
const rows = value => Array.isArray(value) ? value.slice(0, 100) : [];

export function bestiaryMetadata(payload) {
  if (!Array.isArray(payload?.filters) || !Array.isArray(payload.sources)) throw new Error('TTG Club вернул неожиданные параметры фильтров.');
  const options = Object.fromEntries([...Object.keys(apiFacets), 'source', 'origin'].map(key => [key, []]));
  const find = key => rows(payload.filters.find(group => group?.key === key)?.values);
  const cr = find('cr').filter(option => Number.isSafeInteger(option?.value) && Number.isFinite(parseCr(option.name)))
    .map(option => ({ value: option.value, cr: parseCr(option.name) }));
  for (const [facet, key] of Object.entries(apiFacets)) {
    for (const item of find(key)) {
      if (typeof item?.value !== 'string' || typeof item.name !== 'string' || !labelOption.test(item.name)) continue;
      if (facet === 'edition') {
        if (editionOption.test(item.value)) options[facet].push(choice(item.value.startsWith('5.2') ? 'D&D 2024' : 'D&D 2014', item.value));
      } else if ((facet === 'tags' ? labelOption : enumOption).test(item.value)) {
        if (item.value === 'UNDEFINED') options[facet].push({ ...facetOption(''), value: item.value, label: 'Не указано (TTG)' });
        else options[facet].push(choice(item.value === 'MONSTROSITY' ? 'Чудовище' : item.name, item.value));
      }
    }
  }
  const origins = { OFFICIAL: 'Официальные', TEST: 'Тестовые материалы', THIRD_PARTY: 'Материалы третьих лиц' };
  for (const group of rows(payload.sources)) {
    for (const source of rows(group?.values)) {
      const code = source?.value;
      if (typeof code !== 'string' || !sourceOption.test(code)) continue;
      options.source.push(choice('TTG Club · ' + code, code));
      if (Object.hasOwn(origins, group.key)) options.origin.push(choice(origins[group.key], code));
    }
  }
  return { options, cr };
}

export function bestiaryRequest(filters, metadata) {
  const min = parseCr(filters.min);
  const max = parseCr(filters.max);
  if (Number.isNaN(min) || Number.isNaN(max) || min != null && max != null && min > max) return { skip: true };
  const hasFacets = Object.values(filters.facets).some(values => values.size);
  const hasCr = min != null || max != null;
  if ((hasFacets || hasCr) && !metadata) return { waitingForMetadata: true };
  const criteria = { sort: filters.sort === 'name' ? 'name' : 'cr' };
  if (hasCr) {
    criteria.cr = metadata.cr.filter(item => (min == null || item.cr >= min) && (max == null || item.cr <= max))
      .map(item => item.value);
    // TTG uses both 0 and 10 XP for CR 0, while its filter vocabulary lists the 10 XP value.
    if (criteria.cr.includes(10)) criteria.cr.unshift(0);
    if (!criteria.cr.length) return { skip: true };
  }
  let origin;
  for (const [facet, keys] of Object.entries(filters.facets)) {
    if (!keys.size) continue;
    const values = metadata.options[facet]?.filter(item => keys.has(item.key)).map(item => item.value);
    if (!values?.length) return { localOnly: true };
    if (facet === 'origin') origin = values;
    else criteria[apiFacets[facet] ?? facet] = values;
  }
  if (origin) {
    criteria.source = criteria.source ? criteria.source.filter(code => origin.includes(code)) : origin;
    if (!criteria.source.length) return { skip: true };
  }
  return { criteria };
}

export function writeBestiaryParams(params, criteria = {}) {
  if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria) ||
      criteria.sort && !['name', 'cr'].includes(criteria.sort)) throw new Error('Проверьте сортировку бестиария.');
  params.set('grouping', criteria.sort === 'name' ? 'NONE' : 'CHALLENGE_RATING');
  params.set('sorting', criteria.sort === 'name' ? 'NAME' : 'CHALLENGE_RATING');
  const columns = { type: enumOption, size: enumOption, habitat: enumOption, tag: labelOption, srdVersion: editionOption, source: sourceOption };
  for (const [key, input] of Object.entries(criteria)) {
    if (key === 'sort') continue;
    if (!Array.isArray(input) || !input.length || input.length > 100 ||
        !input.every(value => key === 'cr' ? Number.isSafeInteger(value) && value >= 0 && value <= 155000 :
          Object.hasOwn(columns, key) && typeof value === 'string' && columns[key].test(value))) {
      throw new Error('Проверьте фильтры бестиария.');
    }
    params.set(key, [...new Set(input)].join(','));
    if (['type', 'habitat', 'tag'].includes(key) && input.length > 1) params.set(key + '_union', '1');
  }
}
