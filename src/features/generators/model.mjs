import {diceFormula} from '../../state/dice.mjs';
import {selection} from '../campaigns/context.mjs';
import {npcCatalog} from '../npcs/model.mjs';
import {activeCampaign} from '../campaigns/content.mjs';
import {records} from '../workshop/records.mjs';

function text(value,limit,label) {
  if(typeof value!=='string'||!value.trim()||value.length>limit) throw Error(label+' · от 1 до '+limit+' знаков.');
  return value.trim();
}

export function dice(value) {
  const shape=diceFormula(typeof value==='string'?value.trim().replace(/^([dкk])/i,'1$1'):null);
  if(!shape) throw Error('Укажите от 1 до 100 кубиков с 2–100 гранями. Например, d20 или 2к6 + 1.');
  const {count,sides,modifier}=shape;
  return {...shape,min:count+modifier,max:count*sides+modifier,
    formula:count+'d'+sides+(modifier>0?'+':'')+(modifier||'')};
}
export const range=row=>row.from===row.to?String(row.from):row.from+'–'+row.to;

export function readTable(input) {
  const title=text(input?.title,120,'Название');
  const {formula,min,max}=dice(input.formula);
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>300) throw Error('Нужно от 1 до 300 строк.');
  const rows=input.rows.map((row,index)=>{
    const label='Строка '+(index+1);
    const match=/^(-?\d{1,5})(?:\s*[-–—]\s*(-?\d{1,5}))?$/.exec(text(row?.range,24,label).replaceAll('−','-'));
    if(!match) throw Error(label+' · укажите число или диапазон, например 3–5.');
    const from=Number(match[1]),to=Number(match[2]??match[1]);
    if(from<min||to>max||to<from) throw Error(label+' · допустимы значения от '+min+' до '+max+'.');
    return {from,to,description:text(row.description,3000,label+' · описание')};
  }).sort((a,b)=>a.from-b.from);
  let next=min;
  for(const row of rows) {
    if(row.from<next) throw Error('Значение '+row.from+' встречается дважды.');
    if(row.from>next) throw Error('Нет описания для значения '+next+'.');
    next=row.to+1;
  }
  if(next<=max) throw Error('Нет описания для значения '+next+'.');
  return {title,formula,rows};
}

export function roll(table,random=Math.random) {
  const {count,sides,modifier}=dice(table.formula);
  const values=Array.from({length:count},()=>1+Math.floor(random()*sides));
  const total=values.reduce((sum,value)=>sum+value,modifier);
  const row=table.rows.find(r=>r.from<=total&&total<=r.to);
  return {values,total,description:row.description};
}

// Legacy scene IDs repeat across campaigns. Region IDs are scoped to one map.
export function targetKey(state,demo,target) {
  const {setting,campaign}=selection(state);
  const {kind,id,mapId}=target;
  if(kind==='region'&&setting.travelScenes?.find(m=>m.id===mapId)?.regions.some(r=>r.id===id))
    return JSON.stringify([kind,mapId,id]);
  if(kind==='npc'&&npcCatalog(state).some(r=>r.id===id)||
     kind==='monster'&&setting.bestiary?.some(r=>r.id===id)) return JSON.stringify([kind,id]);
  if(['scenes','items'].includes(kind)&&records(activeCampaign(state,demo),state.profiles[campaign.id],kind).some(r=>r.id===id))
    return JSON.stringify([kind,campaign.id,id]);
  throw Error('Сначала сохраните объект в текущей кампании или сеттинге.');
}

export function updateGenerators(state,demo,action) {
  const {setting,campaign}=selection(state);
  if(!campaign||campaign.id!==action.campaignId||setting.id!==action.settingId) throw Error('Кампания изменилась.');
  const list=setting.generators??=[];
  const item=list.find(row=>row.id===action.id);
  if(!item&&(action.op!=='save'||action.id!==null)) throw Error('Генератор недоступен.');
  if(action.op==='delete') {list.splice(list.indexOf(item),1);return;}
  if(action.op==='link') {
    const key=targetKey(state,demo,action.target);
    item.links=item.links.filter(value=>value!==key);
    if(action.linked===true) item.links.push(key);
    return;
  }
  if(action.op!=='save') throw Error('Неизвестная команда.');
  const table=readTable(action.table);
  if(item) {Object.assign(item,table);return item.id;}
  if(list.length>=500) throw Error('В сеттинге уже 500 генераторов.');
  const id=crypto.randomUUID();
  list.push({...table,id,links:action.target?[targetKey(state,demo,action.target)]:[]});
  return id;
}
