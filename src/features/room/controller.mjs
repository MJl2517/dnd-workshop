import {setupPlayerNotes} from './master-notes.mjs';
import {encode as e,ipcMessage} from '../../renderer/ui/markup.mjs';

const button=(type,label,id='',on=false)=>`<button type="button" class="button ${on?'primary':''}" data-room="${type}" data-id="${e(id)}">${e(label)}</button>`;
const option=(id,title,selected)=>`<option value="${e(id)}" ${selected?'selected':''}>${e(title)}</option>`;

function accountSettings(accounts,disabled=[]){
  return `<div class="room-accounts"><strong>Игроки кампании</strong>
    <div class="actions">${accounts.map(person=>button('disable-account',person.name+' ×',person.id)).join('')}</div>
    <div class="room-add"><input aria-label="Имя игрока" maxlength="40" placeholder="Имя игрока">
      ${button('add-account','Добавить имя')}</div>
    <small>× закрывает доступ. Вернуть игрока можно по тому же имени.</small>
    ${disabled.length?`<details><summary>Без доступа · ${disabled.length}</summary><div class="actions">
      ${disabled.map(row=>button('remove-account','Удалить '+row.name+'…',row.id)).join('')}</div></details>`:''}</div>`;
}
function setup(networks,accounts,disabled){
  return `<p>Подключите телефоны и компьютер к одной доверенной сети Wi-Fi.</p>
    ${accountSettings(accounts,disabled)}
    <label class="monster-field">Сеть компьютера<select name="address">${networks.map(i=>option(i.address,i.name+' · '+i.address)).join('')}</select></label>
    <details><summary>Порт, локальное имя и HTTPS</summary>
      ${button('router-name','dnd.home.arpa · порт 80')}
      <p class="caption">Для dnd.home.arpa достаточно DNS роутера на телефонах. VPN на ПК можно оставить включённым.</p>
      <div class="pc-columns"><label class="monster-field">Порт<select name="port">${[8080,8787,8888,80].map(p=>option(p,p)).join('')}</select></label>
      <label class="monster-field">Имя в DNS роутера<input name="domain" maxlength="60" placeholder="party.home.arpa"></label></div>
      <p class="caption">Свяжите имя с выбранным IP в роутере. Порт 80 позволяет вводить адрес без номера порта.</p>
      <label><input type="checkbox" name="secure"> HTTPS для установки приложения</label>
      <label class="monster-field">Пароль PFX, если нужен<input type="password" name="password" autocomplete="off"></label>
      <p class="caption">При открытии выберите файл PFX для адреса комнаты. Телефоны должны доверять сертификату. Вместо порта 80 будет использован 443.</p>
    </details>
    <div class="room-top"><div>Первый вход подтверждаете вы.<small>Без HTTPS соединение не шифруется. Закройте комнату после игры.</small></div></div>
    <button class="button primary" type="submit">Открыть комнату и показать QR</button>`;
}
function controls(s){
  const hero=id=>s.heroes.find(h=>h.id===id)?.name;
  const waiting=s.users.filter(u=>!u.approved||u.request).length;
  const sections=[['people',waiting?'Заявки · '+waiting:'За столом · '+s.users.length],['travel','Действия'],['media','Материалы'],['access','Доступ']];
  return `<div class="room-top"><div><strong>${e(s.show==='ip'?s.ip:s.domain||s.ip)}</strong><small>Код　${s.pin}</small></div>
    <div class="actions">${s.show?button('hideQR','Скрыть QR'):button(s.domain?'domain':'ip','Показать QR','',true)}</div></div>
    <div class="room-tabs">${sections.map(([key,title])=>`<button type="button" class="button" data-section="${key}">${title}</button>`).join('')}</div>
    <section data-pane="people">
    ${[...s.users].sort((a,b)=>Number(!b.approved||!!b.request)-Number(!a.approved||!!a.request)).map(u=>`<article data-client="${u.id}">
      <div class="room-person"><div><strong>${e(u.name)}　·　${e(hero(u.hero))}</strong><small>${!u.online?'Нет связи':!u.approved?'Ожидает входа':s.guide===u.id?'Проводник':'В игре'}</small></div>
      ${u.approved?'':button('approve','Разрешить вход',u.id,true)}</div>
      ${u.request?`<div class="room-request"><strong>${e(u.request.label)}</strong><div class="actions">
      ${button('accept',({route:'В пульт путешествия',search:'Принять весь поиск · +1 ч',forage:'Принять всё пропитание · +1 ч',rest:'Отдых всей группы · +8 ч',short:'Отдых всей группы · +1 ч'})[u.request.kind]||'Принять',u.id,true)}
      ${button('reject','Отклонить',u.id)}</div></div>`:''}
      <details><summary>Управление игроком</summary>
      <div class="actions">${u.approved?button('guide',s.guide===u.id?'Снять проводника':'Назначить проводником',u.id):''}
      ${button('kick','Отключить',u.id)}</div>
      <label>Назначить другого героя<input type="search" placeholder="Поиск по имени" aria-label="Поиск героя">
      <span class="actions room-list">${s.heroes.map(h=>`<button type="button" class="button" data-room="approve" data-id="${u.id}" data-hero="${e(h.id)}">${e(h.name)}</button>`).join('')}</span></label></details>
    </article>`).join('')||'<p class="caption">Ждём игроков. После сканирования QR здесь появятся заявки на вход.</p>'}
    </section>
    <section data-pane="travel">
      <div class="room-person"><strong>${s.locked?'Заявки приостановлены':'Действия в путешествии'}</strong>${button('lock',s.locked?'Разрешить заявки':'Приостановить заявки','',s.locked)}</div>
      <p class="caption">Покажите карту и скройте QR. Нажмите на действие, чтобы разрешить или запретить его.</p>
      <div class="room-options">${Object.entries(s.labels).map(([id,title])=>`<button type="button" class="button" data-room="block" data-id="${id}" aria-pressed="${!s.blocked.includes(id)}">${s.blocked.includes(id)?'−':'✓'}　${e(title)}</button>`).join('')}</div>
      <p class="caption">Переход подтверждается в «Путешествии». Поиск и пропитание принимаются сразу для всех подавших такую заявку. Действия со временем отменяют остальные заявки.</p>
    </section>
    <section data-pane="media">
      ${button('npcs',(s.npcs?'Скрыть':'Открыть')+' встреченных NPC · '+s.npcCount,'',s.npcs)}
      <p class="caption">Закреплённые NPC и текущий показ видны всегда. Только имена и портреты.</p>
      <strong>Иллюстрации на вкладке «Игра»</strong>
      <input type="search" placeholder="Сцена или предмет" aria-label="Поиск материала"><div class="actions room-list">${s.materials.map(r=>button('share',(r.shared?'Скрыть · ':'Открыть · ')+r.name,r.id,r.shared)).join('')||'Нет карточек с артами'}</div>
    </section>
    <section data-pane="access">
      ${accountSettings(s.accounts,s.disabled)}
      <strong>Подключение по Wi-Fi</strong><p class="caption">${e(s.ip)} · HTTP без шифрования. Смена кампании закроет комнату.</p>
      ${s.domain?`<div class="actions">${button('domain','QR по имени')}${button('ip','QR по IP')}</div>`:''}
      <p>Оба действия отключат всех игроков. Общие заметки сохранятся.</p>
      <div class="actions">${button('rotate','Сменить код и отключить всех')}${button('stop','Закрыть комнату')}</div>
    </section>`;
}
export function setupRoom(api,getCampaign,entry){
  setupPlayerNotes(api,getCampaign);
  const dialog=document.createElement('dialog');
  dialog.id='room-panel';
  dialog.innerHTML=`<header><h2>Игровая комната</h2><button class="button" type="button" data-player-notes>Записи игроков</button><button class="button" type="button" data-room="close" aria-label="Закрыть пульт" title="Закрыть пульт">×</button></header><p role="alert"></p><form></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),error=dialog.querySelector('[role=alert]');
  const badge=document.createElement('button');
  badge.className='button';badge.id='room-live';badge.hidden=true;badge.dataset.roomOpen='';
  document.body.append(badge);
  let state,busy=false,section='people';
  function select(key){
    section=key;
    for(const b of form.querySelectorAll('[data-section]')) b.setAttribute('aria-pressed',String(b.dataset.section===key));
    for(const pane of form.querySelectorAll('[data-pane]')) pane.hidden=pane.dataset.pane!==key;
  }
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
      const expanded=new Set([...form.querySelectorAll('article:has(details[open])')].map(el=>el.dataset.client));
      if(!state?.running||!data.running)section='people';
      const changingAccounts=['add-account','disable-account','remove-account'].includes(type);
      if(changingAccounts&&!data.running&&form.querySelector('.room-accounts')){
        state=data;
        form.querySelector('.room-accounts').outerHTML=accountSettings(data.accounts,data.disabled);
        form.querySelector('.room-add input').focus();
        error.textContent='';
        return;
      }
      const draft=form.querySelector('.room-add input')?.value;
      state=data;
      form.innerHTML=data.running?controls(data):setup(data.interfaces,data.accounts,data.disabled);
      if(draft&&!changingAccounts)form.querySelector('.room-add input').value=draft;
      for(const row of form.querySelectorAll('article'))row.querySelector('details').open=expanded.has(row.dataset.client);
      select(section);
      if(type!=='status')error.textContent='';
    }catch(err){error.textContent=ipcMessage(err);}
    finally{busy=false;}
  }
  document.addEventListener('click',event=>{
    if(!event.target.closest('[data-room-open]'))return;
    state=null;error.textContent='';form.replaceChildren();dialog.showModal();run();
  });
  form.onkeydown=event=>{
    if(event.key==='Enter'&&event.target.closest('.room-add')){
      event.preventDefault();
      run('add-account',{name:event.target.value});
    }
  };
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
    const tab=event.target.closest('[data-section]');
    if(tab)return select(tab.dataset.section);
    const b=event.target.closest('[data-room]');
    if(!b)return;
    const {room:type,id,hero}=b.dataset;
    if(type==='router-name'){
      form.elements.domain.value='dnd.home.arpa';
      form.elements.port.value='80';
      return;
    }
    if(type==='add-account')return run(type,{name:form.querySelector('.room-add input').value});
    if(type==='disable-account')return run(type,{id});
    if(type==='remove-account'){
      const player=state.disabled.find(row=>row.id===id);
      if(player) entry.open({title:'Удалить игрока комнаты?',context:player.name,danger:true,caption:'Удалить',
        fields:'<p>Личные и общие записи останутся в разделе «Записи игроков» с пометкой «Без привязки». Личные увидит только мастер. Персонажи сохранятся.</p>',
        submit:()=>{entry.close();run(type,{id});}});
      return;
    }
    if(type==='close')return dialog.close();
    if(['domain','ip','hideQR'].includes(type))return run('invite',{mode:type==='hideQR'?null:type});
    const user=state.users.find(u=>u.id===id);
    run(type,{id,hero:hero||user?.hero,request:user?.request?.id});
  };
  api.onRoom(()=>run());
  setInterval(()=>{if(dialog.open&&state?.running)run();},4000);
  run();
}
