import { integer } from './validation.mjs';

export function diceFormula(value) {
  if (typeof value !== 'string' || value.length > 80) return null;
  const shape = /^\s*(\d+)\s*[dkк]\s*(\d+)(?:\s*([+\-−])\s*(\d+))?\s*$/i.exec(value);
  if (!shape) return null;
  const [, dice, faces, sign, bonus = '0'] = shape;
  const [count, sides, modifier] = [Number(dice), Number(faces), Number(bonus) * (sign === '-' || sign === '−' ? -1 : 1)];
  return integer(count, 1, 100) && integer(sides, 2, 100) && integer(modifier, -9999, 9999) ?
    { count, sides, modifier } : null;
}
