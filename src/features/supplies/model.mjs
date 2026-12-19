import {gameTime,readingAt} from '../game-calendar/model.mjs';
import {capacityFactor} from './inventory.mjs';

export const goods={
  food:['Еда','фнт.',1],feed:['Фураж','фнт.',1],water:['Вода','гал.',8],
  heal:['Лечение','шт.',.5],greater:['Большое','шт.',.5],superior:['Отличное','шт.',.5],
  supreme:['Превосходное','шт.',.5],gold:['Казна','зм',.02]
};
export const keys=Object.keys(goods);
export const modes={dynamic:'По весу',reserved:'Резерв в TTG',separate:'Независимое'};
export const dailyNeeds=[.25,1,1,4,16,64];
export const dayMs=86400000;
export const round=n=>Math.round(n*1000)/1000;
const need=(ok,message='Проверьте значения.')=>{if(!ok)throw Error(message);};
function amount(value,max=1e6,integer=false){
  need(typeof value==='number'||typeof value==='string'&&value.trim().length>0);
  const n=Number(value);
  need(Number.isFinite(n)&&n>=0&&n<=max&&round(n)===n&&(!integer||Number.isInteger(n)));
  return n;
}
const qty=(k,n)=>amount(n,1e7,!['food','feed','water','gold'].includes(k));
export const empty=()=>({people:{},stock:{},extras:[],history:[],claimed:[],health:{}});
export const worldDay=p=>gameTime(p)?Math.floor(gameTime(p).epoch/dayMs):null;
export function overdue(p){
  const today=worldDay(p), start=p.supplies?.day;
  return today==null||start==null?0:Math.max(0,today-start);
}
function carrier(s,actor,kind,available,pack,stats,config) {
  const id=actor.id;
  const store=kind==='store';
  const size=config.size??pack?.physical??2;
  const strength=config.strength??stats?.abilities?.strength?.score;
  const capacity=config.capacity??(config.strength==null&&config.loadSize==null?pack?.capacity:null)??(strength?strength*15*capacityFactor[config.loadSize??pack?.loadSize??size]:null);
  const stock=s.stock[id]??{};
  const skins=config.skins??0;
  const weight=skins+keys.reduce((sum,k)=>sum+(stock[k]??0)*goods[k][2],0);
  const mode=config.mode??(store?'separate':'dynamic');
  const adopted=(s.adopted??[]).filter(a=>a.owner===id);
  const matches=adopted.map(a=>pack?.items.find(i=>i.id===a.id&&i.name===a.name));
  const conflict=matches.some((item,i)=>!item||item.quantity!==adopted[i].quantity||item.weight!==adopted[i].weight);
  // A managed stack remains local across refreshes. Exclude its current sheet mass exactly once.
  const managed=matches.reduce((n,item)=>n+(item?.weight??0)*(item?.quantity??0),0);
  const base=config.base??(pack?Math.max(0,round(pack.weight-managed)):undefined);
  const total=round((base??0)+(mode==='reserved'?0:weight));
  const reserve=config.reserve??0;
  const limit=mode==='reserved'?reserve:capacity;
  const free=limit==null?null:round(limit-(mode==='reserved'?weight:total));
  const norm=dailyNeeds[config.dietSize??size];
  const diet=config.diet??'food';
  const portion=store||diet==='none'?0:config.portion??norm;
  const water=store||config.dry?0:config.water??norm;
  return {conflict,adopted,name:actor.name,id,kind,available:available&&config.away!==true,config,stock,pack,
    size,strength,capacity,base,total,mode,ration:portion?(config.ration??portion):0,waterLimit:config.waterLimit!=null||skins?round((config.waterLimit??0)+skins*.5):null,weight:round(weight),free,diet,portion,water,
    incomplete:kind==='hero'&&config.base==null&&(base==null||pack?.incomplete),health:s.health[id]??{}};
}

