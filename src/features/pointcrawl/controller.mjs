import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { banner } from '../../renderer/ui/interior.mjs';
import { selection } from '../campaigns/context.mjs';
import { npcCatalog } from '../npcs/model.mjs';
import { stockCategories } from '../media/stock-categories.mjs';
import { setupEditor } from './editor.mjs';
import { setupTravel } from './live.mjs';
import { blankMap } from './graph.mjs';
import { activeScene, initialJourney } from './journey.mjs';

export function setupPointcrawl({view,getState,getProfile,api,entry,change,render,artwork,npcs,stock,audio,showError}) {
  let editorId, gameId;
  const all=()=>selection(getState()).setting?.travelScenes ?? [];
  const getSaved=id=>all().find(map=>map.id===id);
  const campaignId=()=>getState().context.campaign;
  const files=fields=>api.pointcrawl({campaignId:campaignId(),...fields});
  const readBackground=(id,thumbnail=false)=>api.stock({type:'read',campaignId:campaignId(),id,thumbnail});
  async function catalog() {
    const campaign=campaignId();
    const [images,sounds]=await Promise.all([
      api.stock({type:'list',campaignId:campaign}),api.audio({type:'library'})
    ]);
    if(campaign!==campaignId()) return [];
    return [
      ...images.map(image=>({kind:'stock',id:image.id,title:image.name,category:stockCategories[image.category],tags:image.tags})),
      ...npcCatalog(getState()).map(row=>({kind:'npc',id:row.id,title:row.name,category:'NPC',tags:row.tags})),
      ...sounds.tracks.map(row=>({kind:'track',id:row.id,title:row.title,category:'Трек',tags:row.tags})),
      ...sounds.playlists.map(row=>({kind:'playlist',id:row.id,title:row.name,category:'Плейлист'}))
    ];
  }
  function changeMap(map,onSuccess,importToken) {
    return change({type:'pointcrawl-save',id:map.id,map,importToken},onSuccess,message=>{if(!entry.reportError(message))showError(message);});
  }
  const editor=setupEditor({entry,files,getProfile,render,catalog,readBackground,showError,getSaved,changeMap,onBlur:api.onBlur,
    close() {const id=editorId;editorId=undefined;render(`[data-pc-card="${id}"]`);}});
  const game=setupTravel({entry,getProfile,files,changeMap,render,readBackground,showError,onDisplay:api.onPlayerDisplay,
    commit(action,onSuccess) {
      change({type:'pointcrawl-journey',...action},()=>{onSuccess();render();});
    },
    materialActions(action,asset,trigger) {
      const {kind,id}=asset;
      if(action==='asset-play') return audio().startAsset(kind,id);
      if(action==='asset-open') return kind==='npc'?npcs.open(id,trigger):stock.openLinked(id,trigger);
      return (kind==='npc'?api.npcPortrait:api.stock)({type:'toggle-display',campaignId:campaignId(),id});
    }
  });

  function saveNew(map,token) {
    changeMap(map,id=>{entry.close();render(`[data-pc-card="${id}"]`);},token);
  }
  function newScene() {
    entry.open({title:'Новая сцена',caption:'Создать сцену',
      fields:`<label class="monster-field">Название<input name="title" maxlength="200" required></label>
        <label class="monster-field">Короткое описание<textarea name="summary" maxlength="500" rows="3"></textarea></label>`,
      submit:values=>saveNew({...blankMap(values.get('title').trim()),summary:values.get('summary').trim()})});
  }
  async function importScene(action,button){
    button.disabled=true;
    try{
      const item=await files(action);
      if(!item||!button.isConnected||button.closest('dialog:not([open])'))return;
      const {map,omitted,hasImage,token}=item;
      entry.open({title:'Импорт сцены',context:'Новая копия · '+selection(getState()).setting.name,caption:'Импортировать',
        fields:`<label class="monster-field">Название<input name="title" required maxlength="200" value="${encode(map.title)}"></label>
          <p>Локации · ${map.nodes.length}　Пути · ${map.routes.length}　Регионы · ${map.regions.length}</p>
          <p class="caption">${hasImage?'С подложкой.':'Без подложки.'} Заметки мастера сохранятся. Прогресс партии не переносится. Показ карты игрокам выключен.</p>
          ${omitted?`<p>Пропущено недоступных привязок · ${omitted}</p>`:''}`,
        submit:values=>saveNew({...map,title:values.get('title').trim()},token)});
    }catch(error){if(!entry.reportError(ipcMessage(error)))showError(ipcMessage(error));}
    finally{button.disabled=false;}
  }
  function importOptions(){
    const state=getState();
    const options=state.settings.filter(s=>s.id!==state.context.setting).flatMap(s=>{
      const system=state.systems.find(row=>row.id===s.systemId);
      return (s.travelScenes??[]).map(map=>({id:map.id,settingId:s.id,title:map.title,source:system.name+' / '+s.name}));
    });
    entry.open({title:'Импорт сцены',context:'В мир «'+selection(state).setting.name+'»',caption:'Из файла JSON…',
      fields:`<label class="monster-field">Из другого мира<input type="search" placeholder="Система, мир или сцена" data-scenes-query></label>
        <div class="pc-source-list"></div>`,submit:()=>{}});
    const search=$('[data-scenes-query]');
    const list=$('.pc-source-list');
    const file=$('#entry-form button[type=submit]');
    file.type='button';
    file.onclick=()=>importScene({type:'choose-map'},file);
    function draw(count=20){
      const term=search.value.trim().toLowerCase();
      const matches=options.filter(row=>(row.source+' '+row.title).toLowerCase().includes(term));
      list.innerHTML=matches.slice(0,count).map((row,i)=>`<button class="button" type="button" data-source="${i}"><strong>${encode(row.title)}</strong><span class="caption">${encode(row.source)}</span></button>`).join('')||
        '<p class="caption">В других мирах подходящих сцен нет.</p>';
      if(count<matches.length)list.insertAdjacentHTML('beforeend','<button class="button" type="button" data-more>Ещё</button>');
      list.onclick=event=>{
        const button=event.target.closest('button');
        if(!button)return;
        if(button.hasAttribute('data-more'))return draw(count+20);
        const {id,settingId}=matches[button.dataset.source];
        importScene({type:'copy-scene',settingId,id},button);
      };
    }
    search.oninput=()=>draw();
    draw();
  }
  function miniature(map) {
    if(!map.nodes.length&&!map.regions.length) return `<svg viewBox="0 0 100 100" class="pc-rose" aria-hidden="true">
      <circle cx="50" cy="50" r="36"/><circle cx="50" cy="50" r="31" stroke-dasharray="1 3"/>
      <path d="M22 22 50 42 78 22 58 50 78 78 50 58 22 78 42 50Z"/>
      <path fill="#283934" d="M50 3 58 42 97 50 58 58 50 97 42 58 3 50 42 42Z"/>
      <path fill="currentColor" d="M50 3V50L42 42ZM97 50H50L58 42ZM50 97V50L58 58ZM3 50H50L42 58Z"/>
      <circle cx="50" cy="50" r="4" fill="#192520"/></svg>`;
    const nodes=new Map(map.nodes.map(row=>[row.id,row]));
    const points=rows=>rows.map(p=>p.x+','+p.y).join(' ');
    return `<svg aria-hidden="true" viewBox="0 0 ${map.width} ${map.height}">
      ${map.regions.map(r=>`<polygon points="${points(r.points)}"/>`).join('')}
      ${map.routes.map(r=>`<polyline points="${points([nodes.get(r.from),...r.bends,nodes.get(r.to)])}"/>`).join('')}
      ${map.nodes.map(n=>`<circle cx="${n.x}" cy="${n.y}" r="${Math.max(map.width,map.height)/35}"/>`).join('')}
    </svg>`;
  }
  function overview(host,scenes) {
    host.innerHTML=`<section class="panel pc-overview">
      <header class="pc-head"><h2>Сцены путешествия</h2><div class="actions"><button type="button" class="button" data-import-scene>${icon('upload')}Импорт сцены</button><button class="button primary" type="button" data-pc-new>${icon('plus')}Новая сцена</button></div></header>
      ${scenes.length?`<div class="pc-card-grid">${scenes.map(map=>`<div class="pc-card-wrap"><button class="pc-scene-card" type="button" data-pc-card="${encode(map.id)}">
        <span class="pc-card-image">${miniature(map)}${map.background?'<img alt="" hidden>':''}</span>
        <span class="pc-card-text"><strong>${encode(map.title)}</strong>${map.summary?`<span>${encode(map.summary)}</span>`:''}</span>
      </button><div class="pc-card-tools">
        <span>${map.nodes.length||map.regions.length||map.routes.length?`Локации · ${map.nodes.length}　Регионы · ${map.regions.length}`:'Без разметки'}</span>
        <button type="button" class="plain" data-export-scene="${encode(map.id)}" aria-label="Экспорт JSON" title="Экспорт JSON с заметками мастера и подложкой">${icon('upload')}</button>
        <button type="button" class="plain" data-delete-map="${encode(map.id)}" aria-label="Удалить карту ${encode(map.title)}" title="Удалить карту">${icon('trash')}</button></div></div>`).join('')}</div>`:'<p class="caption">Создайте сцену, чтобы открыть редактор карты.</p>'}
    </section>`;
    host.querySelector('[data-pc-new]').addEventListener('click',newScene);
    host.querySelector('[data-import-scene]').onclick=importOptions;
    for(const button of host.querySelectorAll('[data-delete-map]')) button.onclick=()=>{
      const map=getSaved(button.dataset.deleteMap);
      const {setting}=selection(getState());
      const count=getState().campaigns.filter(row=>row.settingId===setting.id).length;
      entry.open({title:'Удалить карту путешествия?',context:map.title,danger:true,caption:'Удалить карту',
        fields:`<p>Карта общая для сеттинга «${encode(setting.name)}». Кампаний в нём: ${count}. Будут удалены схема, позиции, открытия и события этой карты во всех этих кампаниях. Файлы галереи и время пути сохранятся.</p>`,
        submit:()=>change({type:'pointcrawl-remove',mapId:map.id},()=>{entry.close();render();})});
    };
    for(const button of host.querySelectorAll('[data-export-scene]')){
      button.onclick=async()=>{
        button.disabled=true;
        try{await files({type:'json',id:button.dataset.exportScene});}
        catch(error){showError(ipcMessage(error));}
        finally{button.disabled=false;}
      };
    }
    for(const card of host.querySelectorAll('[data-pc-card]')) {
      const map=getSaved(card.dataset.pcCard);
      card.addEventListener('click',()=>{editorId=map.id;editor.open(map);render();});
      if(map.background) readBackground(map.background,true).then(url=>{
        const image=card.querySelector('img');
        if(card.isConnected && url) {image.src=url;image.hidden=false;}
      }).catch(()=>{});
    }
  }
  function mount() {
    const host=view.querySelector('[data-pc-page]');
    if(!host) return;
    const available=all();
    if(host.dataset.pcPage==='prep') {
      const editing=getSaved(editorId);
      if(editing) editor.mount(host,editing);
      else overview(host,available);
      return;
    }
    const journey=getProfile().pointcrawl ?? initialJourney();
    const map=getSaved(gameId) ?? getSaved(activeScene(journey)) ?? available[0];
    host.innerHTML = (available.length?`<details class="panel pc-scenes">
      <summary>Сцены сеттинга · ${encode(map?.title ?? '')}</summary>
      <label class="monster-field">Найти сцену<input type="search" data-pc-scenes-search autocomplete="off"></label>
      <div class="pc-scene-options" data-pc-scenes-list></div></details>`:'') + '<div data-pc-page-body></div>';
    if(available.length) {
      const search=host.querySelector('[data-pc-scenes-search]');
      const options=host.querySelector('[data-pc-scenes-list]');
      const refresh=()=>{
        const query=search.value.trim().toLocaleLowerCase('ru');
        const rows=available.filter(row=>row.title.toLocaleLowerCase('ru').includes(query));
        options.innerHTML=rows.slice(0,20).map(row=>`<button class="button" type="button" data-pc-map-choice="${encode(row.id)}"
          aria-pressed="${row.id===map?.id}">${encode(row.title)}</button>`).join('') || '<p class="caption">Сцены не найдены.</p>';
        if(rows.length>20) options.insertAdjacentHTML('beforeend','<small>Уточните название.</small>');
      };
      search.addEventListener('input',refresh);
      options.addEventListener('click',event=>{
        const id=event.target.closest('button')?.dataset.pcMapChoice;
        const item=getSaved(id);
        if(!item) return;
        gameId=id;game.reset();render();
      });
      refresh();
    }
    const body=host.querySelector('[data-pc-page-body]');
    game.mount(body,map,catalog);
  }
  return {
    mount,
    reset() {editorId=gameId=undefined;editor.reset();game.reset();},
    page:campaign=>banner(campaign.name,'Путешествие','live',campaign.scene,'travel',artwork)+
      '<div class="pc-page" data-pc-page="live"></div>'
  };
}
