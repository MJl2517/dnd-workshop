import {calendarEpoch, gameTime, readingAt} from '../game-calendar/model.mjs';

export const deadlineUnits = {hours:3600000, days:86400000, weeks:604800000};
export const maxTasks = 60;
export const questActions = ['save-quest','remove-quest','publish-quest','check-quest-task'];
export const questsOf = profile => Array.isArray(profile?.quests) ? profile.quests : [];

function text(value, limit, required=false) {
  const result=typeof value==='string' ? value.trim() : '';
  if((required&&!result)||result.length>limit) throw new Error(`Введите текст длиной до ${limit} символов.`);
  return result;
}

export function deadlineFor(profile, fields, previous=null) {
  const {mode}=fields ?? {};
  if(mode==='keep') return previous;
  if(mode==='none') return null;
  if(mode!=='date'&&mode!=='duration') throw new Error('Выберите способ задания срока.');
  const now=gameTime(profile);
  if(!now) throw new Error('Сначала задайте дату и время в игровом календаре.');
  let due;
  if(mode==='date') due=calendarEpoch(fields.date,fields.time,now.calendar);
  else {
    const unit=Object.hasOwn(deadlineUnits,fields.unit) ? deadlineUnits[fields.unit] : 0;
    const amount=fields.amount;
    if(!Number.isSafeInteger(amount)||amount<1||amount>10000||!unit) throw new Error('Введите целую длительность от 1 до 10 000.');
    due=now.epoch+amount*unit;
  }
  if(due<=now.epoch||!readingAt(due,now.calendar)) throw new Error('Срок должен быть позже текущего игрового времени и в пределах календаря.');
  return {start:now.epoch,due};
}

export function questProgress(quest) {
  const total=quest.tasks.length;
  const done=quest.tasks.filter(task=>task.done).length;
  return {done,total,percent:total ? Math.round(done/total*100) : 0};
}

function remainingLabel(milliseconds) {
  const minutes=Math.floor(milliseconds/60000);
  if(!minutes) return 'меньше минуты';
  return [[Math.floor(minutes/1440),'дн.'],[Math.floor(minutes/60)%24,'ч.'],[minutes%60,'мин.']]
    .filter(([n])=>n).map(([n,unit])=>`${n} ${unit}`).join(' ');
}

export function questTiming(quest, now) {
  const deadline=quest.deadline;
  const due=readingAt(deadline?.due,now?.calendar);
  if(!due) return null;
  const label=`${due.label} · ${due.time}`;
  if(!now) return {label,status:'unknown',remaining:'Игровое время не задано',percent:null};
  const remaining=deadline.due-now.epoch;
  const percent=Math.max(0,Math.min(100,Math.round(remaining/(deadline.due-deadline.start)*100)));
  if(!remaining) return {label,status:'expired',remaining:'Срок истёк',percent:0};
  return {label,status:remaining<0?'expired':'active',
    remaining:`${remaining<0?'Просрочено на':'Осталось'} ${remainingLabel(Math.abs(remaining))}`,percent};
}

export function updateQuest(profile, action) {
  const quests=questsOf(profile);
  const old=quests.find(quest=>quest.id===action.id);
  if((action.type!=='save-quest'||action.id!=null)&&!old) throw new Error('Квест в этой кампании не найден.');
  if(action.type==='remove-quest') profile.quests=quests.filter(quest=>quest!==old);
  else if(action.type==='publish-quest') old.published=action.published===true;
  else if(action.type==='check-quest-task') {
    const task=old.tasks.find(task=>task.id===action.taskId);
    if(!task||typeof action.done!=='boolean') throw new Error('Пункт квеста не найден.');
    task.done=action.done;
  } else {
    const {fields}=action;
    if(!fields||!Array.isArray(fields.tasks)||fields.tasks.length>maxTasks) throw new Error(`Допустимо до ${maxTasks} пунктов.`);
    const ids=new Map((old?.tasks ?? []).map(task=>[task.id,task]));
    const tasks=fields.tasks.map(task=>{
      if(task?.id&&!ids.delete(task.id)) throw new Error('Порядок пунктов изменился. Откройте квест заново.');
      return {id:task?.id||crypto.randomUUID(),description:text(task?.description,400,true),done:task?.done===true};
    });
    const quest={id:old?.id ?? crypto.randomUUID(),title:text(fields.title,180,true),description:text(fields.description,4000),
      notes:text(fields.notes,4000),published:old?.published ?? false,tasks,deadline:deadlineFor(profile,fields.deadline,old?.deadline)};
    profile.quests=old ? quests.map(row=>row===old?quest:row) : [...quests,quest];
    return quest.id;
  }
  return old.id;
}

export function publicQuests(profile) {
  const now=gameTime(profile);
  // Explicit projection is the only shape sent to the player window.
  return questsOf(profile).filter(quest=>quest.published===true).map(quest=>({
    id:quest.id,title:quest.title,description:quest.description,
    tasks:quest.tasks.map(({description,done})=>({description,done})),
    progress:questProgress(quest),timing:questTiming(quest,now)
  }));
}
