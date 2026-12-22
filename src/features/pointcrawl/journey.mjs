import {validateRest} from '../supplies/rest.mjs';
import { allowedPaces, bounded, DAY, duration, HOUR, leg, movementSettings, requireTravel as need, terrains, walk } from './rules.mjs';
import { intersects } from './geometry.mjs';
import { text, closedRegions, contains } from './graph.mjs';

export const initialJourney = () => ({revision:0,world:0,walked:0,positions:{},revealed:{},movement:walk,manual:[],
  active:null,guide:null,checks:{},exhaustion:{},history:[],events:[],previous:[]});
const emptyRegion = {terrain:'forest',...terrains.forest};
export const nodeAt = (map,id) => map.nodes.find(row=>row.id===id);
export const regionAt = (map,node) => map.regions.find(row=>row.id===node?.regionId);
const sceneRegion = (map,node) => regionAt(map,node) ?? emptyRegion;
export const routeFrom = (edge,from) => edge.from===from ? edge.to : !edge.oneWay&&edge.to===from ? edge.from : null;
export const availableRoutes = (map,from) => map.routes.filter(edge=>routeFrom(edge,from));
export const activeScene = journey => journey.active?.mapId ?? journey.scene ??
  (journey.positions[journey.lastMap] ? journey.lastMap : null);
export const readyActors = (profile,journey=profile.pointcrawl ?? initialJourney()) => {
  if(journey.manual.length) return journey.manual.map(name=>({id:'paper:'+name.toLocaleLowerCase('ru'),name}));
  const party=(profile.party ?? []).filter(row=>profile.partyDetails?.[row.id]?.present!==false);
  return party.length ? party.map(row=>({id:row.id,name:row.name,wisdom:profile.partyDetails?.[row.id]?.stats?.abilities?.wisdom?.modifier})) :
    [{id:'group',name:'Группа'}];
};
const alreadyForaged = (result,id) => result.checks[id]===Math.floor(result.world/DAY);
export const canForage = (result,id) => !alreadyForaged(result,id);

function outcome(total,dc) {
  bounded(total,-100,200,'Введите итог броска.',true);
  return {total,success:total>=dc};
}

export function travelQuote(map,journey,from,to,edge,pace,override=null,lost=0) {
  const target=nodeAt(map,to);
  const fromNode=nodeAt(map,from);
  need(target&&fromNode,'Не найдена точка пути.');
  const district = sceneRegion(map,target);
  if(!edge) {
    need(fromNode.regionId===target.regionId,'Для разных регионов нужен явный маршрут.');
    return {paces:['normal'],seconds:Math.ceil(bounded(override,60,31536000,'Введите часы и минуты локального перехода.',true)*(1+lost/10)),
      dc:district.navigation,risk:false};
  }
  need(routeFrom(edge,from)===to,'Это направление не открыто.');
  const choices=allowedPaces(district,edge.road,journey.movement);
  const effective = journey.movement.mode==='vehicle' ? 'normal' : pace;
  const seconds=duration(override ?? edge.seconds,effective,district,edge.road,journey.movement,override===null?edge.miles:null,lost);
  return {paces:choices,seconds,dc:district.navigation,risk:edge.risk&&!edge.road,pace:effective};
}

export function routeEstimate(map,edge) {
  if(!Number.isFinite(edge.seconds)||edge.seconds<=0) return null;
  const first=nodeAt(map,edge.from),last=nodeAt(map,edge.to);
  if(!first||!last) return null;
  if(first.regionId&&first.regionId===last.regionId) {
    return {forward:edge.seconds,reverse:edge.oneWay?null:edge.seconds,local:true};
  }
  const toward=destination=>{
    const region=sceneRegion(map,destination);
    const paces=allowedPaces(region,edge.road,walk);
    const pace=paces.includes('normal')?'normal':paces[0];
    return duration(edge.seconds,pace,region,edge.road,walk);
  };
  return {forward:toward(last),reverse:edge.oneWay?null:toward(first),local:false};
}

function entry(journey,map,kind,title,details={}) {
  journey.history.push({kind,title,mapId:map.id,world:journey.world,walked:journey.walked,...details});
  if(journey.history.length>150) journey.history.shift();
}

function reveal(journey,map,entityId) {
  const set=new Set(journey.revealed[map.id]);
  set.add(entityId);
  if(journey.concealed?.[map.id]) journey.concealed[map.id]=journey.concealed[map.id].filter(id=>id!==entityId);
  journey.revealed[map.id]=[...set];
}

