import { terrains, paceNames, requireTravel as need, bounded } from './rules.mjs';
import {changedContours,conflicts,equal,intersects,overlapMessage,regionFor,relation} from './geometry.mjs';

export const fileFormat = 'workshop-pointcrawl';
const briefFormat = 'pointcrawl-map-brief';
export const text = (value,max,required=false) => {
  need(typeof value==='string' && value.length<=max && (!required || value.trim()),'Проверьте текстовое поле.');
  return value;
};
const id = value => text(value,100,true);
const list = (value,max) => {
  need(Array.isArray(value) && value.length<=max,'Проверьте количество объектов карты.');
  return value;
};
const axis = (value,max) => bounded(value,0,max,'Координата выходит за холст.');
const coordinate = (point,canvas) => ({x:axis(point?.x,canvas.width),y:axis(point?.y,canvas.height)});
const tint = value => typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#8db7a1';
const dataIds = entries => new Set(entries.map(row=>row.id));
const assetKinds = ['stock','npc','track','playlist','location'];
const links = value => list(value ?? [],30).map(link=>{
  need(assetKinds.includes(link?.kind),'Неизвестный тип материала.');
  return {kind:link.kind,id:id(link.id)};
});
const entity = value => ({id:id(value?.id),title:text(value.title,10000,true),
  description:text(value.description ?? '',10000),notes:text(value.notes ?? '',10000),
  hidden:value.hidden===true,assets:links(value.assets),color:tint(value.color)});

export const contains=(points,point)=>relation(points,point)===1;

export function polygon(values,canvas) {
  const points=list(values,150).map(p=>coordinate(p,canvas));
  need(points.length>=3,'У региона должно быть хотя бы три вершины.');
  let area = 0;
  for (let i=0;i<points.length;i++) {
    const a=points[i],b=points[(i+1)%points.length];
    need(!equal(a,b),'Соседние вершины совпадают.');
    area+=a.x*b.y-b.x*a.y;
    for (let j=i+2;j<points.length;j++) {
      if(i===0&&j===points.length-1) continue;
      need(!intersects(a,b,points[j],points[(j+1)%points.length]),'Контур региона пересекает сам себя.');
    }
  }
  need(Math.abs(area)>1e-8,'Укажите контур с ненулевой площадью.');
  return points;
}

export function eventTable(data) {
  need(data?.schemaVersion===1,'Нужна таблица событий schemaVersion 1.');
  const results=list(data.results,1000);
  need(results.length>0,'Добавьте результаты таблицы.');
  let total=0;
  const entries=results.map(row=>{
    const weight=bounded(row?.weight,1,10000,'Некорректный вес.',true);
    const first=total+1;
    total+=weight;
    return {weight,title:text(row.title,200,true),text:text(row.text,20000),first,last:total};
  });
  need(total<=1000000,'Сумма весов больше миллиона.');
  return {schemaVersion:1,name:text(data.name,200,true),description:text(data.description ?? '',20000),total,results:entries};
}

export function blankMap(title='Сцена путешествия') {
  return {id:null,title,summary:'',width:1600,height:1000,north:'up',context:'',background:null,backgroundPublic:false,
    regions:[],nodes:[],routes:[],notes:[],assets:[]};
}

