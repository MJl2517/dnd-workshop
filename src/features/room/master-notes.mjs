import {encode as e,ipcMessage} from '../../renderer/ui/markup.mjs';
import {holdToConfirm} from '../../renderer/ui/hold-to-confirm.mjs';

export function setupPlayerNotes(api,getCampaign){
  const dialog=document.createElement('dialog');
  dialog.id='player-notes';
  dialog.setAttribute('aria-label','Записи игроков');
  dialog.innerHTML=`<header><div><h2>Записи игроков</h2><small></small></div>
    <button class="button" data-close aria-label="Закрыть">×</button></header>
    <div role="alert"></div>
    <section><input type="search" aria-label="Поиск записей" placeholder="Имя игрока или текст записи">
      <div class="actions">${['Все','Личные','Общие','Без привязки'].map((name,i)=>`<button class="button" data-kind="${i}">${name}</button>`).join('')}<small role="status"></small></div>
      <div class="note-list"></div></section><form hidden></form>`;
  document.body.append(dialog);
  const find=s=>dialog.querySelector(s),search=find('input'),list=find('.note-list'),form=find('form'),error=find('[role=alert]');
  let rows=[],campaign,selected,kind,limit,busy=false,revision=0;
  const hold=holdToConfirm({duration:1100,canStart:()=>dialog.open&&!busy,confirm:()=>save('notes-delete')});
  const label=r=>`<strong>${e(r.author)}</strong> <small>${r.personal?'Личная':'Общая'}</small> ${r.detached?'<small>· Без привязки</small>':''}`;
  function render(reset=false){
    if(reset){limit=20;list.scrollTop=0;}
    const q=search.value.trim().toLowerCase();
    const matches=rows.filter(r=>(kind===3?r.detached:!kind||r.personal===(kind===1))&&(r.author+' '+r.body).toLowerCase().includes(q));
    for(const b of dialog.querySelectorAll('[data-kind]'))b.classList.toggle('primary',+b.dataset.kind===kind);
    find('[role=status]').textContent=matches.length+' из '+rows.length;
    list.innerHTML=matches.slice(0,limit).map(r=>`<article><div>${label(r)}<p>${e(r.body)}</p></div>
      <div class="actions"><button class="button" data-edit="${rows.indexOf(r)}">Изменить</button>
      <button class="button danger" data-remove="${rows.indexOf(r)}">Удалить…</button></div></article>`).join('')
      ||(rows.length?'Ничего не найдено':'В этой кампании пока нет записей игроков.');
    if(matches.length>limit)list.insertAdjacentHTML('beforeend','<button class="button" data-more>Показать ещё</button>');
  }
  async function load(){
    if(!dialog.open||selected)return;
    if(getCampaign()?.id!==campaign)return dialog.close();
    const id=++revision;
    try{
      const data=await api.room({type:'notes-list',campaign});
      if(id===revision){rows=data;render();}
    }catch(err){if(id===revision)error.textContent=ipcMessage(err);}
  }
  function back(){
    hold.cancel();selected=null;error.textContent='';form.hidden=true;form.replaceChildren();
    find('section').hidden=false;search.focus();load();
  }
  function detail(row,remove){
    revision++;selected=row;find('section').hidden=true;form.hidden=false;
    form.innerHTML=`<div>${label(row)}</div>${remove?
      `<p>${e(row.body)}</p><strong>Удалить запись без возможности восстановления?</strong>`:
      '<textarea aria-label="Текст записи" maxlength="1500" rows="8" required></textarea>'}
      <small>${row.personal&&row.detached?'Видна только мастеру.':row.personal?'Видна автору и мастеру.':'Видна всей группе.'} Автор останется прежним.</small>
      <div class="actions"><button class="button" type="button" data-back>Отмена</button>
      ${remove?'<button type="button" class="button danger hold"><span>Удерживайте для удаления</span></button>':'<button class="button primary">Сохранить</button>'}</div>`;
    if(remove){hold.bind(find('.hold'));find('[data-back]').focus();}
    else{find('textarea').value=row.body;find('textarea').focus();}
  }
  async function save(type){
    if(busy||!selected)return;
    const {id,personal,detached,body:previous}=selected;
    busy=true;
    try{
      await api.room({type,campaign,id,personal,detached,previous,body:find('textarea')?.value});
      back();
    }catch(err){error.textContent=ipcMessage(err);}
    finally{busy=false;}
  }
  form.onsubmit=event=>{event.preventDefault();if(find('textarea'))save('notes-edit');};
  search.oninput=()=>render(true);
  dialog.onclick=event=>{
    const d=event.target.closest('button')?.dataset;
    if(!d||busy)return;
    if('close' in d)dialog.close();
    if('back' in d)back();
    if('kind' in d){kind=+d.kind;render(true);}
    if('more' in d){limit+=20;render();}
    if('edit' in d||'remove' in d)detail(rows[d.edit??d.remove],'remove' in d);
  };
  dialog.oncancel=event=>{if(busy)event.preventDefault();};
  dialog.onclose=()=>{hold.cancel();revision++;selected=null;rows=[];form.replaceChildren();list.replaceChildren();search.value='';};
  document.addEventListener('click',event=>{
    if(!event.target.closest('[data-player-notes]'))return;
    const current=getCampaign();
    if(!current)return;
    campaign=current.id;find('header small').textContent=current.name;kind=0;limit=20;
    dialog.showModal();back();
  });
  api.onRoom(load);
}