function arrive(journey,map,id,active) {
  const node=nodeAt(map,id);
  need(node,'Узел назначения удалён.');
  journey.positions[map.id]=id;
  // Arrival may open the destination region. A secret location still needs its own disclosure.
  if(node.regionId && ['route','teleport'].includes(active?.kind)) reveal(journey,map,node.regionId);
  journey.active=null;
  entry(journey,map,active?.kind ?? 'position','Прибытие: '+node.title,active?{route:active.id,edge:active.routeId,navigation:active.navigation}:undefined);
}

export function applyJourney(profile,map,action,randomId,die=Math.random) {
  const source=profile.pointcrawl ?? initialJourney();
  need(action.revision===source.revision,'Путешествие уже изменилось. Повторите из актуального состояния.');
  const {previous,...old}=source;
  if(action.command==='undo') {
    const snapshot=previous.at(-1);
    need(snapshot,'История отмены пуста.');
    if(source.history.some(h=>h.harvestId&&profile.supplies?.claimed.includes(h.harvestId)&&
      !snapshot.history.some(x=>x.harvestId===h.harvestId)))throw Error('Добыча уже принята. Сначала отмените её в снабжении.');
    return {...structuredClone(snapshot),revision:source.revision+1,previous:previous.slice(0,-1)};
  }
  const result=structuredClone(old);
  const active=result.active;
  const from=nodeAt(map,result.positions[map.id]);
  const here=sceneRegion(map,from);
  const members=readyActors(profile,source);
  const inThisMap = () => need(active?.mapId===map.id,'Продолжите переход в исходной сцене.');
  const idle = () => need(!active,'Сначала завершите действующий переход.');
  const position = () => need(from,'Укажите начальную позицию партии.');
  function named(id) {
    const member=members.find(row=>row.id===id);
    need(member,'Выберите персонажа этой партии.');
    return member;
  }
  const dcValue = value=>bounded(value,0,100,'Укажите Сл. от 0 до 100.',true);
  const inputTime = value=>bounded(value,60,31536000,'Введите продолжительность.',true);
  const rolls = (expected,check)=>{
    need(Array.isArray(action.rows)&&action.rows.length===expected.length,'Нужен итог каждого выбранного участника.');
    const byId=new Map(action.rows.map(row=>[row?.id,row]));
    return expected.map(actor=>{
      need(byId.has(actor.id),'Нужен итог каждого выбранного участника.');
      return {...actor,...check(byId.get(actor.id),actor)};
    });
  };
  switch(action.command) {
  case 'activate': {
    idle();
    need(!result.pending,'Сначала рассмотрите текущую заявку.');
    result.scene=map.id;
    if(!from) {
      const region=map.regions.find(row=>row.id===action.regionId);
      const destination=region && (map.nodes.find(row=>row.regionId===region.id && row.center && !row.hidden) ??
        map.nodes.find(row=>row.regionId===region.id && !row.hidden));
      need(destination,'Выберите стартовый регион с центром или открытой локацией.');
      arrive(result,map,destination.id);
      reveal(result,map,region.id);
    }
    break;
  }
  case 'request': {
    idle(); position();
    need(activeScene(source)===map.id,'Сначала активируйте эту сцену.');
    need(!result.pending,'Мастер ещё рассматривает заявку.');
    const to=nodeAt(map,action.to);
    need(to && to.id!==from.id,'Выберите место назначения.');
    const edge=action.routeId?map.routes.find(row=>row.id===action.routeId):null;
    need(action.routeId ? edge && routeFrom(edge,from.id)===to.id : from.regionId===to.regionId,'Переход недоступен.');
    result.pending={id:randomId(),mapId:map.id,from:from.id,to:to.id,routeId:edge?.id ?? null,
      ...(['slow','normal','fast'].includes(action.pace)?{pace:action.pace}:{}),
      source:action.source==='players'?'players':'master'};
    result.requestStatus=null;
    break;
  }
  case 'reject':
    need(result.pending?.id===action.requestId && result.pending.mapId===map.id,'Заявка уже рассмотрена.');
    result.pending=null;
    result.requestStatus={mapId:map.id,status:'rejected'};
    break;
  case 'position':
  case 'teleport': {
    idle();
    need(!result.pending,'Сначала рассмотрите текущую заявку.');
    const kind=action.command;
    arrive(result,map,action.to,{kind, id:randomId(),navigation:kind==='teleport'?{source:text(action.source ?? '',200)}:null});
    break;
  }
  case 'settings':
    idle();
    result.movement=movementSettings(action.movement ?? {});
    need(Array.isArray(action.manual)&&action.manual.length<=20,'Можно указать до 20 участников.');
    result.manual=[...new Map(action.manual.map(name=>[text(name,90,true).trim().toLocaleLowerCase('ru'),name.trim()])).values()];
    result.walked=bounded(action.walked,0,24*HOUR,'Проверьте счётчик пути.',true);
    result.world=bounded(action.world,0,1e12,'Проверьте время мира.',true);
    result.guide=action.guide && members.some(row=>row.id===action.guide) ? action.guide : null;
    break;
  case 'begin': {
    idle(); position();
    const request=result.pending;
    if(request || result.scene) {
      need(request && request.mapId===map.id && request.id===action.requestId &&
        request.from===from.id && request.to===action.to &&
        request.routeId===(action.routeId ?? null),'Заявка изменилась или уже рассмотрена.');
    }
    const to=nodeAt(map,action.to);
    need(to && to.id!==from.id,'Выберите другой узел.');
    const edge=action.routeId ? map.routes.find(row=>row.id===action.routeId) : null;
    need(!action.routeId || edge && routeFrom(edge,from.id)===to.id,'Маршрут недоступен.');
    const route=from.regionId && from.regionId===to.regionId ? null : edge;
    const quote=travelQuote(map,result,from.id,to.id,route,action.pace,action.seconds ?? null);
    const risk=route ? quote.risk : action.risk===true&&!edge?.road;
    const dc=action.dc==null ? quote.dc : dcValue(action.dc);
    const navigation=risk ? {...outcome(action.total,dc),actor:named(action.actor).name,dc} : null;
    if(navigation&&!navigation.success) navigation.d6=bounded(action.d6,1,6,'Введите итог к6 потери пути.',true);
    const lost=navigation?.d6 ?? 0;
    const total = route ? duration(action.seconds ?? route.seconds,quote.pace,sceneRegion(map,to),route.road,result.movement,
      action.seconds==null?route.miles:null,lost) : Math.ceil(quote.seconds*(1+lost/10));
    result.active={id:randomId(),mapId:map.id,kind:route?'route':'local',from:from.id,to:to.id,routeId:edge?.id ?? null,
      total,elapsed:0,navigation,pace:quote.pace ?? 'normal',march:action.march===true,phase:'travel',members};
    if(request) {
      result.pending=null;
      result.requestStatus={mapId:map.id,status:'approved'};
    }
    entry(result,map,'begin','Подтверждён переход: '+to.title,{total,navigation,route:result.active.id});
    break;
  }
  case 'step': {
    inThisMap();
    need(active.phase==='travel','Сначала подтвердите отдых, марш или спасброски.');
    const next=leg(active.total,active.elapsed,result.walked,active.march);
    result.walked+=next.seconds;
    result.world+=next.seconds;
    active.elapsed+=next.seconds;
    if(next.seconds) entry(result,map,'step','Пройден этап', {seconds:next.seconds,route:active.id});
    if(next.dc) { active.phase='saves'; active.dc=next.dc; }
    else if(next.arrive) arrive(result,map,active.to,active);
    else if(!active.march) { active.phase='camp'; entry(result,map,'camp','Предел 8 часов. Партия остаётся в исходной точке.'); }
    break;
  }
  case 'allow-march':
    inThisMap();
    need(active.phase==='camp','Партия ещё не остановилась.');
    active.march=true; active.phase='travel';
    entry(result,map,'march','Мастер разрешил марш');
    break;
  case 'saves': {
    inThisMap();
    need(active.phase==='saves','Спасброски сейчас не требуются.');
    const rows=rolls(active.members,row=>({...outcome(row.total,active.dc),exempt:row.exempt===true}));
    for(const row of rows) {
      if(!row.success&&!row.exempt) result.exhaustion[row.id]=Math.min(6,(result.exhaustion[row.id] ?? 0)+1);
    }
    entry(result,map,'saves','Спасброски марша · Сл. '+active.dc,{rows,route:active.id});
    if(active.elapsed>=active.total) arrive(result,map,active.to,active);
    else {active.phase='travel'; delete active.dc;}
    break;
  }
  case 'rest': {
    if(active) {
      inThisMap();
      need(active.phase==='camp','Отдохнуть в пути можно на остановке.');
    }
    const long=action.long===true;
    const confirmed=new Set(action.confirmed ?? []);
    const participants=active?.members ?? members;
    need(confirmed.size>0 && [...confirmed].every(id=>participants.some(row=>row.id===id)),'Подтвердите отдых участников.');
    if(active) need(long&&participants.every(row=>confirmed.has(row.id)),'Для возобновления нужен общий долгий отдых.');
    const resting=participants.filter(row=>confirmed.has(row.id));
    validateRest(profile,result,action,resting);
    result.world+=inputTime(action.seconds);
    if(long) {
      for(const row of resting) {
        (result.restEnds??={})[row.id]=result.world;
        if(result.exhaustion[row.id]>0) result.exhaustion[row.id]--;
      }
      if(participants.every(row=>confirmed.has(row.id))) result.walked=0;
    }
    if(active) { active.phase='travel'; active.march=false; }
    entry(result,map,'rest',long?'Долгий отдых':'Короткий отдых',{seconds:action.seconds,actors:participants.filter(row=>confirmed.has(row.id)).map(row=>row.name)});
    break;
  }
  case 'stop':
    inThisMap();
    need(active.phase!=='saves','Сначала подтвердите обязательные спасброски.');
    result.active=null;
    entry(result,map,'stop','Переход прерван. Пройденное время сохранено.');
    break;
  case 'navigation': {
    idle(); position();
    const dc=action.dc==null?here.navigation:dcValue(action.dc);
    entry(result,map,'navigation','Ручная навигация',{actor:named(action.actor).name,dc,...outcome(action.total,dc)});
    break;
  }
  case 'search':
  case 'forage': {
    idle(); position();
    const forage=action.command==='forage';
    need(Array.isArray(action.rows)&&action.rows.length>0&&action.rows.length<=members.length,'Выберите участников.');
    const chosen=[...new Set(action.rows.map(row=>row.id))].map(named);
    const dc=forage?here.forage:here.search;
    const rows=rolls(chosen,(row,actor)=>{
      const rolled=outcome(row.total,dc);
      if(!forage) return rolled;
      need(!alreadyForaged(result,actor.id),actor.name+' уже искал пропитание в эти сутки.');
      result.checks[actor.id]=Math.floor(result.world/DAY);
      if(!rolled.success) return rolled;
      const wisdom=bounded(row.wisdom ?? actor.wisdom,-10,20,'Введите модификатор Мудрости.',true);
      return {...rolled,food:Math.max(0,bounded(row.food,1,6,'Введите к6 еды.',true)+wisdom),
        water:Math.max(0,bounded(row.water,1,6,'Введите к6 воды.',true)+wisdom)};
    });
    if(!forage&&action.reveal) {
      const target=nodeAt(map,action.reveal);
      need(target?.hidden&&target.regionId===from.regionId && !result.revealed[map.id]?.includes(target.id) &&
        rows.some(row=>row.total>=(target.search ?? dc)),'Локация недоступна для раскрытия с этими итогами.');
      reveal(result,map,target.id);
    }
    result.world+=HOUR;
    entry(result,map,action.command,forage?'Пропитание':'Поиск локаций',{...(forage?{harvestId:randomId()}:{}),rows,dc,revealed:action.reveal ?? null});
    break;
  }
  case 'reveal':
    need(map.nodes.some(row=>row.id===action.id)||map.regions.some(row=>row.id===action.id),'Выберите объект этой карты.');
    if(action.visible===true) reveal(result,map,action.id);
    else {
      result.revealed[map.id]=(result.revealed[map.id] ?? []).filter(id=>id!==action.id);
      if(map.regions.some(row=>row.id===action.id)) {
        const hidden=result.concealed ??= {};
        hidden[map.id]=[...new Set([...(hidden[map.id] ?? []),action.id])];
      }
    }
    entry(result,map,'visibility',action.visible===true?'Место раскрыто':'Раскрытие снято');
    break;
  case 'event': {
    position();
    let title,body,rolled;
    if(action.table!=null) {
      const table=here.tables?.[action.table];
      need(table,'Таблица не найдена.');
      rolled=action.roll==null ? Math.floor(die()*table.total)+1 : bounded(action.roll,1,table.total,'Введите итог броска таблицы.',true);
      ({title,text:body}=table.results.find(row=>row.first<=rolled&&rolled<=row.last));
    } else {
      title=text(action.title,200,true);
      body=text(action.text,20000);
    }
    result.events.push({id:randomId(),mapId:map.id,title,body,rolled,published:false});
    if(result.events.length>100) result.events.shift();
    entry(result,map,'event','Частное событие — '+title);
    break;
  }
  case 'remove-event': {
    const index=result.events.findIndex(row=>row.id===action.id&&row.mapId===map.id);
    need(index>=0,'Событие недоступно.');
    result.events.splice(index,1);
    break;
  }
  case 'publish': {
    const event=result.events.find(row=>row.id===action.id&&row.mapId===map.id);
    need(event&&!event.published,'Событие недоступно или уже опубликовано.');
    event.published=true;
    entry(result,map,'publish','Опубликовано: '+event.title);
    break;
  }
  default: throw new Error('Неизвестное действие путешествия.');
  }
  return {...result,lastMap:map.id,revision:source.revision+1,previous:[...previous,old].slice(-8)};
}

