import { validSlug } from './inline.mjs';
export { validSlug };

export const categories = {
  'magic-items': 'Магические предметы', bestiary: 'Бестиарий', items: 'Предметы',
  spells: 'Заклинания', glossary: 'Правила'
};
export const pageSize = 20;
export const defaultSources = ['PHB', 'DMG', 'MM'];

export function validCategory(type) {
  return typeof type === 'string' && Object.hasOwn(categories, type);
}

export function validSource(source) {
  return typeof source === 'string' && /^[a-z0-9+._-]{1,28}$/i.test(source);
}

function text(value, limit = 260) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function plainCopy(value) {
  let result = text(value, 16_000).replace(/<\/?[a-z][^>]*>/gi, '');
  // TTG uses inline tags such as {@glossary name|url:...}; only their readable text is kept.
  for (let depth = 0; depth < 6 && result.includes('{@'); depth++) {
    const next = result.replace(/\{@[\w-]+(?:\s+([^{}]*))?\}/g, (_match, tag = '') => {
      const [label, ...options] = tag.split('|');
      return (options.find(option => option.trim().startsWith('text:'))?.trim().slice(5) ?? label).trim();
    });
    if (next === result) break;
    result = next;
  }
  return result.trim();
}

function description(value) {
  const copy = [], marks = [];
  let offset = 0, budget = 30000, visits = 0;
  function visit(part, prefix = '', depth = 0) {
    if (depth > 8 || ++visits > 600 || copy.length >= 100 || budget <= 0) return;
    if (Array.isArray(part)) {
      for (const child of part.slice(0, 100)) {
        const before = copy.length;
        visit(child, prefix, depth + 1);
        if (copy.length > before) prefix = '';
      }
    } else if (part?.type === 'list' && Array.isArray(part.content)) {
      part.content.slice(0, 100).forEach((row, i) =>
        visit(row, part.attrs?.type === 'ordered' ? (i + 1) + '. ' : '• ', depth + 1));
    } else if (typeof part === 'string') {
      const raw = text(part, budget).replace(/<\/?[a-z][^>]*>/gi, '').trim();
      budget -= raw.length;
      const line = plainCopy(raw);
      if (!line) return;
      let removed = 0;
      for (const match of raw.matchAll(/\{@([\w-]+)\s+([^{}]*)\}/g)) {
        const [tag, kind, body] = match;
        const label = plainCopy(tag);
        const pos = match.index - removed;
        removed += tag.length - label.length;
        const type = kind === 'spell' ? 'spells' : kind === 'glossary' ? 'glossary' : kind === 'b' ? 'bold' : null;
        if (!type || !label || !line.startsWith(label, pos)) continue;
        const slug = body.split('|').slice(1).map(s => s.trim()).find(s => s.startsWith('url:'))?.slice(4).trim();
        if ((type === 'bold' || validSlug(slug)) && marks.length < 512) {
          const start = offset + prefix.length + pos;
          marks.push({ type, slug, start, end: start + label.length });
        }
      }
      copy.push(prefix + line);
      offset += prefix.length + line.length + 1;
    }
  }
  visit(value);
  return marks.length ? { copy, marks } : { copy };
}

export function summarize(raw, type) {
  if (!validCategory(type) || !validSlug(raw?.url)) return null;
  const title = text(raw.name?.rus);
  const english = text(raw.name?.eng);
  if (!title && !english) return null;
  const source = raw.source?.name ?? {};
  return {
    type, slug: raw.url, title: title || english, english: title !== english ? english : '',
    source: validSource(source.label) ? source.label : '', sourceTitle: text(source.rus || source.eng),
    ...(type === 'bestiary' ? { creatureMetadata: creatureMetadata(raw) } : {})
  };
}

export function listResult(payload, type) {
  if (!Array.isArray(payload)) throw new Error('TTG Club вернул неожиданный список.');
  return { entries: payload.slice(0, pageSize).map(item => summarize(item, type)).filter(Boolean), hasNext: payload.length >= pageSize };
}

