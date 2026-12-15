import { tagKey } from '../../state/tags.mjs';
import { creatureText, creatureXp } from './model.mjs';

export const facetLabels = {
  type: 'Тип', habitat: 'Среда обитания', size: 'Размер', source: 'Источник', edition: 'Редакция',
  origin: 'Категория', tags: 'Теги'
};
const unknown = { key: 'unknown', label: 'Не указано' };
const types = {
  Aberration: 'Аберрация', Beast: 'Зверь', Celestial: 'Небожитель', Construct: 'Конструкт', Dragon: 'Дракон',
  Elemental: 'Элементаль', Fey: 'Фея', Fiend: 'Исчадие', Giant: 'Великан', Humanoid: 'Гуманоид',
  Monstrosity: 'Чудовище', Ooze: 'Слизь', Plant: 'Растение', Undead: 'Нежить'
};
const sizes = {
  Tiny: 'Крошечный', Small: 'Маленький', Medium: 'Средний', Large: 'Большой', Huge: 'Огромный', Gargantuan: 'Громадный'
};
const aliases = { скелет: 'skeleton', волк: 'wolf', зомби: 'zombie', вампир: 'vampire', паук: 'spider',
  крыса: 'rat', медведь: 'bear', гигант: 'giant', аболет: 'aboleth', лич: 'lich' };
const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
export const facetOption = label => label ? { key: 'value:' + tagKey(label), label } : unknown;
const fact = facetOption;

function normalized(value, dictionary, field) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return unknown;
  const base = raw.replace(/\s*\([^)]*\)$/, '');
  const key = tagKey(base);
  const found = Object.entries(dictionary).find(([english, russian]) => tagKey(english) === key || tagKey(russian) === key);
  if (found) return fact(found[1]);
  // SRD explicitly identifies the constituent type in its two Swarm labels.
  if (field === 'type' && /^swarm of tiny beasts$/i.test(base)) return fact(types.Beast);
  if (field === 'type' && /^swarm of tiny undead$/i.test(base)) return fact(types.Undead);
  if (field === 'size') {
    const root = key.replace(/(?:ая|ое|ий|ый|ой|яя)$/u, '');
    const russian = Object.values(sizes).find(label => tagKey(label).replace(/(?:ий|ый|ой)$/u, '') === root);
    if (russian) return fact(russian);
  }
  return fact(raw);
}

export function facetValues(block) {
  const habitats = Array.isArray(block.habitats) ? block.habitats.filter(value => typeof value === 'string' && value.trim()) : [];
  const alternative = block.source === 'srd' && /^or (Tiny|Small|Medium|Large|Huge|Gargantuan) (.+)$/.exec(block.type ?? '');
  const origin = block.source === 'srd' || block.official === true ? 'Официальные' :
    block.source === 'homebrew' ? 'Хоумбрю' : '';
  return {
    type: [normalized(alternative?.[2] ?? block.type, types, 'type')],
    habitat: habitats.length ? habitats.map(fact) : [unknown],
    size: [normalized(block.size, sizes, 'size'), ...(alternative ? [normalized(alternative[1], sizes, 'size')] : [])],
    source: [fact(block.source === 'srd' ? 'SRD 5.2.1' : block.source === 'homebrew' ? 'Хоумбрю сеттинга' :
      block.source === 'ttg' ? ['TTG Club', block.book].filter(Boolean).join(' · ') : '')],
    edition: [fact(['2014', '2024'].includes(block.edition) ? `D&D ${block.edition}` : '')],
    origin: [fact(origin)],
    tags: block.tags?.length ? block.tags.map(fact) : [unknown]
  };
}

export function parseCr(value) {
  const token = String(value ?? '').trim().replace('⅛', '1/8').replace('¼', '1/4').replace('½', '1/2').replace(',', '.');
  if (!token) return null;
  if (/^1\s*\/\s*[248]$/.test(token)) return 1 / Number(token.split('/')[1]);
  if (/^\d+(?:\.\d+)?$/.test(token)) {
    const number = Number(token);
    if ((Number.isInteger(number) && number <= 30) || [0.125, 0.25, 0.5].includes(number)) return number;
  }
  return NaN;
}

export function freshFilters() {
  return { query: '', min: '', max: '', sort: 'name', fit: false,
    facets: Object.fromEntries(Object.keys(facetLabels).map(key => [key, new Set()])) };
}

export function facetOptions(cards, additional = {}) {
  const lists = Object.fromEntries(Object.keys(facetLabels).map(key => [key, new Map()]));
  for (const card of cards) {
    for (const [facet, values] of Object.entries(facetValues(card))) {
      for (const option of values) lists[facet].set(option.key, option);
    }
  }
  for (const [facet, values] of Object.entries(additional)) {
    for (const { key, label } of values) if (!lists[facet].has(key)) lists[facet].set(key, { key, label });
  }
  return Object.fromEntries(Object.entries(lists).map(([key, options]) =>
    [key, [...options.values()].sort((a, b) => Number(a.key === 'unknown') - Number(b.key === 'unknown') ||
      collator.compare(a.label, b.label))]));
}

export function browseBestiary(cards, filters, remaining) {
  const min = parseCr(filters.min);
  const max = parseCr(filters.max);
  if (Number.isNaN(min) || Number.isNaN(max) || (min !== null && max !== null && min > max)) {
    return { matches: [], rangeError: 'Укажите ПО от 0 до 30 или дробь 1/8, 1/4, 1/2. Нижняя граница должна быть не выше верхней.' };
  }
  const words = tagKey(filters.query).split(' ').filter(Boolean);
  const selected = Object.entries(filters.facets).filter(([, values]) => values.size);
  const matches = cards.filter(block => {
    const text = creatureText(block);
    if (!words.every(word => text.includes(word) || Object.hasOwn(aliases, word) && text.includes(aliases[word]))) return false;
    const cr = parseCr(block.cr);
    if ((min !== null || max !== null) && (cr === null || Number.isNaN(cr) ||
      min !== null && cr < min || max !== null && cr > max)) return false;
    if (filters.fit && remaining != null && (creatureXp(block) === null || creatureXp(block) > remaining)) return false;
    const values = selected.length ? facetValues(block) : {};
    return selected.every(([key, options]) => values[key].some(value => options.has(value.key)));
  });
  return { matches: sortBestiary(matches, filters.sort) };
}

export function sortBestiary(matches, sort, unknownFirst = false) {
  const byName = (a, b) => collator.compare(a.name, b.name);
  if (sort === 'name') return matches.sort(byName);
  const direction = sort === 'cr-up' ? 1 : -1;
  return matches.sort((a, b) => {
    const first = parseCr(a.cr);
    const second = parseCr(b.cr);
    const firstKnown = Number.isFinite(first);
    const secondKnown = Number.isFinite(second);
    return firstKnown && secondKnown ? direction * (first - second) || byName(a, b) :
      (unknownFirst ? -1 : 1) * (Number(secondKnown) - Number(firstKnown)) || byName(a, b);
  });
}
