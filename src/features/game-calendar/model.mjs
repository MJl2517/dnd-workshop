import { initialJourney } from '../pointcrawl/journey.mjs';

const datePattern=/^(?!0000)\d{4}-\d{2}-\d{2}$/;
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const increments=new Set([600,3600,86400]);
const dateLabel=new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});
const validWorld=value=>Number.isSafeInteger(value)&&value>=0;

export function readingAt(epoch) {
  if(!Number.isSafeInteger(epoch)) return null;
  const date=new Date(epoch);
  if(!Number.isFinite(date.getTime()) || date.getUTCFullYear()<1 || date.getUTCFullYear()>9999) return null;
  const iso=date.toISOString();
  return {date:iso.slice(0,10),time:iso.slice(11,16),label:dateLabel.format(date),epoch};
}

export function calendarEpoch(date,time) {
  if(typeof date!=='string'||typeof time!=='string'||!datePattern.test(date)||!timePattern.test(time)) {
    throw new Error('Укажите игровую дату с годом и время в формате 24 часов.');
  }
  const epoch=Date.parse(date+'T'+time+':00Z');
  if(readingAt(epoch)?.date!==date) throw new Error('Такой даты в григорианском календаре нет.');
  return epoch;
}

export function gameTime(profile) {
  const anchor=profile?.gameCalendar;
  const world=profile?.pointcrawl?.world ?? 0;
  if(!Number.isSafeInteger(anchor?.epoch)||!validWorld(anchor.world)||!validWorld(world)) return null;
  // UTC is used as a civil calendar. The host time zone and daylight saving never enter game arithmetic.
  return readingAt(anchor.epoch+(world-anchor.world)*1000);
}

export function updateGameTime(profile,action) {
  if(action.command==='set') {
    profile.gameCalendar={epoch:calendarEpoch(action.date,action.time),world:profile.pointcrawl?.world ?? 0};
    return;
  }
  if(action.command!=='advance'||!increments.has(action.seconds)||!gameTime(profile)) {
    throw new Error('Сначала задайте игровую дату и время.');
  }
  const journey=profile.pointcrawl ?? initialJourney();
  const world=journey.world+action.seconds;
  if(!validWorld(world)||!gameTime({...profile,pointcrawl:{...journey,world}})) throw new Error('Дата выходит за пределы календаря.');
  // An explicit clock adjustment survives an undo of a previous travel action.
  profile.pointcrawl={...journey,world,revision:journey.revision+1,
    previous:journey.previous.map(snapshot=>({...snapshot,world:snapshot.world+action.seconds}))};
}

export function publicGameTime(profile) {
  const reading=gameTime(profile);
  return reading ? {label:reading.label,time:reading.time} : null;
}
