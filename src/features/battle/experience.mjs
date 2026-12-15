import { creatureXp } from '../bestiary/model.mjs';
import { integer } from '../../state/validation.mjs';
import { isDefeated } from './turns.mjs';

export function battleExperience(battle, options = {}) {
  const { defeatedXp = true, escapedXp = 'none', pool = null, adjustment = 0, allies = [] } = options;
  if (!['none', 'half', 'full'].includes(escapedXp) || pool != null && !integer(pool, 0, 2000000) ||
      !integer(adjustment, -2000000, 2000000) || !Array.isArray(allies) || allies.length > 100) {
    throw new Error('Проверьте параметры опыта.');
  }
  const enemies = battle.order.filter(fighter => fighter.side === 'enemy');
  const defeated = enemies.filter(fighter => !fighter.escaped && isDefeated(fighter));
  const escaped = enemies.filter(fighter => fighter.escaped);
  let unknown = 0;
  let earned = 0;
  for (const fighter of [...(defeatedXp ? defeated : []), ...(escapedXp === 'none' ? [] : escaped)]) {
    const xp = fighter.block ? creatureXp(fighter.block) : null;
    if (xp === null) unknown++;
    else earned += fighter.escaped && escapedXp === 'half' ? Math.floor(xp / 2) : xp;
  }
  const players = battle.order.filter(fighter => fighter.side === 'player').length;
  const selected = new Set(allies);
  const allyCount = battle.order.filter(fighter => fighter.side === 'ally' && fighter.ownerId == null && selected.has(fighter.id)).length;
  const total = Math.max(0, (pool ?? earned) + adjustment);
  const recipients = players + allyCount;
  return { total, share: recipients ? Math.floor(total / recipients) : null,
    unknown: pool == null ? unknown : 0, players, allyCount, defeated: defeated.length, escaped: escaped.length };
}
