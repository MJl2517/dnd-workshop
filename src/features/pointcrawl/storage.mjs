import { randomUUID } from 'node:crypto';
import { clipboard, dialog, nativeImage } from 'electron';
import { open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { selection } from '../campaigns/context.mjs';
import { imageDataUrl, pickCover } from '../context-cards/local-cover.mjs';
import { rasterSize, safeDimensions } from '../context-cards/raster.mjs';
import { exportMap, illustrationBrief, importMap, readMap, text } from './graph.mjs';
import { activeScene, applyJourney, initialJourney, publicDepartures, publicMap } from './journey.mjs';
import { fogRaster } from './fog.mjs';
import { artJobs } from './art-job.mjs';

const limit=5_000_000;
const fileLimit=12_000_000;
const pngLimit=10_000_000;
const safeName = name => name.replace(/[<>:"/\\|?*\p{Cc}]/gu,' ').trim().slice(0,100) || 'Сцена путешествия';
const attachKey = item => item.kind+':'+item.id;
const attached = map => [map,...map.regions,...map.nodes,...map.routes];
const assetRefs = map => attached(map).flatMap(row=>row.assets ?? []);
export const mapsFor = state => selection(state).setting?.travelScenes ?? [];

export function updatePointcrawl(state,action,database) {
  const {campaign,setting}=selection(state);
  if(!campaign || campaign.id!==action.campaignId || !setting) throw new Error('Выберите текущую кампанию.');
  const maps=setting.travelScenes ??= [];
  const known=maps.find(map=>map.id===(action.type==='pointcrawl-save'?action.id:action.mapId));
  if(action.type==='pointcrawl-save') {
    if(action.id!==null && !known) throw new Error('Сцена недоступна в этом сеттинге.');
    if(action.id===null && maps.length>=30) throw new Error('В сеттинге уже 30 сцен.');
    if(Buffer.byteLength(JSON.stringify(action.map))>limit) throw new Error('Сцену можно сохранить размером до 5 МБ.');
    const map=readMap({...action.map,id:known?.id ?? randomUUID()},{before:known ?? null});
    const siblings=state.campaigns.filter(row=>row.settingId===setting.id);
    const geometry = value=>JSON.stringify({...readMap(value),background:null,backgroundPublic:false});
    if(known && geometry(known)!==geometry(map) && siblings.some(row=>{
      const progress=state.profiles[row.id].pointcrawl;
      return progress?.active?.mapId===known.id || progress?.pending?.mapId===known.id;
    })) {
      throw new Error('Завершите или прервите переход в этой сцене перед правкой схемы.');
    }
    if(known && siblings.some(row=>{
      const current=state.profiles[row.id].pointcrawl?.positions[known.id];
      return current && !map.nodes.some(node=>node.id===current);
    })) throw new Error('В удаляемом узле находится партия одной из кампаний.');
    const permitted=new Set([
      ...map.nodes.map(row=>'location:'+row.id),
      ...(known?assetRefs(known).map(attachKey):[]),
      ...(setting.npcs ?? []).map(row=>'npc:'+row.id),
      ...(state.profiles[campaign.id].npcs ?? []).map(row=>'npc:'+row.id),
      ...database.stockItems(setting.id,campaign.id).map(row=>'stock:'+row.id),
      ...(database.readAudio()?.tracks ?? []).map(row=>'track:'+row.id),
      ...(database.readAudio()?.playlists ?? []).map(row=>'playlist:'+row.id)
    ]);
    if(assetRefs(map).some(ref=>!permitted.has(attachKey(ref)))) throw new Error('Уберите недоступные материалы или привяжите их в текущей кампании.');
    if(map.background!==known?.background && map.background && !database.stockItem(map.background,setting.id,campaign.id)) {
      throw new Error('Подложка недоступна в этой кампании.');
    }
    if(known) maps.splice(maps.indexOf(known),1,map);
    else maps.push(map);
    return map.id;
  }
  if(!known) throw new Error('Сцена недоступна.');
  if(action.type==='pointcrawl-remove') {
    const journeys=state.campaigns.filter(row=>row.settingId===setting.id)
      .map(row=>state.profiles[row.id].pointcrawl).filter(Boolean);
    const id=known.id;
    if(journeys.some(j=>j.active?.mapId===id||j.pending?.mapId===id))
      throw new Error('В одной из кампаний ещё есть переход или заявка на этой карте. Сначала завершите переход или отклоните заявку.');
    maps.splice(maps.indexOf(known),1);
    for(const journey of journeys) {
      if(![journey,...journey.previous].some(row=>row.scene===id||row.lastMap===id||row.active?.mapId===id||
        row.pending?.mapId===id||row.requestStatus?.mapId===id||row.positions[id]||row.concealed?.[id]||row.revealed[id]||
        row.events.some(item=>item.mapId===id)||row.history.some(item=>item.mapId===id))) continue;
      // Undo in another scene must never resurrect a removed map.
      journey.previous=journey.previous.filter(s=>s.active?.mapId!==id&&s.pending?.mapId!==id);
      for(const row of [journey,...journey.previous]) {
        for(const key of ['positions','revealed','concealed']) delete row[key]?.[id];
        for(const key of ['scene','lastMap']) if(row[key]===id) delete row[key];
        if(row.requestStatus?.mapId===id) delete row.requestStatus;
        for(const key of ['history','events']) row[key]=row[key].filter(item=>item.mapId!==id);
      }
      journey.revision++;
    }
    return id;
  }
  const profile=state.profiles[campaign.id];
  if(action.type==='pointcrawl-journey') {
    profile.pointcrawl=applyJourney(profile,known,action,randomUUID);
    return known.id;
  }
  throw new Error('Неизвестное действие pointcrawl.');
}

async function readJson(filename) {
  const file=await open(filename,'r');
  try {
    const stat=await file.stat();
    if(!stat.isFile() || stat.size<2 || stat.size>fileLimit) throw new Error('Выберите JSON до 12 МБ.');
    const buffer=Buffer.alloc(stat.size+1);
    let length=0;
    while(length<buffer.length) {
      const {bytesRead}=await file.read(buffer,length,buffer.length-length,length);
      if(!bytesRead) break;
      length+=bytesRead;
    }
    if(length!==stat.size) throw new Error('Файл изменился в процессе чтения.');
    try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,length))); }
    catch { throw new Error('Файл не является читаемым JSON UTF-8.'); }
  } finally { await file.close(); }
}

