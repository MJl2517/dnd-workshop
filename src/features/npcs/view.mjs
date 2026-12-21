import {generatorButton} from '../generators/button.mjs';
import { encode, icon } from '../../renderer/ui/markup.mjs';
import { tagPickerFields } from '../../renderer/ui/tag-picker.mjs';
import { cropFields } from '../../renderer/ui/crop-editor.mjs';
import { scopeFields } from '../../renderer/ui/scope-fields.mjs';
import { npcFields } from './model.mjs';

export const scopeNames = { all: 'Все NPC', setting: 'Сеттинг', campaign: 'Кампания', favorite: 'Избранное' };
const badge = npc => `${scopeNames[npc.scope]} · ${encode(npc.origin)}`;
const chips = tags => tags.map(tag => `<span class="npc-tag">${encode(tag)}</span>`).join('');

function portrait(npc, thumbnail = false) {
  return `<div class="npc-portrait${thumbnail ? ' npc-thumb' : ''}">
    ${icon('npc')}
    ${npc?.portrait ? `<img alt="" data-npc-image="${encode(npc.id)}" ${thumbnail ? 'data-thumbnail' : ''} hidden>` : ''}
  </div>`;
}

export function catalogFields(prefix, filter) {
  return `<div class="npc-tools">
    <div class="npc-toolbar">
      <label>Поиск NPC<input type="search" data-npc-query autocomplete="off" maxlength="120" value="${encode(filter.query)}" placeholder="Имя, роль, фракция или тег"></label>
      <button class="button primary" type="button" data-npc-add>${icon('plus')}Добавить NPC</button>
    </div>
    <div class="npc-scopes" role="group" aria-label="Область NPC">${Object.entries(scopeNames).map(([key, name]) =>
      `<button class="button" type="button" data-npc-scope="${key}" aria-pressed="${filter.scope === key}">${name}</button>`).join('')}</div>
    <div class="npc-scopes" role="group" aria-label="Встречи с NPC">
      <button class="button" type="button" data-npc-encounters="all" aria-pressed="${filter.meeting === 'all'}">Все встречи</button>
      <button class="button" type="button" data-npc-encounters="yes" aria-pressed="${filter.meeting === 'yes'}">Встречали</button>
      <button class="button" type="button" data-npc-encounters="no" aria-pressed="${filter.meeting === 'no'}">Не встречали</button>
    </div>
    <div class="npc-tag-filters">
      ${tagPickerFields(`${prefix}-has`, 'Теги')}
      ${tagPickerFields(`${prefix}-without`, 'Исключить теги')}
    </div>
  </div>
  <div data-npc-results></div>`;
}

export function npcTiles(list, page, pages, total, hasRecords) {
  if (!list.length) return `<p class="muted">${hasRecords ? 'NPC не найдены. Проверьте поисковый запрос и фильтры.' : 'Здесь пока нет NPC. Добавьте персонажа кампании или сеттинга.'}</p>`;
  return `<div class="npc-grid">${list.map(npc => `
    <button class="npc-tile" type="button" data-open-npc="${encode(npc.id)}" aria-label="Открыть NPC ${encode(npc.name)}">
      ${portrait(npc, true)}
      <span class="npc-tile-caption"><strong>${encode(npc.name)}${npc.favorite ? ' <span class="accent" aria-label="Избранное">★</span>' : ''}</strong>
        <small>${badge(npc)}</small>
        ${npc.pinned ? '<small class="accent">В веб-комнате</small>' : ''}
        ${npc.encountered ? '<small class="accent">Игроки встречали</small>' : ''}
        ${npc.role ? `<span>${encode(npc.role)}</span>` : ''}
        <span class="npc-tags">${chips(npc.tags)}</span>
      </span>
    </button>`).join('')}</div>
    <nav class="npc-page" aria-label="Страницы NPC">
      ${pages > 1 ? `<button class="button" type="button" data-npc-page="-1" ${page === 0 ? 'disabled' : ''}>Назад</button>` : ''}
      <span class="caption" role="status">${total} · Страница ${page + 1} из ${pages}</span>
      ${pages > 1 ? `<button class="button" type="button" data-npc-page="1" ${page + 1 === pages ? 'disabled' : ''}>Дальше</button>` : ''}
    </nav>`;
}

