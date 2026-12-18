import { encode, icon } from '../../renderer/ui/markup.mjs';
import { systemLabel } from '../campaigns/context.mjs';
import { campaignCoverAsset } from './context.mjs';

export function cardButton(level, entity, caption, extra = '') {
  const label = `${extra ? caption : level === 'setting' ? 'Карточка сеттинга' : 'Карточка кампании'}: ${entity.name}`;
  return `<button class="button" type="button" data-context-card="${level}" data-card-id="${encode(entity.id)}"
    aria-label="${encode(label)}" aria-haspopup="dialog" ${extra}>${encode(caption)}</button>`;
}

function ruleSection(title, rules, options = {}) {
  const { editable = false, source, own = false } = options;
  return `<section class="context-rule-section"${own ? ' id="context-rules-own"' : ''}>
    <header class="context-card-row"><h3 tabindex="-1">${title}</h3>
      ${editable ? '<button class="button" type="button" data-card-action="add-rule">Добавить правило</button>' : ''}
      ${source ? cardButton('setting', source, 'К правилам сеттинга', 'data-rules-target') : ''}
    </header>
    ${rules.length ? rules.map(rule => `<article class="context-rule" data-context-rule="${encode(rule.id)}">
      <h4>${encode(rule.name)}</h4><p class="context-copy">${encode(rule.text)}</p>
      ${editable ? `<div class="context-card-row">
        <button class="button" type="button" data-card-action="edit-rule" aria-label="Редактировать правило: ${encode(rule.name)}">Редактировать</button>
        <button class="button" type="button" data-card-action="remove-rule" aria-label="Удалить правило: ${encode(rule.name)}">Удалить</button>
      </div>` : ''}
    </article>`).join('') : '<p class="caption">Особых правил пока нет.</p>'}
  </section>`;
}

export function renderContextCard(state, card, quick) {
  const { entity, system, setting, campaign, children } = card;
  const identity = campaign
    ? `<p class="caption">${encode(systemLabel(system))} · Сеттинг «${encode(setting.name)}»</p>`
    : `<p class="caption">Система ${encode(systemLabel(system))}</p>`;
  const rules = campaign ? `<p class="context-rules-combine caption">Правила сеттинга и кампании действуют вместе.</p>
      ${ruleSection('Правила сеттинга', setting.specialRules ?? [], { source: setting })}
      ${ruleSection('Правила кампании', campaign.specialRules ?? [], { editable: !quick, own: true })}`
    : ruleSection('Правила сеттинга', setting.specialRules ?? [], { editable: !quick, own: true });

  if (quick) return `<div class="context-card-quick">
      <div class="context-card-row"><div><h3>${encode(entity.name)}</h3>${identity}</div>
        ${cardButton('campaign', campaign, 'Карточка кампании')}
      </div>
      ${rules}
    </div>`;

  const fallback = campaign ? campaignCoverAsset(state, campaign) : 'assets/workshop.png';
  return `<div class="context-card-cover"><img id="context-card-image" src="${fallback}" alt="" data-custom="false"></div>
    <div class="context-card-row">${identity}
      <div class="context-card-row context-card-actions">
        ${campaign ? cardButton('setting', setting, 'Карточка сеттинга') : ''}
        <button class="button" type="button" data-card-action="edit-card">${icon('journal')}Редактировать карточку</button>
      </div>
    </div>
    <section class="context-card-description"><h3>Описание</h3>
      ${entity.description ? `<p class="context-copy">${encode(entity.description)}</p>` : '<p class="caption">Описание пока не добавлено.</p>'}
    </section>
    <div class="context-card-row context-card-cover-actions">
      <button class="button" type="button" data-card-action="pick-cover">${icon('scene')}Выбрать обложку…</button>
      <button class="button" type="button" data-card-action="generate-cover">✦ Сгенерировать арт</button>
      <button class="button" type="button" data-card-action="remove-cover" hidden>Удалить обложку</button>
    </div>
    ${rules}
    ${campaign ? '' : `<section class="context-rule-section"><h3>Кампании сеттинга</h3>
      ${children.length ? `<ul class="context-card-children">${children.map(child => `<li>${cardButton('campaign', child, child.name)}</li>`).join('')}</ul>`
        : '<p class="caption">Кампаний пока нет.</p>'}
    </section>`}`;
}

export function contextEditFields(entity) {
  return `<label for="context-edit-name">Название</label>
    <input id="context-edit-name" name="name" maxlength="90" value="${encode(entity.name)}" required>
    <label for="context-edit-description">Описание</label>
    <textarea id="context-edit-description" name="description" rows="7" maxlength="6000">${encode(entity.description ?? '')}</textarea>`;
}

export function ruleEditFields(rule) {
  return `<label for="context-rule-name">Название правила</label>
    <input id="context-rule-name" name="name" maxlength="90" value="${encode(rule?.name ?? '')}" required>
    <label for="context-rule-text">Текст правила</label>
    <textarea id="context-rule-text" name="text" rows="7" maxlength="6000" required>${encode(rule?.text ?? '')}</textarea>`;
}