export function searchResult(payload) {
  if (!Array.isArray(payload?.items)) throw new Error('TTG Club вернул неожиданные результаты.');
  const entries = payload.items.map(item => summarize(item, item?.type)).filter(Boolean);
  return { entries: entries.slice(0, 120), limited: entries.length > 120 };
}

function creatureMetadata(data) {
  const challenge = plainCopy(data.cr ?? data.challengeRailing);
  const cr = challenge.match(/^(\d+(?:\/\d+)?)(?:\s|$)/)?.[1] ?? '';
  const version = text(data.srdVersion, 16);
  const edition = typeof version === 'string' && /^5\.2(?:\.\d+)?$/.test(version) ? '2024' :
    typeof version === 'string' && /^5\.1(?:\.\d+)?$/.test(version) ? '2014' : 'unknown';
  const header = plainCopy(data.header);
  const parts = header.match(/^([^ ]+) (.+), ([^,]+)$/);
  const xp = Number.isSafeInteger(data.experience) && data.experience >= 0 && data.experience <= 2000000 ? data.experience : null;
  return {
    size: text(data.size, 80) || parts?.[1] || '', type: plainCopy(data.type) || parts?.[2] || '',
    typeCodes: Array.isArray(data.typeCodes) ? data.typeCodes.filter(value => typeof value === 'string' && /^[A-Z_]{1,64}$/.test(value)).slice(0, 12) : [],
    subtype: plainCopy(data.subtype).slice(0, 100), alignment: parts?.[3] ?? '',
    cr, xp, edition, version, official: data.source?.group?.label === 'Basic',
    sourceGroup: text(data.source?.group?.label, 20)
  };
}

function ttgCreature(data, item, sections) {
  const number = (value, min, max) => {
    const raw = typeof value === 'string' ? value.trim().replace('−', '-') : value;
    const numeric = typeof raw === 'number' || (typeof raw === 'string' && /^[+-]?\d+$/.test(raw)) ? Number(raw) : NaN;
    return Number.isInteger(numeric) && numeric >= min && numeric <= max ? numeric : null;
  };
  const attributes = Object.entries({ str: 'str', dex: 'dex', con: 'con', int: 'int', wis: 'wis', cha: 'chr' });
  const challenge = plainCopy(data.cr ?? data.challengeRailing);
  const rawXp = challenge.match(/(?:Опыт|XP)\s+([\d ,.\u00a0\u202f]+)(?=[;)]|\s(?:или|or)\b)/i)?.[1];
  const block = {
    id: 'ttg:' + item.slug, slug: item.slug, source: 'ttg', book: item.source,
    name: item.title, originalName: item.english, tags: [], ...item.creatureMetadata,
    armor: number(data.ac ?? data.armorClass, 0, 99),
    hp: number(data.hit?.hit, 1, 9999), hitDice: plainCopy(data.hit?.formula),
    image: typeof data.image === 'string' ? data.image.slice(0, 350) : '',
    gallery: Array.isArray(data.gallery) ? data.gallery.filter(image => typeof image === 'string' && image.length <= 350).slice(0, 3) : [],
    xp: number(rawXp?.replace(/[^\d]/g, ''), 0, 2000000) ?? item.creatureMetadata.xp, challengeNote: challenge,
    initiativeMod: number(data.initiative?.value, -30, 50), initiativeScore: number(data.initiative?.label, -20, 70),
    speeds: description(data.speed).copy.join(' · ').replace(/\s+/gu, ' ').replace(/\s+([,;])/g, '$1').slice(0, 1200),
    senses: plainCopy(data.sense), languages: plainCopy(data.languages),
    abilities: Object.fromEntries(attributes.map(([key, source]) => [key, number(data.abilities?.[source]?.value, 1, 30)])),
    saves: attributes.map(([key, source]) => {
      const score = data.abilities?.[source]?.sav;
      return number(score, -30, 50) == null ? '' : `${key.toUpperCase()} ${score}`;
    }).filter(Boolean).join(', '),
    skills: Array.isArray(data.skills) ? data.skills.slice(0, 24).map(skill =>
      [plainCopy(skill?.label), plainCopy(skill?.value)].filter(Boolean).join(' ')).filter(Boolean).join(', ') : plainCopy(data.skills),
    resistances: plainCopy(data.resistance), vulnerabilities: plainCopy(data.vulnerability),
    immunities: plainCopy(data.immunity), conditionImmunities: plainCopy(data.conditionImmunity),
    gear: Array.isArray(data.inventory) ? data.inventory.slice(0, 24).map(gear => plainCopy(gear?.name)).filter(Boolean).join(', ') : ''
  };
  const headings = { 'Особенности': 'traits', 'Действия': 'actions', 'Бонусные действия': 'bonus',
    'Реакции': 'reactions', 'Легендарные действия': 'legendary' };
  for (const section of sections) {
    if (section.actions && headings[section.title]) {
      const key = headings[section.title], marks = [];
      let body = '';
      for (const action of section.actions) {
        if (body) body += '\n\n';
        if (action.name) {
          marks.push({ type: 'bold', start: body.length, end: body.length + action.name.length });
          body += action.name + (action.copy.length ? ' ' : '');
        }
        for (const m of action.marks ?? []) marks.push({ ...m, start: m.start + body.length, end: m.end + body.length });
        body += action.copy.join('\n');
      }
      block[key] = body.slice(0, 30000);
      (block.marks ??= {})[key] = marks.filter(m => m.end <= 30000).slice(0, 512);
    }
  }
  block.preview = !Number.isInteger(block.armor) || !Number.isInteger(block.hp) ||
    !Object.values(block.abilities).every(Number.isInteger) || !block.actions;
  return block;
}

