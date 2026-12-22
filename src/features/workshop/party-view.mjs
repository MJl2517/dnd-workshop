import { encode, icon } from '../../renderer/ui/markup.mjs';
import { portraitField, portraitImage } from '../../renderer/ui/portrait.mjs';
import { partyLists, partyNumbers, summarizeParty } from './party-model.mjs';
import { abilities, getStat, keyPassives, passive, passiveReport, skills, statFields } from './party-stats.mjs';

function showList(values) {
  return values?.length ? encode(values.join(', ')) : '—';
}

const shown = value => encode(value ?? '—');
const bonus = value => value > 0 ? `+${value}` : shown(value);

function statTable(headers, rows, extra = '') {
  return `<table class="party-stat-table ${extra}"><thead><tr>${headers.map(label =>
    `<th scope="col">${encode(label)}</th>`).join('')}</tr></thead><tbody>${rows.map(([label, ...cells]) =>
    `<tr><th scope="row">${encode(label)}</th>${cells.join('')}</tr>`).join('')}</tbody></table>`;
}

function renderMember(member, detail = {}) {
  const { id, name, player, characterClass, notes, ttgLinkId } = member;
  const { stats, present } = detail;
  return `<article class="party-member" data-party-member="${encode(id)}">
    <header><div class="portrait-heading">${portraitImage(detail.portraitId)}<h3>${encode(name)}</h3></div>
      ${player || characterClass ? `<p class="caption">${[player && `Игрок: ${player}`, characterClass].filter(Boolean).map(encode).join(' · ')}</p>` : ''}
      <button type="button" class="button party-presence" role="switch" aria-checked="${present !== false}"
        data-party-action="presence" data-member-id="${encode(id)}">Состоит в группе</button>
    </header>
    <dl class="party-numbers">${partyNumbers.map(([key, label]) =>
      `<div><dt>${label}</dt><dd>${encode(member[key] ?? '—')}</dd></div>`).join('')}</dl>
    <dl class="party-passives-extra">${keyPassives.slice(1).map(key =>
      `<div><dt>Пассивная проверка: ${skills[key][0]} (справочно)</dt><dd>${shown(passive(member, stats, key))}</dd></div>`).join('')}</dl>
    <section class="party-pets" aria-label="Питомцы">
      ${(detail.pets ?? []).map(pet => `<div class="party-pet">
        <div><strong>${encode(pet.name)}</strong><p class="caption">${pet.hp} ОЗ · КД ${pet.armor} · ${pet.speed} фт. · ${pet.participates === false ? 'Вне боя' : pet.independent ? 'Своя инициатива' : 'После хозяина'}</p></div>
        <button class="button icon-button" type="button" data-party-action="edit-pet" data-member-id="${encode(id)}"
          data-pet-id="${encode(pet.id)}" aria-label="Изменить питомца: ${encode(pet.name)}" title="Изменить питомца">${icon('edit')}</button>
      </div>`).join('')}
      <button class="button" type="button" data-party-action="add-pet" data-member-id="${encode(id)}">${icon('plus')}Добавить питомца</button>
    </section>
    <details class="party-character-details">
      <summary>Характеристики, навыки и спасброски</summary>
      <p class="caption">Бонус мастерства: ${bonus(stats?.proficiency)}</p>
      ${statTable(['Характеристика', 'Значение', 'Мод.', 'Спасбросок'], Object.entries(abilities).map(([key, label]) => [
        label, `<td>${shown(stats?.abilities?.[key]?.score)}</td>`,
        `<td>${bonus(stats?.abilities?.[key]?.modifier)}</td>`, `<td>${bonus(stats?.saves?.[key]?.bonus)}</td>`
      ]), 'party-ability-table')}
      ${statTable(['Навык', 'Бонус', 'Пассивное'], Object.entries(skills).map(([key, [label]]) => [
        label, `<td>${bonus(stats?.skills?.[key]?.bonus)}</td>`, `<td>${shown(passive(member, stats, key))}</td>`
      ]), 'party-skill-table')}
      <p class="caption">В D&amp;D 2024 пассивная Внимательность предусмотрена правилами. Остальные пассивные показатели приведены для справки.</p>
      <dl class="party-lists">${partyLists.map(([key, label]) => `<div><dt>${label}</dt><dd>${showList(member[key])}</dd></div>`).join('')}</dl>
      ${notes ? `<div class="party-note"><p class="caption">Заметки</p><p>${encode(notes)}</p></div>` : ''}
    </details>
    <div class="actions">
      ${ttgLinkId ? `<button class="button" type="button" data-party-action="open-link" data-member-id="${encode(id)}">Лист TTG</button>` : ''}
      ${ttgLinkId ? `<button class="button" type="button" data-party-action="update-ttg" data-member-id="${encode(id)}">Обновить из TTG</button>` : ''}
      <button class="button" type="button" data-party-action="update-json" data-member-id="${encode(id)}">Обновить из JSON</button>
      <button class="button" type="button" data-party-action="edit" data-member-id="${encode(id)}">Редактировать</button>
      <button class="button" type="button" data-party-action="remove" data-member-id="${encode(id)}">Удалить</button>
    </div>
  </article>`;
}

