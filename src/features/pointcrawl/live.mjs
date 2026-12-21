import {generatorButton} from '../generators/button.mjs';
import {forecastSupply,overdue} from '../supplies/model.mjs';
import {restWait,restHours} from '../supplies/rest.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { allowedPaces, clockText, HOUR, paceNames, terrains, WALK_LIMIT } from './rules.mjs';
import { activeScene, availableRoutes, canForage, initialJourney, nodeAt, readyActors, regionAt, routeFrom, travelQuote } from './journey.mjs';
import {materialBadge,locationLinks} from './materials.mjs';
import {closedRegions} from './graph.mjs';
import { drawMap } from './drawing.mjs';
import {gameTime} from '../game-calendar/model.mjs';

const field=(label,key,value='',options='')=>`<label class="monster-field">${label}<input name="${key}" value="${encode(value ?? '')}" ${options}></label>`;
const check=(label,key,selected=false)=>`<label class="combat-temp"><input type="checkbox" name="${key}" role="switch" ${selected?'checked':''}> ${label}</label>`;
const num=(values,key)=>values.get(key)===''||values.get(key)===null?null:Number(values.get(key));
const hours=(hour=0,minute=0)=>`<div class="pc-columns">
  ${field('Часы','hours',hour,'type="number" min="0" max="8760"')}
  ${field('Минуты','minutes',minute,'type="number" min="0" max="59"')}</div>`;
const seconds=values=>((num(values,'hours')??0)*60+(num(values,'minutes')??0))*60;
const button=(label,name,id='',style='')=>`<button class="button ${style}" type="button" data-pc-live="${name}" data-pc-id="${encode(id)}">${label}</button>`;
const fieldRoll=(label,key,extra='')=>field(label,key,'',`type="number" min="-100" max="200" ${extra}`);

