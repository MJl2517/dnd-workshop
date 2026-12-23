import {trinkets} from './trinkets.mjs';

export const coins=[
  {cr:'0–4',n:3,sides:6,mult:1,avg:10,unit:'зм'},
  {cr:'5–10',n:2,sides:8,mult:10,avg:90,unit:'зм'},
  {cr:'11–16',n:2,sides:10,mult:10,avg:110,unit:'пм'},
  {cr:'17+',n:2,sides:8,mult:100,avg:900,unit:'пм'}
];
const die=(sides,random)=>1+Math.floor(random()*sides);

export function individual(cr,count,average,random=Math.random){
  const row=coins[cr];
  if(!row||!Number.isSafeInteger(count)||count<1||count>Math.floor(Number.MAX_SAFE_INTEGER/(row.n*row.sides*row.mult)))
    throw Error('Укажите целое число существ от 1 в пределах точного расчёта.');
  const dice=average?[]:Array.from({length:row.n},()=>die(row.sides,random));
  const each=average?row.avg:dice.reduce((a,b)=>a+b)*row.mult;
  return {dice,each,total:each*count,unit:row.unit};
}

export function trinket(random=Math.random){
  const value=die(100,random);
  return {value,name:trinkets[value-1]};
}

// Inclusive d20 cutoffs: normal/cold, calm/light wind, dry/light precipitation.
// Only the first row is the unmodified table.
export const climates={
  base:['Без поправки',[14,17],[12,17],[12,17],'дождь или снег'],
  jungle:['Джунгли',[14,15],[15,19],[5,13],'дождь'],
  desert:['Пустыня',[11,13],[9,16],[19,20],'дождь'],
  arctic:['Арктика',[11,19],[7,14],[10,16],'снег'],
  coast:['Побережье',[14,17],[6,14],[10,16],'дождь или снег'],
  forest:['Лес',[15,18],[15,19],[10,17],'дождь или снег'],
  grassland:['Луг',[14,17],[9,16],[12,18],'дождь или снег'],
  hills:['Холмы',[14,18],[8,16],[11,17],'дождь или снег'],
  mountains:['Горы',[11,18],[6,13],[9,15],'дождь или снег'],
  swamp:['Болото',[14,16],[16,19],[7,15],'дождь'],
  underground:['Подземье',[18,19],[18,20],[20,20],'осадки'],
  water:['Открытая вода',[15,18],[5,13],[10,16],'дождь или снег']
};
export function weather(key='base',random=Math.random){
  const [,temp,wind,rain,type]=climates[key];
  const dice=Array.from({length:3},()=>die(20,random));
  const band=(value,[first,second])=>value<=first?0:value<=second?1:2;
  const shift=band(dice[0],temp);
  const delta=shift?die(4,random):0;
  const temperature=shift?(shift===1?'Холоднее':'Теплее')+' на '+delta*10+' °F (≈ '+Math.round(delta*50/9)+' °C)':'Нормальная для времени года';
  const breeze=['Нет','Лёгкий','Сильный'][band(dice[1],wind)];
  const precipitation=['Нет','Лёгкий '+type,'Сильный '+type][band(dice[2],rain)];
  return {dice,delta,temperature,breeze,precipitation};
}
