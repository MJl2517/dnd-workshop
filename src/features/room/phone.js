'use strict';
const $=s=>document.querySelector(s), main=$('main'),nav=$('nav');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const tabs=['Главная','Группа','Квесты','NPC','Заметки','Путешествие','Бой','Справочник','Мой герой'];
const actions={route:'Переход',navigation:'Навигация',search:'Поиск',forage:'Пропитание',rest:'Долгий отдых',short:'Короткий отдых'};
const speeds={normal:'Обычный',slow:'Медленный',fast:'Быстрый'};
let token=sessionStorage.room, pin=readInvite(), data,user,tab=0,kind='',route=0,last='',busy=false,heroes;
function readInvite(){
  const hash=location.hash;
  if(hash)history.replaceState(null,'','/');
  return /^#[a-f0-9]{6}$/i.test(hash)?hash.slice(1).toUpperCase():'';
}
window.addEventListener('hashchange',()=>{
  const code=readInvite();
  if(!code||token)return;
  pin=code;
  login();
  if(!busy)send({type:'join',pin});
});
if(token&&Number.isInteger(history.state?.roomTab)&&tabs[history.state.roomTab])tab=history.state.roomTab;
const photo=src=>src?`<img src="${esc(src)}" alt="">`:'';
const attr=bool=>bool?'aria-pressed="true"':'';
function login(){
  nav.hidden=true;
  main.innerHTML=`<section><small>За одним столом</small><h1>Игровая комната</h1>
   <form id="login"><label>Код с экрана игроков<input name="pin" maxlength="6" minlength="6" autocapitalize="characters" required autocomplete="off" value="${esc(pin)}"></label>
   <button class="primary">Продолжить</button></form>
   <div class="actions"><button data-scan>Сканировать QR</button><input id="scan" type="file" accept="image/*" capture="environment" hidden>${installButton()}</div>
   <p>Вход сохранится до выхода или закрытия комнаты. На общем устройстве выберите «Выйти» после игры.</p></section>`;
}
let accounts,account;
function chooseName(){
  account=null;
  main.innerHTML=`<small>Игровая комната</small><h1>Ваше имя</h1>
    <div class="actions">${accounts.map((person,i)=>`<button data-person="${i}">${esc(person.name)}</button>`).join('')||'Все имена заняты. Обратитесь к мастеру.'}</div>
    <button data-refresh>Обновить</button> <button data-back>Другой код</button> ${installButton()}`;
}
function choose(){
  main.innerHTML=`<small>${esc(account.name)}</small><h1>Выберите героя</h1>
    <div class="actions">${heroes.map((h,i)=>`<button data-hero="${i}">${esc(h.name)}</button>`).join('')||'Нет свободных активных персонажей.'}</div>
    <button data-refresh>К списку имён</button>`;
}
function roster(list){
  return list.map(r=>`<article>${photo(r.photo)}<div><h3>${esc(r.name)}</h3><small>${esc([r.characterClass,r.level&&'Ур. '+r.level].filter(Boolean).join(' · '))}</small></div></article>`).join('')||'<p>Пока нет открытых карточек.</p>';
}
let groupPage='roster';
function groupView(d){
  const sections={roster:'Состав',passives:'Пассивные',languages:'Языки',tools:'Инструменты'};
  const tabs=Object.entries(sections).map(([key,title])=>
    `<button data-group="${key}" aria-pressed="${groupPage===key}">${title}</button>`).join('');
  const header=`<h1>Группа</h1><div class="group-tabs" role="group" aria-label="Сводка группы">${tabs}</div>`;
  if(groupPage==='roster')return header+personalView.supplies(d.supplies)+roster(d.group);
  const rows=d.report[groupPage];
  if(!rows.length)return header+'<p>У активных героев '+(groupPage==='tools'?'не указаны инструменты.':'не указаны языки.')+'</p>';
  const passive=groupPage==='passives';
  const hint=passive?'<small>Указаны максимумы активных героев. Прочерк означает, что данных нет. Кроме Внимательности, значения справочные для D&amp;D 2024.</small>':'';
  return header+hint+`<section class="group-report" aria-label="${sections[groupPage]}">${rows.map(row=>
    `<div><strong>${esc(row.label)}</strong>${passive?'<b>'+esc(row.value??'—')+'</b>':''}
      ${row.names.length?'<span>'+esc(row.names.join(', '))+'</span>':''}
      ${row.trained?.length?'<small>Владеют · '+esc(row.trained.join(', '))+'</small>':''}</div>`).join('')}</section>`;
}
function quest(q){
  return `<details><summary>${esc(q.title)} · ${q.progress.percent}%</summary>
    <progress max="100" value="${q.progress.percent}"></progress><p>${esc(q.description)}</p>
    ${q.tasks.map(t=>`<p>${t.done?'✓':'○'}　${esc(t.description)}</p>`).join('')}
    <small>${esc(q.timing?.remaining)}</small></details>`;
}
const mountMap=createMapViewer();
function map(t){
  const n=t.nodes[t.current], size=t.width/45;
  return `<div class="map map-viewport"><div>${photo(t.background)}<svg viewBox="0 0 ${t.width} ${t.height}" aria-label="Открытые пути">
    ${t.routes.map(r=>`<polyline fill="none" stroke="#efd39e" stroke-width="${size/7}" points="${[t.nodes[r.from],...r.bends,t.nodes[r.to]].map(p=>p.x+','+p.y).join(' ')}"/>`).join('')}
    ${t.nodes.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="${p===n?size*.73:size*.4}" fill="${p===n?'#ffcd72':'#a2dbcb'}" stroke="#102029" stroke-width="4"/>
      <text x="${p.x}" y="${p.y-size}" font-size="${size*1.35}" text-anchor="middle">${esc(p.title)}</text>`).join('')}</svg></div></div>`;
}
const number=(name,label,min=-100,max=200)=>`<label>${label}<input type="number" min="${min}" max="${max}" required name="${name}"></label>`;
function activity(t){
  if(user.pending) return '<button data-withdraw>Отозвать заявку</button>';
  if(!user.actions.length) return '<small>Сейчас действия недоступны</small>';
  if(!user.actions.includes(kind)) kind=user.actions.includes('route')?'route':user.actions[0];
  const options=t.options;
  if(!options[route]) route=0;
  let fields='';
  if(kind==='route'){
    fields=`<div class="actions">${options.map((r,i)=>`<button type="button" data-route="${i}" ${attr(i===route)}>${esc(r.title)}</button>`).join('')}</div>
    <small>Темп</small><div class="actions">${options[route].paces.map(p=>`<button name="pace" value="${p}">${speeds[p]} →</button>`).join('')}</div>`;
  }else if(!['rest','short'].includes(kind)){
    fields=number('total','Итог с модификаторами · '+(kind==='search'?'Внимательность':'Выживание'));
    if(kind==='forage') fields+=number('food','Еда · к6',1,6)+number('water','Вода · к6',1,6)+number('wisdom','Модификатор Мудрости',-10,20);
  }else fields='<p>Общий отдых · '+(kind==='rest'?'8 ч':'1 ч')+'</p>';
  return `<div class="actions">${user.actions.map(a=>`<button data-kind="${a}" ${attr(kind===a)}>${actions[a]}</button>`).join('')}</div>
    <form id="request">${fields}${kind==='route'?'':'<button class="primary">Отправить мастеру</button>'}</form>`;
}
function exchangePanel(exchange){
  if(!exchange)return '';
  const {pending,targets,message}=exchange;
  let content='';
  if(pending){
    const id=esc(pending.id), name=esc(pending.name);
    content=pending.incoming?`<p>${name} предлагает поменяться инициативой. Ваш итог ${pending.to} → ${pending.from}.</p>
      <div class="actions"><button class="primary" data-exchange-accept="${id}">Подтвердить обмен</button>
      <button data-exchange-reject="${id}">Отклонить</button></div>`:
      `<p>Запрос для ${name}. Ваш итог ${pending.from} → ${pending.to}.</p>
        <button data-exchange-cancel="${id}">Отозвать запрос</button>`;
  }else if(targets.length){
    content='<small>Выберите союзника. Обмен вступит в силу после его согласия.</small><div class="actions">'+
      targets.map(target=>`<button data-exchange-request="${esc(target.id)}">${esc(target.name)} · ${target.total}</button>`).join('')+'</div>';
  }
  return content||message?`<section class="initiative-exchange"><h2>Обмен инициативой</h2>
    ${message?`<p role="status">${esc(message)}</p>`:''}${content}</section>`:'';
}
const plural = new Intl.PluralRules('ru');
const rounds = {one:'раунд',few:'раунда',many:'раундов'};
let gallery=[];
function statusChip({icon,label,remaining}){
  const duration=remaining==null?'':' · '+remaining+' '+rounds[plural.select(remaining)];
  const image=icon?`<img src="/statuses/${esc(icon)}.svg" alt="">`:'';
  return `<span class="condition">${image}${esc(label)}${duration}</span>`;
}
function drawCombat(){
  const previous=new Map([...main.querySelectorAll('.fighter')].map(card=>[card.dataset.key,card]));
  main.innerHTML=combat();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  for(const card of main.querySelectorAll('.fighter')){
    const prior=previous.get(card.dataset.key);
    const entering=card.classList.contains('active')&&!prior?.classList.contains('active');
    if(entering||!prior)card.animate([
      {transform:'translateX(-10px)',opacity:.55},{transform:'none',opacity:1}
    ],{duration:320,easing:'ease-out'});
  }
}
function combat(){
  const {battle,initiative}=user;
  const roll=initiative?.roll;
  const prompt=initiative?`<section><small>${esc(user.me)} · ${esc(initiative.mode)}</small>
    ${roll?`<h2>Инициатива · ${roll.total}</h2>к20　${roll.dice.join(' и ')}
    ${roll.repeated==null?'':' · переброс '+roll.repeated}
    <small>Применён ${roll.applied} ${initiative.bonus<0?'−':'+'} ${Math.abs(initiative.bonus)} = ${roll.total}</small>`:
    '<button class="primary" data-roll>Бросить инициативу</button>'}</section>`:'';
  const setup=prompt+exchangePanel(user.exchange);
  if(!battle)return '<h1>Инициатива</h1>'+ (setup||'<section>Мастер ещё не открыл бой или броски инициативы.</section>');
  return setup+`<h1>Бой · раунд ${battle.round}</h1>`+battle.fighters.map(row=>{
    const status=row.current?'Сейчас ходит':row.key===battle.next?'Следующий':row.key===battle.previous?'Уже ходил':'';
    const stats=[row.condition,row.armor!=null&&'КД '+row.armor,row.hp!=null&&'ОЗ '+row.hp+'/'+row.max+(row.temp?' +'+row.temp:''),row.speeds].filter(Boolean);
    const wounded=row.condition==='Окровавлен';
    return `<article data-key="${esc(row.key)}" class="fighter ${row.current?'active':''} ${wounded?'wounded':''}">
      <b>${esc(row.initiative)}</b>${photo(gallery[row.portrait])}<div>
      <small>${status}</small><h3>${esc(row.name)}</h3><small>${esc(stats.join(' · '))}</small>
      ${row.effects.map(statusChip).join('')}</div></article>`;
  }).join('');
}
function travel(){
  const t=data.travel;
  if(!t) return '<h1>Путешествие</h1>Карта появится, когда мастер покажет её игрокам.';
  return `<small>${esc(t.title)} · ${user.guide?'Вы проводник':'В пути'}</small><h2>${esc(t.nodes[t.current].title)}</h2>
   <div class="march-strip" data-overtime="${t.walked>28800}"><span>Марш</span>
   <strong>${Math.floor(t.walked/3600)} ч ${Math.floor(t.walked%3600/60)} мин</strong>
   <progress aria-label="Марш после долгого отдыха" max="28800" value="${Math.min(t.walked,28800)}"></progress>
   <span>${t.walked>28800?'Сверх нормы':'из 8 ч'}</span></div>${map(t)}<section>
   <small>${esc(t.status||user.result)}</small>${activity(t)}</section>`;
}
let personal=true, entries=[], mine=[], editing;
function legacyNotes(){
  try{
    const rows=JSON.parse(localStorage.getItem('workshop.private.'+user.legacyKey)||'[]');
    if(Array.isArray(rows)&&rows.length)return `<details><summary>Старые заметки героя в этом браузере</summary>
      <small>Скопируйте нужные записи в личные заметки своего имени.</small>
      ${rows.map(row=>`<p>${esc(row.body)}</p>`).join('')}</details>`;
  }catch{}
  return '';
}
const rows=()=>personal?mine:entries;
function journal(){
  return `<h1>Заметки</h1><div class="actions">
    <button data-book="private" aria-pressed="${personal}">Личные</button>
    <button data-book="shared" aria-pressed="${!personal}">Общие · ${entries.length}</button></div>
    <small>${esc(user.accountName)} · ${personal?'Видны вам и мастеру.':'Видны всей группе.'} Мастер может редактировать и удалять записи.</small>
    <small id="journal-conflict" role="alert"></small>
    <form id="journal"><textarea required maxlength="1500" rows="4" aria-label="Текст заметки" placeholder="Что стоит запомнить?">${esc(editing?.body)}</textarea>
    <div class="actions">${editing?'<button type="button" data-cancel>Отмена</button>':''}<button class="primary">${personal?'Сохранить себе':editing?'Сохранить для группы':'Поделиться с группой'}</button></div></form>
    <div id="entries">${cards()}</div>${personal?legacyNotes():''}`;
}
function cards(){
  return rows().map(n=>`<section><small>${personal?'Личная':esc(n.author)}</small><p>${esc(n.body)}</p>
    ${personal||n.mine?`<div class="actions"><button data-edit="${esc(n.id)}">Изменить</button>
      <button data-erase="${esc(n.id)}">Удалить</button></div>`:''}</section>`).join('')||'<small>Пока нет записей</small>';
}
function changeEntry(old,body){
  if(body&&!old&&rows().length>=100){$('#message').textContent='Лимит 100 записей. Удалите ненужные записи.';return;}
  return send({type:body?'write':'erase',personal,id:old?.id,previous:old?.body,body});
}
const glyphs=['scene','group','check','npc','journal','pin','swords','search','pack'];
function home(d){
  const battle=user.exchange?.pending?.incoming?'Обмен инициативой':user.initiative?'Инициатива':user.battle?'В бою':'Вне боя';
  const hints=['',d.group.length,d.quests.length,d.npcs.length,mine.length+entries.length,
    d.travel?.title||'У костра',battle,'Поиск в TTG Club',user.me];
  const tile=i=>`<button class="tile" data-tab="${i}">
    <svg aria-hidden="true"><use href="#i-${glyphs[i]}"/></svg>
    <strong>${tabs[i]}</strong><span>${esc(hints[i])}</span></button>`;
  return `<section class="hero">${photo(d.cover)}<small>${esc(user.accountName)} · ${esc(user.me)}</small><h1>${esc(d.campaign)}</h1>
    ${d.time?esc(d.time.label+' · '+d.time.time):'Время не задано'}</section>
    <h2 class="category">За столом</h2><div class="grid live">${tile(8)}${tile(6)}${tile(5)}</div>
    <h2 class="category">Кампания</h2><div class="grid">${[1,2,3,4,7].map(tile).join('')}</div>
    ${d.arts.map(r=>`<section><h2>${esc(r.name)}</h2>${r.photos.map(photo).join('')}</section>`).join('')}<div class="actions">${installButton()}<button data-leave>Выйти и забыть вход</button></div>`;
}
function draw(){
  nav.hidden=tab===0;
  const d=data;
  if(!tab) main.innerHTML=home(d);
  else if(tab===1) main.innerHTML=groupView(d);
  else if(tab===8) personalView.draw();
  else if(tab===4) main.innerHTML=journal();
  else if(tab===7) openLookup();
  else if(tab===6) drawCombat();
  else if(tab===5) {
    main.innerHTML=travel();
    if(d.travel) mountMap(main.querySelector('.map-viewport'),d.travel.scene);
  }
  else main.innerHTML='<h1>'+tabs[tab]+'</h1>'+(tab===3?roster(d.npcs):
    d.quests.map(quest).join('')||'Нет открытых заданий');
  const attention=user.exchange?.pending?.incoming||user.initiative&&!user.initiative.roll;
  nav.classList.toggle('ready',Boolean(attention&&tab!==6));
  $('.tile[data-tab="6"]')?.classList.toggle('ready',Boolean(attention||user.battle));
}
function navigate(next){
  if(tab===8)personalView.clear();
  tab=next;
  editing=null;
  draw();
  scrollTo(0,0);
}
window.addEventListener('popstate',event=>{
  if(!user?.approved||!data)return;
  const next=event.state?.roomTab??0;
  if(next===tab)return;
  if($('#journal textarea')?.value&&!confirm('Закрыть несохранённую заметку?')){
    history.pushState({roomTab:tab},'','/');
    return;
  }
  navigate(next);
});
function reset(){
  history.replaceState(null,'','/');
  groupPage='roster';
  personalView.clear();
  accounts=account=null;editing=null;entries=[];mine=[];personal=true;gallery=[];sessionStorage.removeItem('room');token=data=user=heroes=null;last=pin='';tab=0;login();
}
async function send(action){
  if(busy) {if(action.type!=='sync') $('#message').textContent='Обновление данных. Повторите действие.';return;}
  busy=true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  try{
    const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:token||''},
      body:JSON.stringify({...action,gallery:user?.gallery,version:data?.version,edition:user?.edition,journalKey:user?.journalKey}),signal:controller.signal});
    if(response.status===401){
      const invite=(token||action.type==='resume')&&pin;
      reset();
      if(invite){pin=invite;setTimeout(()=>send({type:'join',pin}),0);return;}
      if(action.type==='resume')return;
      throw Error('Введите действующий код комнаты.');
    }
    if(!response.ok&&action.type.startsWith('exchange-'))throw Error('Запрос больше недоступен. Проверьте инициативу.');
    if(!response.ok&&action.type==='roll')throw Error('Бросок уже сделан или мастер закрыл приём.');
    if(!response.ok) throw Error(response.status===429?'Слишком часто. Подождите минуту.':'Заявка недоступна. Проверьте ввод или обратитесь к мастеру.');
    const answer=await response.json();
    $('#signal').textContent='На связи';
    $('#message').textContent='';
    if(answer.left){reset();return;}
    if(answer.accounts){accounts=answer.accounts;chooseName();return;}
    if(answer.unavailable){$('#message').textContent='Имя или герой уже заняты. Обновите список.';return;}
    if(answer.heroes){heroes=answer.heroes;choose();return;}
    if(answer.session){token=sessionStorage.room=answer.session;delete answer.session;pin='';}
    if(!answer.approved){personalView.clear();nav.hidden=true;main.innerHTML='<section><small>Подключение</small><h2>Ждём подтверждения мастера</h2><button data-leave>Отменить вход</button></section>';return;}
    pin='';
    const {data:next,entries:updates,privateEntries,...info}=answer;
    const changed=user?.journalKey!==info.journalKey;
    if(updates) entries=updates;
    if(privateEntries)mine=privateEntries;
    if(info.gallery!==user?.gallery)gallery=info.battle?.portraits??[];
    if(info.battle)delete info.battle.portraits;
    const signature=JSON.stringify(info);
    if(next||last!==signature){
      const values=$('#request')?Object.fromEntries(new FormData($('#request'))):{};
      const keep=(!next||data?.travel?.rev===next.travel?.rev)&&!user?.pending;
      if(next)data=next;
      if(changed||user?.legacyKey!==info.legacyKey)personalView.clear();
      user=info;last=signature;
      if(changed){personal=true;editing=null;}
      if(action.type==='write'||action.type==='erase') editing=null;
      if(tab===4&&!changed&&action.type==='sync'&&$('#journal')){
        if(updates||privateEntries) {
          $('#entries').innerHTML=cards();
          if(editing&&rows().find(row=>row.id===editing.id)?.body!==editing.body){
            $('#journal-conflict').textContent='Запись изменена или удалена. Скопируйте свой текст, затем отмените правку и откройте актуальную запись.';
            $('#journal button.primary').disabled=true;
          }
        }
        $('[data-book=shared]').textContent='Общие · '+entries.length;
      }else draw();
      if(keep) for(const [name,value] of Object.entries(values)){const input=$('#request')?.elements.namedItem(name);if(input)input.value=value;}
    }
  }catch(error){
    if(error.name==='AbortError'||error instanceof TypeError){
      $('#signal').textContent='Нет связи';
      if(token)$('#message').textContent='Переподключаемся… Данные могут быть устаревшими.';
    }else $('#message').textContent=error.message;
  }finally{busy=false;clearTimeout(timer);}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  const d=b.dataset;
  if(!('install' in d))$('#install-help').hidden=true;
  if('scan' in d)$('#scan').click();
  if('leave' in d && confirm('Освободить героя и забыть вход на этом устройстве?'))send({type:'leave'});
  if('back' in d) reset();
  if('refresh'in d)send({type:'join',pin});
  if(d.person){account=accounts[d.person];send({type:'join',pin,account:account.id});}
  if(d.hero)send({type:'join',pin,account:account.id,hero:heroes[d.hero].id});
  if(d.erase&&!confirm('Удалить заметку?'))return;
  if(d.tab||d.book||d.edit||d.erase||'cancel' in d){
    if($('#journal textarea')?.value&& !confirm('Закрыть несохранённую заметку?')) return;
    if(!d.erase)editing=null;
  }
  if(d.book||'cancel' in d){if(d.book)personal=d.book==='private';draw();}
  if(d.edit){editing=rows().find(n=>n.id===d.edit);draw();$('#journal textarea').focus();}
  if(d.erase)changeEntry(rows().find(n=>n.id===d.erase));
  if(d.group){groupPage=d.group;draw();$('[data-group="'+groupPage+'"]').focus({preventScroll:true});}
  if(d.tab){
    const next=Number(d.tab);
    if(!next&&tab&&history.state?.roomTab){
      navigate(0);
      history.back();
    }else if(next!==tab){
      history.pushState({roomTab:next},'','/');
      navigate(next);
    }
  }
  if(d.kind||d.route){if(d.kind)kind=d.kind;else route=Number(d.route);draw();}
  if(d.exchangeRequest)send({type:'exchange-request',target:d.exchangeRequest});
  for(const [key,type] of [['exchangeAccept','exchange-accept'],['exchangeReject','exchange-reject'],['exchangeCancel','exchange-cancel']]){
    if(d[key])send({type,request:d[key]});
  }
  if('roll'in d&&user.initiative)send({type:'roll',ticket:user.initiative.ticket});
  if('withdraw'in d)send({type:'withdraw'});
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='lookup')return;
  if(e.target.id==='journal'){
    const text=$('#journal textarea').value.trim();
    if(text)changeEntry(editing,text);
    return;
  }
  const values=Object.fromEntries(new FormData(e.target));
  if(e.target.id==='login'){pin=values.pin.trim().toUpperCase();send({type:'join',pin});return;}
  const a={type:'request',kind,index:route,rev:data.travel.rev,scene:data.travel.scene,pace:e.submitter?.value};
  for(const name of Object.keys(values))a[name]=Number(values[name]);
  send(a);
});
if(!token)login();
send({type:token?'sync':'resume'});
function resume(){if(token&&!document.hidden)send({type:'sync'});}
document.addEventListener('visibilitychange',resume);
window.addEventListener('online',resume);
window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
setInterval(resume,2000);
