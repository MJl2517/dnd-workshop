'use strict';
const $=s=>document.querySelector(s), main=$('main'),nav=$('nav');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const tabs=['Игра','Группа','Квесты','NPC','Арты','Путь'];
const actions={route:'Переход',navigation:'Навигация',search:'Поиск',forage:'Пропитание',rest:'Долгий отдых',short:'Короткий отдых'};
const speeds={normal:'Обычный',slow:'Медленный',fast:'Быстрый'};
let token=sessionStorage.room, pin=location.hash.slice(1), data,user,tab=0,kind='',route=0,last='',busy=false,heroes;
if(pin){history.replaceState(null,'','/');token=null;sessionStorage.removeItem('room');}
const photo=src=>src?`<img src="${esc(src)}" alt="">`:'';
const attr=bool=>bool?'aria-pressed="true"':'';
function login(){
  nav.hidden=true;
  main.innerHTML=`<section><small>За одним столом</small><h1>Игровая комната</h1>
   <form id="login"><label>Код с экрана игроков<input name="pin" maxlength="10" required autocomplete="off" value="${esc(pin)}"></label>
   <button class="primary">Продолжить</button></form></section>`;
}
function choose(){
  main.innerHTML=`<small>Выберите своего персонажа</small><h1>Кто вы?</h1>
    <label>Как вас зовут за столом<input id="nickname" maxlength="40" autocomplete="off"></label>
    <div class="actions">${heroes.map((h,i)=>`<button data-hero="${i}">${esc(h.name)}</button>`).join('')||'В группе нет активных персонажей.'}</div>
    <button data-back>Другой код</button>`;
}
function roster(list){
  return list.map(r=>`<article>${photo(r.photo)}<div><h3>${esc(r.name)}</h3><small>${esc([r.characterClass,r.level&&'Ур. '+r.level].filter(Boolean).join(' · '))}</small></div></article>`).join('')||'<p>Пока нет открытых карточек.</p>';
}
function quest(q){
  return `<details><summary>${esc(q.title)} · ${q.progress.percent}%</summary>
    <progress max="100" value="${q.progress.percent}"></progress><p>${esc(q.description)}</p>
    ${q.tasks.map(t=>`<p>${t.done?'✓':'○'}　${esc(t.description)}</p>`).join('')}
    <small>${esc(q.timing?.remaining)}</small></details>`;
}
function map(t){
  const n=t.nodes[t.current], size=t.width/45;
  return `<svg class="map" viewBox="0 0 ${t.width} ${t.height}" aria-label="Открытые пути">
    ${t.background?`<image href="${esc(t.background)}" width="100%" height="100%" preserveAspectRatio="none"/>`:''}
    ${t.routes.map(r=>`<polyline fill="none" stroke="#efd39e" stroke-width="${size/7}" points="${[t.nodes[r.from],...r.bends,t.nodes[r.to]].map(p=>p.x+','+p.y).join(' ')}"/>`).join('')}
    ${t.nodes.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="${p===n?size*.73:size*.4}" fill="${p===n?'#ffcd72':'#a2dbcb'}" stroke="#102029" stroke-width="4"/>
      <text x="${p.x}" y="${p.y-size}" font-size="${size*1.35}" text-anchor="middle">${esc(p.title)}</text>`).join('')}</svg>`;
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
function travel(){
  const t=data.travel;
  if(!t) return '<h1>Путешествие</h1>Карта появится, когда мастер покажет её игрокам.';
  return `<small>${esc(t.title)} · ${user.guide?'Вы проводник':'В пути'}</small><h2>${esc(t.nodes[t.current].title)}</h2>
   ${map(t)}<section>Марш · ${Math.floor(t.walked/3600)} ч ${Math.floor(t.walked%3600/60)} мин<progress max="28800" value="${t.walked}"></progress>
   <small>${esc(t.status||user.result)}</small>${activity(t)}</section>`;
}
function draw(){
  nav.hidden=false;
  nav.innerHTML=tabs.map((name,i)=>`<button data-tab="${i}" ${tab===i?'aria-current="page"':''}><b>${'⌂♟✓♙▧✧'[i]}</b>${name}</button>`).join('');
  const d=data;
  if(!tab) main.innerHTML=`<section class="hero">${photo(d.cover)}<small>${esc(user.me)}</small><h1>${esc(d.campaign)}</h1>
    ${d.time?esc(d.time.label+' · '+d.time.time):'Время не задано'}</section>
    <div class="grid">${[d.group,d.quests,d.npcs,d.arts].map((rows,i)=>`<button class="tile" data-tab="${i+1}"><b>${rows.length}</b>${tabs[i+1]}</button>`).join('')}</div>
    <section><small>Путешествие</small><h2>${esc(d.travel?.title||'У костра')}</h2><button class="primary" data-tab="5">Открыть пульт →</button></section>`;
  else if(tab===5) main.innerHTML=travel();
  else main.innerHTML='<h1>'+tabs[tab]+'</h1>'+(tab===1?roster(d.group):tab===3?roster(d.npcs):
    tab===2?d.quests.map(quest).join('')||'Нет открытых заданий':d.arts.map(r=>`<section><h2>${esc(r.name)}</h2>${r.photos.map(photo).join('')}</section>`).join('')||'Мастер пока не открыл материалы.');
}
function reset(){
  sessionStorage.removeItem('room');token=data=user=heroes=null;last=pin='';tab=0;login();
}
async function send(action){
  if(busy) {if(action.type!=='sync') $('#message').textContent='Обновление данных. Повторите действие.';return;}
  busy=true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  try{
    const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:token||''},
      body:JSON.stringify({...action,version:data?.version}),signal:controller.signal});
    if(response.status===401){reset();throw Error('Введите действующий код комнаты.');}
    if(!response.ok) throw Error(response.status===429?'Слишком часто. Подождите минуту.':'Заявка недоступна. Проверьте ввод или обратитесь к мастеру.');
    const answer=await response.json();
    $('#signal').textContent='На связи';
    $('#message').textContent='';
    if(answer.heroes){heroes=answer.heroes;choose();return;}
    if(answer.session){token=sessionStorage.room=answer.session;pin='';}
    if(!answer.approved){main.innerHTML='<section><small>Подключение</small><h2>Ждём подтверждения мастера</h2></section>';return;}
    const {data:next,...info}=answer;
    const signature=JSON.stringify(info);
    if(next||last!==signature){
      const values=$('#request')?Object.fromEntries(new FormData($('#request'))):{};
      const keep=data?.travel?.rev===next?.travel?.rev&&!user?.pending;
      if(next)data=next;
      user=info;last=signature;draw();
      if(keep) for(const [name,value] of Object.entries(values)){const input=$('#request')?.elements.namedItem(name);if(input)input.value=value;}
    }
  }catch(error){
    if(error.name==='AbortError'||error instanceof TypeError){
      $('#signal').textContent='Нет связи';
      if(token){main.innerHTML='<section>Комната недоступна. Переподключение… <button data-back>Ввести код</button></section>';nav.hidden=true;last='';data=null;}
    }else $('#message').textContent=error.message;
  }finally{busy=false;clearTimeout(timer);}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  const d=b.dataset;
  if('back' in d) reset();
  if(d.hero){const name=$('#nickname').value.trim();if(name)send({type:'join',pin,hero:heroes[d.hero].id,name});else $('#nickname').focus();}
  if(d.tab){tab=Number(d.tab);draw();scrollTo(0,0);}
  if(d.kind||d.route){if(d.kind)kind=d.kind;else route=Number(d.route);draw();}
  if('withdraw'in d)send({type:'withdraw'});
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  const values=Object.fromEntries(new FormData(e.target));
  if(e.target.id==='login'){pin=values.pin.trim().toUpperCase();send({type:'join',pin});return;}
  const a={type:'request',kind,index:route,rev:data.travel.rev,scene:data.travel.scene,pace:e.submitter?.value};
  for(const name of Object.keys(values))a[name]=Number(values[name]);
  send(a);
});
if(token)send({type:'sync'});else if(pin)send({type:'join',pin});else login();
setInterval(()=>{if(token&&!document.hidden)send({type:'sync'});},2000);
