import {publicQuests} from '../quests/model.mjs';

const sizes={small:'Компактный · 90%',normal:'Обычный · 100%',large:'Крупный · 120%'};
const questsPositions={'top-right':'Справа сверху','top-left':'Слева сверху','bottom-right':'Справа снизу','bottom-left':'Слева снизу'};
const clockPositions={top:'Сверху',bottom:'Снизу'};
const listed=(value, options, fallback)=>Object.hasOwn(options,value) ? value : fallback;
export const panelNames=['map','quests','calendar','supplies'];

function panelState(value) {
  const state={hidden:value?.hidden===true,collapsed:value?.collapsed===true};
  for(const name of ['x','y','width','height','refWidth','refHeight']) {
    const number=value?.[name];
    if(Number.isFinite(number)&&number>=0&&number<=(name==='x'||name==='y'?1:8000)) state[name]=number;
  }
  return state;
}

export function hubLayout(value) {
  return {
    showQuests:value?.showQuests!==false,questPosition:listed(value?.questPosition,questsPositions,'top-right'),
    questSize:listed(value?.questSize,sizes,'normal'),
    showCalendar:value?.showCalendar===true,
    showClock:value?.showClock!==false,clockPosition:listed(value?.clockPosition,clockPositions,'top'),
    clockSize:listed(value?.clockSize,sizes,'normal'),motion:value?.motion!==false,
    panels:Object.fromEntries(panelNames.map(name=>[name,panelState(value?.panels?.[name])]))
  };
}

export function updateHubLayout(profile,fields) {
  if(fields===null) {delete profile.hubLayout;return;}
  const previous=hubLayout(profile.hubLayout);
  const layout=hubLayout({...fields,panels:previous.panels});
  if(previous.questPosition!==layout.questPosition) {
    delete layout.panels.quests.x;
    delete layout.panels.quests.y;
  }
  profile.hubLayout=layout;
}

export function updateHubPanel(profile,action) {
  const layout=hubLayout(profile.hubLayout);
  if(action?.panel==='reset') {
    layout.panels=hubLayout().panels;
  } else {
    if(!panelNames.includes(action?.panel)||!action.state||typeof action.state!=='object') throw new Error('Панель недоступна.');
    layout.panels[action.panel]=panelState(action.state);
  }
  profile.hubLayout=layout;
}

export function publicHub(profile) {
  const layout=hubLayout(profile?.hubLayout);
  return {layout,quests:layout.showQuests?publicQuests(profile):[]};
}

export function layoutFields(layout) {
  function toggle(key,label) {
    return `<label class="hub-setting-toggle"><input type="checkbox" role="switch" name="${key}" ${layout[key]?'checked':''}>${label}</label>`;
  }
  function choice(key,label,options) {
    return `<label class="monster-field">${label}<select name="${key}">${Object.entries(options)
      .map(([value,label])=>`<option value="${value}" ${layout[key]===value?'selected':''}>${label}</option>`).join('')}</select></label>`;
  }
  return `<div class="hub-settings-grid">
    <fieldset><legend>Квесты</legend>${toggle('showQuests','Показывать панель квестов')}
      ${choice('questPosition','Позиция квестов по умолчанию',questsPositions)}${choice('questSize','Масштаб квестов',sizes)}</fieldset>
    <fieldset><legend>Часы</legend>${toggle('showClock','Показывать панель часов')}
      ${choice('clockPosition','Позиция часов',clockPositions)}${choice('clockSize','Масштаб часов',sizes)}</fieldset>
    </div>${toggle('showCalendar','Показывать игровой календарь при открытии экрана')}${toggle('motion','Анимация фона')}`;
}
