import { abilities, number, skills } from './party-stats.mjs';

const list = value => Array.isArray(value) ? value : [];
const signed = value => number(value) ?? NaN;
const sum = values => values.reduce((total, value) => total + value, 0);
const modifier = score => Math.floor((score - 10) / 2);
const ranks = { none: 0, half: 0.5, proficient: 1, expertise: 2 };
const modes = new Set(['add', 'override', 'upgrade', 'downgrade']);
const rawSkillKeys = new Map(Object.entries(skills).flatMap(([key, [label]]) => [
  [label.toLowerCase(), key], [key, key], [key.replace(/-([a-z])/g, (_, char) => char.toUpperCase()).toLowerCase(), key]
]));
const skillKey = value => typeof value === 'string' ? rawSkillKeys.get(value.normalize('NFC').trim().toLowerCase()) : undefined;

function activeItem(item) {
  const activated = item.bonusActivation === 'carried' ||
    (item.bonusActivation === 'manual' ? item.active : item.equipped);
  return activated && item.quantity !== 0 && (!item.requiresAttunement || item.attuned);
}

function ordered(entries) {
  return entries.toSorted((a, b) => (a.priority ?? 20) - (b.priority ?? 20));
}

function applyBonus(previous, { mode = 'add', value }) {
  value = signed(value);
  if (mode === 'override') return value;
  if (mode === 'upgrade') return Math.max(previous, value);
  if (mode === 'downgrade') return Math.min(previous, value);
  return previous + value;
}

function effectTarget(key) {
  if (key === 'armorClass') return ['armor-class'];
  if (key === 'proficiencyBonus') return ['proficiency-bonus'];
  if (key === 'abilityCheck') return ['all-ability-checks'];
  if (typeof key !== 'string') return [];
  const [type, name, extra] = key.split('.');
  if (extra !== undefined) return [];
  if (type === 'ability' && Object.hasOwn(abilities, name)) return ['ability', name];
  if (type === 'save' && Object.hasOwn(abilities, name)) return ['saving-throw', name];
  if (type === 'skill' && skillKey(name)) return ['skill', skills[skillKey(name)][0]];
  return [];
}

function matches(bonus, [kind, key]) {
  return bonus?.kind === kind && (key === undefined || bonus.key === key ||
    (kind === 'skill' && skillKey(bonus.key) === skillKey(key)));
}