export function pointcrawlMain(window,database,getState,display) {
  const artwork=artJobs(window,database);
  let pending;
  let offers=new Map();
  const check = campaignId => {
    const context=selection(getState());
    if(!context.campaign || context.campaign.id!==campaignId) throw new Error('Сначала выберите кампанию.');
    return context;
  };
  let cached;
  function projection(map,setting,campaign,preview=false) {
    const picture=map.backgroundPublic && map.background && database.stockItem(map.background,setting.id,campaign.id) &&
      imageDataUrl(database.stockImage(map.background,false));
    const journey=getState().profiles[campaign.id].pointcrawl ?? initialJourney();
    const view=publicMap(map,journey,picture || null,(image,fog)=>{
      const key=JSON.stringify([map.width,map.height,image&&map.background,fog.map(row=>row.points)]);
      if(key!==cached?.key) cached={key,...fogRaster(map,image,fog)};
      return cached.url;
    });
    if(preview) return view;
    if(view.background && view.background===cached?.url) view.clouds=cached.clouds;
    offers=new Map();
    const departures=publicDepartures(map,journey).map(({routeId,to,title})=>{
      const token=randomUUID();
      offers.set(token,{mapId:map.id,campaignId:campaign.id,revision:journey.revision,routeId,to});
      return {token,title};
    });
    const pending=journey.pending?.mapId===map.id;
    const active=journey.active?.mapId===map.id;
    return {...view,departures,
      status:pending?'Заявка отправлена мастеру':active
        ? (journey.active.phase==='camp'?'Партия остановилась в пути':'Переход подтверждён')
        : journey.requestStatus?.mapId===map.id&&journey.requestStatus.status==='rejected'?'Мастер отклонил заявку':''};
  }
  return {
    cardArt(action) {
      if(!['card-generate','card-discard','art-cancel'].includes(action?.type)) throw new Error('Неизвестная команда арта.');
      return artwork(action);
    },
    // Only the confirmed import may insert an image, in the same transaction as the scene.
    prepareImport(action,state) {
      if(!pending||pending.token!==action.importToken||pending.campaign!==action.campaignId||action.id!==null)
        throw new Error('Выберите сцену заново.');
      const {map,picture}=pending;
      const outcome=updatePointcrawl(state,{...action,map:{...map,title:action.map.title}},database);
      if(!picture)return {outcome};
      const scene=mapsFor(state).find(row=>row.id===outcome);
      scene.background=randomUUID();
      return {outcome,image:{...picture,id:scene.background,scope:'setting',owner:state.context.setting,
        name:safeName(scene.title),category:'map',tags:['Pointcrawl']}};
    },
    committed(){pending=undefined;},
    playerRequest(event,token) {
      const offer=typeof token==='string' && token.length===36 && offers.get(token);
      if(!offer || !display.acceptsMapRequest(event,offer.mapId)) throw new Error('Переход больше недоступен.');
      const {campaign}=check(offer.campaignId);
      const state=getState();
      const map=mapsFor(state).find(row=>row.id===offer.mapId);
      const journey=state.profiles[campaign.id].pointcrawl ?? initialJourney();
      if(!map || journey.revision!==offer.revision || !publicDepartures(map,journey).some(item=>
        item.routeId===offer.routeId&&item.to===offer.to)) throw new Error('Переход больше недоступен.');
      return {type:'pointcrawl-journey',command:'request',source:'players',...offer};
    },
    refresh(id) {
      const state=getState();
      const {setting,campaign}=selection(state);
      const map=mapsFor(state).find(row=>row.id===id);
      if(map&&campaign&&display.primaryMap()===id) return display.refreshMap(id,projection(map,setting,campaign));
    },
    async handle(action) {
      const {campaign,setting}=check(action?.campaignId);
      if(action.type==='return-map') {
        const id=display.primaryMap();
        const map=mapsFor(getState()).find(row=>row.id===id);
        const journey=getState().profiles[campaign.id].pointcrawl ?? initialJourney();
        if(!map || activeScene(journey)!==map.id) throw new Error('Сначала покажите карту текущего путешествия.');
        return display.returnMap(map.id);
      }
      const map=mapsFor(getState()).find(row=>row.id===action.id);
      const journey=getState().profiles[campaign.id].pointcrawl;
      if(typeof action.type==='string' && action.type.startsWith('art-')) return artwork(action,campaign,setting,map,journey);
      if(action.type==='preview-map'&&map) return projection(map,setting,campaign,true);
      if(action.type==='show-map') {
        if(!map) throw new Error('Сцена недоступна.');
        if(!display.isShowing('pointcrawl',map.id) && activeScene(getState().profiles[campaign.id].pointcrawl ?? initialJourney())!==map.id) {
          throw new Error('Сначала активируйте эту сцену.');
        }
        return display.toggleMap(map.id,projection(map,setting,campaign));
      }
      if(action.type==='choose-map'||action.type==='copy-scene') {
        pending=undefined;
        let imported,picture;
        if(action.type==='choose-map'){
          const result=await dialog.showOpenDialog(window,{title:'Импорт сцены путешествия',properties:['openFile'],
            filters:[{name:'JSON pointcrawl',extensions:['json']}]});
          if(result.canceled)return null;
          const file=await readJson(result.filePaths[0]);
          imported=importMap(file);
          if(file.backgroundJPEG!=null){
            const raw=file.backgroundJPEG;
            if(typeof raw!=='string'||raw.length>7000000||!/^[a-zA-Z0-9+/]+=*$/.test(raw))
              throw new Error('Повреждена подложка сцены.');
            const bytes=Buffer.from(raw,'base64');
            if(!safeDimensions(rasterSize(bytes,'.jpg')))throw new Error('Некорректная подложка JPEG.');
            const image=nativeImage.createFromBuffer(bytes);
            if(image.isEmpty()||!safeDimensions(image.getSize()))throw new Error('Не удалось открыть подложку.');
            const width=Math.min(480,image.getSize().width);
            picture={image:image.toJPEG(90),thumbnail:image.resize({width}).toJPEG(80)};
            imported.background=null;
          }
        }else{
          const source=getState().settings.find(row=>row.id===action.settingId&&row.id!==setting.id);
          const scene=source?.travelScenes?.find(row=>row.id===action.id);
          if(!scene)throw new Error('Исходная сцена не найдена.');
          imported=importMap(exportMap(scene));
          if(scene.background&&database.stockItem(scene.background,source.id,null)){
            picture={image:database.stockImage(scene.background,false),thumbnail:database.stockImage(scene.background,true)};
            imported.background=null;
          }
        }
        check(campaign.id);
        const allowed = new Set([
          ...imported.nodes.map(row=>'location:'+row.id),
          ...(setting.npcs ?? []).map(row=>'npc:'+row.id),...(getState().profiles[campaign.id].npcs ?? []).map(row=>'npc:'+row.id),
          ...database.stockItems(setting.id,campaign.id).map(row=>'stock:'+row.id),
          ...(database.readAudio()?.tracks ?? []).map(row=>'track:'+row.id),
          ...(database.readAudio()?.playlists ?? []).map(row=>'playlist:'+row.id)
        ]);
        let omitted=0;
        for(const row of attached(imported)) {
          const keep=row.assets.filter(asset=>allowed.has(attachKey(asset)));
          omitted+=row.assets.length-keep.length;
          row.assets=keep;
        }
        if(imported.background && !database.stockItem(imported.background,setting.id,campaign.id)) {
          omitted++; imported.background=null; imported.backgroundPublic=false;
        }
        imported.backgroundPublic=false;
        pending={campaign:campaign.id,map:imported,picture,token:randomUUID()};
        return {map:imported,omitted,token:pending.token,hasImage:Boolean(picture||imported.background)};
      }
      if(action.type==='background') {
        const bytes=await pickCover(window,'Выберите подложку карты');
        if(!bytes) return null;
        check(campaign.id);
        const id=randomUUID();
        database.addStock({id,scope:'setting',owner:setting.id,name:safeName(text(action.name,120,true)),
          category:'map',tags:['Pointcrawl'],...bytes});
        return id;
      }
      if(!map) throw new Error('Сохраните сцену перед экспортом.');
      if(action.type==='copy-prompt') {
        if(!Array.isArray(action.nodeIds)||action.nodeIds.length>1000) throw new Error('Проверьте выбранные точки.');
        const brief=illustrationBrief({...map,title:'Черновик карты'},action.style,action.nodeIds,action,journey);
        const items=brief.items.map(({text,description,x,y})=>({text,description,x,y}));
        clipboard.writeText('Создай иллюстрацию карты для настольной игры. Сохрани пропорции и расположение мест. В regions указаны замкнутые контуры областей в пикселях от левого верхнего угла, X вправо, Y вниз. Соблюдай границы и пространство за ними, передай переходы естественным рельефом. Без обводки, маркеров, подписей, сетки и линий путей.\n\n'+
          JSON.stringify({canvas:brief.canvas,style:brief.context,regions:brief.regions,items},null,2));
        return true;
      }
      if(action.type==='json') {
        const file=await dialog.showSaveDialog(window,{title:'Экспорт игровой схемы',defaultPath:safeName(map.title)+'.json',
          filters:[{name:'JSON',extensions:['json']}]});
        if(file.canceled) return false;
        check(campaign.id);
        const payload=exportMap(map);
        if(map.background&&database.stockItem(map.background,setting.id,campaign.id))
          payload.backgroundJPEG=Buffer.from(database.stockImage(map.background,false)).toString('base64');
        let json=JSON.stringify(payload,null,2);
        if(Buffer.byteLength(json)>=fileLimit)json=JSON.stringify(payload);
        if(Buffer.byteLength(json)>=fileLimit)throw new Error('Файл с подложкой превышает 12 МБ.');
        await writeFile(file.filePath,json+'\n','utf8');
        return true;
      }
      if(action.type==='png' || action.type==='brief') {
        if(action.type==='brief') {
          const file=await dialog.showSaveDialog(window,{title:'Экспорт брифа иллюстрации',defaultPath:'Бриф иллюстрации.json',
            filters:[{name:'JSON',extensions:['json']}]});
          if(file.canceled) return false;
          if(!Array.isArray(action.nodeIds)||action.nodeIds.length>1000) throw new Error('Проверьте выбранные точки.');
          const brief=illustrationBrief({...map,title:'Черновик карты'},action.style,action.nodeIds,action,journey);
          brief.items=brief.items.map((row,index)=>({...row,id:'place-'+(index+1)}));
          check(campaign.id);
          await writeFile(file.filePath,JSON.stringify(brief,null,2)+'\n','utf8');
          return true;
        }
        const raw=action.png;
        if(typeof raw!=='string' || raw.length>pngLimit*4/3 || !/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(raw)) {
          throw new Error('Не удалось подготовить PNG.');
        }
        const data=Buffer.from(raw.slice(22),'base64');
        if(!safeDimensions(rasterSize(data,'.png'))) throw new Error('Некорректный PNG.');
        const file=await dialog.showSaveDialog(window,{title:'Экспорт изображения схемы',
          defaultPath:safeName(map.title)+' — схема.png',filters:[{name:'PNG',extensions:['png']}]});
        if(file.canceled) return false;
        check(campaign.id);
        await writeFile(file.filePath,data);
        return true;
      }
      throw new Error('Неизвестное файловое действие.');
    }
  };
}
