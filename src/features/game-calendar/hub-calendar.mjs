import {periods} from './harptos.mjs';

const root=document.querySelector('#player-calendar .month-view');
const monthName=new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'});
const weekdays=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
let signature,harptos,current,day,holiday,month;

function draw(){
  const year=Math.floor(month/12)+1;
  const number=month%12+1;
  const today=month===current;
  const first=new Date(String(year).padStart(4,'0')+'-'+String(number).padStart(2,'0')+'-01T00:00Z');
  const label=harptos?periods.find(p=>p.code===number).name:monthName.format(first);
  const offset=harptos?0:(first.getUTCDay()+6)%7;
  first.setUTCMonth(number,0);
  const count=harptos?30:first.getUTCDate();
  const holidays=harptos?periods.filter(p=>p.code===number+12||(p.code===25&&number===7&&year%4===0)):[];
  const active=root.contains(document.activeElement)?document.activeElement.dataset.step:null;
  root.classList.toggle('ten-days',harptos);
  root.innerHTML=`<div class="month-nav">
    <button data-step="-1" aria-label="Предыдущий месяц" ${month===0?'disabled':''}>‹</button>
    <h3 aria-live="polite">${label} · ${year}${harptos?' ЛД':''}</h3>
    <button data-step="1" aria-label="Следующий месяц" ${month===9999*12-1?'disabled':''}>›</button>
  </div>
  <div class="month-days">
    ${harptos?'':weekdays.map(name=>`<small>${name}</small>`).join('')}
    ${Array.from({length:count},(_,i)=>`<span ${today&&!holiday&&day===i+1?'aria-current="date"':''}>${i+1}</span>`).join('')}
  </div>
  ${holidays.map(p=>`<div class="month-festival" ${today&&holiday===p.code?'aria-current="date"':''}>${p.name}</div>`).join('')}
  <footer><span>${harptos?'Харптос · декады':'Григорианский'}</span><button data-step="0" ${today?'disabled':''}>Сегодня</button></footer>`;
  root.querySelector('.month-days span').style.gridColumnStart=String(offset+1);
  if(active!=null) (root.querySelector(`[data-step="${active}"]:enabled`)??root).focus({preventScroll:true});
}
root.addEventListener('click',event=>{
  const step=event.target.closest('button')?.dataset.step;
  if(step==null||root.inert)return;
  month=step==='0'?current:month+Number(step);
  draw();
});

export function paintCalendar(value,key){
  const next=JSON.stringify([key,value]);
  if(signature===next)return;
  signature=next;
  if(!value){root.replaceChildren();return;}
  const [year,period,num]=value.date.split('-').map(Number);
  harptos=value.kind==='harptos';
  // Festival days belong below the preceding month, outside its three tendays.
  holiday=period>12?period:null;
  day=num;
  const number=holiday===25?7:holiday?period-12:period;
  month=current=(year-1)*12+number-1;
  draw();
  root.scrollTop=0;
}