// Reuse the saved calculation while editing, without changing any campaign data.
export function previewCarrier(profile,row,kind,fields) {
  const config=settings(fields);
  const id=row?.id??'';
  const details=profile.partyDetails?.[id];
  return carrier(profile.supplies??empty(),{id},kind,true,row?.pack,details?.stats,config);
}

export function roster(profile){
  const s=profile.supplies??empty(), entries=[];
  function append(actor,kind,available=true,pack,stats){
    entries.push(carrier(s,actor,kind,available,pack,stats,s.people[actor.id]??{}));
  }
  for(const hero of profile.party??[]){
    const d=profile.partyDetails?.[hero.id]??{};
    append(hero,'hero',d.present!==false,d.pack,d.stats);
    for(const pet of d.pets??[])append(pet,'pet',d.present!==false,undefined);
  }
  for(const row of s.extras)append(row,row.kind);
  // Keep the contents recoverable even after a hero or pet has left the roster.
  for(const id of Object.keys(s.stock)){
    if(!entries.some(x=>x.id===id)&&Object.values(s.stock[id]).some(Boolean))
      append({id,name:'Оставленные вещи'},'store',false);
  }
  return entries;
}
export function summary(p){
  const rows=roster(p).filter(x=>x.available);
  const totals=Object.fromEntries(keys.map(k=>[k,round(rows.reduce((n,r)=>n+(r.stock[k]??0),0))]));
  const needs={food:0,feed:0,water:0};
  for(const r of rows){
    if(r.portion) needs[r.diet]=round(needs[r.diet]+r.ration);
    needs.water=round(needs.water+r.water);
  }
  return {totals,needs};
}
export function forecastSupply(p,seconds){
  const now=gameTime(p);
  if(p.supplies?.day==null||!now)return '';
  const count=Math.floor((now.epoch+seconds*1000)/dayMs)-p.supplies.day;
  if(count<=0)return '';
  const {totals,needs}=summary(p);
  const missing=Object.keys(needs).filter(k=>round(needs[k]*count)>totals[k]);
  return missing.length?' · К прибытию без остановок не хватит: '+missing.map(k=>goods[k][0]).join(', ')+'.':'';
}
export function publicSupplies(p){
  if(!p?.supplies?.published)return null;
  const {totals,needs}=summary(p);
  return keys.filter(k=>needs[k]||totals[k]||k==='gold').map(k=>({
    label:goods[k][0],value:totals[k]+' '+goods[k][1],
    days:needs[k]?Math.floor(totals[k]/needs[k]):null
  }));
}
export function harvests(p){
  return (p.pointcrawl?.history??[]).filter(h=>h.kind==='forage'&&h.harvestId&&!p.supplies?.claimed.includes(h.harvestId))
    .map(h=>({id:h.harvestId,world:h.world,food:h.rows.reduce((s,r)=>s+(r.food??0),0),water:h.rows.reduce((s,r)=>s+(r.water??0),0)}))
    .filter(h=>h.food||h.water);
}

