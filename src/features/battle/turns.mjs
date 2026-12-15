import { integer } from '../../state/validation.mjs';

export const timerDefaults = { enabled: false, seconds: 60, skipNpc: false };
export const displayDefaults = { playerHp: true, enemyNames: true, armor: false, speeds: false };
export const battleDisplayOptions = (profile, battle = profile.battle) => ({
  ...displayDefaults, ...(profile.combatDisplay ?? battle?.publicOptions ?? profile.savedFights?.at(-1)?.publicOptions)
});
export const isDefeated = fighter => fighter.defeated ?? (fighter.side !== 'lair' && fighter.hp === 0);
export const canTakeTurn = fighter => Boolean(fighter && !isDefeated(fighter) && !fighter.escaped);

export function clearTurnHistory(battle) {
  delete battle.actedIds;
}

export function turnClock(battle, settings, now = Date.now()) {
  const active = battle.order[battle.turn];
  if (!settings?.enabled || !active) delete battle.clock;
  else if (settings.skipNpc && active.side !== 'player') battle.clock = { unlimited: true };
  else battle.clock = { deadline: now + settings.seconds * 1000 };
}

export function applyTimer(profile, type, fields, now = Date.now()) {
  const battle = profile.battle;
  if (type === 'battle-timer-settings') {
    if (!integer(fields?.seconds, 5, 900)) throw new Error('Укажите от 5 до 900 секунд.');
    profile.combatTimer = { enabled: fields.enabled === true, seconds: fields.seconds, skipNpc: fields.skipNpc === true };
    if (battle) turnClock(battle, profile.combatTimer, now);
  } else if (battle?.clock?.deadline != null) {
    battle.clock = { paused: Math.max(0, battle.clock.deadline - now) };
  } else if (battle?.clock?.paused != null) {
    battle.clock = { deadline: now + battle.clock.paused };
  }
}

export function moveTurn(battle, direction, mode = 'turn') {
  const size = battle.order.length;
  const at = (battle.round - 1) * size + battle.turn;
  if (mode === 'round' && direction < 0 && battle.round === 1) return false;
  let target = Math.max(0, mode === 'round' ? at + direction * size :
    mode === 'end' ? battle.round * size : at + direction);
  const first = battle.order.findIndex(canTakeTurn);
  if (first < 0) return false;
  const roundStart = Math.floor(target / size) * size;
  for (let skipped = 0; target >= 0 && !canTakeTurn(battle.order[target % size]) && skipped < size; skipped++) {
    target += direction;
  }
  if (mode === 'round' && (target < roundStart || target >= roundStart + size)) {
    target = roundStart + first;
  }
  if (target < 0) return false;
  if (target === at) return false;
  if (target > at && mode === 'turn' && canTakeTurn(battle.order[battle.turn])) {
    const id = battle.order[battle.turn].id;
    const history = battle.actedIds ?? [];
    battle.actedIds = [id, ...history.filter(previous => previous !== id)].slice(0, size);
  } else if (target < at) {
    clearTurnHistory(battle);
  }
  battle.forwardRound ??= battle.round;
  // Effects expire on their own boundary. Navigating backwards never revives one already removed.
  for (let position = at; position < target; position++) {
    const round = Math.floor(position / size) + 1;
    const index = position % size;
    const next = (index + 1) % size;
    expire(battle, 'end', round, battle.order[index].id);
    if (next === 0) {
      expire(battle, 'round', round + 1);
      if (round + 1 > battle.forwardRound) {
        tickLegacy(battle);
        battle.forwardRound = round + 1;
      }
    }
    expire(battle, 'start', round + (next === 0 ? 1 : 0), battle.order[next].id);
  }
  battle.round = Math.floor(target / size) + 1;
  battle.turn = target % size;
  return true;
}

function expire(battle, kind, round, actor) {
  for (const fighter of battle.order) {
    if (!fighter.effects?.length) continue;
    fighter.effects = fighter.effects.filter(effect => effect.boundary !== kind ||
      effect.endsRound > round || (kind !== 'round' && effect.anchorId !== actor));
  }
}

function tickLegacy(battle) {
  for (const fighter of battle.order) {
    if (!fighter.effects?.length) continue;
    for (const effect of fighter.effects) {
      if (!effect.boundary && effect.expiresIn != null) effect.expiresIn--;
    }
    fighter.effects = fighter.effects.filter(effect => effect.boundary || effect.expiresIn == null || effect.expiresIn > 0);
  }
}

export function effectEnd(battle, rounds, boundary, anchorId) {
  if (rounds == null) return { expiresIn: null };
  if (!integer(rounds, 1, 100)) throw new Error('Длительность от 1 до 100 раундов.');
  if (boundary === 'round') return { expiresIn: rounds, boundary, endsRound: battle.round + rounds };
  const index = battle.order.findIndex(fighter => fighter.id === anchorId);
  if (!['start', 'end'].includes(boundary) || index < 0) throw new Error('Выберите границу действия эффекта.');
  const ahead = boundary === 'start' ? index > battle.turn : index >= battle.turn;
  return { expiresIn: rounds, boundary, anchorId, endsRound: battle.round + rounds - Number(ahead) };
}

export function effectTiming(battle, effect, actorLabel = actor => actor.name) {
  if (effect.endsRound == null) return effect.expiresIn == null ? null :
    { remaining: effect.expiresIn, end: `начало раунда ${battle.round + effect.expiresIn}` };
  const anchor = battle.order.find(fighter => fighter.id === effect.anchorId);
  const actor = anchor && actorLabel(anchor);
  const name = actor ? ` · ${actor}` : '';
  const boundary = { round: 'начало раунда', start: `начало хода${name} · раунд`, end: `конец хода${name} · раунд` }[effect.boundary];
  return { remaining: Math.max(effect.boundary === 'round' ? 0 : 1, effect.endsRound - battle.round + Number(effect.boundary !== 'round')),
    end: `${boundary} ${effect.endsRound}` };
}