function renderPassives(party, details) {
  const { rows, best } = passiveReport(party, details);
  const any = Object.values(best).some(Number.isFinite);
  const columns = Object.entries(skills);
  return `<div class="party-passive-report">
    <h3>Пассивные показатели группы</h3>
    ${any ? `<dl class="party-numbers party-passive-leaders">${keyPassives.map(key => {
      const score = best[key];
      const leaders = rows.filter(row => row.values[key] === score).map(row => row.member.name);
      return `<div data-party-passive="${key}"><dt>${skills[key][0]}${key === 'perception' ? '' : ' (справочно)'}</dt>
        <dd>${Number.isFinite(score) ? shown(score) : '—'}</dd>
        ${leaders.length ? `<dd class="caption">${encode(leaders.join(', '))}</dd>` : ''}</div>`;
    }).join('')}</dl>
    <details><summary>Все пассивные показатели по персонажам</summary>
      <p class="caption">В каждом столбце выделены все персонажи с лучшим известным значением. Кроме Внимательности, показатели справочные для D&amp;D 2024.</p>
      <div class="party-passive-scroll" tabindex="0" role="region" aria-label="Таблица пассивных показателей">
        <table class="party-stat-table party-passive-table"><thead><tr><th scope="col">Персонаж</th>${columns.map(([, [label, short]]) =>
          `<th scope="col"><abbr title="${encode(label)}" aria-label="${encode(label)}">${short}</abbr></th>`).join('')}</tr></thead>
          <tbody>${rows.map(({ member, values }) => `<tr><th scope="row">${encode(member.name)}</th>${columns.map(([key]) =>
            `<td${values[key] === best[key] ? ' class="is-best"' : ''}>${shown(values[key])}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    </details>` : `<p class="caption">${rows.length ? 'Пассивные значения пока не указаны. Их можно импортировать или добавить в карточку.' : 'В карточках отключено участие всех персонажей в сводке.'}</p>`}
  </div>`;
}

export function renderParty(party, details) {
  const active = party.filter(member => details[member.id]?.present !== false);
  const totals = summarizeParty(active);
  const levels = totals.min === totals.max ? totals.min : `${totals.min}–${totals.max}`;
  return `<section class="panel party-panel" aria-labelledby="party-title">
    <div class="party-heading"><h2 id="party-title">Группа</h2><button class="button" type="button" data-supply="open">Снабжение</button>
      <div class="actions">
        <button class="button" type="button" data-party-action="import-ttg">Импорт по ссылке TTG</button>
        <button class="button" type="button" data-party-action="import-json">Импорт из JSON</button>
        <button class="button primary" type="button" data-party-action="add">${icon('plus')}Добавить персонажа</button>
      </div>
    </div>
    ${party.length ? `
      <div class="party-summary" aria-label="Сводка группы">
        <dl class="party-numbers">
          <div><dt>В группе из ${party.length}</dt><dd data-party-count>${totals.count}</dd></div>
          <div><dt>Уровни</dt><dd data-party-levels>${levels ?? '—'}</dd></div>
        </dl>
        ${totals.levelsKnown < totals.count ? `<p class="caption">Уровень указан у ${totals.levelsKnown} из ${totals.count}.</p>` : ''}
        <dl class="party-lists">${partyLists.map(([key, label]) => `<div><dt>${label} группы</dt><dd data-party-total="${key}">${showList(totals[key])}</dd></div>`).join('')}</dl>
        ${renderPassives(active, details)}
      </div>
      <div class="party-grid">${party.map(member => renderMember(member, details[member.id])).join('')}</div>
    ` : '<p class="muted">В этой кампании пока нет персонажей. Добавьте карточку, чтобы увидеть сводку группы.</p>'}
  </section>`;
}

export function ttgPreviewFields({ differences, statChanges, firstLink, avatar, avatarUnavailable }, updating, remote) {
  const value = input => Array.isArray(input) ? showList(input) : encode(input ?? '—');
  const table = changes => `
      <table class="party-preview">
        <thead><tr><th scope="col">Поле</th>${updating ? '<th scope="col">Сейчас</th>' : ''}<th scope="col">${remote ? 'Из листа TTG' : 'Из файла'}</th></tr></thead>
        <tbody>${changes.map(({ label, before, after }) => `<tr>
          <th scope="row">${encode(label)}</th>${updating ? `<td>${value(before)}</td>` : ''}<td>${value(after)}</td>
        </tr>`).join('')}</tbody>
      </table>`;
  return `<p class="caption">${remote ? 'Источник — общий лист TTG Club.' : 'Источник — выбранный JSON-файл TTG Club.'} Максимум ОЗ берётся из записанного значения.</p>
    ${firstLink ? '<p class="caption">Проверьте персонажа. После подтверждения карточка будет связана с идентификатором этого листа.</p>' : ''}
    ${avatar ? `<div class="portrait-heading"><img class="combat-portrait" src="${encode(avatar)}" alt=""><p class="caption">Портрет из TTG будет добавлен после подтверждения.</p></div>` : ''}
    ${avatarUnavailable ? '<p class="caption">Портрет недоступен. Остальные данные листа можно сохранить.</p>' : ''}
    ${differences.length ? table(differences) : ''}
    ${statChanges.length ? `<details class="party-character-details"${differences.length ? '' : ' open'}><summary>Характеристики, навыки и спасброски (${statChanges.length})</summary>${table(statChanges)}</details>` : ''}
    ${!avatar && !differences.length && !statChanges.length ? '<p>В известных полях изменений нет.</p>' : ''}
    ${updating ? '<p class="caption">Имя игрока, ссылка, заметки и поля без нового значения сохранятся.</p>' : ''}
    <p class="caption">Значения, которые не удалось вычислить, можно указать в карточке вручную.</p>`;
}

export function memberFields(member, links, detail) {
  const numberFields = partyNumbers.map(([key, label, min]) => `<label class="party-form-field">${label}
    <input name="${key}" type="number" min="${min}" max="999" value="${encode(member?.[key] ?? '')}">
  </label>`).join('');
  const listFields = partyLists.map(([key, label]) => `<label class="party-form-field">${label}
    <input name="${key}" maxlength="600" value="${encode(member?.[key]?.join(',') ?? '')}" aria-describedby="party-list-help">
  </label>`).join('');
  return `<div class="portrait-layout">${portraitField(detail?.portraitId)}<div class="portrait-fields">
    <label for="party-name">Имя персонажа</label>
    <input id="party-name" name="name" maxlength="90" value="${encode(member?.name ?? '')}" required>
    <div class="party-form-grid">
      <label class="party-form-field">Игрок<input name="player" maxlength="90" value="${encode(member?.player ?? '')}"></label>
      <label class="party-form-field">Класс<input name="characterClass" maxlength="90" value="${encode(member?.characterClass ?? '')}"></label>
      ${numberFields}
    </div>
    <p id="party-list-help" class="caption">Перечислите навыки, языки и инструменты через запятую.</p>
    <div class="party-form-grid">${listFields}</div>
    <label for="party-link">Лист TTG Club</label>
    <select id="party-link" name="ttgLinkId" aria-describedby="party-link-help"><option value="">Без ссылки</option>
      ${links.map(({ id, name }) => `<option value="${id}" ${member?.ttgLinkId === id ? 'selected' : ''}>${encode(name)}</option>`).join('')}
    </select>
    <p id="party-link-help" class="caption">Доступны свободные ссылки из «Профиль и настройки» → «Листы игроков».</p>
    <label for="party-notes">Заметки</label>
    <textarea id="party-notes" name="notes" rows="3" maxlength="4000">${encode(member?.notes ?? '')}</textarea>
    <label class="party-attendance"><input type="checkbox" role="switch" name="present" ${detail?.present === false ? '' : 'checked'}> Состоит в группе</label>
    <details class="party-character-details"><summary>Инициатива и черты</summary>
      <label class="party-form-field">Модификатор инициативы
        <input name="initiativeModifier" type="number" min="-30" max="50" value="${encode(detail?.initiative?.modifier ?? '')}"
          placeholder="${encode(detail?.initiative?.sourceModifier ?? 'По Ловкости')}"></label>
      <label class="party-attendance"><input type="checkbox" role="switch" name="initiativeAlert" ${detail?.initiative?.alert ? 'checked' : ''}> Бдительный — обмен инициативой</label>
      <p class="caption">Один обмен с согласным союзником до начала боя.</p>
      <label class="party-attendance"><input type="checkbox" role="switch" name="initiativeReady" ${detail?.initiative?.alwaysReady ? 'checked' : ''}> Всегда начеку</label>
      <p class="caption">Один повтор к20 при результате 9 или ниже. Используется новый результат.</p>
    </details>
    <details class="party-character-details"><summary>Указать характеристики, навыки и спасброски</summary>
      <p class="caption">Пустое поле оставляет значение неизвестным. Введите итоговый бонус или пассивное значение.</p>
      <div class="party-form-grid">${statFields.map(([path, label]) =>
        `<label class="party-form-field">${encode(label)}<input name="stat.${path}" type="number" min="-999" max="999"
          value="${shown(getStat(detail?.stats, path) ?? '')}"></label>`).join('')}</div>
    </details></div></div>`;
}
