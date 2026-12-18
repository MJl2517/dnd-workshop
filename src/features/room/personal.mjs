import {createReferenceService} from '../../electron/reference-api.mjs';
import {sharedSheetUrl} from '../profile/ttg.mjs';
import {parseTtgShared,planTtgImport} from '../workshop/ttg-import.mjs';
import {statFields,getStat} from '../workshop/party-stats.mjs';
import {roster,goods,keys,modes,overdue} from '../supplies/model.mjs';
import {sizes} from '../supplies/inventory.mjs';
import {restWait} from '../supplies/rest.mjs';

const member=(p,id)=>p.party?.find(m=>m.id===id&&p.partyDetails?.[id]?.present!==false);
const imageOf=(p,id)=>JSON.stringify([member(p,id),p.partyDetails?.[id],p.ttgCharacterIds?.[id]]);
const stale='Лист или доступ изменился. Откройте обновление заново.';

// This response belongs to one approved connection. Never store it in room.snapshot.
export function personalSheet(p,id){
  const hero=member(p,id);
  if(!hero)return;
  const detail=p.partyDetails?.[id]??{};
  const r=roster(p).find(row=>row.id===id);
  const {name,level,characterClass,maxHp,armorClass,perception,languages,tools,skills}=hero;
  const {capacity,total,base,weight,waterLimit,incomplete,conflict,portion,ration,water,available}=r;
  const adopted=new Set(r.adopted.map(a=>a.id));
  return {name,level,characterClass,maxHp,armorClass,perception,languages,tools,skills,
    linked:!!hero.ttgLinkId,size:sizes[r.size],mode:modes[r.mode],reserve:r.mode==='reserved'?r.config.reserve:null,
    capacity,total,base,weight,waterLimit,incomplete,conflict,portion,ration,water,available,
    diet:goods[r.diet]?.[0],fast:r.health.fast??0,hunger:!!r.health.hunger,thirst:!!r.health.thirst,
    restMinutes:Math.ceil(restWait(p.pointcrawl??{world:0},id)/60),due:overdue(p),
    stock:keys.filter(k=>r.stock[k]||k===r.diet||k==='water').map(k=>[goods[k][0],r.stock[k]??0,goods[k][1]]),
    stats:statFields.map(([path,label])=>[label,getStat(detail.stats,path)]).filter(([,n])=>Number.isFinite(n)),
    items:r.pack?.items.map(({name,weight,quantity,id})=>({name,weight,quantity,managed:adopted.has(id)})),
    coins:r.pack?.coins};
}

function inventoryChanges(previous,next){
  if(!next)return [];
  const diffs=[];
  const describe=item=>item?(item.quantity??'—')+' × '+(item.weight||'—')+' фнт.':null;
  const grouped=pack=>{
    const counts=new Map();
    for(const item of pack?.items??[]){
      const value=counts.get(item.name)??[];
      value.push(describe(item));
      counts.set(item.name,value);
    }
    return counts;
  };
  const old=grouped(previous),now=grouped(next);
  for(const label of new Set([...old.keys(),...now.keys()])){
    const before=old.get(label)?.join(', '),after=now.get(label)?.join(', ');
    if(before!==after)diffs.push({label,before,after});
  }
  next.coins.forEach((after,i)=>{
    const before=previous?.coins[i]??null;
    if(before!==after)diffs.push({label:['Медь','Серебро','Электрум','Золото','Платина'][i],before,after});
  });
  return diffs;
}

export function sheetUpdates(profile,readLink,commit,reference=createReferenceService()){
  let pending,last=-Infinity;
  return async function handle(action,id,valid){
    const hero=member(profile(),id);
    if(!hero?.ttgLinkId||!valid())return {error:stale};
    const link=readLink(hero.ttgLinkId);
    if(!link)return {error:'Попросите мастера привязать общий лист TTG.'};
    const fresh=draft=>draft&&draft.id===id&&valid()&&imageOf(profile(),id)===draft.snapshot&&readLink(hero.ttgLinkId)===link&&link===draft.link;
    if(action.type==='sheet-confirm'){
      const draft=pending;
      if(!draft||action.ticket!==draft.ticket)return {error:stale};
      pending=null;
      if(Date.now()>draft.expires||!fresh(draft))return {error:stale};
      commit(draft.plan);
      return {saved:true};
    }
    if(action.type==='sheet-cancel'){if(action.ticket===pending?.ticket)pending=null;return {cancelled:true};}
    if(action.type!=='sheet-preview'||Date.now()-last<3500)return {error:'Подождите несколько секунд и повторите.'};
    last=Date.now();pending=null;
    const draft={id,link,snapshot:imageOf(profile(),id),ticket:crypto.randomUUID()};
    let raw;
    try{raw=await reference({type:'shared-sheet',link:sharedSheetUrl(link)});}
    catch(err){return {error:err.message.includes('частоту')?'TTG ограничил частоту запросов. Повторите позже.':'Лист TTG недоступен. Проверьте сеть и доступ по ссылке.'};}
    if(!fresh(draft))return {error:stale};
    try{
      const plan=planTtgImport(profile(),id,parseTtgShared(raw));
      const changes=[...plan.differences,...plan.statChanges].map(({label,before,after})=>({label,before,after}));
      changes.push(...inventoryChanges(profile().partyDetails?.[id]?.pack,plan.pack));
      if(!changes.length)return {unchanged:true};
      pending={...draft,plan,expires:Date.now()+120000};
      return {ticket:draft.ticket,changes,firstLink:plan.firstLink};
    }catch{return {error:'Другой персонаж или неподдерживаемый лист. Попросите мастера проверить привязку.'};}
  };
}

