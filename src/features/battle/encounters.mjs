import {diceFormula as hitDiceFormula} from '../../state/dice.mjs';
export {hitDiceFormula};
import { selection } from '../campaigns/context.mjs';
import { validMarks } from '../reference/inline.mjs';
import { hasCombatStats, readBlock, statSections } from '../bestiary/model.mjs';
import { integer, nonemptyText } from '../../state/validation.mjs';
import { applyTimer, battleDisplayOptions, canTakeTurn, clearTurnHistory, displayDefaults, turnClock } from './turns.mjs';
import { applyInitiativeExchanges, canExchange, initiativeModes, initiativeRoll, rollD20 } from './initiative.mjs';
import { battleExperience } from './experience.mjs';
import { addEffect, setOutcome, syncHealthOutcome } from './effects.mjs';
import { petsFor, readPet } from '../workshop/pets.mjs';
import { followsOwner, newPet, withPets } from './pet-order.mjs';

export const encounterActions = [
  'save-encounter', 'remove-encounter', 'launch-encounter', 'resume-fight', 'archive-fight', 'remove-fight',
  'update-fighter', 'add-fighter-effect', 'remove-fighter-effect', 'reroll-fighter', 'tie-fighter', 'battle-display-options',
  'add-fight-group', 'reroll-fighter-group', 'battle-set-active', 'battle-timer-settings', 'battle-clock-toggle',
  'battle-fighter-outcome', 'battle-exchange', 'complete-fight', 'battle-reorder',
  'add-battle-pet', 'remove-battle-pet', 'remove-combatant', 'remove-completed', 'battle-ttg-portrait', 'battle-ttg-speed', 'reinforce-encounter'
];

export const conditions = [
  'Бессознательный', 'Захваченный', 'Испуганный', 'Истощение', 'Недееспособный', 'Невидимый',
  'Оглохший', 'Окаменевший', 'Опутанный', 'Ослеплённый', 'Отравленный', 'Очарованный',
  'Парализованный', 'Распластанный', 'Ошеломлённый', 'Концентрация', 'Схваченный'
];

const limitFighters = 100;

function number(value, min, max, label) {
  if (!integer(value, min, max)) throw new Error(`Проверьте поле «${label}».`);
  return value;
}

function readGroup(group) {
  if (!group || typeof group !== 'object') throw new Error('Проверьте параметры участника.');
  const block = readBlock(group.block ?? {});
  const raw = group.block ?? {};
  if (['srd', 'ttg', 'homebrew'].includes(raw.source)) block.source = raw.source;
  if (raw.source === 'ttg' && raw.marks) {
    block.marks = Object.fromEntries(Object.keys(statSections).map(key => [key, validMarks(block[key], raw.marks[key])]));
  }
  if (typeof raw.id === 'string') block.id = nonemptyText(raw.id, 200);
  if (typeof raw.book === 'string') block.book = nonemptyText(raw.book, 28);
  if (integer(raw.page, 1, 1000)) block.page = raw.page;
  if (!hasCombatStats(block)) throw new Error('Для участия укажите КД и максимальные ОЗ.');
  if (!['enemy', 'ally', 'player'].includes(group.side)) throw new Error('Выберите сторону.');
  const initiative = group.initiative == null ? null : number(group.initiative, -99, 99, 'Инициатива');
  const hpMode = ['fixed', 'random'].includes(group.hpMode) ? group.hpMode : 'average';
  const hpFixed = hpMode === 'fixed' ? number(group.hpFixed, 1, 9999, 'ОЗ участника') : null;
  return {
    block, side: group.side,
    ...(group.portraitId ? { portraitId: group.portraitId } : {}),
    quantity: number(group.quantity, 1, 40, 'Количество'),
    initiative, grouped: group.grouped === true, hidden: group.hidden === true,
    ...(hpMode !== 'average' ? { hpMode, hpFixed } : {}),
    ...(group.alert === true && group.side === 'player' ? { alert: true } : {}),
    ...(group.side === 'player' && typeof group.memberId === 'string' ? { memberId: nonemptyText(group.memberId, 90) } : {}),
    advantage: group.advantage === 'advantage' || group.advantage === 'disadvantage' ? group.advantage : 'normal'
  };
}

