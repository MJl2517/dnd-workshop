import { statusIcons, statusRules } from './effects.mjs';
import { canTakeTurn, effectTiming, isDefeated } from './turns.mjs';

export function publicCombat(battle, readPortrait = () => null, publicKey = (_id, index) => String(index)) {
  if (!battle) return null;
  const options = battle.publicOptions ?? { playerHp: true, enemyNames: true };
  const current = battle.order[battle.turn];
  const owners = new Map(battle.order.map(fighter => [fighter.id, fighter]));
  const isVisible = fighter => fighter && !fighter.hidden &&
    (fighter.ownerId == null || owners.has(fighter.ownerId) && !owners.get(fighter.ownerId).hidden);
  const canIdentify = fighter => fighter.side !== 'enemy' || options.enemyNames || fighter.publicName;
  const actorLabel = fighter => isVisible(fighter) && canIdentify(fighter) ? fighter.name : '';
  const eligible = fighter => isVisible(fighter) && canTakeTurn(fighter);
  const next = battle.order.slice(battle.turn + 1).find(eligible) ??
    battle.order.slice(0, battle.turn).find(eligible);
  const previous = (battle.actedIds ?? []).map(id => owners.get(id))
    .find(fighter => fighter !== current && isVisible(fighter));
  const portraits = [];
  const slots = new Map();
  const keys = new Map();
  const fighters = battle.order.filter(isVisible).map((fighter, index) => {
    const { side } = fighter;
    const identity = canIdentify(fighter);
    let portrait;
    if (fighter.portraitId && identity) {
      const id = fighter.portraitId;
      if (!slots.has(id)) {
        const bytes = readPortrait(id);
        slots.set(id, bytes ? portraits.push(bytes) - 1 : undefined);
      }
      portrait = slots.get(id);
    }
    const key = publicKey(fighter.id, index);
    keys.set(fighter.id, key);
    return {
      key,
      name: identity ? fighter.name : 'Противник',
      side, initiative: fighter.initiative, current: fighter === current && eligible(current),
      condition: fighter.escaped ? 'Сбежал' : isDefeated(fighter) ? 'Повержен' : fighter.hp * 2 <= fighter.max ? 'Окровавлен' : '',
      effects: (fighter.effects ?? []).filter(effect => effect.visible).map(effect => {
        const status = effect.status;
        return {
          label: effect.label,
          ...effectTiming(battle, effect, actorLabel),
          ...(status && Object.hasOwn(statusIcons, status) ? { icon: statusIcons[status], hint: statusRules[status] } : {})
        };
      }),
      ...(portrait !== undefined ? { portrait } : {}),
      ...(options.armor && fighter.armor != null ? { armor: fighter.armor } : {}),
      ...(options.speeds && (fighter.speeds ?? fighter.block?.speeds) ? { speeds: fighter.speeds ?? fighter.block.speeds } : {}),
      ...(side === 'player' && options.playerHp ? { hp: fighter.hp, max: fighter.max, temp: fighter.temp ?? 0 } : {})
    };
  });
  const result = {
    round: battle.round,
    ...(eligible(current) && battle.clock ? { clock: battle.clock } : {}),
    fighters,
    previous: isVisible(previous) && current !== previous ? keys.get(previous.id) : null,
    current: eligible(current) ? keys.get(current.id) : null,
    next: next ? keys.get(next.id) : null
  };
  if (portraits.length) result.portraits = portraits;
  return result;
}