export function visiblePlaces(map,journey) {
  const revealed=new Set(journey.revealed?.[map.id]);
  const fog=closedRegions(map,revealed,new Set(journey.concealed?.[map.id]));
  const regions=map.regions.filter(row=>!fog.includes(row));
  const regionIds=new Set(regions.map(row=>row.id));
  const nodes=map.nodes.filter(row=>(!row.hidden||revealed.has(row.id))&&
    (!row.regionId||regionIds.has(row.regionId))&&!fog.some(r=>contains(r.points,row)));
  const known=new Map(nodes.map(node=>[node.id,node]));
  function visibleRoute(edge) {
    if(edge.hidden||!known.has(edge.from)||!known.has(edge.to)) return false;
    if(!fog.length) return true;
    const path=[known.get(edge.from),...edge.bends,known.get(edge.to)];
    return !fog.some(({points})=>points.some((p,i)=>path.some((q,j)=>
      j>0&&intersects(path[j-1],q,p,points[(i+1)%points.length]))));
  }
  return {regions,nodes,fog,visibleRoute,known};
}

export function publicMap(map,journey,background=null,mask=()=>null) {
  const {regions,nodes,fog,visibleRoute}=visiblePlaces(map,journey);
  const picture=map.backgroundPublic?background:null;
  const indexes=new Map(nodes.map((row,index)=>[row.id,index]));
  const routes=map.routes.filter(visibleRoute);
  const here=nodes.find(row=>row.id===journey.positions[map.id]);
  const region=regions.find(row=>row.id===here?.regionId);
  const last=journey.history?.at(-1);
  // Only indexes into the already filtered public list can cross the player boundary.
  const arrived=here && last?.mapId===map.id && ['route','local','teleport'].includes(last.kind);
  return {
    title:map.title,width:map.width,height:map.height,background:fog.length?mask(picture,fog):picture,
    walked:journey.walked,
    regions:regions.map(({title,description,color,points})=>({title,description,color,points})),
    nodes:nodes.map(({title,description,color,x,y,showName})=>({title,description,color,x,y,showName})),
    arrival:arrived ? {region:region?.title ?? '',path:routes.findIndex(row=>row.id===last.edge)} : null,
    routes:routes
      .map(row=>({from:indexes.get(row.from),to:indexes.get(row.to),bends:row.bends,road:row.road,oneWay:row.oneWay,
        estimate:routeEstimate(map,row)})),
    current:indexes.get(journey.positions[map.id]) ?? null,
    events:journey.events.filter(row=>row.mapId===map.id&&row.published).map(({title,body})=>({title,body}))
  };
}

export function publicDepartures(map,journey) {
  if(activeScene(journey)!==map.id || journey.pending || journey.active) return [];
  const {visibleRoute,nodes}=visiblePlaces(map,journey);
  const visible=new Set(nodes.map(row=>row.id));
  const current=journey.positions[map.id];
  if(!visible.has(current)) return [];
  return availableRoutes(map,current).flatMap(edge=>{
    const to=routeFrom(edge,current);
    return visibleRoute(edge)?[{routeId:edge.id,to,title:nodeAt(map,to).title}]:[];
  });
}
