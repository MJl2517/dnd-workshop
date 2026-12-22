export const abilities = {
  strength: 'Сила', dexterity: 'Ловкость', constitution: 'Телосложение',
  intelligence: 'Интеллект', wisdom: 'Мудрость', charisma: 'Харизма'
};

// Keep the same column order as Ogma's passive report.
export const skills = {
  acrobatics: ['Акробатика', 'Акр'], 'animal-handling': ['Уход за животными', 'Жив'],
  arcana: ['Аркана', 'Маг'], athletics: ['Атлетика', 'Атл'], deception: ['Обман', 'Обм'],
  history: ['История', 'Ист'], insight: ['Проницательность', 'Прн'],
  intimidation: ['Запугивание', 'Зап'], investigation: ['Анализ', 'Анл'],
  medicine: ['Медицина', 'Мед'], nature: ['Природа', 'Прр'], perception: ['Внимательность', 'Внм'],
  performance: ['Выступление', 'Выс'], persuasion: ['Убеждение', 'Убж'], religion: ['Религия', 'Рел'],
  'sleight-of-hand': ['Ловкость рук', 'Лвр'], stealth: ['Скрытность', 'Скр'], survival: ['Выживание', 'Вжв']
};
export const keyPassives = ['perception', 'insight', 'investigation'];

export const number = value => Number.isSafeInteger(value) && Math.abs(value) <= 999 ? value : undefined;

export const statFields = [
  ['proficiency', 'Бонус мастерства'],
  ...Object.entries(abilities).flatMap(([key, label]) => [
    [`abilities.${key}.score`, `${label}: значение`],
    [`abilities.${key}.modifier`, `${label}: модификатор`]
  ]),
  ...Object.entries(skills).flatMap(([key, [label]]) => [
    [`skills.${key}.bonus`, `${label}: бонус`],
    ...(key === 'perception' ? [] : [[`skills.${key}.passive`, `${label}: пассивное`]])
  ]),
  ...Object.entries(abilities).map(([key, label]) => [`saves.${key}.bonus`, `Спасбросок: ${label}`])
];

export function getStat(stats, path) {
  return path.split('.').reduce((value, key) => value?.[key], stats);
}

export function setStat(stats, path, value) {
  const keys = path.split('.');
  const key = keys.pop();
  if (value === null) {
    const row = keys.length ? getStat(stats, keys.join('.')) : stats;
    if (row) delete row[key];
    return;
  }
  const row = keys.reduce((object, part) => object[part] ??= {}, stats);
  row[key] = value;
}

export function passive(member, stats, key) {
  return key === 'perception' ? member.perception : stats?.skills?.[key]?.passive;
}

export function passiveReport(party, details) {
  const rows = party.filter(member => details[member.id]?.present !== false).map(member => ({
    member,
    values: Object.fromEntries(Object.keys(skills).map(key => [key, number(passive(member, details[member.id]?.stats, key))]))
  }));
  const best = Object.fromEntries(Object.keys(skills).map(key => [
    key, rows.reduce((max, row) => row.values[key] === undefined ? max : Math.max(max, row.values[key]), -Infinity)
  ]));
  return { rows, best };
}

// Only public names and summary values belong in the shared room snapshot.
export function publicPartyReport(party, details = {}) {
  const { rows, best } = passiveReport(party, details);
  function owners(field) {
    const labels = new Map();
    for (const {member} of rows) {
      for (const value of member[field] ?? []) {
        const label = value.trim().replace(/\s+/gu, ' ');
        const key = label.toLocaleLowerCase('ru');
        if (!key) continue;
        if (!labels.has(key)) labels.set(key, { label, names: [] });
        labels.get(key).names.push(member.name);
      }
    }
    return labels;
  }
  const trained = owners('skills');
  const list = field => [...owners(field).values()].sort((a,b) => a.label.localeCompare(b.label, 'ru'));
  const order = [...keyPassives, ...Object.keys(skills).filter(key => !keyPassives.includes(key))];
  const passives = order.map(key => {
    const label = skills[key][0];
    const value = Number.isFinite(best[key]) ? best[key] : null;
    return {
      label, value,
      names: rows.filter(row => row.values[key] === value).map(row => row.member.name),
      trained: trained.get(label.toLocaleLowerCase('ru'))?.names ?? []
    };
  });
  return { passives, languages: list('languages'), tools: list('tools') };
}
