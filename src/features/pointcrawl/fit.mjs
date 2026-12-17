import {difference} from '../../vendor/polyclip.mjs';
import {polygon} from './graph.mjs';
import {overlappingNeighbors} from './geometry.mjs';

const ring=points=>[points.map(p=>[p.x,p.y])];

// Only the new outline is cut. Preserve the click history for Backspace.
export function fitRegion(points,map) {
  polygon(points,map);
  const neighbors=overlappingNeighbors(points,map.regions);
  if(!neighbors.length) return points;
  let pieces;
  try {
    pieces=difference(ring(points),...neighbors.map(row=>ring(row.points)));
  } catch {
    throw new Error('Не удалось совместить границы. Измените последнюю вершину.');
  }
  if(!pieces.length) throw new Error('Весь контур занят. Добавьте точки за пределами соседних регионов.');
  if(pieces.length>1) throw new Error('Получилось несколько отдельных областей. Обведите их по одной.');
  if(pieces[0].length>1) throw new Error('Внутри остался целый регион. Проведите контур через его границу.');
  const result=pieces[0][0].slice(0,-1).map(([x,y])=>({x,y}));
  if(result.length>150) throw new Error('После подгонки больше 150 вершин. Разделите область.');
  return polygon(result,map);
}
