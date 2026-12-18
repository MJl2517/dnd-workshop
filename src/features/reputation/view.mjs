import { encode, icon } from '../../renderer/ui/markup.mjs';
import { tagPickerFields } from '../../renderer/ui/tag-picker.mjs';
import { lore, rankProgress, steps } from './model.mjs';
import { renderProse } from './prose.mjs';

const signed = value => value > 0 ? `+${value}` : String(value).replace('-', '−');
const dateLabel = value => new Date(value).toLocaleString('ru', { dateStyle: 'short', timeStyle: 'short' });
const tags = values => values.map(tag => `<span class="npc-tag">${encode(tag)}</span>`).join('');

export function reputationFields(prefix, filter) {
  return `<div class="rep-list-head">
    <label>Поиск фракций<input type="search" data-rep-query autocomplete="off" maxlength="160" value="${encode(filter.query)}"></label>
    <div class="actions">
      <button class="button" type="button" data-rep-library>${icon('book')}Подгрузить фракции</button>
      <button class="button primary" type="button" data-rep-create>${icon('plus')}Создать фракцию</button>
    </div>
  </div>
  <div class="rep-list-filters">
    ${tagPickerFields(`${prefix}-tags`, 'Теги фракций')}
    <div class="rep-tabs" role="group" aria-label="Состояние фракций">
      <button class="button" type="button" data-rep-tab="active" aria-pressed="${!filter.archived}">Активные</button>
      <button class="button" type="button" data-rep-tab="archive" aria-pressed="${filter.archived}">Архив</button>
    </div>
  </div>
  <div data-rep-results></div>`;
}

export function renownControls(faction) {
  return `<div class="rep-steps" role="group" aria-label="Изменить славу ${encode(faction.name)}">
    ${steps.map(delta => `<button class="button" type="button" data-renown="${delta}"
      ${faction.score + delta < 0 ? 'disabled' : ''}>${signed(delta)}</button>`).join('')}
    <button class="button" type="button" data-renown="">Другое</button>
  </div>`;
}

function summary(faction) {
  const { current, next, percent } = rankProgress(faction.score, faction.ranks);
  return `<p class="rep-current">Текущий ранг <strong>${encode(current?.title ?? 'Без ранга')}</strong></p>
    <progress class="rep-progress" max="100" value="${percent}" aria-label="Прогресс до следующего ранга"></progress>
    <p class="caption">${next ? `До звания «${encode(next.title)}» — ${next.threshold - faction.score}` :
      current ? 'Высший ранг достигнут' : 'Добавьте ранги в карточке фракции'}</p>`;
}

export function reputationCards(list, filter, pages, total, hasItems) {
  if (!list.length) return `<p class="muted rep-empty">${hasItems ? 'Совпадений нет. Измените поиск или теги.' :
    filter.archived ? 'Архивированных фракций пока нет.' : 'Фракций пока нет. Создайте первую организацию, чтобы отслеживать славу партии.'}</p>`;
  return `<div class="rep-grid">${list.map(faction => `<article class="rep-card" data-faction="${encode(faction.id)}">
    <header><h3>${encode(faction.name)}</h3><span class="rep-score" aria-label="Слава: ${faction.score}">${faction.score}</span></header>
    ${faction.motto ? `<p class="rep-motto">${encode(faction.motto)}</p>` : ''}
    ${faction.tags.length ? `<div class="npc-tags">${tags(faction.tags)}</div>` : ''}
    ${faction.archivedAt ? `<p class="caption">В архиве · ${faction.events.length} событий</p>` : summary(faction) + renownControls(faction)}
    <button type="button" class="button" data-faction-open="${encode(faction.id)}">Открыть фракцию</button>
  </article>`).join('')}</div>
  ${pages > 1 ? `<nav class="npc-page" aria-label="Страницы фракций">
    <button type="button" class="button" data-rep-page="-1" ${filter.page === 0 ? 'disabled' : ''}>Назад</button>
    <span class="caption" role="status">${total} · ${filter.page + 1} / ${pages}</span>
    <button type="button" class="button" data-rep-page="1" ${filter.page + 1 === pages ? 'disabled' : ''}>Дальше</button>
  </nav>` : ''}`;
}

