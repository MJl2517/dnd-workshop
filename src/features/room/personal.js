// Private sheet is requested only while this tab is open. No sheet data in browser storage.
const personalView=(()=>{
  const main=document.querySelector('main');
  let diffLimit=20,generation=0, hero, preview, message='', pending=false,version,query='',limit=30;
  const show=value=>esc(Array.isArray(value)?value.join(', ')||'—':value??'—');
  const pair=(a,b)=>`<div class="sheet-row"><span>${esc(a)}</span><b>${show(b)}</b></div>`;
  function clear(){
    generation++;hero=preview=version=null;pending=false;query=message='';limit=30;
  }
  function supplies(list){
    if(!list)return '';
    return `<section class="sheet-block"><small>На весь отряд</small><h2>Общие запасы</h2>
      ${list.map(r=>pair(r.label,r.value+(r.days==null?'':' · '+r.days+' дн.'))).join('')}</section>`;
  }
  function items(){
    const host=$('#personal-items');
    if(!host||!hero)return;
    const matches=hero.items.filter(i=>i.name.toLowerCase().includes(query.trim().toLowerCase()));
    host.innerHTML=matches.slice(0,limit).map(i=>pair(i.name+(i.managed?' · в запасах':''),(i.quantity??'—')+' × '+(i.weight||'—')+' фнт.')).join('')||'<small>Ничего не найдено</small>';
    if(matches.length>limit)host.insertAdjacentHTML('beforeend','<button data-sheet="more">Ещё · '+(matches.length-limit)+'</button>');
  }
  function controls(){
    if(!hero)return;
    const area=$('#personal-update');
    if(!area)return;
    area.innerHTML=`<div role="status">${esc(message)}</div>${pending?'<small>Проверяем данные…</small>':preview?
      `<p>Проверьте изменения. Обновится только карточка в Мастерской. Активный бой и общие запасы сохранятся.</p>
      ${preview.firstLink?'<p>Первая привязка. Убедитесь, что это ваш герой.</p>':''}
      ${preview.changes.slice(0,diffLimit).map(c=>`<div class="sheet-diff"><small>${esc(c.label)}</small>${show(c.before)} → <b>${show(c.after)}</b></div>`).join('')}
      ${preview.changes.length>diffLimit?'<button data-sheet="diff">Ещё изменений · '+(preview.changes.length-diffLimit)+'</button>':''}
      <div class="line"><button data-sheet="cancel">Отмена</button><button class="primary" data-sheet="confirm">Применить</button></div>`:
      hero.linked?'<button class="primary" data-sheet="preview">Обновить из TTG</button><small>Сначала покажем изменения. Данные на сайте не меняются.</small>':
      '<small>Для обновления попросите мастера привязать общую ссылку TTG в карточке героя.</small>'}`;
  }
  function paint(){
    if(!hero){
      main.innerHTML=`<section><h1>Мой герой</h1><p role="status">${esc(message||'Загружаем лист…')}</p>${message?'<button data-sheet="read">Повторить</button>':''}</section>`;
      return;
    }
    const h=hero,over=h.capacity!=null&&h.total>h.capacity,open=[...main.querySelectorAll('details[open]')].map(d=>d.id);
    const focus=document.activeElement?.id==='personal-query',caret=focus?document.activeElement.selectionStart:0;
    const blocked=[h.hunger?'голод':'',h.thirst?'жажда':''].filter(Boolean).join(', ');
    main.innerHTML=`<div id="personal">
      <section class="hero"><small>Мой герой · ${esc(h.characterClass||'Класс не указан')} · ур. ${show(h.level)}</small>
        <h1>${esc(h.name)}</h1><div class="sheet-chips"><span>КД ${show(h.armorClass)}</span><span>Макс. ОЗ ${show(h.maxHp)}</span><span>Вним. ${show(h.perception)}</span></div>
        <div id="personal-update"></div></section>
      <section class="sheet-block"><small>Нагрузка · ${esc(h.mode)}</small>
        <h2 class="${over?'sheet-alert':''}">${h.incomplete?'от ':''}${h.total} / ${show(h.capacity)} фнт.</h2>
        ${h.capacity?`<progress aria-label="Нагрузка" value="${h.total}" max="${h.capacity}"></progress>`:''}
        ${h.capacity!=null&&!over&&!h.incomplete?'<small>Свободно '+Number((h.capacity-h.total).toFixed(3))+' фнт.</small>':''}
        ${over?'<b class="sheet-alert">Перегруз на '+Number((h.total-h.capacity).toFixed(3))+' фнт.</b>':''}
        ${h.incomplete?'<small>Вес неполный. Обновите лист или уточните вес у мастера.</small>':''}
        ${pair('Снаряжение и монеты',h.base==null?'—':h.base+' фнт.')}${pair('Припасы с тарой',h.weight+' фнт.')}
        ${h.reserve==null?'':pair('Резерв в базе TTG',h.reserve+' фнт.')+(h.weight>h.reserve?'<strong class="sheet-alert">Превышен резерв</strong>':'')}
        ${h.conflict?'<p class="sheet-alert">Стопка в TTG изменилась. Сверьте остаток с мастером.</p>':''}</section>
      <section class="sheet-block"><small>${esc(h.size)} · ${h.available?'В пути':'Вне похода'}</small><h2>Питание за сутки</h2>
        ${pair(h.diet||'Еда',h.portion?h.ration+' фнт.':'Не требуется')}
        ${h.portion!==h.ration?pair('Норма для голода',h.portion+' фнт.'):''}
        ${pair('Вода',h.water?h.water+' гал.':'Не требуется')}
        ${h.fast?pair('Дней без еды',h.fast):''}${blocked?'<p class="sheet-alert">Восстановление ограничено · '+blocked+'</p>':''}
        ${h.restMinutes?pair('До отдыха',h.restMinutes+' мин.'):''}
        ${h.due?'<small>Мастеру осталось закрыть суток: '+h.due+'</small>':''}
        <h3>Несу с собой</h3>${h.stock.map(([name,n,u])=>pair(name,n+' '+u)).join('')||'Запасов нет'}
        ${h.waterLimit==null?'':pair('Вместимость тары',h.waterLimit+' гал.')}</section>
      ${supplies(data.supplies)}
      <details id="sheet-pack"><summary>Инвентарь TTG · ${h.items?.length??'—'}</summary>
        ${h.coins?`<p>${h.coins.map((n,i)=>(n??'—')+' '+['мм','см','эм','зм','пм'][i]).join(' · ')}</p>
          <input type="search" id="personal-query" value="${esc(query)}" placeholder="Поиск по вещам" aria-label="Поиск по вещам">
          <div id="personal-items"></div>`:'Обновите лист для загрузки инвентаря.'}</details>
      <details id="sheet-stats"><summary>Характеристики и навыки</summary>
      ${pair('Языки',h.languages)}${pair('Инструменты',h.tools)}${pair('Владение',h.skills)}
      ${h.stats.map(([name,value])=>pair(name,value)).join('')}</details></div>`;
    for(const id of open)if(document.getElementById(id))document.getElementById(id).open=true;
    items();controls();
    if(focus&&$('#personal-query')){const field=$('#personal-query');field.focus({preventScroll:true});field.setSelectionRange(caret,caret);}
  }
  async function request(op){
    if(pending||!token||tab!==8)return;
    const ticket=preview?.ticket,run=++generation;
    pending=true;
    if(op!=='read')message='';
    if(op==='read'&&!hero)message='';
    if(!hero)paint();else if(op!=='read')controls();
    const current=()=>run===generation&&tab===8;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),11000);
    try{
      const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:token},
        body:JSON.stringify({type:op==='read'?'my-sheet':'sheet-'+op,ticket}),signal:controller.signal});
      if(!current())return;
      if(response.status===401){reset();return;}
      if(!response.ok)throw Error();
      const answer=await response.json();
      if(!current())return;
      if(answer.approved===false){reset();return;}
      if(answer.error){message=answer.error;preview=null;}
      else if(answer.sheet){hero=answer.sheet;paint();}
      else if(answer.ticket){diffLimit=20;preview=answer;}
      else {
        preview=null;
        if(answer.saved){message='Карточка обновлена в Мастерской.';version=null;}
        if(answer.unchanged)message='Лист уже актуален.';
      }
    }catch{
      if(current()){message='Не удалось проверить результат. Повторите загрузку листа.';preview=null;}
    }finally{
      clearTimeout(timeout);
      if(current()){
        pending=false;
        if(!hero)paint();else controls();
        if(hero&&data&&version!==data.version&&!preview)drawSheet();
      }
    }
  }
  function drawSheet(){
    if(preview&&hero&&version!==data.version)paint();
    if(!$('#personal')&&hero)paint();
    if(!pending&&!preview&&version!==data.version){version=data.version;request('read');}
  }
  main.addEventListener('input',event=>{
    if(event.target.id==='personal-query'){query=event.target.value;limit=30;items();}
  });
  main.addEventListener('click',event=>{
    const op=event.target.closest('[data-sheet]')?.dataset.sheet;
    if(op==='more'){limit+=30;items();}
    else if(op==='diff'){diffLimit+=20;controls();}
    else if(op)request(op);
  });
  return {draw:drawSheet,clear,supplies};
})();

