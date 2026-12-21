import {encode as e,icon,ipcMessage} from '../../renderer/ui/markup.mjs';
import {holdToConfirm} from '../../renderer/ui/hold-to-confirm.mjs';
import {selection} from '../campaigns/context.mjs';
import {readTable,range,dice,roll,targetKey} from './model.mjs';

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
        <div class="actions">${button('roll','Бросить','primary')}${button('preview','Просмотр')}
        ${linked?button('link',attached(t)?'Открепить':'Прикрепить'):
          button('edit',icon('edit')+'Изменить')+button('delete','Удалить…')}</div></article>`).join('')||
        `<p class="caption">${query?'Совпадений нет.':'Создайте первую таблицу вручную или опишите её для Codex.'}</p>`;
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
    show(t.title,`${resultBox}<table class="gen-table"><thead><tr><th>${t.formula}</th><th>Описание</th></tr></thead>
      <tbody>${t.rows.map(r=>`<tr><td>${range(r)}</td><td>${e(r.description)}</td></tr>`).join('')}</tbody></table>`,
      button('back','К списку')+button('edit','Изменить')+button('roll','Бросить','primary'));
    panel.querySelector('.gen-foot').dataset.table=t.id;
  }
  function displayRoll(t,box) {
    const {values,total,description}=roll(t);
    const mod=dice(t.formula).modifier;
    const equation=values.join(' + ')+(mod?' '+(mod<0?'−':'+')+' '+Math.abs(mod):'');
    box.hidden=false;
    box.innerHTML=`<div><strong>${e(t.title)} · ${t.formula}</strong><p>${values.length>1||mod?equation+' = ':''}<b>${total}</b></p>
      <div class="pc-text">${e(description)}</div></div>${button('copy','Копировать результат')}`;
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
      ${button('fill','Заполнить значения')}</div>
      <div class="gen-line"><strong>Значение</strong><strong>Описание</strong></div><div data-rows></div>`,
      button('add','+ Строка')+button('back','Отмена')+button('save','Сохранить','primary'));
    const rows=panel.querySelector('[data-rows]');
    const formula=panel.querySelector('[name=dice]');
    function add(value='',description='') {
      rows.insertAdjacentHTML('beforeend',`<div class="gen-line">
        <input aria-label="Значение на кубах" maxlength="24" placeholder="1–3" value="${e(value)}">
        <textarea aria-label="Описание" maxlength="3000" rows="1">${e(description)}</textarea>
        <button type="button" class="button icon-button" aria-label="Удалить строку" title="Удалить строку">${icon('trash')}</button></div>`);
      const line=rows.lastElementChild;
      line.querySelector('button').onclick=()=>line.remove();
    }
    function hint(){
      const label=panel.querySelector('[data-hint]');
      try {const d=dice(formula.value);label.textContent='Суммы от '+d.min+' до '+d.max+' · число или диапазон (1–3). Каждая сумма должна встречаться один раз.';}
      catch(err){label.textContent=err.message;}
    }
    formula.oninput=hint;hint();
    if(t)for(const r of draft.rows)add(range(r),r.description);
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
        rows:Array.from(rows.children,line=>({range:line.querySelector('input').value,description:line.querySelector('textarea').value}))};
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
    if(op==='new')return edit();
    if(op==='codex')return codex();
    const id=btn.closest('[data-table]')?.dataset.table;
    const t=tables().find(item=>item.id===id);
    if(!t)return;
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
