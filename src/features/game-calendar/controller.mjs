import {overdue} from '../supplies/model.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import {dateFields,readDate} from './date-fields.mjs';
import {gameTime,readingAt,calendarEpoch,increments} from './model.mjs';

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
  function enteredTime(input){
    const value=input.value.replace(/^(\d{1,2})(\d{2})$/,'$1:$2').padStart(5,'0');
    if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)){
      input.setCustomValidity('Введите время от 00:00 до 23:59.');
      input.reportValidity();
      return;
    }
    return value;
  }
  function draw(keepInput=false) {
    bar.hidden=!live;
    if(!live) return;
    const time=gameTime(getProfile());
    const focus=document.activeElement?.dataset.gameAction;
    const previous=keepInput?bar.querySelector('[data-clock-input]'):null;
    const editing=previous&&document.activeElement===previous;
    const step=seconds=>`<button type="button" class="button" data-game-action="${seconds}">${increments.get(seconds)}</button>`;
    bar.innerHTML=`<div class="game-play-reading"><span>В мире</span>
      ${time?'<span class="caption">'+encode(time.label)+'</span>':'<strong>Не задано</strong>'}
      <button class="button icon-button" data-game-action="edit" aria-label="Задать игровую дату и время" title="Задать игровую дату и время">${icon('edit')}</button>
      ${time?step(86400):''}
    </div>
    ${time?`<div class="actions game-play-increments" role="group" aria-label="Изменить игровое время">
      ${[-3600,-600,-60].map(step).join('')}
      <form class="game-quick-time">
        <input data-clock-input aria-label="Время в мире" title="ЧЧ:ММ · Enter — применить, Esc — отменить" type="text" maxlength="5" autocomplete="off" placeholder="ЧЧ:ММ" required value="${encode(time.time)}">
        <button type="submit" class="plain" aria-label="Применить время" title="Применить время" hidden>${icon('check')}</button>
      </form>
      ${[60,600,3600].map(step).join('')}
    </div>`:''}
    <div class="actions game-play-presentation">
      ${overdue(getProfile())?'<button class="button sup-warn" data-sup-due>Припасы · '+overdue(getProfile())+' дн.</button>':''}
      <button class="button" type="button" data-room-open>Игровая комната</button>
      <button class="button primary" data-game-action="open">${icon('present')}Экран игроков</button>
      ${display?.hasMap&&!['pointcrawl','combat'].includes(display.kind)?'<button class="button" data-game-action="return-map">Вернуться к карте</button>':''}
      ${display&&display.kind!=='hub'?`<button class="button" data-game-action="hide">${display.kind==='combat'?'Выйти из боевого показа':'Скрыть показ'}</button>`:''}
    </div>`;
    const input=bar.querySelector('[data-clock-input]');
    if(input){
      const confirm=input.form.querySelector('button');
      const dirty=()=>{confirm.hidden=input.value===input.defaultValue;input.setCustomValidity('');};
      input.oninput=dirty;
      input.onfocus=()=>input.select();
      input.onkeydown=event=>{
        if(event.key==='Escape'){event.preventDefault();input.value=input.defaultValue;dirty();input.blur();}
      };
      input.form.onsubmit=event=>{
        event.preventDefault();
        const value=enteredTime(input);
        if(!value) return;
        if(value===time.time){input.value=value;dirty();return;}
        change({type:'game-time',command:'set',calendar:time.calendar,date:time.date,time:value},()=>render());
      };
      if(previous?.defaultValue===input.defaultValue&&previous.value!==previous.defaultValue){
        input.value=previous.value;dirty();
      }
    }
    if(editing&&input){input.focus({preventScroll:true});input.setSelectionRange(previous.selectionStart,previous.selectionEnd);}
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
    } else {
      const input=bar.querySelector('[data-clock-input]');
      const time=enteredTime(input);
      if(time) change({type:'game-time',command:'advance',seconds:Number(action),time:time===input.defaultValue?undefined:time},()=>render());
    }
  });
  api.onPlayerDisplay(next=>{display=next;draw(true);});
  return {sync(allowed){live=allowed;draw();}};
}