export function readMap(value,{before}={}) {
  const canvas={width:bounded(value?.width,400,20000,'Ширина холста от 400 до 20 000.',true),
    height:bounded(value?.height,400,20000,'Высота холста от 400 до 20 000.',true)};
  need(value.north==='up','Север должен быть сверху.');
  const regions=list(value.regions,300).map(row=>{
    need(Object.hasOwn(terrains,row?.terrain),'Проверьте местность региона.');
    const preset=terrains[row.terrain];
    const maxPace=row.maxPace ?? preset.maxPace;
    need(Object.hasOwn(paceNames,maxPace),'Проверьте максимум темпа.');
    return {...entity(row),...(row.parentId?{parentId:id(row.parentId)}:{}),points:polygon(row.points,canvas),terrain:row.terrain,maxPace,equipped:row.equipped===true,
      navigation:bounded(row.navigation ?? preset.navigation,0,100,'Укажите Сл. навигации.',true),
      search:bounded(row.search ?? preset.search,0,100,'Укажите Сл. поиска.',true),
      forage:bounded(row.forage ?? preset.forage,0,100,'Укажите Сл. пропитания.',true),
      adjacent:list(row.adjacent ?? [],300).map(id),tables:list(row.tables ?? [],12).map(eventTable)};
  });
  const regionIds=dataIds(regions);
  const byId=new Map(regions.map(region=>[region.id,region]));
  for(const region of regions) {
    const seen=new Set([region.id]);
    for(let parent=region.parentId;parent;parent=byId.get(parent).parentId) {
      need(byId.has(parent)&&!seen.has(parent),'Проверьте родительский регион. Циклическая связь недопустима.');
      seen.add(parent);
    }
  }
  const edited=before===undefined?null:changedContours(before?.regions ?? [],regions);
  if(edited?.size) {
    const crossing=conflicts(regions,edited)[0];
    if(crossing) throw new Error(overlapMessage(crossing));
  }
  const centers=new Set();
  for(const region of regions) {
    need(region.adjacent.every(key=>key!==region.id && regionIds.has(key)),'Связь указывает на неизвестный регион.');
    region.adjacent=[...new Set(region.adjacent)];
  }
  const nodes=list(value.nodes,5000).map(row=>{
    const p=coordinate(row,canvas);
    const old=before?.nodes.find(item=>item.id===row.id);
    const touched=edited&&(!old||!equal(old,p)||edited.has(old.regionId)||
      regions.some(region=>edited.has(region.id)&&relation(region.points,p)>=0));
    const regionId=touched?regionFor(regions,p,old?.regionId ?? row.regionId):row?.regionId ?? null;
    const region=regions.find(item=>item.id===regionId);
    need(!regionId || region && relation(region.points,p)>=0,'Узел должен находиться внутри назначенного региона или на его границе.');
    const center=row.center===true&&!(touched&&old?.center&&old.regionId!==regionId);
    if(center) {
      need(region && !centers.has(regionId),'Регион может иметь только один центр.');
      centers.add(regionId);
    }
    return {...entity(row),...p,regionId,center,showName:row.showName!==false,
      search:row.search==null ? null : bounded(row.search,0,100,'Укажите Сл. поиска локации.',true)};
  });
  const nodeIds=dataIds(nodes);
  const routes=list(value.routes,10000).map(row=>{
    need(nodeIds.has(row?.from)&&nodeIds.has(row?.to)&&row.from!==row.to,'Связь должна соединять два разных узла.');
    const road=row.road===true;
    return {id:id(row.id),from:row.from,to:row.to,title:text(row.title ?? '',1000),oneWay:row.oneWay===true,
      road,risk:!road&&row.risk===true,hidden:row.hidden===true,notes:text(row.notes ?? '',10000),assets:links(row.assets),
      seconds:row.seconds==null ? null : bounded(row.seconds,1,31536000,'Укажите длительность.',true),
      miles:row.miles==null ? null : bounded(row.miles,.001,1e7,'Укажите расстояние.'),
      bends:list(row.bends ?? [],120).map(p=>coordinate(p,canvas))};
  });
  const notes=list(value.notes ?? [],5000).map(row=>({id:id(row?.id),text:text(row.text,10000,true),...coordinate(row,canvas)}));
  const all=[...regions,...nodes,...routes,...notes];
  need(dataIds(all).size===all.length,'Повторяется ID на карте.');
  return {id:value.id==null?null:id(value.id),title:text(value.title,200,true),summary:text(value.summary ?? '',500),
    assets:links(value.assets),...canvas,north:'up',
    context:text(value.context ?? '',100000),background:value.background==null ? null : id(value.background),
    backgroundPublic:value.backgroundPublic===true,regions,nodes,routes,notes};
}

export function importMap(data) {
  if(data?.format===fileFormat && data.schemaVersion===1) return readMap({...data.scene,id:null});
  need(data?.format===briefFormat && data.version===1 && data.canvas?.north==='up','Формат сцены или версия не поддерживаются.');
  const result={...blankMap(data.title),width:data.canvas.width,height:data.canvas.height,context:data.context ?? ''};
  const pairs=new Set();
  for(const item of list(data.items,5000)) {
    need(['node','note'].includes(item?.kind),'Неизвестный тип объекта Python-брифа.');
    const {id,x,y,text,description}=item;
    if(item.kind==='note') result.notes.push({id,x,y,text});
    else result.nodes.push({id,x,y,title:text,description:description ?? ''});
  }
  for(const edge of list(data.edges,10000)) {
    const pair=JSON.stringify([edge?.from,edge?.to].sort());
    need(!pairs.has(pair) && typeof edge?.label==='string','Повторяющаяся связь или неверная подпись.');
    pairs.add(pair);
    result.routes.push({id:edge.id,from:edge.from,to:edge.to,title:edge.label});
  }
  return readMap(result);
}

// Hierarchy controls disclosure only. Borders and paths stay independent.
export function closedRegions(map,revealed=new Set(),concealed=new Set()) {
  const regions=new Map(map.regions.map(row=>[row.id,row]));
  return map.regions.filter(row=>{
    for(let current=row;current;current=regions.get(current.parentId)) {
      if(concealed.has(current.id)||current.hidden&&!revealed.has(current.id)) return true;
    }
    return false;
  });
}
export function illustrationBrief(map,style,nodeIds,options={},journey) {
  // Campaign fog may further restrict the scene, never unhide a private template.
  const concealed=new Set(journey?.concealed?.[map.id]);
  const closed=closedRegions(map,new Set(),concealed);
  const regions=options.contours===false?[]:map.regions.filter(row=>!closed.includes(row))
    .map(({title,points,description})=>({
      title,points:points.map(({x,y})=>({x,y})),
      ...(options.regionDescriptions===true && description ? {description} : {})
    }));
  return {format:briefFormat,version:1,title:map.title,canvas:{width:map.width,height:map.height,north:'up'},
    regions,context:text(style,5000),items:map.nodes.filter(node=>!node.hidden && !concealed.has(node.id) && nodeIds.includes(node.id) &&
      !closed.some(region=>region.id===node.regionId || contains(region.points,node)))
      .map(node=>({id:node.id,kind:'node',text:node.title,description:node.description,x:node.x,y:node.y})),edges:[]};
}

export const exportMap = map => ({format:fileFormat,schemaVersion:1,scene:readMap(map)});
