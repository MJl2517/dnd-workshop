import { encode as escape, icon as glyph } from '../../renderer/ui/markup.mjs';
import { levels, choices, selection, systemLabel } from './context.mjs';
import { cardButton } from '../context-cards/view.mjs';
import { campaignCoverAsset } from '../context-cards/context.mjs';

const titles = { system: 'Система', setting: 'Сеттинг', campaign: 'Кампания' };
const deletion = {system:'Удалить систему',setting:'Удалить сеттинг',campaign:'Удалить кампанию'};
const addLabels = { system: 'Добавить систему', setting: 'Добавить сеттинг', campaign: 'Создать кампанию' };
const selected = (value, option) => value === option ? ' selected' : '';

export function workspace(state) {
  const active = selection(state);
  const names = [active.system && systemLabel(active.system), active.setting?.name, active.campaign?.name].filter(Boolean);
  const placeholders = {
    system: 'Выберите систему',
    setting: active.system ? 'Выберите сеттинг' : 'Сначала выберите систему',
    campaign: active.setting ? 'Выберите кампанию' : 'Сначала выберите сеттинг'
  };
  const empty = !active.system
    ? 'Выберите или добавьте игровую систему.'
    : !active.setting
      ? (choices(state, 'setting').length ? 'Выберите сеттинг этой системы.' : 'У этой системы пока нет сеттингов. Добавьте первый.')
      : (choices(state, 'campaign').length ? 'Выберите кампанию этого сеттинга.' : 'В этом сеттинге пока нет кампаний. Создайте первую.');
  return `<section class="context-panel panel" id="workspace" aria-label="Контекст игры">
    <div class="context-selects">
      ${levels.map((level, index) => {
        const enabled = index === 0 || Boolean(active[levels[index - 1]]);
        return `<div class="context-field">
          <label for="${level}-select">${titles[level]}</label>
          <div class="context-input">
            <select id="${level}-select" data-context="${level}" ${enabled ? '' : 'disabled'}>
              <option value="">${placeholders[level]}</option>
              ${choices(state, level).map(item => `<option value="${item.id}"${selected(active[level]?.id, item.id)}>${escape(level === 'system' ? systemLabel(item) : item.name)}</option>`).join('')}
            </select>
            <button type="button" class="button icon-button" data-create="${level}" aria-label="${addLabels[level]}" title="${addLabels[level]}" ${enabled ? '' : 'disabled'}>${glyph('plus')}</button>
            ${active[level]?`<button type="button" class="button icon-button" data-context-delete="${level}" aria-label="${deletion[level]}" title="${deletion[level]}">${glyph('trash')}</button>`:''}
          </div>
        </div>`;
      }).join('')}
    </div>
    <div class="context-status">
      <p aria-label="Выбранный путь">${names.length ? names.map(escape).join(' <span aria-hidden="true">/</span> ') : 'Контекст ещё не выбран'}</p>
      ${active.setting ? cardButton('setting', active.setting, 'Карточка сеттинга') : ''}
      ${active.campaign ? '' : `<p class="caption">${empty}</p>`}
    </div>
  </section>`;
}

export function campaignPanel(state, draft) {
  const { setting, campaign } = selection(state);
  const name = setting?.name;
  const favoriteId = setting && state.favorites[setting.id];
  const cards = choices(state, 'campaign')
    .sort((a, b) => Number(b.id === favoriteId) - Number(a.id === favoriteId));
  return `<section class="panel home-panel campaign-panel" id="campaigns" aria-labelledby="campaigns-title">
    <header class="home-panel-heading">
      <div><h2 id="campaigns-title" tabindex="-1">Кампании</h2>
        <p class="caption">${name ? `Сеттинг · ${escape(name)}` : 'Выберите систему и сеттинг, чтобы увидеть кампании.'}</p>
        ${setting?.description ? `<p class="setting-description">${escape(setting.description)}</p>` : ''}</div>
    </header>
    ${setting ? `<div class="campaign-grid">
      <form class="campaign-form entry-form" id="campaign-form">
        <h3>Новая кампания</h3>
        <label for="campaign-name">Название</label>
        <input id="campaign-name" name="name" maxlength="90" value="${escape(draft.name)}" placeholder="Например, Призраки перевала" required>
        <label for="campaign-description">Описание</label>
        <textarea id="campaign-description" name="detail" maxlength="500" rows="3" placeholder="Партия, завязка или ближайшее приключение">${escape(draft.detail)}</textarea>
        <button type="submit" class="button primary">${glyph('plus')} Создать кампанию</button>
      </form>
      <div class="campaign-cards">
        ${cards.length ? cards.map(item => `<article class="campaign-card${item.id === campaign?.id ? ' active' : ''}">
          <img src="${campaignCoverAsset(state, item)}" data-fallback="${campaignCoverAsset(state, item)}"
            data-campaign-cover="${escape(item.id)}" alt="">
          <button type="button" class="button pin-campaign${item.id === favoriteId ? ' pinned' : ''}" data-favorite="${item.id}" aria-pressed="${item.id === favoriteId}" aria-label="Избранное: ${escape(item.name)}" title="Избранное">★</button>
          <div class="campaign-copy">
            <h3>${escape(item.name)}</h3>
            ${item.description ? `<p>${escape(item.description)}</p>` : ''}
            <div class="campaign-card-actions">
              <button type="button" class="button" data-pick="${item.id}" aria-label="Выбрать кампанию: ${escape(item.name)}"${item.id === campaign?.id ? ' aria-current="true"' : ''}>
                ${item.id === campaign?.id ? 'Выбрана' : 'Выбрать кампанию'} ${glyph(item.id === campaign?.id ? 'check' : 'arrow')}
              </button>
              ${cardButton('campaign', item, 'Карточка кампании')}
            </div>
          </div>
        </article>`).join('') : '<div class="home-empty"><h3>В этом сеттинге пока нет кампаний</h3><p class="caption">Создайте первую кампанию, чтобы открыть игровые режимы.</p></div>'}
      </div>
    </div>` : ''}
  </section>`;
}