// End-of-day hazards. Exactly half is sufficient to avoid a new penalty.
export function assess(actor,food,water,save){
  const h={...actor.health}, notes=[];
  const fast=actor.portion>0&&food===0;
  h.fast=fast?(h.fast??0)+1:0;
  if(food>=actor.portion) h.hunger=false;
  if(water>=actor.water) h.thirst=false;
  if(!fast&&food<actor.portion/2)need(Number.isInteger(save)&&save>=-99&&save<=999,actor.name+' · введите итог спасброска Телосложения Сл 10.');
  if(fast?h.fast>=5:food<actor.portion/2&&save<10){h.hunger=true;notes.push('голод');}
  if(water<actor.water/2){h.thirst=true;notes.push('жажда');}
  return {h,notes};
}
function settings(f){
  const opt=(key,max,integer)=>f[key]===''||f[key]==null?null:amount(f[key],max,integer);
  need(Object.hasOwn(modes,f.mode)&&['food','feed','none'].includes(f.diet));
  const result={mode:f.mode,diet:f.diet,away:!!f.away,dry:!!f.dry,
    size:opt('size',5,true),dietSize:opt('dietSize',5,true),loadSize:opt('loadSize',5,true),
    strength:opt('strength',99,true),capacity:opt('capacity'),reserve:opt('reserve'),skins:opt('skins',10000,true),waterLimit:opt('waterLimit'),base:opt('base'),
    ration:opt('ration'),portion:opt('portion'),water:opt('water'),rest:opt('rest',24)};
  need(result.rest==null||result.rest>=1,'Проверьте длительность отдыха.');
  need(result.mode!=='reserved'||result.reserve>0,'Задайте зарезервированный вес.');
  return result;
}
export function updateSupply(p,a){
  const s=p.supplies??=empty();
  const day=worldDay(p);
  const rows=roster(p);
  const find=id=>{const row=rows.find(x=>x.id===id);need(row,'Выберите носителя.');return row;};
  const f=a.fields??{};
  const before=structuredClone({stock:s.stock,day:s.day,health:s.health,claimed:s.claimed,adopted:s.adopted??[]});
  const put=(id,k,n)=>{
    const holder=find(id);need(Object.hasOwn(goods,k));
    const bag=s.stock[id]??={};
    const value=round((bag[k]??0)+n);
    need(value>=0,'Не хватает ресурса «'+goods[k][0]+'».');
    if(k==='water'&&n>0&&holder.waterLimit!=null)
      need(value<=holder.waterLimit,find(id).name+' · не хватает ёмкостей для воды.');
    bag[k]=qty(k,value);
  };
  function spend(k,n){
    for(const row of rows.filter(r=>r.available)){
      const take=Math.min(n,s.stock[row.id]?.[k]??0);
      if(take)put(row.id,k,-take);
      n=round(n-take);
    }
    need(!n,'Не хватает ресурса «'+goods[k][0]+'». Уточните порции или укажите внешний источник.');
  }
  let title='', reversible=true;
  switch(a.command){
    case 'publish':s.published=!s.published;return;
    case 'start':
      need(day!=null&&s.day==null,'Укажите игровую дату в календаре.');
      s.day=day;title='Начат учёт снабжения';break;
    case 'edit':{
      const row=a.id?find(a.id):null;
      const id=row?.id??crypto.randomUUID();
      if(!row||['store','companion'].includes(row.kind)){
        const name=String(f.name??'').trim();
        need(name&&name.length<=90,'Укажите название.');
        if(row){const item=s.extras.find(x=>x.id===id);need(item);item.name=name;}
        else {need(['companion','store'].includes(f.kind)&&s.extras.length<200);s.extras.push({id,name,kind:f.kind});}
      }
      s.people[id]=settings(f);
      const limit=roster(p).find(x=>x.id===id).waterLimit;
      need(limit==null||limit>=(s.stock[id]?.water??0),'Перенесите лишнюю воду перед изменением вместимости.');
      if(row?.adopted.length)need(s.people[id].mode==='dynamic'&&s.people[id].base==null,'Есть стопки из TTG, оставьте динамический вес без ручной базы.');
      return;
    }
    case 'remove':
      need(s.extras.some(r=>r.id===a.id)&&!Object.values(s.stock[a.id]??{}).some(Boolean),'Сначала перенесите содержимое.');
      title='Убран носитель · '+find(a.id).name;
      s.extras=s.extras.filter(x=>x.id!==a.id);
      delete s.people[a.id];delete s.stock[a.id];delete s.health[a.id];reversible=false;break;
    case 'harvest':{
      const h=harvests(p).find(x=>x.id===a.harvestId);
      need(h,'Добыча уже учтена или недоступна.');
      put(a.id,'food',h.food);put(a.id,'water',h.water);s.claimed.push(h.id);
      title='Добыча · '+find(a.id).name+' · '+h.food+' фнт. / '+h.water+' гал.';break;
    }
    case 'adopt':{
      const row=find(a.id), item=row.pack?.items[f.index];
      need(row.mode==='dynamic'&&row.config.base==null,'Выберите динамический вес без ручной базы.');
      need(item?.id&&item.quantity>0&&row.pack.items.filter(x=>x.id===item.id).length===1,'Нужна однозначная стопка с ID.');
      need(!row.adopted.some(x=>x.id===item.id),'Уже учтено.');
      need(Object.hasOwn(goods,f.good)&&!['water','gold'].includes(f.good),'Укажите тип предмета.');
      const mass=['food','feed'].includes(f.good);
      const n=mass?round(item.quantity*item.weight):item.quantity;
      need(n>0&&(mass||Math.abs(item.weight-goods[f.good][2])<.001),'Нужен известный вес, для зелья — ½ фунта.');
      put(a.id,f.good,n);
      (s.adopted??=[]).push({...item,owner:a.id,good:f.good});
      title='Из TTG · '+row.name+' · '+item.name+' × '+item.quantity;break;
    }
    case 'split':{
      need(Object.hasOwn(goods,f.good));
      let total=0;
      for(const row of rows.filter(r=>r.available)){
        const n=qty(f.good,f[row.id]??0);
        if(n)put(row.id,f.good,n);
        total=round(total+n);
      }
      need(total>0&&total===qty(f.good,f.amount),'Сумма порций должна совпадать с поступлением.');
      title='Распределено · '+goods[f.good][0]+' × '+total;break;
    }
    case 'add':case 'buy':case 'transfer':case 'use':{
      const k=f.good;need(Object.hasOwn(goods,k));
      const packs=a.command==='buy'&&['food','feed'].includes(k);
      need(a.command!=='buy'||packs||f.cost!=='','Укажите стоимость покупки.');
      const n=packs?amount(f.amount,100000,true)*(k==='feed'?10:2):qty(k,f.amount);need(n>0,'Укажите количество.');
      const cost=a.command==='buy'?(f.cost===''&&packs?round(Number(f.amount)*(k==='feed' ? .05 : .5)):amount(f.cost)):0;
      if(cost)spend('gold',cost);
      const source=find(a.id);
      put(a.id,k,['use','transfer'].includes(a.command)?-n:n);
      if(a.command==='transfer'){need(a.id!==f.to);put(f.to,k,n);}
      title=({add:'Пополнение',buy:'Покупка',transfer:'Передача',use:'Расход'})[a.command]+' · '+source.name+
        (a.command==='transfer'?' → '+find(f.to).name:'')+' · '+goods[k][0]+' × '+n+(cost?' за '+cost+' зм':'');
      break;
    }
    case 'settle':{
      need(overdue(p)>0&&a.day===s.day,'Эти сутки уже учтены или ещё идут.');
      const details=[];
      for(const row of rows.filter(x=>x.available&&x.kind!=='store')){
        const input=f[row.id];need(input,'Обновите состав группы.');
        const food=amount(input.food),water=amount(input.water);
        need(food<=Math.max(row.portion,row.ration)&&water<=row.water);
        if(food&&!input.outsideFood) spend(row.diet,food);
        if(water&&!input.outsideWater) spend('water',water);
        const {h,notes}=assess(row,food,water,input.save);
        s.health[row.id]=h;
        details.push(row.name+' · '+food+' фнт. / '+water+' гал.'+(notes.length?' · истощение +'+notes.length+' ('+notes.join(', ')+')':''));
      }
      need(details.length,'Сначала добавьте участников.');
      title='Снабжение · '+readingAt(s.day*dayMs,gameTime(p)?.calendar).label;
      s.day++;s.details=details;break;
    }
    case 'undo':{
      need(s.undo,'Отмена недоступна.');
      Object.assign(s,s.undo);delete s.undo;s.history.shift();return;
    }
    default:throw Error('Неизвестная операция снабжения.');
  }
  s.undo=reversible?before:null;
  s.history.unshift({title,details:s.details??[],date:gameTime(p)?.label??'Без даты'});
  delete s.details;
  s.history.length=Math.min(120,s.history.length);
}

