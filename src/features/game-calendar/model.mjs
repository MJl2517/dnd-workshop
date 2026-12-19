import { harptosEpoch,harptosReading } from './harptos.mjs';
import { initialJourney } from '../pointcrawl/journey.mjs';

const datePattern=/^(?!0000)\d{4}-\d{2}-\d{2}$/;
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const increments=new Map([[-3600,'−1 ч'],[-600,'−10 мин'],[-60,'−1 мин'],[60,'+1 мин'],[600,'+10 мин'],[3600,'+1 ч'],[86400,'+1 день']]);
const dateLabel=new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});
const validWorld=value=>Number.isSafeInteger(value)&&value>=0;

export function readingAt(epoch,calendar) {
  if(!Number.isSafeInteger(epoch)) return null;
  if(calendar==='harptos')return harptosReading(epoch);
  const date=new Date(epoch);
  if(!Number.isFinite(date.getTime()) || date.getUTCFullYear()<1 || date.getUTCFullYear()>9999) return null;
  const iso=date.toISOString();
  return {date:iso.slice(0,10),time:iso.slice(11,16),label:dateLabel.format(date),epoch};
}

export function calendarEpoch(date,time,calendar) {
  if(typeof date!=='string'||typeof time!=='string'||!datePattern.test(date)||!timePattern.test(time)) {
    throw new Error('Укажите игровую дату с годом и время в формате 24 часов.');
  }
  if(calendar==='harptos')return harptosEpoch(date,time);
  const epoch=Date.parse(date+'T'+time+':00Z');
  if(readingAt(epoch)?.date!==date) throw new Error('Такой даты в григорианском календаре нет.');
  return epoch;
}

export function gameTime(profile) {
  const anchor=profile?.gameCalendar;
  const world=profile?.pointcrawl?.world ?? 0;
  if(!Number.isSafeInteger(anchor?.epoch)||!validWorld(anchor.world)||!validWorld(world)) return null;
  // UTC is used as a civil calendar. The host time zone and daylight saving never enter game arithmetic.
  return readingAt(anchor.epoch+(world-anchor.world)*1000,anchor.calendar);
}

export function updateGameTime(profile,action) {
  if(action.command==='set') {
    const calendar=action.calendar??'gregorian';
    if(!['gregorian','harptos'].includes(calendar)) throw new Error('Неизвестный календарь.');
    const now=gameTime(profile);
    const epoch=calendarEpoch(action.date,action.time,calendar);
    // A view change alone must not round away seconds from a navigation roll.
    const preserve=now&&calendar!==(now.calendar??'gregorian')&&Math.floor(now.epoch/60000)*60000===epoch;
    profile.gameCalendar={calendar,epoch:preserve?now.epoch:epoch,world:profile.pointcrawl?.world ?? 0};
    return;
  }
  const now=gameTime(profile);
  if(!now) throw new Error('Сначала задайте игровую дату и время.');
  if(action.command!=='advance'||!increments.has(action.seconds)) throw new Error('Неизвестный шаг времени.');
  const journey=profile.pointcrawl ?? initialJourney();
  const base=action.time==null?now.epoch:calendarEpoch(now.date,action.time,profile.gameCalendar.calendar);
  const target=base+action.seconds*1000;
  if(!readingAt(target,profile.gameCalendar.calendar)) throw new Error('Дата выходит за пределы календаря.');
  // Travel and undo snapshots cannot go below zero. Keep any earlier date in the calendar anchor.
  const step=Math.max(action.seconds,-journey.world,...journey.previous.map(snapshot=>-snapshot.world));
  const world=journey.world+step;
  if(!validWorld(world)) throw new Error('Дата выходит за пределы календаря.');
  profile.gameCalendar={...profile.gameCalendar,epoch:target,world};
  profile.pointcrawl={...journey,world,revision:journey.revision+1,
    previous:journey.previous.map(snapshot=>({...snapshot,world:snapshot.world+step}))};
}

export function publicGameTime(profile) {
  const reading=gameTime(profile);
  return reading ? {label:reading.label,time:reading.time} : null;
}
