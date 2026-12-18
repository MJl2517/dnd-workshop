import {bindPointerDrag, clamp} from '../../renderer/ui/pointer-drag.mjs';
import {paintCalendar} from './hub-calendar.mjs';
import {paintQuests} from './hub-quests.mjs';

const frame=document.querySelector('.hub-frame');
const list=[...frame.querySelectorAll('[data-hub-panel]')];
const restore=document.querySelector('.hub-restore');
const reset=restore.querySelector('[data-hub-reset]');
const margin=12;
const heading={supplies:{close:'Свернуть запасы',open:'Развернуть запасы',min:250},calendar:{close:'Свернуть календарь',open:'Развернуть календарь',min:340},map:{close:'Свернуть карту',open:'Развернуть карту',min:290},quests:{close:'Свернуть квесты',open:'Развернуть квесты',min:230}};
const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
let hub;
let mapAvailable=false;
let front='map';
let questsAvailable=false;

function axis(size,extent) {return Math.max(0,extent-size-2*margin);}
function usable(id) {return id==='supplies'?Boolean(hub.supplies):id==='calendar'?Boolean(hub.calendar):id==='map'?mapAvailable:questsAvailable;}

function defaults(id) {
  const width=frame.clientWidth-2*margin;
  const height=frame.clientHeight-2*margin;
  const compact=width<690&&questsAvailable&&mapAvailable;
  const right=hub.layout.questPosition.endsWith('right');
  const bottom=hub.layout.questPosition.startsWith('bottom');
  const split=(questsAvailable||hub.supplies)&&mapAvailable;
  if(id==='supplies')return {width:Math.min(width,Math.max(260,Math.min(365,width*.28))),height:Math.min(height*(questsAvailable ? .4 : .75),380),x:right?1:0,y:bottom?0:1};
  const questWidth=Math.min(365,Math.max(238,Math.floor(width*.28)));
  if(id==='calendar') return {width:Math.min(width,Math.max(420,width*.36),620),height:Math.min(height,590),
    x:mapAvailable||questsAvailable?(right?0:1):.5,y:mapAvailable?1:.5};
  if(id==='quests') return {width:compact ? Math.min(width,365):questWidth,
    height:Math.min(compact?height*.34:hub.supplies?height*.55:height*.77,650),x:right?1:0,y:bottom?1:0};
  return {width:Math.min(split&&!compact?width-questWidth-margin:width,1180),
    height:Math.min(compact?height*.6:height-16,840),x:split&&!compact?(right?0:1):.5,y:compact&&!bottom?1:0};
}

function bounds(id,state) {
  const base=defaults(id);
  const widthRatio=state.refWidth?Math.min(1,frame.clientWidth/state.refWidth):1;
  const heightRatio=state.refHeight?Math.min(1,frame.clientHeight/state.refHeight):1;
  const width=clamp(state.width==null?base.width:state.width*widthRatio,Math.min(heading[id].min,frame.clientWidth-2*margin),frame.clientWidth-2*margin);
  const height=clamp(state.height==null?base.height:state.height*heightRatio,Math.min(140,frame.clientHeight-2*margin),frame.clientHeight-2*margin);
  return {width:Math.max(0,width),height:Math.max(0,height),x:state.x??base.x,y:state.y??base.y};
}

function paint() {
  if(!hub) return;
  frame.dataset.mapPanelVisible=String(mapAvailable&&!hub.layout.panels.map.hidden);
  const multiple=list.filter(panel=>usable(panel.dataset.hubPanel)).length>1;
  for(const panel of list) {
    const id=panel.dataset.hubPanel;
    const saved=hub.layout.panels[id];
    const locked=hub.locks[id];
    const content=panel.querySelector('[data-hub-content]');
    const collapse=panel.querySelector('[data-hub-collapse]');
    const resize=panel.querySelector('[data-hub-resize]');
    const grip=panel.querySelector('[data-hub-grip]');
    panel.hidden=!usable(id)||saved.hidden;
    panel.dataset.locked=String(locked);
    panel.dataset.collapsed=String(saved.collapsed);
    panel.style.zIndex=String(front===id?2:1);
    content.hidden=resize.hidden=saved.collapsed;
    content.inert=grip.inert=locked;
    collapse.disabled=resize.disabled=panel.querySelector('[data-hub-hide]').disabled=locked;
    panel.querySelector('[data-hub-locked]').hidden=!locked;
    collapse.setAttribute('aria-expanded',String(!saved.collapsed));
    collapse.title=saved.collapsed?heading[id].open:heading[id].close;
    collapse.setAttribute('aria-label',collapse.title);
    const button=restore.querySelector(`[data-hub-restore="${id}"]`);
    button.hidden=!usable(id)||(!saved.hidden&&!multiple);
    button.textContent=id==='supplies'?(saved.hidden?'Вернуть запасы':'Запасы'):id==='calendar'?(saved.hidden?'Вернуть календарь':'Календарь'):id==='map'?(saved.hidden?'Вернуть карту':'Карта'):(saved.hidden?'Вернуть квесты':'Квесты');
    button.title=saved.hidden?'Вернуть панель на экран':'Поднять панель поверх остальных';
    button.disabled=locked;
    if(panel.hidden||!frame.clientHeight) continue;
    const rect=bounds(id,saved);
    panel.style.width=`${rect.width}px`;
    panel.style.maxHeight=saved.collapsed?'none':`${rect.height}px`;
    panel.style.height=saved.collapsed||(id!=='map'&&saved.height===undefined)?'auto':`${rect.height}px`;
    panel.style.left=`${margin+rect.x*axis(rect.width,frame.clientWidth)}px`;
    panel.style.top=`${margin+rect.y*axis(panel.offsetHeight,frame.clientHeight)}px`;
  }
  reset.hidden=!list.some(panel=>usable(panel.dataset.hubPanel));
  reset.disabled=Object.values(hub.locks).some(Boolean);
}

