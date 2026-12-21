import {generatorButton} from '../generators/button.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { illustrationBrief, readMap } from './graph.mjs';
import { fitRegion } from './fit.mjs';
import { drawMap, paintPng } from './drawing.mjs';
import { paceNames, terrains } from './rules.mjs';
import { attachFields, setupAttachments, locationLinks } from './materials.mjs';
import {conflicts,equal,insertVertex,linkBorders,moveVertex,overlapMessage,regionFor,removeVertex,snapContour} from './geometry.mjs';

const groups={node:'nodes',region:'regions',note:'notes',route:'routes'};
const toolNames={select:['Выбрать',''],node:['Локация','pin'],route:['Путь','arrow'],region:['Регион','scene'],note:['Заметка','journal']};
const typeNames={node:'Локация',region:'Регион',route:'Путь',note:'Заметка'};
const uid=()=>crypto.randomUUID();
const attr=value=>encode(value ?? '');
const field=(label,name,value,extra='')=>`<label class="monster-field">${label}<input name="${name}" value="${attr(value)}" ${extra}></label>`;
const area=(label,name,value,max=10000)=>`<label class="monster-field">${label}<textarea name="${name}" maxlength="${max}" rows="3">${attr(value)}</textarea></label>`;
const check=(label,name,on)=>`<label class="combat-temp"><input type="checkbox" name="${name}" role="switch" ${on?'checked':''}> ${label}</label>`;
const defaults=()=>({id:uid(),title:'',description:'',notes:'',hidden:false,color:'#8db7a1',assets:[]});
const lon=(name,value)=>field(name,'x',value,'type="number" step="any" min="0" required');

const assetKey=asset=>asset.kind+':'+asset.id;
const refs=picker=>picker.values().map(key=>({kind:key.split(':')[0],id:key.slice(key.indexOf(':')+1)}));