export function readEncounter(fields) {
  if (!fields || !Array.isArray(fields.groups) || fields.groups.length > limitFighters ||
      !Array.isArray(fields.levels) || fields.levels.length > 40) throw new Error('Проверьте состав энкаунтера.');
  const groups = fields.groups.map(readGroup);
  if (groups.reduce((sum, group) => sum + group.quantity, 0) > limitFighters) throw new Error('В бою может быть до 100 участников.');
  const difficulty = number(fields.difficulty ?? 1, 0, 2, 'Целевой бюджет');
  const lair = typeof fields.lair?.name === 'string' && fields.lair.name.trim() ? {
    name: nonemptyText(fields.lair.name, 120, true), notes: nonemptyText(fields.lair.notes ?? '', 12000),
    initiative: number(fields.lair.initiative ?? 20, -99, 99, 'Инициатива логова'), visible: fields.lair.visible === true
  } : null;
  if (lair && groups.reduce((sum, group) => sum + group.quantity, 0) >= limitFighters) throw new Error('Логово занимает одну позицию в инициативе.');
  return {
    name: nonemptyText(fields.name, 120, true), notes: nonemptyText(fields.notes ?? '', 12000),
    groups, levels: fields.levels.map(level => number(level, 1, 20, 'Уровень')), difficulty, ruleset: 'dnd-2024',
    ...(lair ? { lair } : {})
  };
}

function bonus(block) {
  return block.initiativeMod ?? Math.floor(((block.abilities?.dex ?? 10) - 10) / 2);
}

function initiativeFor(group, roll) {
  return initiativeRoll(bonus(group.block), group.advantage, group.alwaysReady, roll);
}

function hitPoints(group, { rollHp = Math.random, preview, rollMonsters } = {}) {
  if (group.hpMode === 'fixed') return group.hpFixed;
  if (preview || (group.hpMode !== 'random' && !(rollMonsters && group.side !== 'player'))) return group.block.hp;
  const dice = hitDiceFormula(group.block.hitDice);
  if (!dice) return group.block.hp;
  let total = dice.modifier;
  for (let die = 0; die < dice.count; die++) total += Math.floor(rollHp() * dice.sides) + 1;
  return Math.max(1, Math.min(9999, total));
}

