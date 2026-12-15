import { encode, icon } from '../../renderer/ui/markup.mjs';
import { banner } from '../../renderer/ui/interior.mjs';
import { materialLabels as labels } from '../campaigns/content.mjs';
import { renderParty } from './party-view.mjs';
import { calendarPage } from '../game-calendar/controller.mjs';
import { questsPage } from '../quests/controller.mjs';

const glyphs = { items:'key', scenes: 'scene', party: 'group', encounters: 'swords', travel: 'pin', gameCalendar:'calendar', quests:'check', npc: 'npc', reputation: 'shield', chronicle: 'journal', media: 'scene' };

const groups=[
  ['Приключение',['scenes','quests','travel','encounters']],
  ['Персонажи и мир',['party','npc','reputation','items']],
  ['Записи и материалы',['chronicle','gameCalendar','media']]
];
const titles={...labels,party:'Группа',encounters:'Энкаунтеры',travel:'Путешествия',gameCalendar:'Игровой календарь',quests:'Квесты',media:'Склад',reputation:'Репутация'};
function navigation(section) {
  const overview=section==='overview';
  return `<nav class="prep-rail ${overview?'prep-groups':'panel'}" aria-label="Разделы мастерской">
    ${overview?'':'<button class="button" data-section="overview">'+icon('book')+'Обзор</button>'}
    ${groups.map(([name,keys])=>`<section><h3>${name}</h3>${keys.map(key=>
      `<button class="button" data-section="${key}" ${key===section?'aria-current="true"':''}>${icon(glyphs[key])}${titles[key]}${overview?icon('arrow'):''}</button>`).join('')}</section>`).join('')}
  </nav>`;
}

export function renderPrep(campaign, profile, setting, artwork, prepSection, prepItem, chronicle) {
  const items = campaign.materials.map((material, index) => ({ material, index }))
    .filter(({ material }) => material[0] === prepSection);
  const selected = items.find(item => item.index === prepItem) ?? items[0];
  if(prepSection==='overview') return `<div class="prep-overview cool">
    ${banner(setting.name,'Мастерская','prep',campaign.name,'prep',artwork)}${navigation(prepSection)}</div>`;
  return banner(setting.name, 'Мастерская', 'prep', campaign.name, 'prep', artwork) +
    `<div class="layout prep-layout cool">
      ${navigation(prepSection)}
      ${['scenes','items'].includes(prepSection)?`<section class="panel" data-records="${prepSection}"></section>`:
        prepSection === 'chronicle' ? chronicle() :
        prepSection === 'gameCalendar' ? calendarPage(profile) :
        prepSection === 'quests' ? questsPage(profile) :
        prepSection === 'travel' ? '<div class="pc-page" data-pc-page="prep"></div>' :
        prepSection === 'party' ? renderParty(profile.party ?? [], profile.partyDetails ?? {}) :
        prepSection === 'encounters' ? '<section class="panel" id="encounters-prep" aria-label="Шаблоны энкаунтеров"></section>' :
        prepSection === 'npc' ? `<section class="panel npc-panel"><h2>Неигровые персонажи</h2><div id="npc-prep"></div>
          ${items.length ? `<details class="npc-demo"><summary>Демонстрационные NPC</summary>
            ${items.map(({ material: [, title, text, secretTitle, secret] }) => `<article class="npc-copy"><h3>${encode(title)}</h3>
              <p>${encode(text)}</p>${secret ? `<p class="side-note"><strong>${encode(secretTitle)}</strong> ${encode(secret)}</p>` : ''}</article>`).join('')}
          </details>` : ''}</section>` :
        prepSection === 'reputation' ? '<section class="panel npc-panel"><h2>Репутация</h2><div id="reputation-prep"></div></section>' :
        prepSection === 'media' ? `<section class="panel npc-panel"><h2>Склад</h2><div id="stock-prep"></div>
          ${items.length ? `<details class="npc-demo"><summary>Демонстрационные материалы</summary>${items.map(item => prepCard(campaign, profile, item, [])).join('')}</details>` : ''}</section>` :
          selected ? prepCard(campaign, profile, selected, items) : '<section class="panel"><h2>Пока нет материалов</h2><p class="muted">В этом разделе кампании нет карточек.</p></section>'}
    </div>`;
}

function prepCard(campaign, profile, { material, index }, items) {
  const [type, title, text, secretTitle, secret] = material;
  return `<section class="panel">
    ${items.length > 1 ? `<nav class="material-list" aria-label="${labels[type]}">${items.map(item => `<button class="button" data-material="${item.index}" ${item.index === index ? 'aria-current="true"' : ''}>${encode(item.material[1])}</button>`).join('')}</nav>` : ''}
    <p class="eyebrow accent">${labels[type]}</p><h2>${encode(title)}</h2><p>${encode(text)}</p>
    ${secret ? `<div class="side-note"><h3>${encode(secretTitle)}</h3><p class="muted">${encode(secret)}</p></div>` : ''}
    ${type === 'media' ? `<img class="preview-media" src="assets/${campaign.preset === 'wild' ? 'play' : 'workshop'}.png" alt="${encode(title)}">` : ''}
  </section>`;
}