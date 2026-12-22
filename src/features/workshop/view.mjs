import { encode, icon } from '../../renderer/ui/markup.mjs';
import { banner } from '../../renderer/ui/interior.mjs';
import { materialLabels as labels } from '../campaigns/content.mjs';
import { renderParty } from './party-view.mjs';
import { calendarPage } from '../game-calendar/controller.mjs';
import { questsPage } from '../quests/controller.mjs';

const glyphs = { playerNotes:'journal', generators:'dice', items:'key', scenes: 'scene', party: 'group', encounters: 'swords', travel: 'pin', gameCalendar:'calendar', quests:'check', npc: 'npc', reputation: 'shield', chronicle: 'journal', scene:'scene',battle:'swords',journal:'journal' };

const groups=[
  ['Приключение',['scenes','quests','travel','encounters']],
  ['Персонажи и мир',['party','npc','reputation','items']],
  ['Время и записи',['chronicle','gameCalendar','generators','playerNotes']]
];
const titles={playerNotes:'Записи игроков',generators:"Генераторы",...labels,party:'Группа',encounters:'Энкаунтеры',travel:'Путешествия',gameCalendar:'Игровой календарь',quests:'Квесты',scene:'Сцена',battle:'Бой',journal:'Журнал',reputation:'Репутация'};
const liveGroups=[
  ['Ведение игры',['scene','battle','travel','journal']],
  ['Персонажи и мир',['party','npc','reputation']],
  ['Материалы',['scenes','items','quests','generators','playerNotes']]
];
function navigation(section,live=false) {
  const overview=section==='overview'||section==='play';
  const attr=live?'data-go':'data-section';
  return `<nav class="prep-rail ${overview?'prep-groups':'panel'}" aria-label="${live?'Разделы встречи':'Разделы мастерской'}">
    ${overview?'':`<button class="button" ${attr}="${live?'play':'overview'}">${icon('book')}Обзор</button>`}
    ${(live?liveGroups:groups).map(([name,keys])=>`<section><h3>${name}</h3>${keys.map(key=>
      `<button class="button" ${key==='playerNotes'?'data-player-notes':live&&key==='reputation'?'data-reputation-open':attr+'="'+key+'"'} ${key===section?'aria-current="true"':''}>${icon(glyphs[key])}${live&&key==='travel'?'Путешествие':titles[key]}${overview?icon('arrow'):''}</button>`).join('')}</section>`).join('')}
  </nav>`;
}

function catalogPage(section,profile) {
  if(['scenes','items'].includes(section)) return `<section class="panel" data-records="${section}"></section>`;
  if(section==='party') return renderParty(profile.party??[],profile.partyDetails??{});
  if(section==='generators') return '<section class="panel gen-catalog"></section>';
  if(section==='quests') return questsPage(profile);
}

export function playPage(page,campaign,profile,artwork,body) {
  if(page==='play') {
    const battle=profile.battle;
    const context=battle?'Раунд '+battle.round+' · '+battle.order[battle.turn].name:campaign.scene;
    return `<div class="prep-overview warm">${banner(campaign.name,'На игре','live',context,page,artwork)}${navigation(page,true)}</div>`;
  }
  const content=body??catalogPage(page,profile)??'<section class="panel npc-panel"><h2>Неигровые персонажи</h2><div id="npc-prep"></div></section>';
  return banner(campaign.name,page==='scene'?campaign.scene:titles[page],'live',page==='scene'?'Текущая сцена':campaign.scene,page,artwork)+
    `<div class="layout prep-layout warm">${navigation(page,true)}<div class="live-body">${content}</div></div>`;
}

export function renderPrep(campaign, profile, setting, artwork, prepSection, prepItem, chronicle) {
  const items = campaign.materials.map((material, index) => ({ material, index }))
    .filter(({ material }) => material[0] === prepSection);

  if(prepSection==='overview') return `<div class="prep-overview cool">
    ${banner(setting.name,'Мастерская','prep',campaign.name,'prep',artwork)}${navigation(prepSection)}</div>`;
  return banner(setting.name, 'Мастерская', 'prep', campaign.name, 'prep', artwork) +
    `<div class="layout prep-layout cool">
      ${navigation(prepSection)}
      ${catalogPage(prepSection,profile)??(
        prepSection === 'chronicle' ? chronicle() :
        prepSection === 'gameCalendar' ? calendarPage(profile) :
        prepSection === 'travel' ? '<div class="pc-page" data-pc-page="prep"></div>' :
        prepSection === 'encounters' ? '<section class="panel" id="encounters-prep" aria-label="Шаблоны энкаунтеров"></section>' :
        prepSection === 'npc' ? `<section class="panel npc-panel"><h2>Неигровые персонажи</h2><div id="npc-prep"></div>
          ${items.length ? `<details class="npc-demo"><summary>Демонстрационные NPC</summary>
            ${items.map(({ material: [, title, text, secretTitle, secret] }) => `<article class="npc-copy"><h3>${encode(title)}</h3>
              <p>${encode(text)}</p>${secret ? `<p class="side-note"><strong>${encode(secretTitle)}</strong> ${encode(secret)}</p>` : ''}</article>`).join('')}
          </details>` : ''}</section>` :
        prepSection === 'reputation' ? '<section class="panel npc-panel"><h2>Репутация</h2><div id="reputation-prep"></div></section>' :
        '')}
    </div>`;
}