export function startEncounter(encounter, roll = rollD20, entries, profile, options) {
  if (!encounter.groups.length) throw new Error('Добавьте участников.');
  const rows = encounter.groups.flatMap(saved => {
    const hero = profile?.partyDetails?.[saved.memberId];
    const traits = hero?.initiative;
    const dex = hero?.stats?.abilities?.dexterity?.modifier;
    const block = saved.side === 'player' ? {
      ...saved.block, initiativeMod: traits?.modifier ?? traits?.sourceModifier ?? dex ?? saved.block.initiativeMod
    } : saved.block;
    const group = { ...saved, block, alert: traits?.alert ?? saved.alert, alwaysReady: traits?.alwaysReady === true,
      portraitId: saved.portraitId ?? hero?.portraitId };
    const shared = group.grouped && !entries && group.initiative == null ? initiativeFor(group, roll) : null;
    const initiativeGroup = group.grouped ? crypto.randomUUID() : null;
    return Array.from({ length: group.quantity }, (_value, index) => {
      const { block } = group;
      const hp = hitPoints(group, options);
      const rolled = !entries && group.initiative == null ? shared ?? initiativeFor(group, roll) : null;
      return {
        name: group.quantity > 1 ? `${block.name} ${index + 1}` : block.name,
        role: group.side === 'player' ? 'Герой' : group.side === 'ally' ? 'Союзник' : 'Противник',
        side: group.side, max: hp, hp, temp: 0, armor: block.armor, speeds: block.speeds,
        initiative: entries ? 0 : group.initiative ?? rolled.total, bonus: bonus(block), effects: [],
        initiativeMode: group.advantage,
        ...(options?.preview && group.initiative != null ? { initiativeFixed: true } : {}),
        ...(rolled ? { lastInitiativeRoll: rolled } : {}),
        ...(group.memberId ? { memberId: group.memberId } : {}),
        ...(initiativeGroup ? { initiativeGroup } : {}),
        ...(group.alert ? { alert: true } : {}),
        ...(group.alwaysReady ? { alwaysReady: true } : {}),
        ...(group.portraitId ? { portraitId: group.portraitId } : {}),
        hidden: group.hidden, block: structuredClone(block)
      };
    });
  });
  if (encounter.lair) rows.push({ name: encounter.lair.name, role: 'Логово', side: 'lair',
    initiative: encounter.lair.initiative, bonus: -100, effects: [], notes: encounter.lair.notes, hidden: !encounter.lair.visible });
  const followers = [], independent = [];
  rows.forEach((fighter, id) => {
    for (const pet of petsFor(profile, fighter.memberId)) {
      if (pet.participates === false) continue;
      const actor = newPet({ ...fighter, id }, pet, rows.length + independent.length, roll, !!entries);
      if (pet.independent) independent.push(actor);
      else followers.push(actor);
    }
  });
  rows.push(...independent);
  if (entries) {
    if (!Array.isArray(entries) || entries.length !== rows.length || new Set(entries.map(row => row?.id)).size !== rows.length) {
      throw new Error('Состав заготовки изменился. Откройте инициативу снова.');
    }
    for (const item of entries) {
      const row = rows[number(item.id, 0, rows.length - 1, 'Участник')];
      row.initiative = number(item.initiative, -99, 99, 'Инициатива');
      if (typeof item.mode === 'string' && Object.hasOwn(initiativeModes, item.mode)) row.initiativeMode = item.mode;
      if (item.roll) {
        const { dice, repeated } = item.roll;
        const count = ['advantage', 'disadvantage'].includes(row.initiativeMode) ? 2 : 1;
        if (!Array.isArray(dice) || dice.length !== count || !dice.every(value => integer(value, 1, 20)) ||
            (repeated !== null && !integer(repeated, 1, 20))) throw new Error('Проверьте выпавшие кубики.');
        const values = [...dice, ...(repeated === null ? [] : [repeated])];
        const actual = initiativeRoll(row.bonus, row.initiativeMode, row.alwaysReady, () => values.shift());
        if (values.length || actual.total !== row.initiative) throw new Error('Итог инициативы расходится с броском.');
        row.lastInitiativeRoll = actual;
      }
    }
  }
  const primary = rows.map((fighter, id) => ({ ...fighter, id }));
  if (options?.exchanges !== undefined) applyInitiativeExchanges(primary, options.exchanges);
  primary.sort((a, b) => b.initiative - a.initiative || b.bonus - a.bonus || a.id - b.id);
  let nextId = rows.length;
  const pets = followers.map(pet => ({ ...pet, id: nextId++ }));
  if (nextId > limitFighters) throw new Error('В бою может быть до 100 участников вместе с питомцами.');
  const order = withPets([...primary, ...pets]);
  return {
    id: crypto.randomUUID(), title: encounter.name, encounterId: encounter.id ?? null, ruleset: 'dnd-2024',
    round: 1, turn: 0, order, log: ['Бой начат.'],
    publicOptions: battleDisplayOptions(profile ?? {}),
    ...(options?.exchanges !== undefined ? { initiativePrepared: true } : {})
  };
}

function archiveCurrent(profile) {
  if (!profile.battle) return;
  const stored = profile.savedFights ??= [];
  if (stored.length >= 100) throw new Error('В кампании уже 100 сохранённых боёв.');
  const old = profile.battle;
  stored.push({ ...old, id: old.id ?? crypto.randomUUID(), title: old.title ?? 'Прежний бой' });
  profile.battle = null;
}

function keepTurn(battle, update) {
  const acting = battle.order[battle.turn].id;
  update();
  battle.order = withPets(battle.order);
  battle.turn = battle.order.findIndex(fighter => fighter.id === acting);
}

function allocateFighters(battle, count) {
  const max = Math.max(...battle.order.map(item => item.id));
  const first = Math.max(max + 1, battle.nextFighterId ?? 0);
  battle.nextFighterId = first + count;
  return first;
}

