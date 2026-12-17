import {encode as e,ipcMessage} from '../../renderer/ui/markup.mjs';

const button=(type,label,id='',on=false)=>`<button type="button" class="button ${on?'primary':''}" data-room="${type}" data-id="${e(id)}">${e(label)}</button>`;
const option=(id,title,selected)=>`<option value="${e(id)}" ${selected?'selected':''}>${e(title)}</option>`;

function setup(networks){
  return `<p>Телефоны должны быть в той же доверенной сети Wi-Fi. Соединение HTTP без шифрования. Закройте комнату после игры.</p>
    <div class="pc-columns"><label class="monster-field">Сеть компьютера<select name="address">${networks.map(i=>option(i.address,i.name+' · '+i.address)).join('')}</select></label>
    <label class="monster-field">Порт<select name="port">${[8080,8787,8888,80].map(p=>option(p,p)).join('')}</select></label></div>
    <details><summary>Адрес по имени в локальной сети</summary>
      <label class="monster-field">Локальное имя (необязательно)<input name="domain" maxlength="60" placeholder="party.home.arpa"></label>
      <p>В DNS роутера свяжите это имя с выбранным IP. Для адреса без номера порта выберите 80. Проверка имени выполняется на ПК. Для телефонов доступен отдельный QR по IP.</p>
    </details>
    <p class="caption">После вашего разрешения игрок увидит название и обложку кампании, игровые часы, активных героев, опубликованные квесты и показанную карту. Видны также закреплённые NPC и персонаж на экране игроков.</p>
    <button class="button primary" type="submit">Открыть комнату и показать QR</button>`;
}
function controls(s){
  const hero=id=>s.heroes.find(h=>h.id===id)?.name;
  return `<div class="room-top"><div><strong>${e(s.domain||s.ip)}</strong><small>Код　${s.pin}</small></div>
    <div class="actions">${s.show?button('hideQR','Скрыть QR'):''}${s.domain?button('domain','QR по имени'):''}${button('ip','QR по IP')}</div></div>
    <p class="caption">${s.domain?e(s.ip)+' · ':''}Для подключения подтвердите игрока. Смена кампании закроет комнату.</p>
    <div class="actions">${button('lock',s.locked?'Разрешить заявки':'Приостановить заявки','',s.locked)}
    ${button('rotate','Сменить код и отключить всех')}${button('stop','Закрыть комнату')}</div>
    <h3>За столом · ${s.users.length}</h3>
    ${s.users.map(u=>`<article data-client="${u.id}">
      <strong>${e(u.name)}　·　${e(hero(u.hero))}</strong> <small>${!u.online?'Нет связи':u.approved?'В игре':'Ожидает входа'}</small>
      <div class="actions">${u.approved?button('guide',s.guide===u.id?'Снять проводника':'Назначить проводником',u.id,s.guide===u.id):button('approve','Разрешить вход',u.id,true)}
      ${button('kick','Отключить',u.id)}</div>
      <details><summary>Назначить другого героя</summary><input type="search" placeholder="Поиск по имени" aria-label="Поиск героя">
      <div class="actions room-list">${s.heroes.map(h=>`<button type="button" class="button" data-room="approve" data-id="${u.id}" data-hero="${e(h.id)}">${e(h.name)}</button>`).join('')}</div></details>
      ${u.request?`<div class="room-request"><strong>${e(u.request.label)}</strong><div class="actions">
      ${button('accept',({route:'В пульт путешествия',search:'Принять весь поиск · +1 ч',forage:'Принять всё пропитание · +1 ч',rest:'Отдых всей группы · +8 ч',short:'Отдых всей группы · +1 ч'})[u.request.kind]||'Принять',u.id,true)}
      ${button('reject','Отклонить',u.id)}</div></div>`:''}</article>`).join('')||'<p class="caption">Подключений пока нет.</p>'}
    <p class="caption">Переход окончательно подтверждается в «Путешествии». Поиск и пропитание принимаются сразу для всех подавших этот вид заявки. Действия со временем отменяют остальные ожидающие заявки.</p>
    <details><summary>Доступные действия</summary><div class="actions">${Object.entries(s.labels).map(([id,title])=>button('block',(s.blocked.includes(id)?'Включить · ':'Отключить · ')+title,id)).join('')}</div></details>
    <details><summary>NPC и иллюстрации для телефонов</summary>
    ${button('npcs',(s.npcs?'Скрыть':'Открыть')+' встреченных NPC · '+s.npcCount,'',s.npcs)}
    <p class="caption">Показанный сейчас и закреплённые NPC видны независимо от общей кнопки. Только имена и портреты. У выбранных сцен и предметов игроки увидят название и все прикреплённые иллюстрации.</p>
    <input type="search" placeholder="Сцена или предмет" aria-label="Поиск материала"><div class="actions room-list">${s.materials.map(r=>button('share',(r.shared?'Скрыть · ':'Открыть · ')+r.name,r.id,r.shared)).join('')||'Нет карточек с артами'}</div></details>`;
}
export function setupRoom(api,getCampaign){
  const dialog=document.createElement('dialog');
  dialog.id='room-panel';
  dialog.innerHTML=`<header><h2>Игровая комната</h2>${button('close','Закрыть пульт')}</header><p role="alert"></p><form></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),error=dialog.querySelector('[role=alert]');
  const badge=document.createElement('button');
  badge.className='button';badge.id='room-live';badge.hidden=true;badge.dataset.roomOpen='';
  document.body.append(badge);
  let state,busy=false;
  async function run(type='status',extra={}){
    if(busy)return;
    busy=true;
    try{
      const data=await api.room({type,campaign:type==='status'?undefined:getCampaign()?.id,...extra});
      const waiting=data.users?.filter(u=>!u.approved||u.request).length||0;
      badge.hidden=!data.running;
      badge.textContent=waiting?'Комната · заявок '+waiting:'● Комната · '+(data.users?.length||0);
      badge.classList.toggle('primary',!!waiting);
      if(!dialog.open)return;
      if(type==='status'&&JSON.stringify(state)===JSON.stringify(data))return;
      const expanded=[...form.querySelectorAll('details')].map(d=>d.open);
      state=data;
      form.innerHTML=data.running?controls(data):setup(data.interfaces);
      form.querySelectorAll('details').forEach((d,i)=>d.open=!!expanded[i]);
      if(type!=='status')error.textContent='';
    }catch(err){error.textContent=ipcMessage(err);}
    finally{busy=false;}
  }
  document.addEventListener('click',event=>{
    if(!event.target.closest('[data-room-open]'))return;
    state=null;error.textContent='';form.replaceChildren();dialog.showModal();run();
  });
  form.onsubmit=event=>{
    event.preventDefault();
    if(state?.running)return;
    const values=Object.fromEntries(new FormData(form));
    run('start',{...values,domain:values.domain.trim().toLowerCase(),port:Number(values.port)});
  };
  form.oninput=event=>{
    if(event.target.type!=='search')return;
    for(const b of event.target.nextElementSibling.children)b.hidden=!b.textContent.toLowerCase().includes(event.target.value.toLowerCase());
  };
  dialog.onclick=event=>{
    const b=event.target.closest('[data-room]');
    if(!b)return;
    const {room:type,id,hero}=b.dataset;
    if(type==='close')return dialog.close();
    if(['domain','ip','hideQR'].includes(type))return run('invite',{mode:type==='hideQR'?null:type});
    const user=state.users.find(u=>u.id===id);
    run(type,{id,hero:hero||user?.hero,request:user?.request?.id});
  };
  api.onRoom(()=>run());
  setInterval(()=>{if(dialog.open&&state?.running)run();},4000);
  run();
}