export function setupEditor({entry, getProfile, files, changeMap, render, catalog, readBackground, showError, getSaved, close, onBlur}) {
  let host;
  let svg;
  let draft;
  let selected;
  let dirty=false;
  let tool='select';
  let points=[];
  let hover;
  let reshape;
  let preview;
  let vertexIndex;
  let conflictRegions;
  let existingConflicts=[];
  let from;
  let drag;
  let space=false;
  let background;
  let zoom=1;
  let offset={x:0,y:0};
  let pending=false;
  let selectionQuery='';
  let cameraId;
  let paneOpen=false;
  let pointerEvents;
  const release=()=>{space=false;stopPointer(true);};
  onBlur(release);
  const object = () => selected && draft[groups[selected.kind]].find(row=>row.id===selected.id);
  const live = () => host?.isConnected && host.dataset.pcMode==='editor';
  const show = message => {
    const status=live()&&host.querySelector('[data-pc-editor-status]');
    if(status) status.textContent=message;
    else showError(message);
  };
  function resetShape() {points=[];from=undefined;hover=undefined;reshape=undefined;}
  function resetView() {zoom=1; offset={x:0,y:0};}
  function setMap(map,unsaved=false) {
    draft=map ? structuredClone(map) : undefined;
    dirty=unsaved;
    selected=undefined;
    vertexIndex=undefined;
    preview=undefined;
    tool='select';
    background=null;
    selectionQuery='';
    paneOpen=false;
    resetShape();
    resetView();
    cameraId=uid();
  }
  function loadArt() {
    const request=cameraId;
    if(!draft?.background) {background=null; draw();return;}
    readBackground(draft.background).then(url=>{
      if(request!==cameraId||!live()) return;
      background=url;draw();
    }).catch(()=>{if(request===cameraId) show('Подложка этой сцены недоступна в кампании.');});
  }
  function draw() {
    if(!live()||!svg) return;
    svg.setAttribute('viewBox',`${offset.x} ${offset.y} ${draft.width/zoom} ${draft.height/zoom}`);
    let regionDraft,outline,problem;
    if(tool==='region'&&points.length) {
      const snapped=regionPoints();
      regionDraft=snapped;
      if(points.length>=3&&!reshape) {
        try {
          outline=fitRegion(snapped,draft);
          regionDraft=[];
        } catch(error) {problem=error.message;}
      }
      if(hover) regionDraft=[...regionDraft,...(outline?[snapped.at(-1)]:[]),hover];
    }
    if(conflictRegions!==draft.regions) {
      conflictRegions=draft.regions;
      existingConflicts=conflicts(conflictRegions);
    }
    const drafting=regionDraft ?? (from?[draft.nodes.find(row=>row.id===from),...points].filter(Boolean):points);
    svg.dataset.invalid=String(Boolean(preview?.error));
    svg.innerHTML=drawMap(preview?.map ?? draft,{journey:getProfile().pointcrawl ?? {},background,selected,drafting,outline,labelRatio:.67,edit:tool==='select',
      selectedVertex:preview?.vertex ?? vertexIndex,conflicted:existingConflicts.flat().map(row=>row.id)});
    host.querySelector('[data-pc-legacy-warning]').textContent=existingConflicts.length?overlapMessage(existingConflicts[0]):'';
    host.querySelector('[data-pc-dirty]').textContent=dirty ? 'Есть несохранённые изменения' : 'Схема сохранена';
    host.querySelector('[data-pc-finish]').hidden=tool!=='region'||points.length<3;
    const help=host.querySelector('[data-pc-help]');
    help.textContent={
      select:selected?.kind==='region'?'«+» добавляет вершину. Перетащите её или выберите и нажмите Delete.':'',
      node:'Щёлкните по холсту, чтобы поставить центр узла.',
      region:problem || (reshape?'Замените контур. ':'Можно заходить на соседей. Заливка показывает итог. ')+'Enter — замкнуть, Backspace — шаг назад.',
      route:from?'Щёлкайте изгибы, затем узел назначения.':'Выберите узел отправления.',
      note:'Щёлкните место для заметки мастера.'
    }[tool];
  }
  function setTool(next) {
    tool=next; resetShape();
    for(const button of host.querySelectorAll('[data-pc-tool]')) button.setAttribute('aria-pressed',String(button.dataset.pcTool===next));
    svg.dataset.tool=next;
    draw();
  }
  function sidebar() {
    if(!live()) return;
    const pane=host.querySelector('[data-pc-inspector]');
    pane.hidden=!paneOpen;
    host.querySelector('[data-pc-editor=objects]').setAttribute('aria-expanded',String(paneOpen));
    if(!paneOpen) return;
    const row=object();
    pane.innerHTML='<header class="pc-head"><strong>Объекты</strong><button class="button" type="button" data-pc-editor="objects" aria-label="Закрыть панель">×</button></header>'+
      (row?`<p class="eyebrow">${typeNames[selected.kind]}</p><h3>${attr(row.title || row.text || 'Путь')}</h3>
      ${selected.kind==='node'||selected.kind==='note'?`<p class="caption">X ${row.x.toFixed(1)} · Y ${row.y.toFixed(1)}</p>`:''}
      ${selected.kind==='region'?`<p class="caption">${terrains[row.terrain].name} · ${row.points.length} вершин</p>`:''}
      ${selected.kind==='route'?`<p class="caption">${row.seconds===null?'Время ещё не задано':row.seconds/60+' мин'} · ${row.road?'Дорога':'Без дороги'}</p>`:''}
      <div class="actions"><button class="button" type="button" data-pc-editor="edit">${icon('edit')}Свойства</button>
      ${selected.kind==='region'&&draft.id?generatorButton('region',row.id,draft.id):''}
      ${selected.kind==='region'&&existingConflicts.some(pair=>pair.includes(row))?
        '<button class="button" type="button" data-pc-editor="reshape">Заменить контур</button>':''}
      ${selected.kind==='region'&&vertexIndex!=null?'<button class="button" type="button" data-pc-editor="remove-vertex">Убрать вершину</button>':''}</div>`:
      '<p class="caption">Выберите объект на карте или найдите в списке.</p>')+
      `<label class="monster-field pc-object-search">Объекты<input type="search" data-pc-object-query value="${attr(selectionQuery)}" autocomplete="off"></label>
      <div class="pc-object-list" data-pc-object-list></div>`;
    const input=pane.querySelector('[data-pc-object-query]');
    input.addEventListener('input',()=>{selectionQuery=input.value; listObjects();});
    listObjects();
  }
  function listObjects() {
    const list=host.querySelector('[data-pc-object-list]');
    const query=selectionQuery.toLocaleLowerCase('ru').trim();
    const objects=Object.entries(groups).flatMap(([kind,key])=>draft[key].map(row=>({kind,row})))
      .filter(({row,kind})=>((row.title||row.text||'Связь')+' '+typeNames[kind]).toLocaleLowerCase('ru').includes(query));
    list.innerHTML=objects.slice(0,40).map(({kind,row})=>`<button class="result" type="button" data-pc-select="${kind}" data-pc-id="${attr(row.id)}">
      <strong>${attr((row.title||row.text||'Связь').slice(0,120))}</strong><small>${typeNames[kind]}${row.hidden?' · скрыт':''}</small></button>`).join('') ||
      '<p class="caption">Объекты не найдены.</p>';
    if(objects.length>40) list.insertAdjacentHTML('beforeend','<p class="caption">Уточните запрос.</p>');
  }
  function choose(kind,id,open=true) {selected={kind,id};vertexIndex=undefined;paneOpen=open||paneOpen;draw();sidebar();}
  function fresh(kind,shape) {
    const base=defaults();
    const fields = kind==='node' ? {...base,title:'Новый узел',...shape,regionId:regionFor(draft.regions,shape),showName:true} :
      kind==='region' ? {...base,title:'Новый регион',terrain:'forest',...shape,adjacent:[],tables:[]} :
      kind==='route' ? {...base,title:'',...shape,seconds:null,miles:null} : {id:base.id,text:'Новая заметка',...shape};
    setTool('select');
    editor(kind,fields,true);
  }
  function coordinates(event) {
    return new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  }
  function place(event) {
    const p=coordinates(event);
    const clamp=(value,max)=>Math.round(Math.max(0,Math.min(max,value))*100)/100;
    return {x:clamp(p.x,draft.width),y:clamp(p.y,draft.height)};
  }
  const snapRadius=()=>11/Math.abs(svg.getScreenCTM().a);
  function replaceContours(regions) {
    draft=readMap({...draft,regions},{before:draft});
    dirty=true;
    show('');
  }
  function addVertex(index,keyboard=false) {
    try {
      const {regions,vertex}=insertVertex(draft.regions,selected.id,index);
      replaceContours(regions);
      vertexIndex=object().points.findIndex(p=>equal(p,vertex));
      draw();sidebar();
      if(keyboard) svg.querySelector(`[data-pc-vertex="${vertexIndex}"]`)?.focus();
    } catch(error) { show(ipcMessage(error)); }
  }
  function dropVertex(index) {
    try {
      replaceContours(removeVertex(draft.regions,selected.id,object().points[index]));
      vertexIndex=undefined;draw();sidebar();svg.focus();
    } catch(error) {show(ipcMessage(error));}
  }
  function startPointer(event) {
    if(![0,1,2].includes(event.button)||drag) return;
    const hit=event.target.closest('[data-pc-object]');
    const vertex=event.target.closest('[data-pc-vertex]');
    if(space||event.button===1||event.button===2) {
      event.preventDefault();
      svg.setPointerCapture(event.pointerId);
      drag={pan:true,id:event.pointerId,x:event.clientX,y:event.clientY,ratio:1/svg.getScreenCTM().a,offset:{...offset}};
      svg.dataset.dragging='true';
      return;
    }
    if(event.button!==0) return;
    const p=place(event);
    if(tool==='node'||tool==='note') return fresh(tool,p);
    if(tool==='region') {points.push(p);hover=undefined;draw();return;}
    if(tool==='route') {
      if(hit?.dataset.pcObject==='node') {
        const to=hit.dataset.pcId;
        if(from&&to!==from) fresh('route',{from,to,bends:points});
        else if(!from) {from=to;draw();}
      } else if(from) {points.push(p);draw();}
      return;
    }
    const insert=event.target.closest('[data-pc-insert]');
    if(insert&&selected?.kind==='region') {event.preventDefault();addVertex(Number(insert.dataset.pcInsert));return;}
    if(vertex && object()) {
      svg.setPointerCapture(event.pointerId);
      vertexIndex=Number(vertex.dataset.pcVertex);
      const target=(object().points ?? object().bends)[vertexIndex];
      drag={id:event.pointerId,index:vertexIndex,start:{...target}};
      sidebar();
    } else if(hit) {
      const {pcObject,pcId}=hit.dataset;
      choose(pcObject,pcId);
      if(pcObject==='node'||pcObject==='note') {
        svg.setPointerCapture(event.pointerId);
        drag={id:event.pointerId};
      }
    } else {
      selected=undefined;vertexIndex=undefined;draw();sidebar();
    }
  }
  function movePointer(event) {
    if(!drag) {
      if(tool==='region'&&points.length) {hover=place(event);draw();}
      return;
    }
    if(drag.id!==event.pointerId) return;
    if(drag.pan) {
      offset={x:drag.offset.x+(drag.x-event.clientX)*drag.ratio,y:drag.offset.y+(drag.y-event.clientY)*drag.ratio};
    } else if(Math.abs(event.movementX)+Math.abs(event.movementY)>0) {
      const p=place(event);
      const candidate={...draft};
      const {kind,id}=selected;
      if(kind==='region') {
        candidate.regions=moveVertex(draft.regions,id,drag.start,p,snapRadius());
      } else {
        const key=groups[kind];
        candidate[key]=candidate[key].map(row=>{
          if(row.id!==id) return row;
          if(kind==='route') return {...row,bends:row.bends.map((bend,index)=>index===drag.index?p:bend)};
          return {...row,...p};
        });
      }
      try {
        const checked=readMap(candidate,{before:draft});
        // A shared edge can be split during the move, changing the local vertex index.
        const moved=kind==='region'?candidate.regions.find(row=>row.id===id).points:null;
        const focus=moved?.reduce((best,q,index)=>Math.hypot(q.x-p.x,q.y-p.y)<best.distance?
          {index,distance:Math.hypot(q.x-p.x,q.y-p.y)}:best,{index:drag.index,distance:Infinity});
        preview={map:checked,vertex:focus?.index ?? drag.index};
        show('');
      } catch(error) {
        preview={map:candidate,error:ipcMessage(error),vertex:drag.index};
        show(preview.error);
      }
      drag.moved=true;
    }
    draw();
  }
  function stopPointer(cancel=false,id=drag?.id) {
    const change=drag;
    if(!change||id!==change.id) return;
    drag=undefined;
    delete svg.dataset.dragging;
    if(svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
    if(!change?.moved) {if(change.index!=null)draw();return;}
    if(!cancel&&preview&&!preview.error) {
      draft=preview.map;vertexIndex=preview.vertex;dirty=true;
    }
    preview=undefined;
    draw(); sidebar();
  }
  function setZoom(factor,anchor={x:offset.x+draft.width/zoom/2,y:offset.y+draft.height/zoom/2}) {
    const old=zoom;
    zoom=Math.min(8,Math.max(.5,zoom*factor));
    offset={x:anchor.x-(anchor.x-offset.x)*old/zoom,y:anchor.y-(anchor.y-offset.y)*old/zoom};
    draw();
  }

  const fold=(title,body,open=false)=>`<details class="pc-fold" ${open?'open':''}><summary>${title}</summary><div>${body}</div></details>`;
  function editor(kind,row,isNew=false) {
    const terrain=terrains[row.terrain] ?? terrains.forest;
    const targetKind=kind==='node'||kind==='region';
    const names=(enumValues,active)=>Object.entries(enumValues).map(([key,title])=>`<option value="${key}" ${key===active?'selected':''}>${title}</option>`).join('');
    let pins;
    let related,parentPicker;
    entry.open({
      title:typeNames[kind],context:draft.title,caption:isNew?'Добавить':'Применить к схеме',wideLayout:true,
      fields:(kind==='note'?area('Заметка мастера','text',row.text):
        field(kind==='route'?'Подпись маршрута':'Название','title',row.title,kind==='route'?'maxlength="1000"':'maxlength="10000" required'))+
        (kind==='route'?`<div class="pc-columns">
          ${field('Часы','hours',row.seconds===null?'':Math.floor(row.seconds/3600),'type="number" min="0" max="8760"')}
          ${field('Минуты','minutes',row.seconds===null?'':Math.floor(row.seconds/60)%60,'type="number" min="0" max="59"')}
          ${field('Мили, необязательно','miles',row.miles,'type="number" min=".001" step="any"')}
          </div><p class="caption">Подпись может описывать путь. Для путешествия задайте время вручную.</p>
          <div class="pc-columns">${check('Одно направление','oneWay',row.oneWay)}${check('Есть дорога','road',row.road)}
          ${check('Можно потеряться','risk',row.risk)}${check('Скрыть маршрут','hidden',row.hidden)}</div>
          ${fold('Заметки мастера',area('Заметка мастера о пути','notes',row.notes))}${fold('Материалы · '+row.assets.length,attachFields('pc-assets','Материалы пути','Название, тег или категория'))}`: '')+
        (kind==='node'||kind==='note'?`<div class="pc-columns">${lon('X',row.x)}${field('Y','y',row.y,'type="number" step="any" min="0" required')}</div>`:'')+
        (kind==='node'?`<div class="pc-columns">${check('Центр региона','center',row.center)}${check('Подпись на карте','showName',row.showName!==false)}
          ${field('Своя Сл. поиска','search',row.search,'type="number" min="0" max="100"')}</div>
          <p class="caption" data-pc-node-region role="status"></p>`: '')+
        (kind==='region'?`<details class="pc-fold" open><summary>Местность и проверки</summary><div class="pc-columns">
          <label class="monster-field">Местность<select name="terrain">${names(Object.fromEntries(Object.entries(terrains).map(([k,v])=>[k,v.name])),row.terrain)}</select></label>
          <label class="monster-field">Максимальный темп<select name="maxPace">${names(paceNames,row.maxPace ?? terrain.maxPace)}</select></label>
          ${check('Арктическое снаряжение','equipped',row.equipped)}</div>
          <div class="pc-columns">${['navigation','search','forage'].map((key,i)=>field(['Сл. навигации','Сл. поиска','Сл. пропитания'][i],key,row[key] ?? terrain[key],'type="number" min="0" max="100" required')).join('')}</div>
          </details><details class="pc-fold" ${row.parentId?'open':''}><summary>Подрегион · наследовать туман</summary>
          ${attachFields('pc-parent','Родительский регион','Найти регион')}</details>
          ${fold('Связи регионов · '+row.adjacent.length,attachFields('pc-related','Явно связанные регионы','Название региона'))}
          ${!isNew&&draft.id?generatorButton('region',row.id,draft.id):''}
      <details><summary>Таблицы событий</summary>${area('Таблица или массив таблиц JSON, версия 1','tables',row.tables?.length?JSON.stringify(row.tables,null,2):'',300000)}</details>`: '')+
        (targetKind?`${fold('Описание и заметки',area('Описание для игроков','description',row.description)+area('Заметки мастера','notes',row.notes))}
          <div class="pc-columns">${check('Скрыть от игроков','hidden',row.hidden)}${field('Цвет маркера','color',row.color,'type="color"')}</div>
          ${fold('Материалы · '+row.assets.length,attachFields('pc-assets','Поиск по материалам','Название, тег или категория'))}`: ''),
      leadingAction:isNew?'':'<button class="button danger" type="button" data-pc-delete>Удалить…</button>',
      submit(values) {
        const str=key=>values.get(key);
        const num=key=>str(key)===''||str(key)==null?null:Number(str(key));
        const next={...row};
        if(kind==='note') Object.assign(next,{text:str('text'),x:num('x'),y:num('y')});
        else if(kind==='route') {
          const hours=num('hours'),minutes=num('minutes');
          const unchanged=row.seconds!=null&&hours===Math.floor(row.seconds/3600)&&minutes===Math.floor(row.seconds/60)%60;
          Object.assign(next,{title:str('title'),seconds:unchanged?row.seconds:hours===null&&minutes===null?null:(hours??0)*3600+(minutes??0)*60,
            miles:num('miles'),oneWay:values.has('oneWay'),road:values.has('road'),risk:values.has('risk'),hidden:values.has('hidden'),
            notes:str('notes'),assets:refs(pins)});
        } else {
          Object.assign(next,{title:str('title'),description:str('description'),notes:str('notes'),hidden:values.has('hidden'),color:str('color'),
            assets:refs(pins)});
          if(kind==='node') Object.assign(next,{x:num('x'),y:num('y'),center:values.has('center'),
            showName:values.has('showName'),search:num('search')});
          if(kind==='region') {
            try {
              const tables=str('tables').trim()?JSON.parse(str('tables')):[];
              next.tables=Array.isArray(tables)?tables:[tables];
            } catch {entry.reportError('Вставьте корректную таблицу или массив JSON.');return;}
            next.parentId=parentPicker.values()[0];
            Object.assign(next,{terrain:str('terrain'),maxPace:str('maxPace'),equipped:values.has('equipped'),adjacent:related.values(),
              navigation:num('navigation'),search:num('search'),forage:num('forage')});
          }
        }
        try {
          const candidate=structuredClone(draft);
          const array=candidate[groups[kind]];
          if(isNew) array.push(next);
          else array.splice(array.findIndex(item=>item.id===row.id),1,next);
          if(isNew&&kind==='region') candidate.regions=linkBorders(candidate.regions,new Set([row.id]));
          draft=readMap(candidate,{before:draft});
          dirty=true; entry.close(); choose(kind,row.id,false);
        } catch(error) {entry.reportError(ipcMessage(error));}
      }
    });
    if(targetKind||kind==='route') pins=materialPicker('pc-assets',row);
    if(kind==='region') {
      const choices=draft.regions.filter(region=>region.id!==row.id).map(region=>({id:region.id,title:region.title,category:'Регион'}));
      parentPicker=setupAttachments('pc-parent',choices,row.parentId?[row.parentId]:[],1);
      related=setupAttachments('pc-related',choices,
        row.adjacent ?? [],300);
    }
    const form=$('#entry-form');
    if(kind==='node') {
      function affiliation() {
        const x=form.elements.x.valueAsNumber,y=form.elements.y.valueAsNumber;
        const regionId=(!isNew&&x===row.x&&y===row.y)?row.regionId:
          (Number.isFinite(x)&&Number.isFinite(y)?regionFor(draft.regions,{x,y},row.regionId):null);
        const region=draft.regions.find(item=>item.id===regionId);
        form.querySelector('[data-pc-node-region]').textContent=region?'Регион · '+region.title:'Вне регионов';
        const center=form.elements.center;
        center.disabled=!region||draft.nodes.some(item=>item.id!==row.id&&item.regionId===regionId&&item.center);
        if(center.disabled||row.center&&regionId!==row.regionId) center.checked=false;
      }
      form.elements.x.addEventListener('input',affiliation);form.elements.y.addEventListener('input',affiliation);affiliation();
    }
    form.elements.terrain?.addEventListener('change',()=>{
      const item=terrains[form.elements.terrain.value];
      for(const key of ['maxPace','navigation','search','forage']) form.elements[key].value=item[key];
    });
    const road=form.elements.road;
    if(road) {
      const sync=()=>{form.elements.risk.disabled=road.checked; if(road.checked)form.elements.risk.checked=false;};
      road.addEventListener('change',sync);sync();
    }
    form.querySelector('[data-pc-delete]')?.addEventListener('click',()=>entry.open({
      title:'Удалить объект?',context:row.title ?? row.text,caption:'Удалить',danger:true,
      fields:kind==='node'?'<p>Связанные маршруты тоже исчезнут после сохранения схемы.</p>':'',
      submit() {
        const candidate={...draft,[groups[kind]]:draft[groups[kind]].filter(item=>item.id!==row.id)};
        if(kind==='node') {
          candidate.routes=draft.routes.filter(edge=>edge.from!==row.id&&edge.to!==row.id);
          for(const key of ['nodes','routes','regions']) candidate[key]=candidate[key].map(item=>({...item}));
          for(const item of [candidate,...candidate.nodes,...candidate.routes,...candidate.regions])
            item.assets=item.assets.filter(ref=>ref.kind!=='location'||ref.id!==row.id);
        }
        if(kind==='region') {
          if(candidate.regions.some(region=>region.parentId===row.id)) {entry.reportError('Сначала отвяжите подрегионы.');return;}
          candidate.regions=candidate.regions.map(region=>({...region,adjacent:region.adjacent.filter(id=>id!==row.id)}));
        }
        try {draft=readMap(candidate,{before:draft});}
        catch(error) {entry.reportError(ipcMessage(error));return;}
        dirty=true;selected=undefined;vertexIndex=undefined;entry.close();draw();sidebar();
      }
    }));
  }

  function properties() {
    entry.open({title:'Настройки сцены',context:draft.title,caption:'Применить к схеме',wideLayout:true,
      fields:field('Название','title',draft.title,'maxlength="200" required')+
        `<div class="pc-columns">${field('Ширина','width',draft.width,'type="number" min="400" max="20000" required')}
        ${field('Высота','height',draft.height,'type="number" min="400" max="20000" required')}</div>`+
        area('Короткое описание карточки','summary',draft.summary,500)+
        '<p class="caption">При смене размера координаты сохраняют свои значения.</p>',
      submit(values){
        try {
          draft=readMap({...draft,title:values.get('title'),summary:values.get('summary'),width:Number(values.get('width')),height:Number(values.get('height'))});
          dirty=true;resetView();entry.close();render();
        } catch(error){entry.reportError(ipcMessage(error));}
      }
    });
  }
  function materialPicker(id,target) {
    const picker=setupAttachments(id,[],(target.assets??[]).map(assetKey));
    const local=locationLinks(draft).filter(node=>node.id!==target.id);
    catalog().then(items=>picker.catalog([...items,...local].map(asset=>({...asset,id:assetKey(asset)}))))
      .catch(error=>entry.reportError(ipcMessage(error)));
    return picker;
  }
  function sceneNote() {
    entry.open({title:'Общая заметка сцены',context:draft.title,caption:'Применить к схеме',
      fields:area('Заметка мастера','context',draft.context,100000),
      submit(values){draft.context=values.get('context');dirty=true;entry.close();draw();}});
  }
  function materials() {
    const row=object();
    const target=row?.assets ? row : draft;
    let picker;
    entry.open({title:target===draft?'Материалы сцены':'Материалы объекта',context:target.title || 'Путь',caption:'Применить к схеме',
      fields:attachFields('pc-quick-assets','Найти в Мастерской','Карта, раздатка, NPC, трек или плейлист'),
      submit(){target.assets=refs(picker);dirty=true;entry.close();draw();}});
    picker=materialPicker('pc-quick-assets',target);
  }
  function openArt() {
    let picker;
    entry.open({title:'Подложка сцены',context:draft.title,caption:'Применить к схеме',
      fields:`<div class="actions"><button type="button" class="button" data-pc-upload>${icon('upload')}Выбрать файл…</button></div>
        <img class="pc-background-preview" data-pc-background-preview alt="Предпросмотр карты" hidden>
        ${attachFields('pc-base','Изображение из галереи','Название, тег или категория')}
        ${check('Показывать подложку на экране игроков и телефонах','public',draft.backgroundPublic)}
        <p class="caption">Холст и координаты сохраняются. Подложка заполняет размеры холста.</p>`,
      submit(values) {
        draft.background=picker.values()[0] ?? null;
        draft.backgroundPublic=Boolean(draft.background)&&values.has('public');dirty=true;cameraId=uid();entry.close();loadArt();
      }});
    let picked=draft.background;
    picker=setupAttachments('pc-base',[],picked?[picked]:[],1);
    const base=$('#pc-base');
    const original=draft.background;
    const preview=$('[data-pc-background-preview]');
    function previewSelection() {
      const id=picker.values()[0];
      preview.hidden=true;
      if(id) readBackground(id,true).then(url=>{
        if(preview.isConnected && id===picker.values()[0] && url) {preview.src=url;preview.hidden=false;}
      }).catch(()=>{});
    }
    const changed=()=>{
      if(picker.values()[0]!==original) $('#entry-form [name=public]').checked=false;
      previewSelection();
    };
    base.addEventListener('click',event=>{if(event.target.closest('button'))changed();});
    base.addEventListener('keydown',event=>{if(event.key==='Enter') changed();});
    const load=()=>catalog().then(rows=>picker.catalog(rows.filter(row=>row.kind==='stock'))).catch(error=>entry.reportError(ipcMessage(error)));
    load();previewSelection();
    $('[data-pc-upload]').addEventListener('click',async event=>{
      const button=event.currentTarget;
      button.disabled=true;
      try {
        picked=await files({type:'background',name:draft.title+' — подложка'});
        if(picked&&button.isConnected) {picker.select(picked);changed();await load();}
      } catch(error){entry.reportError(ipcMessage(error));}
      finally{button.disabled=false;}
    });
  }
  function regionPoints() {
    return snapContour(points,draft.regions.filter(row=>row.id!==reshape),snapRadius(),points.length>=3);
  }
  function finish() {
    if(tool!=='region'||points.length<3) return;
    const old=draft.regions.find(row=>row.id===reshape);
    try {
      const shape=old?regionPoints():fitRegion(regionPoints(),draft);
      if(old) {
        replaceContours(linkBorders(draft.regions.map(row=>row===old?{...row,points:shape}:row),new Set([old.id])));
        setTool('select');choose('region',old.id);
      } else {
        const id=uid();
        const candidate={...draft,regions:[...draft.regions,{id,title:'Новый регион',terrain:'forest',points:shape}]};
        readMap(candidate,{before:draft});
        fresh('region',{points:shape});
      }
    } catch(error) {show(ipcMessage(error));}
  }
  function ensureSaved() {if(dirty||!draft.id) {show('Сначала сохраните схему.');return false;}return true;}
  function brief() {
    if(!ensureSaved()) return;
    const candidates=illustrationBrief(draft,'',draft.nodes.map(node=>node.id),{},getProfile().pointcrawl);
    let picked, preparation, candidate, running=false;
    const mapId=draft.id;
    entry.open({title:'Сгенерировать изображение',context:'Бриф иллюстрации',caption:'Скачать JSON',wideLayout:true,
      fields:area('Стиль и видимый ландшафт','style','',5000)+
        (candidates.regions.length ? `<div class="actions">
          ${check('Границы и названия регионов · '+candidates.regions.length,'contours',true)}
          ${check('Описания регионов','regionDescriptions',false)}</div>` : '')+
        attachFields('pc-brief-nodes','Точки, которые попадут в бриф','Название узла')+
        `<p class="caption">Синие контуры задают форму местности, точки — положение локаций. Скрытые области и заметки мастера исключены.</p>
        <div class="actions">
          <button type="button" class="button" data-pc-art-prepare>Сгенерировать через Codex CLI</button>
          <button type="button" class="button" data-pc-art-cancel hidden>Отменить генерацию</button>
        </div><section data-pc-art-send hidden></section>
        <section data-pc-art-result hidden><h3>Вариант подложки</h3><img alt="Черновик карты">
          <div class="actions">${check('Приложить этот вариант для правки','previous')}
          <button class="button primary" type="button" data-pc-art-accept>Принять подложку</button></div></section>
        <p class="caption" data-pc-art-status role="status"></p>`,
      leadingAction:'<button class="button" type="button" data-pc-copy-prompt>Скопировать промпт</button>',
      onClose:()=>{if(running)files({type:'art-cancel',id:mapId}).catch(()=>{});},
      submit:async values=>{
        try {if(await files({type:'brief',id:mapId,...selection(),style:values.get('style')})) $('[data-pc-art-status]').textContent='Бриф сохранён.';}
        catch(error){entry.reportError(ipcMessage(error));}
      }
    });
    picked=setupAttachments('pc-brief-nodes',candidates.items.map(item=>({id:item.id,title:item.text,category:'Узел'})),[],1000);
    const form=$('#entry-form');
    const selection=()=>({nodeIds:picked.values(),contours:!!form.elements.contours?.checked,
      regionDescriptions:!!form.elements.regionDescriptions?.checked});
    const panel=form.querySelector('[data-pc-art-send]');
    const tray=form.querySelector('[data-pc-art-result]');
    const status=form.querySelector('[data-pc-art-status]');
    const prepare=form.querySelector('[data-pc-art-prepare]');
    const cancel=form.querySelector('[data-pc-art-cancel]');
    prepare.addEventListener('click',async()=>{
      if(running) return;
      prepare.disabled=true;
      status.textContent='';
      try {
        preparation=await files({type:'art-prepare',id:mapId,...selection(),style:form.elements.style.value,
          previous:form.elements.previous.checked?candidate?.id:null});
        if(!panel.isConnected) return;
        panel.innerHTML=`<h3>Состав отправки</h3><p class="pc-text">${attr(preparation.style)}</p>
          ${preparation.regions.length?`<details><summary>Регионы · ${preparation.regions.length}</summary><ul>${preparation.regions.map(r=>
            `<li><strong>${attr(r.title)}</strong>${r.description?`<p class="pc-text">${attr(r.description)}</p>`:''}</li>`).join('')}</ul></details>`:''}
          <ul>${preparation.items.map(item=>`<li><strong>${attr(item.text)}</strong> · ${item.x}, ${item.y}
            ${item.description?`<p class="pc-text">${attr(item.description)}</p>`:''}</li>`).join('')}</ul>
          <div class="pc-columns">${preparation.regions.length||preparation.items.length?`<img alt="Схема регионов и точек" src="${preparation.reference}">`:'<p>Без ориентиров. Выберите точки или включите контуры открытых регионов.</p>'}
            ${preparation.previous?`<img alt="Предыдущий вариант" src="${preparation.previous}">`:''}</div>
          <button class="button primary" type="button" data-pc-art-run>Отправить в Codex</button>`;
        panel.hidden=false;
      } catch(error){status.textContent=ipcMessage(error);}
      finally{prepare.disabled=false;}
    });
    const invalidate=()=>{preparation=undefined;panel.hidden=true;};
    form.elements.style.addEventListener('input',invalidate);
    form.elements.previous.addEventListener('change',invalidate);
    form.elements.contours?.addEventListener('change',()=>{
      form.elements.regionDescriptions.disabled=!form.elements.contours.checked;
      invalidate();
    });
    form.elements.regionDescriptions?.addEventListener('change',invalidate);
    form.querySelector('#pc-brief-nodes').addEventListener('click',event=>{
      if(event.target.closest('[data-pc-add],[data-pc-remove]')) {preparation=undefined;panel.hidden=true;}
    });
    panel.addEventListener('click',async event=>{
      const start=event.target.closest('[data-pc-art-run]');
      if(!start||running||!preparation) return;
      const token=preparation.id;
      preparation=undefined;
      running=true;start.disabled=prepare.disabled=true;cancel.hidden=false;
      status.textContent='Codex готовит вариант…';
      try {
        candidate=await files({type:'art-generate',id:mapId,token});
        if(tray.isConnected) {tray.querySelector('img').src=candidate.url;tray.hidden=false;status.textContent='Вариант готов к просмотру.';}
      } catch(error){status.textContent=ipcMessage(error);}
      finally{running=false;cancel.hidden=true;prepare.disabled=false;}
    });
    cancel.addEventListener('click',()=>files({type:'art-cancel',id:mapId}).catch(error=>{status.textContent=ipcMessage(error);}));
    tray.querySelector('[data-pc-art-accept]').addEventListener('click',async event=>{
      const button=event.currentTarget;
      if(!candidate||running) return;
      button.disabled=true;
      try {
        const id=await files({type:'art-accept',id:mapId,token:candidate.id});
        changeMap({...draft,background:id,backgroundPublic:false},mapKey=>{entry.close();setMap(getSaved(mapKey));render();});
      } catch(error){status.textContent=ipcMessage(error);}
      finally{button.disabled=false;}
    });
    $('[data-pc-copy-prompt]').addEventListener('click',async()=>{
      try {
        await files({type:'copy-prompt',id:mapId,...selection(),style:form.elements.style.value});
        status.textContent='Промпт скопирован.';
      } catch(error){entry.reportError(ipcMessage(error));}
    });
  }
  async function action(name) {
    if(name==='close') {
      if(!dirty) {close();return;}
      entry.open({title:'Сохранить изменения сцены?',context:draft.title,caption:'Сохранить и выйти',
        leadingAction:'<button class="button danger" type="button" data-pc-discard>Выйти без сохранения</button>',
        submit:()=>changeMap(draft,()=>{entry.close();close();})});
      $('[data-pc-discard]').addEventListener('click',()=>{entry.close();close();});
      return;
    }
    if(!draft) return;
    if(name==='save') return changeMap(draft,id=>{draft=structuredClone(getSaved(id));dirty=false;draw();});
    if(name==='edit') return object()&&editor(selected.kind,object());
    if(name==='remove-vertex') return dropVertex(vertexIndex);
    if(name==='reshape') {
      setTool('region');
      reshape=selected.id;
      return;
    }
    if(name==='settings') return properties();
    if(name==='scene-note') return sceneNote();
    if(name==='materials') return materials();
    if(name==='objects') {
      paneOpen=!paneOpen;sidebar();
      if(paneOpen) host.querySelector('[data-pc-object-query]').focus();
      return;
    }
    if(name==='background') return openArt();
    if(name==='zoom-in'||name==='zoom-out') return setZoom(name==='zoom-in'?1.25:.8);
    if(name==='center') {resetView();draw();return;}
    if(name==='finish') return finish();
    if(name==='brief') return brief();
    if(!ensureSaved()) return;
    await files({type:name,id:draft.id,...(name==='png'?{png:paintPng(draft)}:{})});
  }
  return {
    reset(){pointerEvents?.abort();setMap(undefined);},
    open(map){setMap(map);},
    mount(root,initial) {
      pointerEvents?.abort();
      pointerEvents=new AbortController();
      host=root;
      host.dataset.pcMode='editor';
      if(!draft&&initial) setMap(initial);
      host.innerHTML=`<dialog class="pc-editor pc-full-editor" aria-label="Редактор карты мастера">
        <div class="pc-canvas"><svg class="pc-svg" tabindex="0" aria-label="Холст Pointcrawl. Правая кнопка перемещает карту, колесо меняет масштаб." data-tool="${tool}"></svg></div>
        <header class="pc-editor-top">
          <button class="button" data-pc-editor="close"><span aria-hidden="true">←</span> К сценам</button>
          <div class="pc-editor-title"><h2 tabindex="-1">${attr(draft.title)}</h2><small data-pc-dirty></small></div>
          <button class="button primary" data-pc-editor="save">${icon('save')}Сохранить схему</button>
        </header>
        <nav class="pc-tools pc-editor-tools" aria-label="Инструменты карты">
          ${Object.entries(toolNames).map(([key,[title,glyph]])=>
            `<button class="button" type="button" data-pc-tool="${key}" aria-pressed="${tool===key}">${glyph?icon(glyph):''}${title}</button>`).join('')}
          <button class="button" data-pc-editor="materials">${icon('book')}Материалы</button>
          <button class="button" data-pc-editor="background">${icon('upload')}Загрузить карту</button>
          <button class="button" type="button" data-pc-editor="finish" data-pc-finish hidden>Замкнуть контур</button>
        </nav>
        <aside class="pc-inspect pc-overlay" data-pc-inspector hidden></aside>
        <div class="pc-editor-footer">
          <details class="pc-editor-more"><summary class="button">${icon('settings')}Сцена</summary>
            <div class="pc-overlay pc-editor-commands">
              <button class="button" data-pc-editor="settings">Настройки сцены</button>
              <button class="button" data-pc-editor="scene-note">Общая заметка</button>
              <button class="button" data-pc-editor="json">Экспорт игровой схемы</button>
              <button class="button" data-pc-editor="png">Схема PNG</button>
            </div>
          </details>
          <button class="button" data-pc-editor="objects" aria-expanded="false">${icon('search')}Объекты</button>
          <button class="button primary" data-pc-editor="brief">Сгенерировать изображение</button>
          <div class="pc-editor-zoom"><button class="button" type="button" data-pc-editor="zoom-in" aria-label="Увеличить">+</button>
          <button class="button" type="button" data-pc-editor="zoom-out" aria-label="Уменьшить">−</button>
          <button class="button" type="button" data-pc-editor="center">Вписать</button></div>
        </div>
        <p class="caption pc-editor-help" data-pc-help></p>
        <p class="inline-error pc-editor-status" data-pc-editor-status role="status"></p>
        <p class="pc-legacy-warning" data-pc-legacy-warning role="status"></p>
      </dialog>`;
      const reader=host.querySelector('dialog');
      reader.addEventListener('cancel',event=>{
        event.preventDefault();
        if(!pending) action('close');
      });
      reader.showModal();
      svg=host.querySelector('svg.pc-svg');
      host.addEventListener('click',async event=>{
        const button=event.target.closest('button');
        if(!button||pending) return;
        if(button.dataset.pcTool) setTool(button.dataset.pcTool);
        else if(button.dataset.pcSelect) choose(button.dataset.pcSelect,button.dataset.pcId);
        else if(button.dataset.pcEditor) {
          if(button.closest('.pc-editor-more')) button.closest('.pc-editor-more').open=false;
          pending=true;show('');
          try{await action(button.dataset.pcEditor);}catch(error){show(ipcMessage(error));}
          finally{pending=false;}
        }
      });
      if(!svg) return;
      svg.addEventListener('pointerdown',startPointer);
      svg.addEventListener('pointermove',movePointer);
      svg.addEventListener('pointerup',event=>stopPointer(false,event.pointerId));
      svg.addEventListener('pointercancel',event=>stopPointer(true,event.pointerId));
      svg.addEventListener('lostpointercapture',event=>stopPointer(true,event.pointerId));
      svg.addEventListener('contextmenu',event=>event.preventDefault());
      svg.addEventListener('pointerleave',()=>{if(hover&&!drag){hover=undefined;draw();}});
      svg.addEventListener('wheel',event=>{event.preventDefault();if(event.deltaY)setZoom(event.deltaY<0?1.18:1/1.18,coordinates(event));},{passive:false});
      svg.addEventListener('keydown',event=>{
        const insert=event.target.closest('[data-pc-insert]');
        const vertex=event.target.closest('[data-pc-vertex]');
        if(insert&&['Enter',' '].includes(event.key)) {event.preventDefault();addVertex(Number(insert.dataset.pcInsert),true);}
        else if(event.key==='Delete'&&selected?.kind==='region'&&(vertex||vertexIndex!=null)) {
          event.preventDefault();dropVertex(vertex?Number(vertex.dataset.pcVertex):vertexIndex);
        }
        else if(event.key==='Backspace'&&tool==='region') {event.preventDefault();points.pop();hover=undefined;show('');draw();}
        else if(event.code==='Space'){event.preventDefault();space=true;}
        else if(event.key==='Enter'){event.preventDefault();finish();}
        else if(event.key==='Escape'&&tool!=='select'){event.preventDefault();setTool('select');}
      });
      svg.addEventListener('keyup',event=>{if(event.code==='Space')space=false;});
      window.addEventListener('blur',release,{signal:pointerEvents.signal});
      svg.addEventListener('blur',release);
      draw();sidebar();loadArt();
    }
  };
}
