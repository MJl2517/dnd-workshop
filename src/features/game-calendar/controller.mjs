import {overdue} from '../supplies/model.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import {dateFields,readDate} from './date-fields.mjs';
import {gameTime,readingAt,calendarEpoch} from './model.mjs';

function fields(reading) {
  return `<div class="game-calendar-fields">
    <label class="monster-field">Календарь<select name="calendar">
      <option value="gregorian">Григорианский</option>
      <option value="harptos" ${reading?.calendar==='harptos'?'selected':''}>Фаэрун · Харптос</option>
    </select></label>
    <div class="date-parts" data-calendar="${reading?.calendar??'gregorian'}">${dateFields(reading)}</div>
    <label class="monster-field">Игровое время<input name="time" type="time" step="60" required value="${encode(reading?.time ?? '')}"></label>
  </div>`;
}

export function calendarPage(profile) {
  const reading=gameTime(profile);
  return `<section class="panel game-calendar">
    <header><h2>Игровой календарь</h2>
      <p class="caption">Календарь кампании. Смена календаря сохраняет момент времени и сроки квестов.</p></header>
    <div class="game-calendar-reading"><span>В мире</span><strong>${reading?encode(reading.time):'Не задано'}</strong>
      ${reading?`<span>${encode(reading.label)}</span>`:''}</div>
    <form data-game-calendar>${fields(reading)}
      <button class="button primary" type="submit">${icon('save')}Сохранить игровое время</button>
    </form>
  </section>`;
}

export function setupGameCalendar({view,entry,getCampaign,getProfile,api,change,render,showError}) {
  const bar=$('#game-play-bar');
  let live=false;
  let display;
  function draw() {
    bar.hidden=!live;
    if(!live) return;
    const time=gameTime(getProfile());
    const focus=document.activeElement?.dataset.gameAction;
    bar.innerHTML=`<div class="game-play-reading"><span>В мире</span>
      <strong>${time?encode(time.time):'Не задано'}</strong>
      ${time?`<span class="caption">${encode(time.label)}</span>`:''}
      <button class="button icon-button" data-game-action="edit" aria-label="Задать игровую дату и время" title="Задать игровую дату и время">${icon('edit')}</button>
    </div>
    ${time?`<div class="actions game-play-increments" aria-label="Прибавить игровое время">
      <button class="button" data-game-action="600">+10 мин</button>
      <button class="button" data-game-action="3600">+1 ч</button>
      <button class="button" data-game-action="86400">+1 день</button>
    </div>`:''}
    <div class="actions game-play-presentation">
      ${overdue(getProfile())?'<button class="button sup-warn" data-sup-due>Припасы · '+overdue(getProfile())+' дн.</button>':''}
      <button class="button" type="button" data-room-open>Игровая комната</button>
      <button class="button primary" data-game-action="open">${icon('present')}Экран игроков</button>
      ${display?.hasMap&&!['pointcrawl','combat'].includes(display.kind)?'<button class="button" data-game-action="return-map">Вернуться к карте</button>':''}
      ${display&&display.kind!=='hub'?`<button class="button" data-game-action="hide">${display.kind==='combat'?'Выйти из боевого показа':'Скрыть показ'}</button>`:''}
    </div>`;
    if(focus) Array.from(bar.querySelectorAll('button')).find(button=>button.dataset.gameAction===focus)?.focus({preventScroll:true});
  }
  document.addEventListener('change',({target})=>{
    if(!target.matches('.game-calendar-fields [name=calendar]'))return;
    const parts=target.form.querySelector('.date-parts');
    const data=new FormData(target.form);
    let next;
    try{
      const epoch=calendarEpoch(readDate(data),data.get('time')||'00:00',parts.dataset.calendar);
      next=readingAt(epoch,target.value);
    }catch{ /* A new form may have no date yet. */ }
    parts.dataset.calendar=target.value;
    parts.innerHTML=dateFields(next??{calendar:target.value});
  });
  function setTime(data,done) {
    change({type:'game-time',command:'set',calendar:data.get('calendar'),date:readDate(data),time:data.get('time')},()=>{
      done?.();
      render();
    });
  }
  view.addEventListener('submit',event=>{
    if(!event.target.matches('[data-game-calendar]')) return;
    event.preventDefault();
    setTime(new FormData(event.target));
  });
  bar.addEventListener('click',event=>{
    const action=event.target.closest('button')?.dataset.gameAction;
    const campaignId=getCampaign()?.id;
    if(!action||!campaignId) return;
    if(action==='edit') {
      entry.open({title:'Игровая дата и время',context:getCampaign().name,caption:'Сохранить',
        fields:fields(gameTime(getProfile())),submit:data=>setTime(data,()=>entry.close())});
    } else if(['open','hide','return-map'].includes(action)) {
      api.playerHub({type:action,campaignId}).catch(error=>showError(ipcMessage(error)));
    } else change({type:'game-time',command:'advance',seconds:Number(action)},()=>render());
  });
  api.onPlayerDisplay(next=>{display=next;draw();});
  return {sync(allowed){live=allowed;draw();}};
}