export function detailResult(data, type, slug) {
  const item = summarize(data, type);
  if (!item || item.slug !== slug) throw new Error('TTG Club вернул другую карточку или неожиданный формат.');
  const facts = [];
  function fact(label, value) {
    const display = typeof value === 'number' && Number.isFinite(value) ? String(value) : plainCopy(value);
    if (display) facts.push([label, display]);
  }
  const sections = [];
  function section(title, content) {
    const entry = description(content);
    if (entry.copy.length) sections.push({ title, ...entry });
  }
  function extras(title, entries) {
    if (!Array.isArray(entries)) return;
    const actions = entries.slice(0, 30).map(entry => ({
      name: text(entry?.name?.rus || entry?.name?.eng),
      ...description(entry?.description)
    })).filter(entry => entry.name || entry.copy.length);
    if (actions.length) sections.push({ title, actions });
  }

  if (type === 'spells') {
    fact('Уровень', data.level === 0 ? 'Заговор' : data.level);
    fact('Школа', data.school);
    fact('Время накладывания', data.castingTime);
    fact('Дистанция', data.range);
    fact('Длительность', data.duration);
    const { v, s, m } = data.components ?? {};
    fact('Компоненты', [v && 'В', s && 'С', m && (typeof m === 'string' ? `М (${m})` : 'М')].filter(Boolean).join(', '));
    section('Описание', data.description);
    section('На больших уровнях', data.upper);
  } else if (type === 'bestiary') {
    fact('Существо', data.header);
    fact('КД', data.ac ?? data.armorClass);
    const hit = data.hit ?? {};
    fact('ОЗ', [hit.hit, hit.formula && `(${hit.formula})`, hit.text].filter(value => value || value === 0).join(' '));
    fact('Скорость', data.speed);
    fact('Показатель опасности', data.cr ?? data.challengeRailing);
    fact('Чувства', data.sense);
    fact('Языки', data.languages);
    extras('Особенности', data.traits);
    extras('Действия', data.actions);
    extras('Бонусные действия', data.bonusActions);
    extras('Реакции', data.reactions);
    extras('Легендарные действия', data.legendary?.actions);
    section('Описание', data.section?.description);
  } else {
    if (type === 'items') {
      fact('Тип', data.types);
      fact('Стоимость', data.cost);
      fact('Вес', data.weight);
    }
    if (type === 'magic-items') fact('Тип и редкость', data.subtitle);
    if (type === 'glossary') fact('Раздел', data.tagCategory);
    section('Описание', data.description);
  }
  return { ...item, facts, sections, ...(type === 'bestiary' ? { creature: ttgCreature(data, item, sections) } : {}) };
}
