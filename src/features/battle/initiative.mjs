import { canTakeTurn } from './turns.mjs';

export const rollD20 = () => Math.floor(Math.random() * 20) + 1;
export const initiativeModes = { normal: 'Обычный', advantage: 'Преимущество', disadvantage: 'Помеха' };

export function initiativeRoll(bonus, mode, alwaysReady, roll = rollD20) {
  const dice = [roll()];
  if (mode === 'advantage' || mode === 'disadvantage') dice.push(roll());
  const selected = mode === 'advantage' ? Math.max(...dice) : Math.min(...dice);
  const repeated = alwaysReady && selected <= 9 ? roll() : null;
  const applied = repeated ?? selected;
  return { total: applied + bonus, dice, selected, repeated, applied };
}

export function canExchange(source, target) {
  const eligible = fighter => canTakeTurn(fighter) && fighter.ownerId == null &&
    !fighter.effects?.some(effect => effect.status === 'Недееспособный');
  return source !== target && source?.side === 'player' && source.alert && !source.alertUsed &&
    eligible(source) && eligible(target) && ['player', 'ally'].includes(target.side);
}

export function applyInitiativeExchanges(rows, exchanges) {
  if (!Array.isArray(exchanges) || exchanges.length > rows.length) throw new Error('Проверьте обмены инициативой.');
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const pair of exchanges) {
    const source = byId.get(pair?.source);
    const target = byId.get(pair?.target);
    if (!canExchange(source, target)) throw new Error('Обмен доступен Бдительному один раз с дееспособным союзником.');
    [source.initiative, target.initiative] = [target.initiative, source.initiative];
    source.alertUsed = true;
  }
}