export function factionDetails(faction, members, all, fromList) {
  const { current } = rankProgress(faction.score, faction.ranks);
  return `<div class="rep-detail" data-faction="${encode(faction.id)}">
    <section class="rep-detail-main">
      <div class="rep-identity">
        <div>${faction.archivedAt ? '<p class="caption">В архиве</p>' : ''}
          <strong>${encode(current?.title ?? 'Без ранга')}</strong>
          ${faction.motto ? `<blockquote>${renderProse(faction.motto, all)}</blockquote>` : ''}
          <div class="npc-tags">${tags(faction.tags)}</div>
        </div><span class="rep-score" aria-label="Слава: ${faction.score}">${faction.score}</span>
      </div>
      ${lore.slice(1).filter(([key]) => faction[key]).map(([key, label]) => `<section class="rep-prose ${key === 'dm_notes' ? 'npc-gm' : ''}">
        <h3>${label}</h3>${renderProse(faction[key], all)}</section>`).join('')}
      <section class="rep-members"><h3>Состав фракции</h3>
        ${members.length ? `<ul>${members.map(npc => `<li><button type="button" class="button" data-rep-npc="${encode(npc.id)}">
          ${icon('npc')}${encode(npc.name)}</button></li>`).join('')}</ul>` : '<p class="caption">Нет связанных NPC.</p>'}
        ${!faction.archivedAt ? `<button class="button" type="button" data-rep-members>${icon('group')}Изменить состав</button>` : ''}
      </section>
    </section>
    <aside class="rep-detail-history">
      ${!faction.archivedAt ? summary(faction) + renownControls(faction) : ''}
      <section><h3>Ранги и льготы</h3>
        ${faction.ranks.length ? `<ol class="rep-ranks">${faction.ranks.map(rank => `<li ${rank.threshold <= faction.score ? 'class="achieved"' : ''}>
          <span>${rank.threshold}</span><div><strong>${encode(rank.title)}</strong>${rank.benefits ? renderProse(rank.benefits, all) : ''}</div>
        </li>`).join('')}</ol>` : '<p class="caption">Ранги пока не настроены.</p>'}
      </section>
      <section><h3>Журнал славы</h3>
        ${faction.events.length ? `<ol class="rep-events">${faction.events.map(event => `<li>
          <strong class="${event.delta > 0 ? 'positive' : 'negative'}">${signed(event.delta)}</strong>
          <div><p>${encode(event.reason)}</p><small>${event.before} → ${event.after} · ${encode(dateLabel(event.date))}</small>
          ${faction.archivedAt?'':`<button type="button" class="plain" data-renown-delete="${encode(event.id)}">Удалить…</button>`}</div>
        </li>`).join('')}</ol>` : '<p class="caption">Изменений славы пока нет.</p>'}
      </section>
    </aside>
  </div>
  <div class="actions rep-detail-actions" data-faction="${encode(faction.id)}">
    ${fromList ? '<button class="button" type="button" data-rep-back>К списку</button>' : ''}
    ${faction.archivedAt ? `<button class="button primary" type="button" data-rep-restore>Восстановить</button>
      <button class="button danger hold" type="button" data-rep-hold="remove-faction">${icon('trash')}Удерживайте, чтобы удалить</button>
      <button class="button" type="button" data-rep-confirm="remove-faction">Удалить с подтверждением…</button>` :
    `<button class="button" type="button" data-rep-edit>${icon('edit')}Редактировать</button>
      <button class="button hold" type="button" data-rep-hold="archive-faction">Удерживайте, чтобы архивировать</button>
      <button class="button" type="button" data-rep-confirm="archive-faction">Архивировать с подтверждением…</button>`}
  </div>`;
}

export function rankFields(rank = {}) {
  return `<div class="rep-rank-form" data-rep-rank>
    <input type="hidden" name="rank_id" value="${encode(rank.id ?? '')}">
    <label>Порог<input type="number" name="rank_threshold" min="0" step="1" required value="${encode(rank.threshold ?? '')}"></label>
    <label>Звание<input name="rank_title" maxlength="160" required value="${encode(rank.title ?? '')}"></label>
    <button type="button" class="button icon-button" data-rank-remove aria-label="Удалить ранг" title="Удалить ранг">${icon('trash')}</button>
    <label>Льготы<textarea name="rank_benefits" maxlength="12000" rows="2">${encode(rank.benefits ?? '')}</textarea></label>
  </div>`;
}

export function factionFields(faction) {
  return `<div class="rep-editor">
    <div class="rep-form-fields">
      <label>Название<input data-entry-initial name="name" maxlength="160" required value="${encode(faction?.name ?? '')}"></label>
      ${tagPickerFields('rep-form-tags', 'Теги фракции')}
      <div class="rep-lore-fields">${lore.map(([key, label]) => `<label class="${key === 'description' ? 'rep-wide' : ''}">${label}
        <textarea name="${key}" maxlength="20000" rows="${key === 'description' ? 3 : 2}">${encode(faction?.[key] ?? '')}</textarea></label>`).join('')}</div>
      <details class="rep-format-help"><summary>Формат текста</summary>
        <p class="caption">Доступны заголовки, списки, выделение и таблицы Markdown.</p></details>
    </div>
    <section class="rep-rank-editor" aria-label="Ранги и льготы">
      <h3>Ранги и льготы</h3>
      <div class="actions"><button type="button" class="button" data-rank-standard>Стандартная лестница</button>
        <button type="button" class="button" data-rank-add>${icon('plus')}Добавить ранг</button></div>
      <div class="side-note" data-rank-warning hidden>
        <p>Пороги станут 1, 3, 10, 25 и 50. Первые пять названий и льгот сохранятся, остальные строки будут убраны из формы.</p>
        <div class="actions"><button type="button" class="button" data-rank-cancel>Отмена</button>
          <button type="button" class="button primary" data-rank-apply>Применить лестницу</button></div>
      </div>
      <div class="rep-rank-list" data-rep-ranks>${(faction?.ranks ?? []).map(rankFields).join('')}</div>
    </section>
  </div>`;
}