export function npcDetails(npc, fromCatalog, factions) {
  return `<div class="npc-detail">
    ${portrait(npc)}
    <div>
      <p class="eyebrow accent">${badge(npc)}</p>
      <label class="combat-temp"><input type="checkbox" role="switch" data-npc-encountered ${npc.encountered ? 'checked' : ''}> Игроки встречали</label>
      <label class="combat-temp"><input type="checkbox" role="switch" data-npc-pinned ${npc.pinned ? 'checked' : ''}> Закрепить в веб-комнате</label>
      <p class="caption">На телефонах видны имя и портрет. Закрепление сохраняется для этой кампании.</p>
      ${npc.tags.length ? `<div class="npc-tags">${chips(npc.tags)}</div>` : ''}
      <dl class="npc-facts">${npcFields.slice(0, 5).filter(([key]) => npc[key]).map(([key, label]) =>
        `<div><dt>${label}</dt><dd>${encode(npc[key])}</dd></div>`).join('')}</dl>
      <section class="npc-copy"><h3>Фракции</h3>
        ${factions.length ? `<div class="npc-tags">${factions.map(faction => `<button class="button" type="button" data-faction-open="${encode(faction.id)}">${icon('shield')}${encode(faction.name)}</button>`).join('')}</div>` : ''}
        <button class="button" type="button" data-npc-factions="${encode(npc.id)}">${icon('link')}Изменить связи</button></section>
      ${npc.description ? `<section class="npc-copy"><h3>Описание</h3><p>${encode(npc.description)}</p></section>` : ''}
      ${npc.notes ? `<section class="npc-copy npc-gm"><h3>Заметки мастера</h3><p>${encode(npc.notes)}</p></section>` : ''}
    </div>
  </div>
  <div class="actions">
    ${fromCatalog ? '<button class="button" type="button" data-npc-back>К списку NPC</button>' : ''}
    ${npc.description?'<label class="combat-temp"><input type="checkbox" role="switch" checked data-share-description>С описанием</label>':''}
    <button class="button" type="button" data-npc-display></button>
    <button class="button" type="button" data-npc-favorite aria-pressed="${npc.favorite}">${npc.favorite ? '★ В избранном' : '☆ В избранное'}</button>
    ${generatorButton('npc',npc.id)}
      <button class="button primary" type="button" data-npc-edit>${icon('edit')}Редактировать NPC</button>
  </div><p class="caption art-status" data-npc-display-status role="status"></p>`;
}

export function npcForm(npc, context, scope) {
  const field = ([key, label, limit]) => `<label class="npc-form-field">${label}
    ${limit >= 4000 ? `<textarea name="${key}" maxlength="${limit}" rows="4">${encode(npc?.[key] ?? '')}</textarea>` :
      `<input name="${key}" maxlength="${limit}" value="${encode(npc?.[key] ?? '')}">`}</label>`;
  return `<div class="image-editor">
      <section class="image-editor-side npc-form-portrait" aria-label="Портрет">
        ${portrait(npc)}
        ${cropFields('Предпросмотр портрета')}
        <div class="actions"><button class="button" type="button" data-npc-pick>${icon('cover')}Выбрать портрет…</button>
          <button class="button" type="button" data-npc-clear ${npc?.portrait ? '' : 'hidden'}>Без портрета</button>
        </div>
      </section>
      <div class="image-editor-fields">
        <label for="npc-name">Имя NPC</label><input id="npc-name" data-entry-initial name="name" required maxlength="90" value="${encode(npc?.name ?? '')}">
        ${scopeFields(context, npc?.scope ?? scope)}
        ${npc ? '<p class="caption" data-npc-move-warning hidden></p>' : ''}
        <div class="npc-fields">${npcFields.slice(0, 5).map(field).join('')}</div>
        ${tagPickerFields('npc-form-tags', 'Теги NPC')}
        <div class="image-editor-notes">${npcFields.slice(5).map(field).join('')}</div>
        ${npc ? '<button class="button" type="button" data-npc-delete>Удалить NPC…</button>' : ''}
      </div>
    </div>`;
}
