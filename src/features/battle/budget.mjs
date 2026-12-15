import { creatureXp } from '../bestiary/model.mjs';

// SRD 5.2.1, Combat Encounters: budgets per character, summed for a mixed-level group.
const perLevel = [
  [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
  [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
  [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
  [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000]
];
export const difficultyNames = ['Низкая', 'Умеренная', 'Высокая'];

export function encounterBudget(levels, groups) {
  const budgets = [0, 0, 0];
  for (const level of levels) {
    const row = Number.isInteger(level) && perLevel[level - 1];
    if (!row) throw new Error('Укажите уровни персонажей от 1 до 20.');
    row.forEach((value, index) => { budgets[index] += value; });
  }
  let xp = 0;
  let unknown = 0;
  let enemies = 0;
  for (const group of groups) {
    if (group.side !== 'enemy') continue;
    enemies += group.quantity;
    const value = creatureXp(group.block);
    if (value === null) unknown += group.quantity;
    else xp += value * group.quantity;
  }
  // The chosen difficulty is a spending ceiling, including the exact boundary.
  const tier = budgets.findIndex(ceiling => xp <= ceiling);
  const difficulty = !levels.length || unknown ? 'Мало данных' : !enemies ? 'Нет противников' :
    tier === -1 ? 'Выше высокого бюджета' : difficultyNames[tier];
  return { budgets, xp, unknown, enemies, difficulty };
}
