import demo from '../../demo/campaigns.mjs';
import { integer, nonemptyText } from '../../state/validation.mjs';
import { rosterFor } from '../campaigns/content.mjs';
import { battleDisplayOptions, moveTurn, turnClock } from './turns.mjs';
import { syncHealthOutcome } from './effects.mjs';

export function applyBattleAction(campaign, profile, action) {
  const battle = profile.battle;
  switch (action.type) {
    case 'start': {
      const roster = rosterFor(demo, campaign, profile);
      if (battle || !roster.length || !Array.isArray(action.initiative) || action.initiative.length !== roster.length) break;
      if (!action.initiative.every(value => integer(value, -99, 99))) break;
      const order = roster.map(([name, role, , max, armor, side], id) => ({
        id, name, role, max, hp: max, armor, side, initiative: action.initiative[id]
      })).sort((a, b) => b.initiative - a.initiative || a.id - b.id);
      profile.battle = { round: 1, turn: 0, order, log: ['Бой начат.'] };
      if (profile.combatDisplay || profile.savedFights?.length) profile.battle.publicOptions = battleDisplayOptions(profile);
      turnClock(profile.battle, profile.combatTimer);
      return true;
    }
    case 'roster-add': {
      const roster = rosterFor(demo, campaign, profile);
      if (battle || roster.length >= 40 || !integer(action.initiative, -99, 99) ||
          !integer(action.max, 1, 9999) || !integer(action.armor, 0, 99) ||
          !['ally', 'enemy'].includes(action.side)) break;
      const name = nonemptyText(action.name, 60, true);
      profile.roster = [...roster, [name, action.side === 'ally' ? 'Союзник' : 'Противник',
        action.initiative, action.max, action.armor, action.side]];
      return true;
    }
    case 'roster-remove': {
      const roster = rosterFor(demo, campaign, profile);
      if (battle || !integer(action.index, 0, roster.length - 1)) break;
      profile.roster = roster.filter((_item, index) => index !== action.index);
      return true;
    }
    case 'advance':
    case 'retreat':
    case 'battle-round':
    case 'end-round':
      if (!battle) break;
      if (moveTurn(battle, action.type === 'retreat' || action.direction === -1 ? -1 : 1,
        action.type === 'battle-round' ? 'round' : action.type === 'end-round' ? 'end' : 'turn')) {
        turnClock(battle, profile.combatTimer);
        appendLog(battle, `Раунд ${battle.round} · ходит ${battle.order[battle.turn].name}.`);
      }
      return true;
    case 'hp': {
      if (!battle || !Number.isInteger(action.delta) || Math.abs(action.delta) > 999) break;
      const fighter = battle.order.find(item => item.id === action.id);
      if (!fighter || fighter.side === 'lair') break;
      if (action.temporary === true) {
        fighter.temp = Math.max(0, Math.min(9999, (fighter.temp ?? 0) + action.delta));
        return true;
      }
      const absorbed = action.delta < 0 ? Math.min(fighter.temp ?? 0, -action.delta) : 0;
      if (absorbed) {
        fighter.temp -= absorbed;
        appendLog(battle, `${fighter.name} · ${absorbed} урона поглощено временными ОЗ.`);
      }
      const hp = Math.min(fighter.max, Math.max(0, fighter.hp + action.delta + absorbed));
      if (hp !== fighter.hp) {
        fighter.hp = hp;
        syncHealthOutcome(battle, fighter);
        appendLog(battle, `${fighter.name} · ${hp} / ${fighter.max} ОЗ.`);
      }
      return true;
    }
    case 'reset':
      if (!battle) break;
      profile.battle = null;
      return true;
  }
  return false;
}

function appendLog(battle, entry) {
  battle.log.push(entry);
  if (battle.log.length > 60) battle.log.shift();
}
