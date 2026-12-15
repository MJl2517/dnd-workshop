// Travel arithmetic follows the local MJl Pointcrawl 1.0.25 rules (3ed8f28).
export const paceNames = { slow:'Медленный', normal:'Обычный', fast:'Быстрый' };
const factors = { slow:1.5, normal:1, fast:.75 };
const paces = Object.keys(factors);
const terrainData = {
  arctic:['Арктика','fast',10,10,20,'6к6 × 10'],
  coast:['Побережье','normal',5,15,10,'2к10 × 10'],
  desert:['Пустыня','normal',10,10,20,'6к6 × 10'],
  forest:['Лес','normal',15,15,10,'2к8 × 10'],
  grassland:['Луг','fast',5,15,15,'6к6 × 10'],
  hills:['Холмы','normal',10,15,15,'2к10 × 10'],
  mountains:['Горы','slow',15,20,20,'4к10 × 10'],
  swamp:['Болото','slow',15,20,10,'2к8 × 10'],
  underground:['Подземье','normal',10,20,20,'2к6 × 10'],
  city:['Город','normal',15,15,20,'2к6 × 10'],
  water:['Вода','normal',10,15,15,'6к6 × 10']
};
export const terrains = Object.fromEntries(Object.entries(terrainData).map(([key,[name,maxPace,navigation,search,forage,detection]]) =>
  [key,{name,maxPace,navigation,search,forage,detection}]));
export const HOUR = 3600;
export const WALK_LIMIT = 8*HOUR;
export const DAY = 24*HOUR;
export const walk = { mode:'walk',speed:30,mph:3,ignoreTerrain:false,slower:false };
export const requireTravel = (value,message) => { if (!value) throw new Error(message); };
export const bounded = (value,min,max,label,integer=false) => {
  requireTravel(typeof value === 'number' && Number.isFinite(value) && value>=min && value<=max && (!integer || Number.isInteger(value)),label);
  return value;
};
export const clockText = seconds => {
  const day = Math.floor(seconds/DAY);
  return (day ? day+' д ' : '') + [
    Math.floor(seconds/HOUR)%24,Math.floor(seconds/60)%60,seconds%60
  ].map(part=>String(part).padStart(2,'0')).join(':');
};

export function allowedPaces(region,road,movement=walk) {
  if(movement.mode==='vehicle') return ['normal'];
  if(movement.mode==='walk' && movement.slower) return ['slow'];
  if(movement.mode==='special' && movement.ignoreTerrain) return paces;
  const rank = paces.indexOf(region.maxPace);
  requireTravel(rank>=0,'Укажите максимум темпа.');
  const cap = region.terrain==='arctic' && !region.equipped ? 2 : 3;
  return paces.slice(0,Math.min(cap,rank+1+Number(road)));
}

export function duration(base,pace,region,road,movement=walk,miles=null,lost=0) {
  requireTravel(allowedPaces(region,road,movement).includes(pace),'Темп недоступен для этого направления.');
  let seconds;
  if (miles!==null && movement.mode!=='walk') {
    const mph = movement.mode==='vehicle' ? movement.mph :
      Math.floor(movement.speed/10*8*({slow:2/3,normal:1,fast:4/3}[pace]))/8;
    requireTravel(mph>0,'Скорость слишком мала для расчёта по милям.');
    seconds = bounded(miles,.001,1e7,'Укажите расстояние.')/mph*HOUR;
  } else seconds=bounded(base,1,365*DAY,'Введите время маршрута.')*factors[pace];
  return Math.ceil(seconds*(1+lost/10));
}

export function leg(total,elapsed,walked,march) {
  const remaining = Math.max(0,total-elapsed);
  const limit = walked<WALK_LIMIT ? WALK_LIMIT : march ? (Math.floor(walked/HOUR)+1)*HOUR : walked;
  const seconds = Math.min(remaining,Math.max(0,limit-walked));
  const after = walked+seconds;
  const dc = seconds>0 && after>=9*HOUR && after%HOUR===0 ? 10+after/HOUR-8 : null;
  return { seconds,dc,arrive:seconds===remaining };
}

export const movementSettings = fields => {
  requireTravel(['walk','special','vehicle'].includes(fields.mode),'Проверьте способ передвижения.');
  return { mode:fields.mode,speed:bounded(fields.speed,1,10000,'Скорость в футах.',true),
    mph:bounded(fields.mph,.01,10000,'Скорость в милях в час.'),ignoreTerrain:fields.ignoreTerrain===true,slower:fields.slower===true };
};
