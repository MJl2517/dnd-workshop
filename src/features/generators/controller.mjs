import {openHoard} from './hoard-ui.mjs';
import {encode as e,icon,ipcMessage} from '../../renderer/ui/markup.mjs';
import {holdToConfirm} from '../../renderer/ui/hold-to-confirm.mjs';
import {selection} from '../campaigns/context.mjs';
import {readTable,range,dice,roll,locked,targetKey} from './model.mjs';

const button=(op,label,style='')=>`<button type="button" class="button ${style}" data-gen="${op}">${label}</button>`;
const diceField=value=>`<label class="monster-field">Кубики<input name="dice" maxlength="80" value="${e(value)}" placeholder="2d6 + 1"></label>`;
const resultBox='<div class="gen-result" role="status" hidden></div>';

export function setupGenerators({view,getState,getDemo,change,api,isBusy,showError}) {
  const panel=document.createElement('dialog');
  panel.className='gen-dialog';
  panel.setAttribute('aria-labelledby','gen-title');
  document.body.append(panel);
  const setting=()=>selection(getState()).setting;
  const tables=()=>setting().generators??[];
  const campaign=()=>getState().context.campaign;
  const isLocked=row=>locked(row,campaign());
  function decorate(btn,on) {
    btn.setAttribute('aria-pressed',String(on));
    btn.title=(on?'Разблокировать':'Исключить из бросков')+' · '+btn.dataset.range;
    btn.setAttribute('aria-label',btn.title);
    btn.innerHTML=icon(on?'lock':'unlock');
  }
  function lockButton(row) {
    return `<button type="button" class="button icon-button gen-lock" data-gen="lock" data-from="${row.from}" data-range="${range(row)}"></button>`;
  }
  function sync(t) {
    for(const host of document.querySelectorAll(`[data-table="${CSS.escape(t.id)}"]`)){
      for(const btn of host.querySelectorAll('.gen-lock')){
        const row=t.rows.find(r=>r.from===Number(btn.dataset.from));
        if(row)decorate(btn,isLocked(row));
      }
      const count=t.rows.filter(isLocked).length;
      const reset=host.querySelector('[data-gen=reset]');
      if(reset){reset.hidden=!count;reset.textContent='Сбросить замки · '+count;}
      const rollBtn=host.querySelector('[data-gen=roll]');
      if(rollBtn){
        rollBtn.disabled=count===t.rows.length;
        rollBtn.textContent=rollBtn.disabled?'Всё закрыто':'Бросить';
      }
    }
  }
  let target,key,pending,remove;
  const hold=holdToConfirm({duration:1100,canStart:()=>panel.open&&!isBusy(),confirm:()=>remove?.()});
  function stop(){
    hold.cancel();
    if(pending){pending=null;api.generator({op:'cancel'}).catch(()=>{});}
  }
  panel.onclose=()=>{stop();target=key=remove=null;};
  function show(title,body,footer='') {
    stop();
    panel.innerHTML=`<header class="dialog-header"><h2 id="gen-title">${e(title)}</h2>
      <button type="button" class="plain icon-button" data-gen="close" aria-label="Закрыть">${icon('close')}</button></header>
      <div class="gen-body">${body}</div><div class="gen-foot"><span role="alert" class="inline-error"></span>
      <div class="actions">${footer}</div></div>`;
    if(!panel.open)panel.showModal();
    (panel.querySelector('input,textarea')??panel.querySelector('[data-gen=close]')).focus();
  }
  const error=message=>{if(panel.open)panel.querySelector('[role=alert]').textContent=message;else showError(message);};
  function catalog(host,linked=false) {
    host.innerHTML=`<header class="pc-head"><div>${linked?'':'<h2>Генераторы</h2>'}
      <p class="caption">${e(setting().name)} · ${linked?'Привязки к этой карточке':'Общие таблицы сеттинга'}</p></div>
      </header>${linked?'':`<section class="gen-builtin"><div><h3>Встроенные генераторы</h3>
      <strong>Сокровищница</strong><p class="caption">Золото и магические предметы · 4 тематические таблицы по 5 редкостей</p></div>
      ${button('hoard','Открыть сокровищницу','primary')}</section>`}
      <header class="pc-head"><h3>Пользовательские генераторы</h3>
      <div class="actions">${button('codex','Создать через Codex')}${button('new',icon('plus')+'Новый генератор','primary')}</div></header>
      ${linked?'<div class="actions" data-gen-filter></div>':''}
      <input type="search" class="gen-search" aria-label="Поиск генераторов" placeholder="Поиск по названию или описанию">
      ${resultBox}<div class="gen-list"></div>`;
    const search=host.querySelector('input');
    const list=host.querySelector('.gen-list');
    const attached=t=>linked&&t.links.includes(key);
    const filter=host.querySelector('[data-gen-filter]');
    let limit=20,onlyLinked=tables().some(attached);
    if(filter) filter.onclick=event=>{
      const tab=event.target.closest('[data-scope]');
      if(!tab)return;
      onlyLinked=tab.dataset.scope==='linked';limit=20;draw();
    };
    function draw(){
      const query=search.value.trim().toLowerCase();
      if(filter){
        const count=tables().filter(attached).length;
        if(!count)onlyLinked=false;
        filter.innerHTML=`<button type="button" class="button" data-scope="linked" aria-pressed="${onlyLinked}" ${count?'':'disabled'}>Прикреплённые · ${count}</button>
          <button type="button" class="button" data-scope="all" aria-pressed="${!onlyLinked}">Все генераторы</button>`;
      }
      const matches=tables().filter(t=>(!onlyLinked||attached(t))&&
        (t.title.toLowerCase().includes(query)||t.rows.some(r=>r.description.toLowerCase().includes(query))));
      matches.sort((a,b)=>Number(attached(b))-Number(attached(a))||a.title.localeCompare(b.title,'ru'));
      list.innerHTML=matches.slice(0,limit).map(t=>`<article data-table="${e(t.id)}">
        <div><button type="button" class="plain gen-name" data-gen="preview">${e(t.title)}</button>
        <p class="caption">${t.formula} · строк ${t.rows.length}${attached(t)?' · Прикреплён':''}</p></div>
        <div class="actions">${button('reset','Сбросить замки')}${button('roll','Бросить','primary')}${button('preview','Просмотр')}
        ${linked?button('link',attached(t)?'Открепить':'Прикрепить'):
          button('edit',icon('edit')+'Изменить')+button('delete','Удалить…')}</div></article>`).join('')||
        `<p class="caption">${query?'Совпадений нет.':'Создайте первую таблицу вручную или опишите её для Codex.'}</p>`;
      for(const t of matches.slice(0,limit))sync(t);
      if(matches.length>limit)list.insertAdjacentHTML('beforeend',button('more','Ещё…'));
    }
    search.oninput=()=>{limit=20;draw();};
    list.onclick=event=>{if(event.target.closest('[data-gen=more]')){limit+=20;draw();}};
    host.refreshGenerators=()=>{draw();host.querySelector('.gen-result').hidden=true;};
    draw();
  }
  function attachedList() {
    show('Генераторы','<div class="gen-catalog"></div>');
    catalog(panel.querySelector('.gen-catalog'),true);
  }
  function back(){
    if(target)attachedList();else panel.close();
  }
  function persist(action){
    change({type:'generator',settingId:setting().id,...action},()=>{
      view.querySelector('.gen-catalog')?.refreshGenerators();
      if(action.op==='link') panel.querySelector('.gen-catalog').refreshGenerators();
      else back();
    },error);
  }
  function preview(t) {
    show(t.title,`${resultBox}<table class="gen-table" data-table="${e(t.id)}"><thead><tr><th>${t.formula}</th><th>Описание</th><th>Замок</th></tr></thead>
      <tbody>${t.rows.map(r=>`<tr><td>${range(r)}</td><td>${e(r.description)}</td><td>${lockButton(r)}</td></tr>`).join('')}</tbody></table>`,
      button('reset','Сбросить замки')+button('back','К списку')+button('edit','Изменить')+button('roll','Бросить','primary'));
    panel.querySelector('.gen-foot').dataset.table=t.id;
    sync(t);
  }
  function displayRoll(t,box) {
    const {values,total,description}=roll(t,Math.random,campaign());
    const row=t.rows.find(r=>r.from<=total&&total<=r.to);
    box.dataset.table=t.id;
    const mod=dice(t.formula).modifier;
    const equation=values.join(' + ')+(mod?' '+(mod<0?'−':'+')+' '+Math.abs(mod):'');
    box.hidden=false;
    box.innerHTML=`<div><strong>${e(t.title)} · ${t.formula}</strong><p>${values.length>1||mod?equation+' = ':''}<b>${total}</b></p>
      <div class="pc-text">${e(description)}</div></div>${button('copy','Копировать результат')}${lockButton(row)}`;
    sync(t);
    box.querySelector('button').onclick=async ev=>{
      const btn=ev.currentTarget;
      try{await api.generator({op:'copy',id:t.id,total});btn.textContent='Скопировано';}catch(err){error(ipcMessage(err));}
    };
    const manual=document.querySelector('#entry-form [data-pc-event-manual]');
    if(target?.kind==='region'&&manual?.closest('dialog[open]')&&!manual.hidden) {
      box.insertAdjacentHTML('beforeend',button('insert','Вставить в событие'));
      box.querySelector('[data-gen=insert]').onclick=()=>{
        manual.querySelector('[name=title]').value=t.title;
        manual.querySelector('[name=body]').value=description;
        panel.close();
      };
    }
    box.scrollIntoView({block:'nearest'});
  }
  function edit(t) {
    const draft=t??{title:'',formula:'1d6',rows:[]};
    show(t?.id?'Изменить генератор':'Новый генератор',`<div class="gen-top">
      <label class="monster-field">Название<input name="title" maxlength="120" value="${e(draft.title)}" placeholder="Погода в горах"></label>
      ${diceField(draft.formula)}</div><div class="gen-guide"><span class="caption" data-hint></span>
      <div class="actions">${button('clearDraft','Сбросить замки')}${button('fill','Заполнить значения')}</div></div>
      <div class="gen-line"><strong>Значение</strong><strong>Описание</strong></div><div data-rows></div>`,
      button('add','+ Строка')+button('back','Отмена')+button('save','Сохранить','primary'));
    const rows=panel.querySelector('[data-rows]');
    const formula=panel.querySelector('[name=dice]');
    const reset=panel.querySelector('[data-gen=clearDraft]');
    const refresh=()=>{reset.hidden=!rows.querySelector('[aria-pressed=true]');};
    reset.onclick=()=>{for(const btn of rows.querySelectorAll('.gen-lock'))decorate(btn,false);refresh();};
    function add(value='',description='',original) {
      rows.insertAdjacentHTML('beforeend',`<div class="gen-line">
        <input aria-label="Значение на кубах" maxlength="24" placeholder="1–3" value="${e(value)}">
        <textarea aria-label="Описание" maxlength="3000" rows="1">${e(description)}</textarea>
        <button type="button" class="button icon-button gen-lock"></button>
        <button type="button" class="button icon-button" aria-label="Удалить строку" title="Удалить строку">${icon('trash')}</button></div>`);
      const line=rows.lastElementChild;
      line.original=original?.from;
      const btn=line.querySelector('.gen-lock');
      const input=line.querySelector('input');
      const toggle=on=>{btn.dataset.range=input.value||'Строка';decorate(btn,on);refresh();};
      toggle(original?isLocked(original):false);
      btn.onclick=()=>toggle(btn.getAttribute('aria-pressed')!=='true');
      input.oninput=()=>toggle(btn.getAttribute('aria-pressed')==='true');
      line.lastElementChild.onclick=()=>{line.remove();refresh();};
    }
    function hint(){
      const label=panel.querySelector('[data-hint]');
      try {const d=dice(formula.value);label.textContent='Суммы от '+d.min+' до '+d.max+' · число или диапазон (1–3). Каждая сумма должна встречаться один раз.';}
      catch(err){label.textContent=err.message;}
    }
    formula.oninput=hint;hint();
    if(t)for(const r of draft.rows)add(range(r),r.description,r);
    else for(let i=1;i<=6;i++)add(i);
    panel.querySelector('[data-gen=fill]').onclick=()=>{
      try {
        const {min,max}=dice(formula.value);
        if(max-min>=300) return error('Больше 300 исходов. Объедините значения в диапазоны.');
        if([...rows.querySelectorAll('textarea')].some(field=>field.value.trim()))
          return error('Автозаполнение доступно только до ввода описаний.');
        rows.replaceChildren();
        for(let i=min;i<=max;i++)add(i);
        error('');
        rows.querySelector('textarea').focus();
      }catch(err){error(err.message);}
    };
    panel.querySelector('[data-gen=add]').onclick=()=>{
      if(rows.children.length>=300)return error('Максимум 300 строк.');
      add();rows.lastElementChild.querySelector('input').focus();
    };
    panel.querySelector('[data-gen=save]').onclick=()=>{
      const table={title:panel.querySelector('[name=title]').value,formula:formula.value,
        rows:Array.from(rows.children,line=>({original:line.original,locked:line.querySelector('.gen-lock').getAttribute('aria-pressed')==='true',range:line.querySelector('input').value,description:line.querySelector('textarea').value}))};
      try{readTable(table);persist({op:'save',id:t?.id??null,table,target});}catch(err){error(err.message);}
    };
    panel.querySelector('[name=title]').focus();
  }
  function codex(){
    show('Создать через Codex',`${diceField('1d20')}<label class="monster-field">Задание
      <textarea rows="6" maxlength="4000" placeholder="Погода на горном перевале. Снегопад чаще лавины. Для каждой погоды опиши влияние на путь."></textarea></label>
      <p class="caption">В Codex CLI уйдут только задание и формула. Нужен вход через ChatGPT. Проверьте черновик перед сохранением.</p>`,
      button('back','Отмена')+button('generate','Создать черновик','primary'));
    const btn=panel.querySelector('[data-gen=generate]');
    btn.onclick=async()=>{
      const prompt=panel.querySelector('textarea').value.trim(),formula=panel.querySelector('[name=dice]').value;
      if(!prompt)return error('Введите задание.');
      try{dice(formula);}catch(err){return error(err.message);}
      pending=btn;btn.disabled=true;btn.textContent='Создаю…';error('');
      try{
        const draft=await api.generator({op:'create',prompt,formula});
        if(pending===btn){pending=null;edit(draft);}
      }catch(err){
        if(pending===btn){pending=null;btn.disabled=false;btn.textContent='Повторить';error(ipcMessage(err));}
      }
    };
  }
  document.addEventListener('click',event=>{
    const btn=event.target.closest('[data-gen-target],[data-gen]');
    if(!btn||isBusy())return;
    if(btn.dataset.genTarget){
      try{
        const ref=JSON.parse(btn.dataset.genTarget);
        key=targetKey(getState(),getDemo(),ref);target=ref;attachedList();
      }catch(err){showError(err.message);}
      return;
    }
    const op=btn.dataset.gen;
    if(op==='close')return panel.close();
    if(op==='back')return back();
    if(op==='hoard')return openHoard({panel,show,api,error,profile:getState().profiles[campaign()]});
    if(op==='new')return edit();
    if(op==='codex')return codex();
    const id=btn.closest('[data-table]')?.dataset.table;
    const t=tables().find(item=>item.id===id);
    if(!t)return;
    if(op==='lock'||op==='reset'){
      return change({type:'generator',settingId:setting().id,id,op,from:Number(btn.dataset.from),
        locked:btn.getAttribute('aria-pressed')!=='true'},()=>sync(tables().find(item=>item.id===id)),error);
    }
    if(op==='preview')preview(t);
    if(op==='edit')edit(t);
    if(op==='roll')displayRoll(t,(btn.closest('.gen-catalog')??panel).querySelector('.gen-result'));
    if(op==='link')persist({op:'link',id,target,linked:!t.links.includes(key)});
    if(op==='delete'){
      show('Удалить генератор?',`<p>«${e(t.title)}» исчезнет из сеттинга и всех привязанных карточек. Сами карточки останутся.</p>`,
        button('back','Отмена')+button('hold','<span>Удерживайте для удаления</span>','danger hold'));
      remove=()=>persist({op:'delete',id});hold.bind(panel.querySelector('[data-gen=hold]'));
    }
  });
  return ()=>{const host=view.querySelector('.gen-catalog');if(host)catalog(host);};
}
