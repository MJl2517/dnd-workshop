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

export function readTable(input,identify=()=>({})) {
  const title=text(input?.title,120,'Название');
  const {formula,min,max}=dice(input.formula);
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>300) throw Error('Нужно от 1 до 300 строк.');
  const rows=input.rows.map((row,index)=>{
    const label='Строка '+(index+1);
    const match=/^(-?\d{1,5})(?:\s*[-–—]\s*(-?\d{1,5}))?$/.exec(text(row?.range,24,label).replaceAll('−','-'));
    if(!match) throw Error(label+' · укажите число или диапазон, например 3–5.');
    const from=Number(match[1]),to=Number(match[2]??match[1]);
    if(from<min||to>max||to<from) throw Error(label+' · допустимы значения от '+min+' до '+max+'.');
    return {...identify(row),from,to,description:text(row.description,3000,label+' · описание')};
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

export const locked=(row,campaign)=>row.lockedIn?.includes(campaign)??false;

// Count valid completions so rare sums remain reachable without retry loops.
function availableDice(rows,count,sides,modifier,random) {
  if(!rows.length)throw Error('Все события заблокированы. Снимите замок или сбросьте блокировки.');
  const ways=[];
  ways[count]=Array(count*sides+1).fill(0n);
  for(const row of rows)ways[count].fill(1n,row.from-modifier,row.to-modifier+1);
  for(let n=count-1;n>=0;n--){
    let sum=0n;
    ways[n]=[];
    for(let i=(n+1)*sides;i>n;i--){
      sum+=ways[n+1][i]-(ways[n+1][i+sides]??0n);
      if(i-1<=n*sides)ways[n][i-1]=sum;
    }
  }
  let sum=0;
  return Array.from({length:count},(_,n)=>{
    let ticket=BigInt(Math.floor(random()*2**53))*ways[n][sum]>>53n;
    let face=1;
    while(ticket>=ways[n+1][sum+face])ticket-=ways[n+1][sum+face++];
    sum+=face;
    return face;
  });
}

export function roll(table,random=Math.random,campaign) {
  const {count,sides,modifier}=dice(table.formula);
  const available=table.rows.filter(r=>!locked(r,campaign));
  const values=available.length<table.rows.length?availableDice(available,count,sides,modifier,random):Array.from({length:count},()=>1+Math.floor(random()*sides));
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
  function setLock(row,on) {
    const ids=new Set(row.lockedIn);
    if(on)ids.add(campaign.id);else ids.delete(campaign.id);
    if(ids.size)row.lockedIn=[...ids];else delete row.lockedIn;
  }
  if(action.op==='reset'){for(const row of item.rows)setLock(row,false);return;}
  if(action.op==='lock'){
    const row=item.rows.find(r=>r.from===action.from);
    if(!row)throw Error('Событие недоступно.');
    setLock(row,action.locked===true);return;
  }
  if(action.op==='link') {
    const key=targetKey(state,demo,action.target);
    item.links=item.links.filter(value=>value!==key);
    if(action.linked===true) item.links.push(key);
    return;
  }
  if(action.op!=='save') throw Error('Неизвестная команда.');
  const table=readTable(action.table,source=>{
    const old=item?.rows.find(r=>r.from===source.original);
    const row=old?.lockedIn?{lockedIn:old.lockedIn}:{};
    if(typeof source.locked==='boolean')setLock(row,source.locked);
    return row;
  });
  if(item) {Object.assign(item,table);return item.id;}
  if(list.length>=500) throw Error('В сеттинге уже 500 генераторов.');
  const id=crypto.randomUUID();
  list.push({...table,id,links:action.target?[targetKey(state,demo,action.target)]:[]});
  return id;
}