function armorCondition(condition, equipped) {
  const body = equipped.filter(item => !item.armor.shield)
    .reduce((a, b) => !a || b.armor.baseArmorClass > a.armor.baseArmorClass ? b : a, null);
  const category = { full: 'light', capped: 'medium', none: 'heavy' }[body?.armor.dexterityMod];
  const shield = equipped.some(item => item.armor.shield);
  return condition.split('&&').every(part => {
    const kind = part.trim().match(/^self\.armor === ["'](none|any|light|medium|heavy|shield|noShield)["']$/)?.[1];
    if (kind === 'shield') return shield;
    if (kind === 'noShield') return !shield;
    if (kind === 'none') return !body;
    if (kind === 'any') return Boolean(body);
    return kind !== undefined && kind === category;
  });
}

// core-app fdebe277: model/utils.ts, effects.ts and character-schema.ts.
// Item/feature numeric effects are already stored as bonuses. Only own numeric
// effects and the live part of effects need to be read from activeEffects.
export function calculateTtgStats(sheet) {
  const inventory = list(sheet.inventory).filter(item => item && typeof item === 'object');
  const features = list(sheet.features).filter(Boolean);
  const active = inventory.filter(activeItem);
  const equipped = inventory.filter(item => item.equipped && item.armor && item.quantity !== 0);
  const staticBonuses = [...active, ...features].flatMap(owner => list(owner.bonuses).filter(Boolean));
  const classes = [sheet.characterClass, ...list(sheet.additionalClasses)].filter(Boolean);
  const featureLevels = new Map(features.map(feature => {
    const url = typeof feature.id === 'string' ? feature.id.match(/^(?:feat:res:)?class:(?:res:)?([^:]+)/)?.[1] : undefined;
    return [feature, url ? classes.find(item => item.url === url)?.level ?? sheet.level : sheet.level];
  }));
  const effectEntries = [
    { own: true, activeEffects: sheet.activeEffects },
    ...features, ...active
  ].flatMap(owner => list(owner.activeEffects).flatMap(effect => {
    if (!effect || effect.disabled || effect.effectTarget === 'target' || effect.aura?.applyToSelf === false) return [];
    return list(effect.changes).flatMap(change => {
      const [kind, key] = effectTarget(change?.key);
      if (!kind || !modes.has(change.mode)) return [];
      const unknownCondition = typeof change.condition === 'string' && change.condition.includes('self.armor') &&
        !Array.isArray(sheet.inventory);
      if (change.condition && !unknownCondition &&
          (typeof change.condition !== 'string' || !armorCondition(change.condition, equipped))) return [];
      const value = typeof change.value === 'string' ? change.value.trim() : null;
      const literal = value === null ? undefined : number(Number(value));
      const live = Boolean(change.condition) || literal === undefined;
      if (!live && !owner.own) return [];
      return [{ ...change, kind, key, literal, live, unknownCondition, classLevel: featureLevels.get(owner) ?? sheet.level }];
    });
  }));
  const cache = new Map();
  function resolve(key, calculation) {
    if (cache.has(key)) return cache.get(key);
    cache.set(key, NaN);
    const value = calculation();
    cache.set(key, value);
    return value;
  }

  function effectValue(effect, baseOnly) {
    if (effect.unknownCondition) return NaN;
    if (effect.literal !== undefined) return effect.literal;
    // ponytail: additive sheet formulas only. Unresolved target values stay
    // unknown; expand the evaluator if more TTG formula families are needed.
    const input = typeof effect.value === 'string' ? effect.value.trim().toLowerCase().replace(/\s+/g, '') : '';
    const token = /[+-]?(?:\d+|@(?:prof|classlevel|level|mod\.(?:str|dex|con|int|wis|cha)))/g;
    const terms = input.match(token);
    if (!terms || terms.join('') !== input || terms.slice(1).some(term => !/^[+-]/.test(term))) return NaN;
    return sum(terms.map(term => {
      const sign = term.startsWith('-') ? -1 : 1;
      const part = term.replace(/^[+-]/, '');
      if (part === '@prof') return sign * proficiency(baseOnly);
      if (part === '@level') return sign * signed(sheet.level);
      if (part === '@classlevel') return sign * signed(effect.classLevel);
      if (part.startsWith('@mod.')) {
        const key = Object.keys(abilities).find(ability => ability.startsWith(part.slice(5)));
        return sign * modifier(score(key, baseOnly));
      }
      return sign * Number(part);
    }));
  }

  function entries(targets, baseOnly) {
    const matching = bonus => targets.some(target => matches(bonus, target));
    const applicable = effectEntries.filter(entry => matching(entry) && (!entry.live || entry.mode === 'add'));
    return ordered([
      ...staticBonuses.filter(matching),
      ...applicable.filter(entry => !entry.live).map(entry => ({ ...entry, value: entry.literal })),
      ...applicable.filter(entry => entry.live)
        .map(entry => ({ ...entry, value: effectValue(entry, baseOnly) }))
    ]);
  }

  function custom(bonuses, baseOnly) {
    return sum(list(bonuses).map(bonus => {
      if (!bonus || bonus.disabled) return 0;
      if (bonus.kind === 'ability') return modifier(score(bonus.ability, baseOnly));
      if (bonus.kind === 'proficiency') return proficiency(baseOnly);
      if (bonus.kind === 'level') return signed(sheet.level);
      if (bonus.kind === 'classLevel') {
        const owner = classes.find(item => item.url === bonus.classUrl);
        return owner ? signed(owner.level) : 0;
      }
      return bonus.kind === 'flat' || bonus.kind === undefined ? signed(bonus.value) : NaN;
    }));
  }

  function score(key, baseOnly = false) {
    if (!Object.hasOwn(abilities, key)) return NaN;
    return resolve(`ability:${key}:${baseOnly}`, () => {
      const base = signed(sheet.abilities?.[key]);
      if (Number.isNaN(base)) return NaN;
      const bonus = baseOnly ? 0 : custom(sheet.abilityBonuses?.[key], true);
      return entries([['ability', key]], baseOnly).reduce(applyBonus, base + bonus);
    });
  }

  function proficiency(baseOnly = false) {
    return resolve(`proficiency:${baseOnly}`, () => {
      const base = signed(sheet.settings?.customProficiencyBase ?? (2 + Math.floor((signed(sheet.level) - 1) / 4)));
      const bonuses = list(sheet.settings?.customProficiencyBonuses).filter(bonus => bonus?.kind !== 'proficiency');
      return entries([['proficiency-bonus']], baseOnly).reduce(applyBonus, base + custom(bonuses, baseOnly));
    });
  }

  function armorClass() {
    const armor = sheet.armorClass;
    if (!armor || typeof armor !== 'object' || (!armor.custom && !Array.isArray(sheet.inventory))) return;
    const keys = Array.isArray(armor.abilities) ? armor.abilities :
      armor.custom && Object.hasOwn(armor, 'ability') ? (armor.ability ? [armor.ability] : []) : ['dexterity'];
    const mods = [...new Set(keys)].filter(key => armor.custom || key !== 'dexterity');
    let value = sum(mods.map(key => modifier(score(key)))) + custom(armor.bonuses) +
      sum(features.map(item => signed(item.modifiers?.armorClassBonus ?? 0)));
    const acBonuses = entries([['armor-class']]);
    value += sum(acBonuses.filter(bonus => (bonus.mode ?? 'add') === 'add' &&
      !active.some(item => list(item.bonuses).includes(bonus))).map(bonus => signed(bonus.value)));
    if (armor.custom) value += signed(armor.base);
    else {
      const dex = keys.includes('dexterity') ? modifier(score('dexterity')) : 0;
      const magic = item => active.includes(item) ? signed(item.armorClassBonus ?? 0) +
        sum(list(item.bonuses).filter(bonus => matches(bonus, ['armor-class']) &&
          (bonus.mode ?? 'add') === 'add').map(bonus => signed(bonus.value))) : 0;
      let body = 10 + dex;
      let shield = 0;
      for (const item of equipped) {
        const { baseArmorClass, dexterityMod } = item.armor;
        const base = signed(baseArmorClass) + magic(item);
        if (item.armor.shield) shield = Math.max(shield, base);
        else {
          const dexBonus = armor.dexLimit != null ? Math.min(dex, signed(armor.dexLimit)) :
            ({ none: 0, capped: Math.min(dex, 2), full: dex })[dexterityMod];
          body = Math.max(body, base + dexBonus);
        }
      }
      for (const effect of ordered(effectEntries.filter(entry =>
        entry.kind === 'armor-class' && entry.live && entry.mode !== 'add'))) {
        body = applyBonus(body, { ...effect, value: effectValue(effect) });
      }
      value += body + shield + sum(active.filter(item => !item.armor).map(magic));
    }
    return number(acBonuses.filter(bonus => (bonus.mode ?? 'add') !== 'add').reduce(applyBonus, value));
  }

  const stats = { abilities: {}, skills: {}, saves: {} };
  stats.proficiency = number(proficiency());
  for (const key of Object.keys(abilities)) {
    stats.abilities[key] = { score: number(score(key)), modifier: number(modifier(score(key))) };
  }
  const exhaustion = Math.min(6, Math.max(0, signed(sheet.health?.exhaustion ?? 0))) * 2;
  const skillRows = new Map(list(sheet.skills).map(row => [skillKey(row?.name), row]));
  for (const [key, [label]] of Object.entries(skills)) {
    const row = skillRows.get(key);
    if (!row) continue;
    const rank = Object.hasOwn(ranks, row.proficiency) ? ranks[row.proficiency] : NaN;
    const base = modifier(score(row.ability)) + (rank === 0 ? 0 : Math.floor(rank * proficiency())) + custom(row.bonuses);
    const total = entries([['skill', label], ['ability-check', row.ability], ['all-ability-checks']])
      .reduce(applyBonus, base) - exhaustion;
    const bonus = number(row.value) ?? number(total);
    stats.skills[key] = { bonus, passive: number(row.passiveValue) ?? number(10 + (bonus ?? NaN)) };
  }
  const legacy = Array.isArray(sheet.savingThrowProficiencies) &&
    sheet.savingThrowProficiencies.every(key => Object.hasOwn(abilities, key));
  const saves = new Map(list(sheet.savingThrows).map(row => [row?.key, row]));
  for (const key of Object.keys(abilities)) {
    const row = saves.get(key) ?? (legacy ? { ability: key, proficient: sheet.savingThrowProficiencies.includes(key) } : null);
    if (!row) continue;
    const rank = row.proficient === true ? proficiency() : row.proficient === false ? 0 : NaN;
    const base = modifier(score(row.ability ?? key)) + rank + custom(row.bonuses) + custom(sheet.commonSavingThrowBonuses);
    const total = entries([['saving-throw', key], ['all-saving-throws']]).reduce(applyBonus, base) - exhaustion;
    stats.saves[key] = { bonus: number(row.value) ?? number(total) };
  }
  const settings = sheet.settings;
  const initBase = signed(settings?.customInitiativeBase ?? modifier(score(settings?.initiativeAbility ?? 'dexterity')));
  const initCustom = Array.isArray(settings?.customInitiativeBonuses) ? custom(settings.customInitiativeBonuses) :
    signed(settings?.customInitiativeBonus ?? 0);
  const initiative = number(entries([['initiative']]).reduce(applyBonus, initBase + initCustom) - exhaustion);
  return { stats, armorClass: armorClass(), perception: stats.skills.perception?.passive, initiative };
}