export function paintHub(next) {
  if(!next) return;
  if(next.key!==hub?.key) front='map';
  if(next.calendar&&(!hub?.calendar||next.key!==hub.key||hub.layout.panels.calendar.hidden&&!next.layout.panels.calendar.hidden))front='calendar';
  hub=next;
  paintCalendar(next.calendar,next.key);
  const invitation=document.querySelector('#room-invite');
  invitation.hidden=!next.invitation;
  if(next.invitation) {
    invitation.querySelector('img').src=next.invitation.qr;
    invitation.querySelector('strong').textContent=next.invitation.address;
    invitation.querySelector('div').textContent='Код · '+next.invitation.pin;
  } else invitation.querySelector('img').removeAttribute('src');
  const {layout,quests}=hub;
  document.body.dataset.clockPosition=layout.clockPosition;
  document.body.dataset.clockSize=layout.clockSize;
  document.body.dataset.clockVisible=String(layout.showClock);
  document.body.dataset.hubMotion=String(layout.motion);
  frame.dataset.questPosition=layout.questPosition;
  frame.dataset.questSize=layout.questSize;
  questsAvailable=quests.length>0;
  paintQuests(quests);
  const supplies=document.querySelector('#player-supplies [data-hub-content]');
  supplies.replaceChildren(...(hub.supplies??[]).map(row=>{
    const line=document.createElement('p'),value=document.createElement('strong');
    value.textContent=row.value+(row.days==null?'':' · '+row.days+' дн.');
    if(row.days===0)value.className='shortage';
    line.append(row.label,value);
    return line;
  }));
  paint();
}

export function mapPanelAvailable(visible) {
  mapAvailable=visible;
  paint();
}

function save(id) {
  const action={key:hub.key,panel:id,state:hub.layout.panels[id]};
  window.travelPlayer.panel(action).catch(()=>{});
}

function change(panel,changes) {
  const id=panel.dataset.hubPanel;
  Object.assign(hub.layout.panels[id],changes);
  paint();
  save(id);
}

function begin(panel,event) {
  const id=panel.dataset.hubPanel;
  if(!hub||hub.locks[id]||panel.hidden) return;
  const rect=panel.getBoundingClientRect();
  const frameRect=frame.getBoundingClientRect();
  return {key:hub.key,startX:event?.clientX,startY:event?.clientY,left:rect.left-frameRect.left,
    top:rect.top-frameRect.top,width:rect.width,height:rect.height,moved:false};
}

function transform(panel,origin,dx,dy,resize) {
  const id=panel.dataset.hubPanel;
  if(!hub||origin.key!==hub.key||hub.locks[id]||panel.hidden) return;
  const state=hub.layout.panels[id];
  if(resize) {
    state.width=clamp(origin.width+dx,heading[id].min,frame.clientWidth-origin.left-margin);
    state.height=clamp(origin.height+dy,140,frame.clientHeight-origin.top-margin);
    state.refWidth=frame.clientWidth;
    state.refHeight=frame.clientHeight;
  }
  const width=resize?state.width:origin.width;
  const height=resize?state.height:origin.height;
  const xRoom=axis(width,frame.clientWidth);
  const yRoom=axis(height,frame.clientHeight);
  state.x=clamp((origin.left+(resize?0:dx)-margin)/Math.max(xRoom,1),0,1);
  state.y=clamp((origin.top+(resize?0:dy)-margin)/Math.max(yRoom,1),0,1);
  origin.moved=true;
  paint();
}

for(const panel of list) {
  const id=panel.dataset.hubPanel;
  panel.addEventListener('pointerdown',()=>{if(!hub?.locks[id]) {front=id;paint();}});
  const grip=panel.querySelector('[data-hub-grip]');
  const resize=panel.querySelector('[data-hub-resize]');
  for(const handle of [grip,resize]) {
    bindPointerDrag(handle,{
      start:event=>begin(panel,event),
      move:(event,origin)=>transform(panel,origin,event.clientX-origin.startX,event.clientY-origin.startY,handle===resize),
      finish:origin=>{if(origin.moved&&origin.key===hub?.key&&!hub.locks[id]) save(id);}
    });
    handle.addEventListener('keydown',event=>{
      const direction=arrows[event.key];
      if(!direction) return;
      const origin=begin(panel);
      if(!origin) return;
      event.preventDefault();
      const step=event.shiftKey?80:16;
      front=id;
      transform(panel,origin,direction[0]*step,direction[1]*step,handle===resize);
      save(id);
    });
  }
  panel.querySelector('[data-hub-collapse]').addEventListener('click',()=>change(panel,{collapsed:!hub.layout.panels[id].collapsed}));
  panel.querySelector('[data-hub-hide]').addEventListener('click',()=>{
    change(panel,{hidden:true});
    restore.querySelector(`[data-hub-restore="${id}"]`).focus();
  });
  restore.querySelector(`[data-hub-restore="${id}"]`).addEventListener('click',()=>{
    front=id;
    if(hub.layout.panels[id].hidden) change(panel,{hidden:false});
    else paint();
    grip.focus();
  });
}
reset.addEventListener('click',()=>{
  hub.layout.panels=Object.fromEntries(list.map(panel=>[panel.dataset.hubPanel,{collapsed:false,hidden:false}]));
  front='map';
  paint();
  save('reset');
});
const observer=new ResizeObserver(paint);
observer.observe(frame);
list.forEach(panel=>observer.observe(panel));
