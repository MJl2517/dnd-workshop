import {generatorButton} from '../generators/button.mjs';
import {recordImages} from '../workshop/record-art.mjs';
import { currentScene } from '../workshop/records.mjs';
import { btn, encode, icon } from '../../renderer/ui/markup.mjs';
import { noteForm } from '../../renderer/ui/interior.mjs';

export function renderScene(campaign, profile, artwork) {
  const {id,title='Текущая сцена',text='',artIds,notes:secret}=currentScene(campaign,profile)??{};
  const secretTitle='Заметки мастера';
  const battle = profile.battle;
  return `<div class="layout warm">
      <article class="panel"><p class="eyebrow">${campaign.preset ? 'Прочитать игрокам' : 'На игре'}</p><h2>${encode(title)}</h2>
        ${id?generatorButton('scenes',id):''}
      ${recordImages(artIds,id)}
        <p class="scene-text">${encode(text || 'Подготовьте текст сцены в Мастерской.')}</p>
        ${secret ? `<div class="side-note"><h3>${encode(secretTitle)}</h3><p class="muted">${encode(secret)}</p></div>` : ''}
      </article>
      <aside class="panel"><p class="eyebrow accent">Столкновение</p><h2>${encode(campaign.encounter)}</h2>
        <p class="muted">${battle ? `Раунд ${battle.round} · Ходит ${encode(battle.order[battle.turn].name)}` : campaign.creatures.length
          ? `${campaign.creatures.length} участников · Инициатива готова к вводу`
          : 'Добавьте участников на экране инициативы.'}</p>
        <div class="actions">${btn(battle ? 'Вернуться в бой' : 'К инициативе', 'battle', 'primary', 'swords')}${btn('Журнал встречи', 'journal')}</div>
      </aside>
    </div>`;
}

export function renderJournal(campaign, profile, artwork) {
  const entries = profile.battle?.log ?? [];
  return `<div class="layout warm">
      <section class="panel"><h2>Записи мастера</h2>${noteForm('journal', profile.notes.journal)}
        <button class="button" type="button" data-journal-new-faction-link>${icon('link')}Ссылка на фракцию</button>
        <div id="journal-faction-references" hidden></div></section>
      <section class="panel"><h2>События боя</h2>${entries.length
        ? `<ol class="log">${[...entries].reverse().map(entry => `<li>${encode(entry)}</li>`).join('')}</ol>`
        : '<p class="muted">Записей пока нет.</p>'}</section>
    </div>`;
}