function setInitiative(battle, fighter, initiative) {
  keepTurn(battle, () => {
    battle.order.splice(battle.order.indexOf(fighter), 1);
    fighter.initiative = initiative;
    const position = battle.order.findIndex(row => !followsOwner(row) && (row.initiative < initiative ||
      (row.initiative === initiative && (row.bonus ?? 0) < (fighter.bonus ?? 0))));
    battle.order.splice(position === -1 ? battle.order.length : position, 0, fighter);
  });
}

export function applyEncounterAction(state, action) {
  const { campaign } = selection(state);
  if (!campaign || campaign.id !== action.campaignId) throw new Error('Выберите текущую кампанию.');
  const profile = state.profiles[campaign.id];
  const { type, id } = action;
  if (['save-encounter', 'remove-encounter', 'launch-encounter'].includes(type)) {
    const entries = profile.encounters ??= [];
    const index = entries.findIndex(entry => entry.id === id);
    if (type === 'save-encounter') {
      const entry = readEncounter(action.fields);
      if (id === null && entries.length < 100) {
        entry.id = crypto.randomUUID();
        entries.push(entry);
      } else if (index >= 0) {
        entry.id = id;
        entries[index] = entry;
      } else throw new Error('Шаблон недоступен или достигнут лимит в 100 шаблонов.');
      return entry.id;
    }
    if (index < 0) throw new Error('Шаблон недоступен в текущей кампании.');
    if (type === 'remove-encounter') entries.splice(index, 1);
    else {
      if (action.exchanges !== undefined && !Array.isArray(action.entries)) throw new Error('Подготовьте инициативу перед обменом.');
      const battle = startEncounter(entries[index], rollD20, action.entries, profile,
        { rollMonsters: action.rollMonsters === true, exchanges: action.exchanges });
      turnClock(battle, profile.combatTimer);
      archiveCurrent(profile);
      profile.battle = battle;
      if (profile.combatDisplay) battle.publicOptions = battleDisplayOptions(profile, battle);
    }
    return;
  }
  if (type === 'battle-timer-settings' || type === 'battle-clock-toggle') {
    applyTimer(profile, type, action.fields);
    return;
  }
  if (type === 'archive-fight') return archiveCurrent(profile);
  if(type==='remove-completed') {
    const index=profile.completedFights?.findIndex(row=>row.id===id)??-1;
    if(index<0) throw new Error('Результат недоступен в этой кампании.');
    profile.completedFights.splice(index,1);
    return;
  }
  if (type === 'resume-fight' || type === 'remove-fight') {
    const saved = profile.savedFights ??= [];
    const index = saved.findIndex(item => item.id === id);
    if (index < 0) throw new Error('Сохранённый бой недоступен в этой кампании.');
    const [battle] = saved.splice(index, 1);
    if (type === 'resume-fight') {
      archiveCurrent(profile);
      profile.battle = battle;
      if (profile.combatDisplay) battle.publicOptions = battleDisplayOptions(profile, battle);
      if (battle.clock?.paused == null && (battle.clock || profile.combatTimer?.enabled)) turnClock(battle, profile.combatTimer);
    }
    return;
  }

  if (type === 'battle-display-options') {
    profile.combatDisplay = Object.fromEntries(Object.keys(displayDefaults).map(key => [key, action.fields?.[key] === true]));
    if (profile.battle) profile.battle.publicOptions = { ...profile.combatDisplay };
    return;
  }
  const battle = profile.battle;
  if (!battle) throw new Error('Выберите активный бой.');
  if (type === 'complete-fight') {
    const xp = battleExperience(battle, action.fields);
    const completed = profile.completedFights ??= [];
    if (completed.length >= 100) throw new Error('В кампании уже 100 завершённых боёв.');
    const { clock, ...snapshot } = battle;
    completed.push({ ...snapshot, id: battle.id ?? crypto.randomUUID(), title: battle.title ?? 'Бой', xp, endedAt: new Date().toISOString() });
    profile.battle = null;
    return xp;
  }
  if (type === 'add-fight-group' || type === 'reinforce-encounter') {
    const groups = type === 'add-fight-group' ? [readGroup(action.group ?? {})] :
      profile.encounters?.find(template => template.id === id)?.groups.filter(group => group.side !== 'player');
    const count = groups?.reduce((sum, group) => sum + group.quantity, 0);
    if (!count) throw new Error('В заготовке нет противников или союзников для подкрепления.');
    if (battle.order.length + count > limitFighters) throw new Error('В бою может быть до 100 участников.');
    // Keep numeric per-fight IDs readable by the previous Workshop release.
    const first = allocateFighters(battle, count);
    const arrivals = startEncounter({ groups }).order.map((item, index) => ({ ...item, id: first + index }));
    keepTurn(battle, () => {
      for (const item of arrivals) {
        const index = battle.order.findIndex(row => !followsOwner(row) && row.initiative < item.initiative);
        battle.order.splice(index < 0 ? battle.order.length : index, 0, item);
      }
    });
    return;
  }
  const fighter = battle.order.find(item => item.id === id);
  if (!fighter) throw new Error('Участник недоступен.');
  if(type==='remove-combatant') {
    if((battle.id??null)!==action.battleId || fighter.ownerId!=null) throw new Error('Выберите участника текущего боя.');
    const removed=new Set([id,...battle.order.filter(row=>row.ownerId===id).map(row=>row.id)]);
    const order=battle.order.filter(row=>!removed.has(row.id));
    if(!order.some(row=>row.side!=='lair')) throw new Error('Чтобы убрать последнего участника, завершите бой или сохраните его и удалите из списка боёв.');
    const acting=battle.order[battle.turn];
    if(removed.has(acting.id)) {
      const after=[...battle.order.slice(battle.turn+1),...battle.order.slice(0,battle.turn)];
      const next=after.find(row=>!removed.has(row.id)&&canTakeTurn(row))??order[0];
      battle.turn=battle.order.indexOf(next);
      turnClock(battle,profile.combatTimer);
    }
    keepTurn(battle,()=>{
      battle.order=order;
      if(battle.actedIds) battle.actedIds=battle.actedIds.filter(key=>!removed.has(key));
      for(const row of order) if(row.effects) row.effects=row.effects.filter(effect=>!removed.has(effect.anchorId));
    });
    return;
  }
  if (type === 'battle-ttg-portrait') {
    if ((battle.id ?? null) !== action.battleId || fighter.block?.source !== 'ttg' || fighter.portraitId ||
        typeof action.fields?.portraitId !== 'string') {
      throw new Error('Участник уже получил портрет или сменился.');
    }
    fighter.portraitId = action.fields.portraitId;
  } else if (type === 'battle-ttg-speed') {
    if ((battle.id ?? null) !== action.battleId || fighter.block?.source !== 'ttg' || (fighter.speeds ?? fighter.block.speeds)) {
      throw new Error('Скорость уже указана или участник сменился.');
    }
    fighter.speeds = nonemptyText(action.fields?.speeds, 1200, true);
  } else if (type === 'add-battle-pet') {
    if (fighter.side !== 'player' || fighter.ownerId != null) throw new Error('Выберите игрового персонажа.');
    if (battle.order.length >= limitFighters || battle.order.filter(item => item.ownerId === id).length >= 12) {
      throw new Error('Достигнут лимит участников или питомцев.');
    }
    const next = allocateFighters(battle, 1);
    const pet = newPet(fighter, readPet(action.fields), next);
    keepTurn(battle, () => battle.order.push(pet));
    if (pet.independent) setInitiative(battle, pet, pet.initiative);
  } else if (type === 'remove-battle-pet') {
    if (fighter.ownerId == null) throw new Error('Выберите питомца.');
    if (battle.order[battle.turn].id === id) {
      battle.turn = battle.order.findIndex(item => item.id === fighter.ownerId);
      turnClock(battle, profile.combatTimer);
    }
    keepTurn(battle, () => {
      battle.order = battle.order.filter(item => item.id !== id);
      for (const item of battle.order) if (item.effects) item.effects = item.effects.filter(effect => effect.anchorId !== id);
    });
  } else if (type === 'battle-set-active') {
    if (!canTakeTurn(fighter)) return;
    const selected = battle.order.indexOf(fighter);
    if (selected !== battle.turn) {
      battle.turn = selected;
      clearTurnHistory(battle);
      turnClock(battle, profile.combatTimer);
    }
  } else if (type === 'battle-fighter-outcome') {
    if (!['active', 'defeated', 'escaped'].includes(action.value)) throw new Error('Проверьте исход.');
    setOutcome(battle, fighter, action.value);
  } else if (type === 'battle-exchange') {
    const other = battle.order.find(item => item.id === action.otherId);
    if (battle.initiativePrepared || battle.round !== 1 || !canExchange(fighter, other)) {
      throw new Error('Обмен доступен Бдительному один раз в первом раунде с дееспособным союзником.');
    }
    const initiative = fighter.initiative;
    setInitiative(battle, fighter, other.initiative);
    setInitiative(battle, other, initiative);
    fighter.alertUsed = true;
  } else if (type === 'update-fighter') {
    const fields = action.fields ?? {};
    if (fields.portraitId) fighter.portraitId = fields.portraitId;
    else if (fields.portraitId === '') delete fighter.portraitId;
    if (fields.hidden != null) fighter.hidden = fields.hidden === true;
    if (fields.publicName != null) fighter.publicName = fields.publicName === true;
    if (fields.alert != null && fighter.side === 'player') fighter.alert = fields.alert === true;
    if (fields.name != null) fighter.name = nonemptyText(fields.name, 120, true);
    if (fields.armor != null) fighter.armor = number(fields.armor, 0, 99, 'КД');
    if (fields.max != null) fighter.max = number(fields.max, 1, 9999, 'Максимальные ОЗ');
    if (fields.hp != null) fighter.hp = number(fields.hp, 0, 9999, 'Текущие ОЗ');
    if (fighter.side !== 'lair') fighter.hp = Math.min(fighter.hp, fighter.max);
    if (fields.hp != null) syncHealthOutcome(battle, fighter);
    if (fields.temp != null) fighter.temp = number(fields.temp, 0, 9999, 'Временные ОЗ');
    if (fields.speeds != null) fighter.speeds = nonemptyText(fields.speeds, 1200);
    if (fields.initiative != null && fields.initiative !== fighter.initiative) {
      if (followsOwner(fighter)) throw new Error('Питомец использует инициативу хозяина.');
      setInitiative(battle, fighter, number(fields.initiative, -99, 99, 'Инициатива'));
      delete fighter.lastInitiativeRoll;
    }
  } else if (type === 'reroll-fighter' || type === 'reroll-fighter-group') {
    if (fighter.side === 'lair' || followsOwner(fighter)) throw new Error('У этого участника нет отдельного броска инициативы.');
    const roll = initiativeRoll(0, action.mode, fighter.alwaysReady);
    const group = type === 'reroll-fighter-group' && fighter.initiativeGroup
      ? battle.order.filter(item => item.initiativeGroup === fighter.initiativeGroup) : [fighter];
    for (const item of group) {
      const total = roll.applied + (item.bonus ?? 0);
      setInitiative(battle, item, total);
      item.lastInitiativeRoll = { ...roll, total };
    }
  } else if (type === 'tie-fighter' || type === 'battle-reorder') {
    const primary = battle.order.filter(item => !followsOwner(item));
    const other = primary[primary.indexOf(fighter) + number(action.direction, -1, 1, 'Направление')];
    if (followsOwner(fighter) || !other || type === 'tie-fighter' && other.initiative !== fighter.initiative) {
      throw new Error('Проверьте позицию в порядке.');
    }
    const index = battle.order.indexOf(fighter);
    const to = battle.order.indexOf(other);
    keepTurn(battle, () => { [battle.order[index], battle.order[to]] = [battle.order[to], battle.order[index]]; });
  } else if (type === 'add-fighter-effect') {
    addEffect(battle, fighter, action);
  } else if (type === 'remove-fighter-effect') {
    fighter.effects = (fighter.effects ?? []).filter(effect => effect.id !== action.effectId);
  }
}