export function setupTravel({entry,getProfile,files,changeMap,render,commit,readBackground,materialActions,onDisplay,showError}) {
  let preview=false,publicView;
  let target;
  let targetType='node';
  let root;
  let map;
  let art;
  let resources=[];
  let activeDisplay;
  let serial=0;
  const data=()=>getProfile().pointcrawl ?? initialJourney();
  const from=()=>nodeAt(map,data().positions[map.id]);
  const chosen=()=>targetType==='region'?map.regions.find(row=>row.id===target):
    targetType==='route'?map.routes.find(row=>row.id===target):nodeAt(map,target);
  const currentRegion=()=>regionAt(map,from()) ?? terrains.forest;
  const actors=()=>readyActors(getProfile(),data());
  onDisplay(image=>{
    activeDisplay=image?.kind==='pointcrawl'?image.id:null;
    syncShow();
  });
  function syncShow() {
    const show=root?.querySelector('[data-pc-live=show]');
    if(show&&map) show.textContent=activeDisplay===map.id?'Скрыть карту игроков':'Показать карту игрокам';
  }
  function send(command,fields={},close=false) {
    commit({mapId:map.id,revision:data().revision,command,...fields},()=>{
      if(command==='activate') {target=from()?.id;targetType='node';}
      if(close)entry.close();
    });
  }
  function materialRows(refs=[]) {
    return refs.map(ref=>resources.find(row=>row.kind===ref.kind&&row.id===ref.id)).filter(Boolean).map(row=>
      `<div class="pc-material"><span>${materialBadge(row.category)} ${encode(row.title)}</span>
        <div class="actions">${row.kind==='track'||row.kind==='playlist'?
          button('Воспроизвести','asset-play',row.kind+':'+row.id):
          button('Открыть','asset-open',row.kind+':'+row.id)+(row.canShow!==false?button('Показать игрокам','asset-show',row.kind+':'+row.id):'')}</div></div>`).join('');
  }
  function menu(mapItem) {
    if(!mapItem) return;
    const atTarget=mapItem.id===from()?.id;
    const node=targetType==='node';
    const here=from();
    const journal=data();
    const found=!journal.concealed?.[map.id]?.includes(mapItem.id)&&(!mapItem.hidden||journal.revealed[map.id]?.includes(mapItem.id));
    const region=targetType==='region'?mapItem:regionAt(map,mapItem);
    const obscured=region&&closedRegions(map,new Set(journal.revealed[map.id]),new Set(journal.concealed?.[map.id])).includes(region);
    const materials=materialRows(mapItem.assets);
    return `<p class="eyebrow">${node?(mapItem.center?'Центр региона':'Локация'):targetType==='route'?'Путь':'Регион'}</p><h3>${encode(mapItem.title || 'Путь')}</h3>
      ${region?`<p class="caption">${encode(terrains[region.terrain].name)} · ${encode(region.title)}</p>`:''}
      ${obscured?`<p class="caption">${icon('eye-off')} Скрыто туманом${found&&targetType==='region'?' · сначала откройте родительский регион':''}</p>`:''}
      ${mapItem.description?`<p class="pc-text">${encode(mapItem.description)}</p>`:''}
      ${mapItem.notes?`<details><summary>Заметки мастера</summary><p class="pc-text">${encode(mapItem.notes)}</p></details>`:''}
      ${region?generatorButton('region',region.id,map.id):''}
      <div class="actions pc-place-actions">
        ${node&&here&&activeScene(journal)===map.id&&!journal.active&&!journal.pending&&!atTarget?
          button('Телепортация…','teleport',mapItem.id)+
            (here.regionId===mapItem.regionId?button('Заявка на локальный переход','local',mapItem.id):''):''}
        ${(targetType==='region'||node&&mapItem.hidden)?button(found?(node?'Снова скрыть':'Скрыть туманом'):'Раскрыть игрокам',found?'conceal':'reveal',mapItem.id):''}
      </div>
      ${materials?`<details class="pc-log" open><summary>Материалы места · ${mapItem.assets.length}</summary>${materials}</details>`:''}
      ${map.assets?.length?`<details class="pc-log"><summary>Материалы сцены</summary>${materialRows(map.assets)}</details>`:''}`;
  }
  function drawMapView() {
    const svg=root.querySelector('.pc-canvas svg');
    if(preview) {
      svg.innerHTML=publicView?drawMap(publicView,{background:publicView.background,current:publicView.current,routeOffset:37}):'';
      return;
    }
    svg.innerHTML=drawMap(map,{journey:data(),background:art,current:from()?.id,selected:target?{kind:targetType,id:target}:null});
    const inspector=root.querySelector('[data-pc-travel-inspector]');
    inspector.innerHTML=menu(chosen()) ?? '<p class="caption">Выберите место на карте.</p>';
  }
  async function switchView() {
    const host=root, toggle=root.querySelector('[data-pc-live=preview]');
    root.classList.toggle('pc-preview',preview);
    toggle.setAttribute('aria-pressed',String(preview));
    toggle.innerHTML=preview?icon('eye-off')+' Вид мастера':icon('eye')+' Вид игроков';
    root.querySelector('.pc-canvas svg').setAttribute('aria-label',preview?'Карта игроков':'Карта мастера');
    publicView=null;
    drawMapView();
    if(!preview) return;
    try {
      const projection=await files({type:'preview-map',id:map.id});
      if(root===host&&preview) {publicView=projection;drawMapView();}
    } catch(error) {
      if(root===host&&preview) {preview=false;switchView();showError(ipcMessage(error));}
    }
  }
  function travelDialog(request) {
    const start=from();
    const {to}=request;
    const edge=map.routes.find(row=>row.id===request.routeId);
    const end=nodeAt(map,to);
    const journal=data();
    if(!start||!end) return;
    const region=regionAt(map,end) ?? {...terrains.forest,terrain:'forest'};
    const local=!edge || Boolean(start.regionId && start.regionId===end.regionId);
    const route=local?null:edge;
    const paces=local?['normal']:allowedPaces(region,edge.road,journal.movement);
    const selected=paces.includes(request.pace)?request.pace:paces.includes('normal')?'normal':paces[0];
    const defaultRisk=local?Boolean(edge?.risk):edge.risk&&!edge.road;
    let active=false;
    entry.open({title:local?'Локальный переход':'Подтвердить переход',context:start.title+' → '+end.title,
      caption:'Утвердить переход',wideLayout:true,
      fields:'<div class="pc-dialog-fields" data-pc-transition-fields>'+
        (route?`<label class="monster-field">Темп<select name="pace">${paces.map(pace=>`<option value="${pace}" ${pace===selected?'selected':''}>${paceNames[pace]}</option>`).join('')}</select></label>`:'')+
        `<p class="caption">${route?.road?'Дорога · риска навигации нет':route?'Местность назначения: '+encode(region.name ?? terrains[region.terrain].name):'Окончательное время локального перехода'}</p>
        ${route?`<details ${route.seconds===null?'open':''}><summary>Время вручную</summary>${hours('','')}</details>`:hours(local&&edge?.seconds?Math.floor(edge.seconds/HOUR):0,local&&edge?.seconds?Math.floor(edge.seconds/60)%60:0)}
        ${local?check('Можно потеряться','risk',defaultRisk):''}
        <div class="pc-columns" data-pc-navigation ${defaultRisk?'':'hidden'}>
          ${actorField(actors(),journal.guide)}${field('Сл. навигации','dc',region.navigation,'type="number" min="0" max="100"')}
          ${fieldRoll('Выживание · итог','total')}${field('Потеря пути · к6','d6','','type="number" min="1" max="6"')}
        </div>
        <p class="caption" data-pc-forecast role="status"></p>${check('Разрешить принудительный марш','march')}</div>`,
      submit(values) {
        const manually=num(values,'hours')!==null||num(values,'minutes')!==null;
        if(!active) {entry.reportError('Проверьте длительность и условия перехода.');return;}
        send('begin',{to,routeId:edge?.id,requestId:request.id,pace:values.get('pace') ?? 'normal',actor:values.get('actor'),
          seconds:manually?seconds(values):null,risk:values.has('risk'),total:num(values,'total'),dc:num(values,'dc'),d6:num(values,'d6'),march:values.has('march')},true);
      }
    });
    const form=$('#entry-form');
    const controls=form.querySelector('[data-pc-transition-fields]');
    function estimate() {
      const values=new FormData(form);
      const risk=local?values.has('risk'):defaultRisk;
      form.querySelector('[data-pc-navigation]').hidden=!risk;
      const lostField=form.elements.d6.closest('label');
      const lost=risk&&num(values,'total')!==null&&num(values,'total')<num(values,'dc');
      lostField.hidden=!lost;
      const forecast=form.querySelector('[data-pc-forecast]');
      try {
        const custom=num(values,'hours')===null&&num(values,'minutes')===null?null:seconds(values);
        const quote=travelQuote(map,journal,start.id,to,route,values.get('pace') ?? 'normal',custom,lost?(num(values,'d6') ?? 0):0);
        const estimated=quote.seconds;
        active = true;
        forecast.textContent=`Переход ${clockText(estimated)} · уже в пути ${clockText(journal.walked)}`+
          (journal.walked+estimated>WALK_LIMIT?' · превысит 8 часов.':'')+forecastSupply(getProfile(),estimated);
      } catch(error) { active=false;forecast.textContent=ipcMessage(error); }
    }
    controls.addEventListener('input',estimate);
    controls.addEventListener('change',estimate);
    estimate();
  }
  function actorField(roster,defaultId,optional=false) {
    return `<label class="monster-field">${optional?'Проводник':'Участник'}<select name="actor">${optional?'<option value="">Выбирать при переходе</option>':''}${roster.map(actor=>`<option value="${encode(actor.id)}"
      ${actor.id===defaultId?'selected':''}>${encode(actor.name)}</option>`).join('')}</select></label>`;
  }
  function savesDialog(active) {
    entry.open({title:'Спасброски Телосложения · Сл. '+active.dc,context:'Принудительный марш',caption:'Подтвердить результаты',wideLayout:true,
      fields:active.members.map((row,i)=>`<fieldset class="pc-check-row"><legend>${encode(row.name)}</legend>
        ${fieldRoll('Итог спасброска','roll-'+i,'required')}${check('Иммунитет к истощению','exempt-'+i)}</fieldset>`).join(''),
      submit:values=>send('saves',{rows:active.members.map((actor,i)=>({id:actor.id,total:num(values,'roll-'+i),exempt:values.has('exempt-'+i)}))},true)});
  }
  function restDialog(long) {
    const active=data().active;
    const participants=active?.members ?? actors();
    entry.open({title:long?'Долгий отдых':'Короткий отдых',context:active?'Остановка в пути':map.title,caption:'Подтвердить отдых',
      fields:hours(long?Math.max(...participants.map(row=>restHours(getProfile(),row.id))):1,0)+(long?
        field('Прерывания · добавьте час к длительности за каждое','interruptions',0,'type="number" min="0" max="100"')+
        '<p class="caption">Отметьте только начавших с 1 ОЗ или больше. Обычно нужны 6 ч сна и не более 2 ч лёгких занятий. После окончания до нового отдыха — 16 ч.</p>':'')+`<fieldset><legend>Подтвердите отдых участников</legend>${participants.map((row,i)=>check(encode(row.name)+(long&&restWait(data(),row.id)?' · ещё '+Math.ceil(restWait(data(),row.id)/60)+' мин до начала':''),'rest-'+i)).join('')}</fieldset>`,
      submit:values=>send('rest',{long,interruptions:Number(values.get('interruptions')),seconds:seconds(values),confirmed:participants.filter((_,i)=>values.has('rest-'+i)).map(row=>row.id)},true)});
  }
  function searchDialog(forage) {
    const here=from();
    const region=currentRegion();
    const journal=data();
    const members=actors();
    const dc=forage?region.forage:region.search;
    entry.open({title:forage?'Поиск пропитания':'Поиск локаций',context:here.title,caption:'Завершить проверку',wideLayout:true,
      fields:`<div class="pc-dialog-fields" data-pc-check-fields><p class="caption">Сл. ${dc} · один час мира для всего действия. ${forage?'При успехе бросьте к6 отдельно для пищи и воды.':''}</p>
        ${members.map((actor,i)=>`<fieldset class="pc-check-row" data-pc-actor="${i}"><legend>${encode(actor.name)}</legend>
          ${forage&&!canForage(journal,actor.id)?'<span class="caption">Уже искал пропитание в эти сутки.</span>':
            check('Участвует','actor-'+i,true)+fieldRoll(forage?'Выживание · итог':'Внимательность · итог','roll-'+i)+
            (forage?`<div class="pc-columns" data-pc-food hidden>${field('Мудрость, модификатор','wisdom-'+i,actor.wisdom,'type="number" min="-10" max="20"')}
              ${field('Пища · к6','food-'+i,'','type="number" min="1" max="6"')}${field('Вода · к6','water-'+i,'','type="number" min="1" max="6"')}</div>`:'')}
        </fieldset>`).join('')}
        ${forage?'':'<fieldset data-pc-findings><legend>Раскрыть не более одной локации</legend><div></div></fieldset>'}</div>`,
      submit(values) {
        const rows=members.flatMap((actor,i)=>values.has('actor-'+i)?[{id:actor.id,total:num(values,'roll-'+i),
          ...(forage?{wisdom:num(values,'wisdom-'+i),food:num(values,'food-'+i),water:num(values,'water-'+i)}:{})}]:[]);
        send(forage?'forage':'search',{rows,reveal:values.get('finding')||null},true);
      }
    });
    const form=$('#entry-form');
    const pick=form.querySelector('[data-pc-findings] div');
    function update() {
      const values=new FormData(form);
      const highest=Math.max(-Infinity,...members.flatMap((_,i)=>values.has('actor-'+i)&&num(values,'roll-'+i)!==null?[num(values,'roll-'+i)]:[]));
      for(const row of form.querySelectorAll('[data-pc-food]')) {
        const i=row.closest('[data-pc-actor]').dataset.pcActor;
        row.hidden=!(values.has('actor-'+i)&&num(values,'roll-'+i)!==null&&num(values,'roll-'+i)>=dc);
      }
      if(!pick) return;
      const known=new Set(journal.revealed[map.id]);
      const eligible=map.nodes.filter(node=>node.hidden&&node.regionId===here.regionId&&!known.has(node.id)&&highest>=(node.search ?? dc));
      pick.innerHTML=`<label class="combat-temp"><input type="radio" name="finding" value="" ${values.get('finding')?'':'checked'}> Без находки</label>`+
        eligible.map(node=>`<label class="combat-temp"><input type="radio" name="finding" value="${encode(node.id)}" ${values.get('finding')===node.id?'checked':''}>
          ${encode(node.title)} · Сл. ${node.search ?? dc}</label>`).join('');
      if(!form.querySelector('[name=finding]:checked')) form.querySelector('[name=finding]').checked=true;
    }
    form.querySelector('[data-pc-check-fields]').addEventListener('input',event=>{if(event.target.name!=='finding')update();});
    update();
  }
  function manualNavigation() {
    entry.open({title:'Ручная навигация',context:from().title,caption:'Записать итог',fields:actorField(actors(),data().guide)+
      field('Сл. навигации','dc',currentRegion().navigation,'type="number" min="0" max="100" required')+
      fieldRoll('Выживание · итог','total','required'),
      submit:values=>send('navigation',{actor:values.get('actor'),dc:num(values,'dc'),total:num(values,'total')},true)});
  }
  function eventDialog() {
    const tables=currentRegion().tables ?? [];
    entry.open({title:'Частное событие',context:from().title,caption:'Записать мастеру',
      fields:`<label class="monster-field">Источник<select name="table"><option value="">Вручную</option>${tables.map((table,index)=>
        `<option value="${index}">${encode(table.name)} · к${table.total}</option>`).join('')}</select></label>
        <div data-pc-event-manual>${currentRegion().id?generatorButton('region',currentRegion().id,map.id):''}${field('Заголовок','title','','maxlength="200"')}<label class="monster-field">Текст
          <textarea name="body" maxlength="20000" rows="4"></textarea></label></div>
        <div data-pc-event-roll hidden>${field('Итог бумажного броска','roll','','type="number" min="1"')}<p class="caption">Пустое поле бросит кубик в приложении.</p></div>`,
      submit:values=>send('event',{table:num(values,'table'),roll:num(values,'roll'),title:values.get('title'),text:values.get('body')},true)});
    const form=$('#entry-form');
    form.elements.table.addEventListener('change',()=>{
      const manual=form.elements.table.value==='';
      form.querySelector('[data-pc-event-manual]').hidden=!manual;
      form.querySelector('[data-pc-event-roll]').hidden=manual;
    });
  }
  function settings() {
    const journey=data();
    const reading=gameTime(getProfile());
    const modeNames={walk:'Пешком',special:'Особое перемещение',vehicle:'Транспорт'};
    entry.open({title:'Партия, время и передвижение',context:map.title,caption:'Сохранить',wideLayout:true,
      fields:`<div class="pc-columns"><label class="monster-field">Передвижение<select name="mode">
        ${Object.entries(modeNames).map(([key,name])=>`<option value="${key}" ${key===journey.movement.mode?'selected':''}>${name}</option>`).join('')}</select></label>
        ${field('Скорость, футы','speed',journey.movement.speed,'type="number" min="1" max="10000" required')}
        ${field('Транспорт, миль/ч','mph',journey.movement.mph,'type="number" min=".01" max="10000" step="any" required')}</div>
      <div class="pc-columns">${check('Полёт / игнорирует местность','ignoreTerrain',journey.movement.ignoreTerrain)}
        ${check('Пеший участник идёт не быстрее половины обычной скорости','slower',journey.movement.slower)}</div>
      <label class="monster-field">Бумажная партия, по одному имени на строку
        <textarea name="manual" maxlength="2000" rows="3">${encode(journey.manual.join('\n'))}</textarea></label>
      <p class="caption">Если список пуст, используются присутствующие герои кампании.</p>
      ${actorField(actors(),journey.guide,true)}
      <div class="pc-columns">${reading?`<p class="caption">В мире · ${encode(reading.label)} · ${encode(reading.time)}</p>`:
        field('Время мира, секунды','world',journey.world,'type="number" min="0" required')}
        ${field('Счётчик пути, секунды','walked',journey.walked,'type="number" min="0" max="86400" required')}</div>`,
      submit:values=>send('settings',{guide:values.get('actor'),manual:values.get('manual').split(/\r?\n/).map(line=>line.trim()).filter(Boolean),
        world:reading?journey.world:num(values,'world'),walked:num(values,'walked'),movement:{mode:values.get('mode'),speed:num(values,'speed'),mph:num(values,'mph'),
          ignoreTerrain:values.has('ignoreTerrain'),slower:values.has('slower')}},true)});
  }
  function handle(event) {
    const btn=event.target.closest('[data-pc-live]');
    if(!btn) return;
    const {pcLive:action,pcId:id}=btn.dataset;
    const journey=data();
    const active=journey.active;
    switch(action) {
    case 'activate': {
      if(from()) {send('activate');break;}
      const options=map.regions.filter(region=>map.nodes.some(node=>node.regionId===region.id&&!node.hidden));
      if(!options.length) {showError('В редакторе поставьте локацию внутри стартового региона.');break;}
      entry.open({title:'Начало путешествия',context:map.title,caption:'Активировать сцену',
        fields:`<label class="monster-field">Стартовый регион<select name="region" required><option value="">Выберите регион</option>
          ${options.map(row=>`<option value="${encode(row.id)}">${encode(row.title)}</option>`).join('')}</select></label>`,
        submit:values=>send('activate',{regionId:values.get('region')},true)});
      break;
    }
    case 'background': {
      const publish=!map.backgroundPublic;
      const save=()=>changeMap({...map,backgroundPublic:publish},()=>{entry.close();render();});
      if(!publish){save();break;}
      entry.open({title:'Открыть подложку игрокам?',context:map.title,caption:'Разрешить показ',
        fields:`<p>Для этой сцены во всём сеттинге. На экране игроков и телефонах сохранится туман войны. Проверьте надписи на самом изображении.</p>
          ${art?`<img class="pc-background-preview" alt="Подложка мастера" src="${encode(art)}">`:''}`,
        submit:save});
      break;
    }
    case 'show': files({type:'show-map',id:map.id}).catch(error=>showError(ipcMessage(error)));break;
    case 'teleport':
      entry.open({title:'Подтвердить телепортацию',context:nodeAt(map,id).title,caption:'Подтвердить прибытие',
        fields:field('Источник','source','','maxlength="200"'),submit:values=>send('teleport',{to:id,source:values.get('source')},true)});
      break;
    case 'preview':preview=!preview;switchView();break;
    case 'conceal':case 'reveal':send('reveal',{id,visible:action==='reveal'});break;
    case 'route': {
      const route=map.routes.find(row=>row.id===id);
      if(route) send('request',{to:routeFrom(route,from().id),routeId:id});
      break;
    }
    case 'local':send('request',{to:id});break;
    case 'approve':
      if(journey.pending?.mapId===map.id) travelDialog(journey.pending);
      break;
    case 'reject':send('reject',{requestId:journey.pending?.id});break;
    case 'step':case 'allow-march':case 'undo':send(action);break;
    case 'stop':
      entry.open({title:'Прервать переход?',context:map.title,danger:true,caption:'Прервать',
        fields:'<p>Партия остаётся в исходной точке, пройденное время сохранится.</p>',submit:()=>send('stop',{},true)});
      break;
    case 'saves':savesDialog(active);break;
    case 'long':restDialog(true);break;
    case 'short':restDialog(false);break;
    case 'search':searchDialog(false);break;
    case 'forage':searchDialog(true);break;
    case 'navigation':manualNavigation();break;
    case 'event':eventDialog();break;
    case 'remove-event': {
      const row=data().events.find(item=>item.id===id&&item.mapId===map.id);
      if(row) entry.open({title:'Удалить событие путешествия?',context:row.title,danger:true,caption:'Удалить',
        submit:()=>send('remove-event',{id},true)});
      break;
    }
    case 'publish':send('publish',{id});break;
    case 'settings':settings();break;
    case 'asset-open':case 'asset-show':case 'asset-play': {
      const asset=resources.find(row=>row.kind+':'+row.id===id);
      if(asset?.kind==='location') {targetType='node';target=asset.id;drawMapView();break;}
      if(asset) Promise.resolve(materialActions(action,asset,btn)).catch(error=>showError(ipcMessage(error)));
      break;
    }
    }
  }
  function build() {
    const journey=data();
    const reading=gameTime(getProfile());
    const here=from();
    const active=journey.active;
    const selectedScene=activeScene(journey)===map.id;
    const request=journey.pending?.mapId===map.id?journey.pending:null;
    if(!target) {target=here?.id ?? map.nodes[0]?.id ?? map.regions[0]?.id;targetType=map.nodes.length?'node':'region';}
    const exits=here?availableRoutes(map,here.id):[];
    const events=journey.events.filter(row=>row.mapId===map.id).reverse();
    const history=journey.history.filter(row=>row.mapId===map.id).slice(-30).reverse();
    return `<section class="panel pc-editor">
      ${overdue(getProfile())?'<p class="sup-warn">Снабжение · не закрыто суток: '+overdue(getProfile())+' <button class="button" data-go="party">К группе</button></p>':''}
      <header class="pc-head"><div><h2>${encode(map.title)}</h2>
        <p class="caption">Партия: ${encode(here?.title ?? 'позиция не выбрана')} · В мире ${reading?encode(reading.time)+' · '+encode(reading.label):'не задано'}
          · В пути ${clockText(journey.walked)} / 8 ч</p></div>
        <div class="actions">${button('Вид игроков','preview')}${map.background?button(map.backgroundPublic?'Скрыть подложку':'Открыть подложку игрокам','background'):''}${selectedScene?button('Показать карту игрокам','show'):
          !active&&!journey.pending?button('Активировать сцену','activate','','primary'):''}${!active?button('Партия и время','settings'):''}</div></header>
      ${request?`<section class="pc-camp" data-pc-request><p class="eyebrow">${request.source==='players'?'Заявка игроков':'Заявка со слов игроков'}</p>
        <h3>${encode(nodeAt(map,request.from)?.title)} → ${encode(nodeAt(map,request.to)?.title)}</h3>
        <div class="actions">${button('Рассмотреть заявку','approve','','primary')}${button('Отклонить заявку','reject')}</div></section>`:
        journey.pending?'<p>Ожидает рассмотрения заявка другой сцены.</p>':''}
      ${active?`<section class="pc-camp"><h3>${active.mapId===map.id?`К цели: ${encode(nodeAt(map,active.to)?.title)}`:'Переход идёт в другой сцене'}</h3>
        ${active.mapId===map.id?`<p>Пройдено ${clockText(active.elapsed)} из ${clockText(active.total)}
        ${active.navigation?` · Навигация: ${active.navigation.total}, Сл. ${active.navigation.dc}${active.navigation.d6?' · к6: '+active.navigation.d6:''}`:''}</p>
        <div class="actions">${active.phase==='travel'?button('Продолжить путь','step','','primary'):
          active.phase==='camp'?button('Долгий отдых в пути','long','','primary')+button('Разрешить марш','allow-march'):
          button('Спасброски · Сл. '+active.dc,'saves','','primary')}
          ${active.phase!=='saves'?button('Прервать…','stop'):''}</div>`:'<p class="caption">Откройте исходную сцену, чтобы продолжить.</p>'}
      </section>`:''}
      <div class="pc-workgrid"><div class="pc-canvas">
        <svg class="pc-svg" viewBox="0 0 ${map.width} ${map.height}" aria-label="Карта мастера"></svg></div>
        <aside class="pc-inspect"><details class="pc-log"><summary>Найти на карте</summary>
          <label class="monster-field">Узел или регион<input type="search" data-pc-find-place autocomplete="off"></label>
          <div class="pc-object-list" data-pc-places></div></details><div data-pc-travel-inspector></div></aside></div>
      ${!active&&selectedScene&&here?`<section class="pc-actions">
        ${!request&&exits.length?`<h3>Заявка с голоса</h3><div class="actions">${exits.map(edge=>{
          const to=nodeAt(map,routeFrom(edge,here.id));
          return button(encode(to.title)+(edge.road?' · дорога':''),'route',edge.id);
        }).join('')}</div>`:''}
        <h3>Действия партии</h3><div class="actions">${button('Поиск локаций','search')}${button('Пропитание','forage')}
        ${button('Ручная навигация','navigation')}${button('Короткий отдых','short')}${button('Долгий отдых','long')}
        ${button('Частное событие','event')}</div>
      </section>`:''}
      ${events.length?`<section class="pc-actions"><h3>События этой сцены</h3>${events.map(event=>`<article class="pc-event">
        <strong>${encode(event.title)}</strong><p class="pc-text">${encode(event.body)}</p>
        ${event.rolled!=null?`<p class="caption">Бросок ${event.rolled}</p>`:''}
        ${event.published?'<small>Опубликовано игрокам</small>':button('Опубликовать игрокам','publish',event.id)} ${button('Удалить…','remove-event',event.id)}</article>`).join('')}</section>`:''}
      <details class="pc-log"><summary>Журнал путешествия</summary>
        ${history.map(row=>`<article><strong>${encode(row.title)}</strong> <small>${clockText(row.world)}</small>
          ${row.rows?.map(actor=>`<p class="caption">${encode(actor.name)} · ${actor.total} · ${actor.success?'успех':'провал'}
            ${actor.food!=null?` · пища ${actor.food} фнт · вода ${actor.water} гал.`:''}${actor.exempt?' · иммунитет':''}</p>`).join('') ?? ''}
        </article>`).join('') || '<p class="caption">Действий пока нет.</p>'}
        ${Object.entries(journey.exhaustion).some(([,level])=>level>0)?`<p>Истощение по журналу: ${actors()
          .filter(row=>journey.exhaustion[row.id]).map(row=>encode(row.name)+' '+journey.exhaustion[row.id]).join(', ')}</p>`:''}
        ${journey.previous.length?button('Отменить последнее действие','undo'):''}
      </details></section>`;
  }
  return {
    reset(){preview=false;target=undefined;targetType='node';resources=[];},
    mount(host,scene,loadCatalog) {
      root=host;map=scene;art=null;
      if(!map){root.innerHTML='<section class="panel"><h2>Путешествие</h2><p>Создайте сцену в Мастерской.</p></section>';return;}
      const requested=++serial;
      root.innerHTML=build();
      root.addEventListener('click',handle);
      const find=root.querySelector('[data-pc-find-place]');
      const places=root.querySelector('[data-pc-places]');
      function searchPlaces() {
        const query=find.value.trim().toLocaleLowerCase('ru');
        const matches=[...map.nodes.map(row=>({row,kind:'node'})),...map.regions.map(row=>({row,kind:'region'}))]
          .filter(({row})=>row.title.toLocaleLowerCase('ru').includes(query)).slice(0,20);
        places.innerHTML=matches.map(({row,kind})=>`<button class="result" type="button" data-place-kind="${kind}" data-place-id="${encode(row.id)}">
          ${encode(row.title)} · ${kind==='node'?'Узел':'Регион'}</button>`).join('') || '<p class="caption">Ничего не найдено.</p>';
      }
      find.addEventListener('input',searchPlaces);
      places.addEventListener('click',event=>{
        const choice=event.target.closest('[data-place-kind]');
        if(!choice) return;
        target=choice.dataset.placeId;targetType=choice.dataset.placeKind;drawMapView();
      });
      searchPlaces();
      root.querySelector('.pc-canvas svg').addEventListener('click',event=>{
        if(preview) return;
        const object=event.target.closest('[data-pc-object]');
        if(!object||!['node','region','route'].includes(object.dataset.pcObject)) return;
        target=object.dataset.pcId;targetType=object.dataset.pcObject;drawMapView();
      });
      switchView();syncShow();
      if(scene.background) readBackground(scene.background).then(url=>{if(requested===serial&&host.isConnected){art=url;drawMapView();}}).catch(()=>{});
      loadCatalog().then(items=>{if(requested===serial&&host.isConnected){resources=[...items,...locationLinks(scene)];drawMapView();}}).catch(()=>{});
    }
  };
}
