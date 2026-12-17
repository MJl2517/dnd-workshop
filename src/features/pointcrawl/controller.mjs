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
  function changeMap(map,onSuccess) {
    return change({type:'pointcrawl-save',id:map.id,map},onSuccess,message=>{if(!entry.reportError(message))showError(message);});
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

  function saveNew(map) {
    changeMap(map,id=>{entry.close();render(`[data-pc-card="${id}"]`);});
  }
  function newScene() {
    entry.open({title:'Новая сцена',caption:'Создать сцену',
      fields:`<label class="monster-field">Название<input name="title" maxlength="200" required></label>
        <label class="monster-field">Короткое описание<textarea name="summary" maxlength="500" rows="3"></textarea></label>`,
      leadingAction:'<button class="button" type="button" data-import-scene>Импорт JSON…</button>',
      submit:values=>saveNew({...blankMap(values.get('title').trim()),summary:values.get('summary').trim()})});
    $('#entry-form [data-import-scene]').addEventListener('click',async event=>{
      const button=event.currentTarget;
      button.disabled=true;
      try {
        const item=await files({type:'choose-map'});
        if(!item||!button.isConnected) return;
        entry.open({title:'Импортировать как новую сцену?',context:item.map.title,caption:'Импортировать',
          fields:`<p>Локации: ${item.map.nodes.length} · пути: ${item.map.routes.length} · регионы: ${item.map.regions.length}</p>
            ${item.omitted?`<p>Недоступных привязок пропущено: ${item.omitted}.</p>`:''}`,
          submit:()=>saveNew(item.map)});
      } catch(error){entry.reportError(ipcMessage(error));}
      finally {button.disabled=false;}
    });
  }
  function overview(host,scenes) {
    host.innerHTML=`<section class="panel pc-overview">
      <header class="pc-head"><h2>Сцены путешествия</h2><button class="button primary" type="button" data-pc-new>${icon('plus')}Новая сцена</button></header>
      ${scenes.length?`<div class="pc-card-grid">${scenes.map(map=>`<button class="pc-scene-card" type="button" data-pc-card="${encode(map.id)}">
        <span class="pc-card-image">${icon('scene')}${map.background?'<img alt="" hidden>':''}</span>
        <span class="pc-card-text"><strong>${encode(map.title)}</strong>${map.summary?`<span>${encode(map.summary)}</span>`:''}</span>
      </button>`).join('')}</div>`:'<p class="caption">Создайте сцену, чтобы открыть редактор карты.</p>'}
    </section>`;
    host.querySelector('[data-pc-new]').addEventListener('click',newScene);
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
