import { encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { browseBestiary, freshFilters } from '../bestiary/facets.mjs';
import { creatureXp, hasCombatStats } from '../bestiary/model.mjs';
import { sourceName, ttgPreview } from '../bestiary/view.mjs';
import { tagKey } from '../../state/tags.mjs';
import { withTtgPortrait } from '../../renderer/ui/portrait.mjs';
import { searchPriority } from '../search/preferences.mjs';

const visibleLimit = 6;

export function encounterPicker(bestiary, reference, add, getDraft, isBusy) {
  let online = false;
  let query = '';
  let timer;
  let revision = 0;
  let root;
  let matches = new Map();
  const pending = new Map();
  const cache = new Map();

  const fields = () => `<label class="monster-field">Найти монстра
      <input type="search" data-quick-query value="${encode(query)}" maxlength="120" placeholder="Название или тег" autocomplete="off"></label>
    <div class="encounter-search-tools"><label><input type="checkbox" role="switch" data-quick-online ${online ? 'checked' : ''}>
      Искать также в TTG Club</label><button class="button" type="button" data-enc-bestiary>Фильтры бестиария</button></div>
    <div data-quick-local></div>
    <p class="caption" data-quick-status role="status"></p><div data-quick-remote></div>`;

  const facts = block => [sourceName(block), block.cr ? `ПО ${block.cr}` : 'ПО —',
    creatureXp(block) != null ? `${creatureXp(block)} XP` : 'XP —'].join(' · ');

  function visible(cards) {
    const key = tagKey(query);
    const exact = card => tagKey(card.name) === key || tagKey(card.originalName ?? '') === key;
    const preferred = searchPriority('monsters');
    return cards.sort((a, b) => Number(b.source === preferred) - Number(a.source === preferred) ||
      Number(exact(b)) - Number(exact(a))).slice(0, visibleLimit);
  }

  function rows(selector, cards) {
    const box = root.querySelector(selector);
    for (const card of cards) matches.set(card.id, card);
    box.innerHTML = cards.map(block => `<div class="encounter-match" data-quick-id="${encode(block.id)}">
      <div><strong title="${encode(block.originalName || block.name)}">${encode(block.name)}</strong>
        <p data-quick-facts class="caption">${encode(facts(cache.get(block.id) ?? block))}</p>
        <p data-quick-count class="caption" hidden></p>
        <p data-quick-row-status class="caption" role="status" hidden></p></div>
      <button class="button icon-button" type="button" data-quick-open title="Статблок"
        aria-label="Статблок: ${encode(block.name)}">${icon('book')}</button>
      <button class="button primary icon-button" type="button" data-quick-add title="Добавить"
        aria-label="Добавить ${encode(block.name)}">${icon('plus')}</button>
    </div>`).join('');
    refreshCounts();
  }

  function refreshCounts() {
    if (!root?.isConnected) return;
    const groups = getDraft()?.groups ?? [];
    for (const row of root.querySelectorAll('[data-quick-id]')) {
      const quantity = groups.find(group => group.side === 'enemy' && group.block.id === row.dataset.quickId)?.quantity;
      const count = row.querySelector('[data-quick-count]');
      count.textContent = quantity ? `В составе: ${quantity}` : '';
      count.hidden = !quantity;
    }
  }

  function remoteStatus(message, retry = false) {
    const status = root.querySelector('[data-quick-status]');
    status.textContent = message;
    if (retry) status.insertAdjacentHTML('beforeend', ' <button class="button" type="button" data-quick-retry>Повторить поиск</button>');
  }

  async function details(block) {
    if (!block.preview) return block;
    if (cache.has(block.id)) return cache.get(block.id);
    if (pending.has(block.id)) return pending.get(block.id);
    const request = reference({ type: 'detail', category: 'bestiary', slug: block.slug, purpose: 'encounter' })
      .then(async result => {
        if (!result?.creature) throw new Error('Не удалось получить статблок. Повторите.');
        const creature = await withTtgPortrait(result.creature);
        if (cache.size >= 24) cache.delete(cache.keys().next().value);
        cache.set(block.id, creature);
        return creature;
      }).finally(() => pending.delete(block.id));
    pending.set(block.id, request);
    return request;
  }

  async function searchRemote(generation) {
    try {
      const result = await reference({ type: 'list', category: 'bestiary', page: 0,
        query, source: '', purpose: 'encounter' });
      if (!result || generation !== revision || !root.isConnected) return;
      const remote = visible(result.entries.map(item => ttgPreview(item)));
      rows('[data-quick-remote]', remote);
      if (remote.length && searchPriority('monsters') === 'ttg') {
        root.querySelector('[data-quick-remote]').insertAdjacentHTML('afterbegin','<p class="caption">TTG Club · приоритетный источник</p>');
      }
      remoteStatus(remote.length ? (result.entries.length > visibleLimit || result.hasNext ? 'Уточните имя, чтобы сузить результаты TTG Club.' : '') :
        'В TTG Club ничего не найдено.');
    } catch (issue) {
      if (generation === revision && root.isConnected) remoteStatus(ipcMessage(issue), true);
    }
  }

  function update(delay = 350) {
    clearTimeout(timer);
    const generation = ++revision;
    matches = new Map();
    rows('[data-quick-remote]', []);
    const text = query.trim();
    const local = text ? browseBestiary([...bestiary.local(), ...bestiary.srd], { ...freshFilters(), query: text }).matches : [];
    rows('[data-quick-local]', visible(local));
    const localBox = root.querySelector('[data-quick-local]');
    const remoteBox = root.querySelector('[data-quick-remote]');
    const remoteFirst = online && searchPriority('monsters') === 'ttg';
    if (remoteFirst) remoteBox.after(localBox);
    else root.querySelector('[data-quick-status]').before(localBox);
    if (!text || !local.length) localBox.innerHTML = `<p class="caption">${text ? 'Локальных совпадений нет.' : 'Введите имя монстра.'}</p>`;
    else {
      if (searchPriority('monsters') === 'ttg') localBox.insertAdjacentHTML('afterbegin','<p class="caption">Локальные результаты</p>');
      if (local.length > visibleLimit) localBox.insertAdjacentHTML('beforeend', '<p class="caption">Уточните имя, чтобы сузить локальные результаты.</p>');
    }
    remoteStatus(online && text.length >= 2 ? 'Ищем в TTG Club…' : '');
    reference({ type: 'cancel', scope: 'encounter:list' }).catch(() => {});
    if (online && text.length >= 2) timer = setTimeout(() => searchRemote(generation), delay);
  }

  async function onClick(event) {
    const button = event.target.closest('button');
    if (!button || isBusy()) return;
    if (button.hasAttribute('data-quick-retry')) { update(0); return; }
    const row = button.closest('[data-quick-id]');
    const block = matches.get(row?.dataset.quickId);
    if (!block) return;
    const draft = getDraft();
    const stored = draft?.groups.find(group => group.block.id === block.id)?.block;
    if (button.hasAttribute('data-quick-open')) {
      bestiary.openResult(stored ?? cache.get(block.id) ?? block, button);
      return;
    }
    if (button.getAttribute('aria-disabled') === 'true') return;
    const status = row.querySelector('[data-quick-row-status]');
    try {
      if (block.preview && !stored && !cache.has(block.id)) {
        button.setAttribute('aria-disabled', 'true');
        status.hidden = false;
        status.textContent = 'Загрузка статблока…';
      }
      const creature = stored ?? await details(block);
      if (draft !== getDraft()) return;
      if (creature.preview || !hasCombatStats(creature)) throw new Error('Статблок неполный. Для боя нужны подтверждённые характеристики.');
      add(creature);
      row.querySelector('[data-quick-facts]').textContent = facts(creature);
      status.hidden = true;
    } catch (issue) {
      status.textContent = ipcMessage(issue);
      status.hidden = false;
    } finally { button.removeAttribute('aria-disabled'); }
  }

  return {
    fields,
    refreshCounts,
    mount(element) {
      root = element;
      root.addEventListener('input', event => {
        if (event.target.hasAttribute('data-quick-query')) { query = event.target.value; update(); }
      });
      root.addEventListener('change', event => {
        if (event.target.hasAttribute('data-quick-online')) { online = event.target.checked; update(0); }
      });
      root.addEventListener('keydown', event => {
        if (event.key === 'Enter' && event.target.hasAttribute('data-quick-query')) event.preventDefault();
      });
      root.addEventListener('click', onClick);
      update();
    },
    reset() { query = ''; revision++; clearTimeout(timer); }
  };
}
