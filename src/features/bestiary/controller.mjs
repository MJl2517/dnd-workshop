import {monsterBrief,review} from './codex-ui.mjs';
import {generatorButton} from '../generators/button.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { loadPortraits } from '../../renderer/ui/portrait.mjs';
import { setupTagPicker, tagPickerFields } from '../../renderer/ui/tag-picker.mjs';
import { knownTags, tagKey } from '../../state/tags.mjs';
import { selection } from '../campaigns/context.mjs';
import { abilityNames, creatureXp, hasCombatStats, localBestiary } from './model.mjs';
import { browseBestiary, facetOptions, freshFilters, sortBestiary } from './facets.mjs';
import { activeFilterChips, bestiaryFilters, facetFields } from './facet-view.mjs';
import { validSlug } from '../reference/catalog.mjs';
import { creatureFields, creatureList, statBlock, ttgPreview } from './view.mjs';
import { bestiaryRequest } from './ttg-filters.mjs';
import { srd } from './srd-data.mjs';

const displayStep = 24;
const onlineKey = 'workshop.bestiary.ttg';
const sourceKey = 'workshop.bestiary.source';
const sourceNames = { srd: 'Встроенный SRD', homebrew: 'Хоумбрю сеттинга', ttg: 'TTG Club' };
export const bestiaryScrollRoot = surface => document.body.classList.contains('has-work-timer') ? surface : document.scrollingElement;
const browserState = () => ({ filters: { ...freshFilters(), sort: 'cr-up' }, visible: displayStep,
  remotePage: 0, remote: [], next: true, error: '', loading: false, note: '' });

export function setupBestiary({ getState, entry, change, reference, showPage, hidePage, surface }) {
  const page = $('#bestiary');
  const content = $('#bestiary-content');
  const title = $('#bestiary-title');
  const back = $('#bestiary-back');
  let regular = browserState();
  let browser = regular;
  let settingId;
  let picker;
  let matches = [];
  let options;
  let selected;
  let listScroll = 0;
  let revision = 0;
  let pending;
  let debounce;
  let metadata;
  let metadataPromise;
  let metadataError = '';
  let allowed = localStorage.getItem(onlineKey) === '1';
  let source = localStorage.getItem(sourceKey) ?? (allowed ? 'ttg' : 'srd');
  if (!Object.hasOwn(sourceNames, source)) source = 'srd';
  let metadataRevision = 0;
  const online = () => source === 'ttg' && allowed;
  let lastScroll = 0;
  let moreLocal = false;
  let moreRemote = false;
  const context = () => selection(getState());
  const cards = () => source === 'srd' ? srd : source === 'homebrew' ? localBestiary(getState()) : [];
  const hasList = () => !page.hidden && !selected && !!content.querySelector('[data-monster-results]');
  const scroller = () => bestiaryScrollRoot(surface);

  function cancelPending() {
    revision++;
    clearTimeout(debounce);
    browser.loading = false;
    if (pending) reference({ type: 'cancel', scope: pending }).catch(() => {});
    pending = undefined;
  }

  function drawFacets() {
    options = facetOptions(cards(), online() ? metadata?.options : undefined);
    for (const [key, values] of Object.entries(options)) {
      const area = content.querySelector(`[data-facet="${key}"] [data-facet-options]`);
      if (area) area.innerHTML = facetFields(key, values, browser.filters.facets[key]);
    }
  }

  function draw() {
    const root = content.querySelector('[data-monster-results]');
    if (!root) return;
    const filters = browser.filters;
    const catalogue = cards();
    const { matches: local, rangeError } = browseBestiary(catalogue, filters, picker?.remaining);
    const visibleRemote = filters.fit && picker?.remaining != null ? browser.remote.filter(block =>
      creatureXp(block) !== null && creatureXp(block) <= picker.remaining) : browser.remote;
    const catalogueMatches = sortBestiary(source === 'ttg' ? visibleRemote : local, filters.sort, source === 'ttg');
    matches = catalogueMatches.slice(0, browser.visible);
    moreLocal = matches.length < catalogueMatches.length;
    moreRemote = online() && browser.next && !browser.error && !browser.note && !rangeError;
    const error = content.querySelector('[data-facets-error]');
    error.textContent = rangeError ?? '';
    error.hidden = !rangeError;
    const chips = content.querySelector('[data-bestiary-active]');
    chips.innerHTML = activeFilterChips(filters, options);
    chips.hidden = !chips.childElementCount;
    for (const row of content.querySelectorAll('[data-facet]')) {
      const keys = filters.facets[row.dataset.facet];
      row.querySelector('[data-facet-count]').textContent = keys.size || '';
      for (const field of row.querySelectorAll('[data-facet-value]')) field.checked = keys.has(field.dataset.facetValue);
    }
    const label = content.querySelector('[data-monster-count]');
    label.textContent = source === 'ttg' ? `Загружено из TTG Club: ${visibleRemote.length}` :
      `Найдено: ${local.length} из ${catalogue.length}`;
    const unavailable = source === 'ttg' && (!allowed || browser.error);
    root.innerHTML = matches.length ? creatureList(matches, filters.sort, picker) : browser.loading
      ? '' : `<div class="panel bestiary-empty"><h2>${unavailable ? 'Каталог TTG Club недоступен' :
        rangeError ? 'Проверьте диапазон ПО' : 'Совпадений нет'}</h2>
        <p class="caption">${unavailable ? 'Включите TTG Club или выберите «Встроенный SRD» либо «Хоумбрю сеттинга».' :
          'Измените запрос или снимите один из фильтров.'}</p></div>`;
    const status = content.querySelector('[data-bestiary-status]');
    status.textContent = online() ? [browser.loading ? 'Загрузка списка TTG Club…' : browser.note,
      browser.error && `Список TTG Club: ${browser.error}`,
      metadataError && `Фильтры TTG Club: ${metadataError}`].filter(Boolean).join(' ') :
      source === 'ttg' ? 'Сетевые запросы к TTG Club выключены.' : '';
    const retry = content.querySelector('[data-bestiary-retry]');
    retry.hidden = !(online() && (browser.error || metadataError));
    const more = content.querySelector('[data-bestiary-more]');
    more.hidden = !(moreLocal || moreRemote);
    more.disabled = browser.loading;
    loadPortraits(root);
  }

  function showList({ focus = false, restore = false } = {}) {
    selected = null;
    const filters = browser.filters;
    const setting = context().setting;
    title.textContent = picker ? 'Подбор для энкаунтера' : 'Бестиарий';
    back.textContent = picker?.returnLabel ?? 'Вернуться';
    content.innerHTML = `<div class="monster-toolbar">
      <div class="actions" role="group" aria-label="Источник каталога">${Object.entries(sourceNames).map(([key, name]) =>
        `<button class="button ${source === key ? 'primary' : ''}" type="button" data-bestiary-source="${key}" aria-pressed="${source === key}">${name}</button>`).join('')}</div>
      ${setting && !picker ? `<div class="actions"><button type="button" class="button" data-monster-codex>✦ Через Codex</button><button class="button primary" type="button" data-monster-create>${icon('plus')}Создать хоумбрю</button></div>` : ''}
      </div>
      ${source === 'ttg' ? `<label class="bestiary-online"><input type="checkbox" role="switch" data-bestiary-online ${allowed ? 'checked' : ''}> Разрешить запросы к TTG Club</label>` : ''}
      ${source === 'homebrew' && setting ? `<p class="caption bestiary-scope">Хоумбрю сеттинга «${encode(setting.name)}»</p>` : ''}
      <div class="bestiary-layout">
        ${bestiaryFilters(filters, picker?.remaining)}
        <section class="bestiary-results" aria-label="Статблоки">
          <form class="monster-filters">
            <label>Имя, тип или тег<input type="search" data-monster-search maxlength="120" value="${encode(filters.query)}" autocomplete="off"></label>
            <label>Сортировка<select data-monster-sort>
              <option value="name" ${filters.sort === 'name' ? 'selected' : ''}>По названию</option>
              <option value="cr-up" ${filters.sort === 'cr-up' ? 'selected' : ''}>ПО по возрастанию</option>
              ${source === 'ttg' ? '' : `<option value="cr-down" ${filters.sort === 'cr-down' ? 'selected' : ''}>ПО по убыванию</option>`}
            </select></label>
          </form>
          <div class="actions bestiary-chips" data-bestiary-active aria-label="Активные фильтры" hidden></div>
          <p class="caption bestiary-count" data-monster-count role="status"></p>
          ${online() ? '<p class="caption bestiary-ttg-note">Размер, среду и версию SRD отбирает сервер TTG. Короткий список может не содержать этих полей.</p>' : ''}
          <div data-monster-results></div>
          <div class="bestiary-pagination">
            <p class="caption" data-bestiary-status role="status"></p>
            <button type="button" class="button" data-bestiary-retry hidden>Повторить загрузку TTG</button>
            <button type="button" class="button" data-bestiary-more hidden>Показать ещё</button>
          </div>
        </section>
      </div>
      <details class="monster-license"><summary>Источники и лицензия SRD</summary>
        <p>This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC,
        available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
        International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.</p>
        <p class="caption">Статблоки SRD преобразованы из PDF. Добавлены русские теги. Среды обитания в поставляемых блоках SRD не указаны.</p>
      </details>`;
    drawFacets();
    draw();
    if (restore) scroller().scrollTop = listScroll;
    lastScroll = scroller().scrollTop;
    if (focus) content.querySelector('[data-monster-search]').focus({ preventScroll: true });
    if (online()) {
      loadMetadata();
      if (!browser.remotePage && !browser.error && browser.next) queueRemote(0);
    }
  }

  function loadMetadata() {
    if (metadata || metadataPromise || !online()) return;
    const request = metadataRevision;
    metadataError = '';
    metadataPromise = reference({ type: 'filters', category: 'bestiary' }).then(result => {
      if (!result || request !== metadataRevision || !online()) return;
      metadata = result;
      if (!hasList()) return;
      drawFacets();
      draw();
      if (!browser.remotePage && browser.note && browser.next) queueRemote(0);
    }).catch(issue => {
      if (request !== metadataRevision) return;
      metadataError = ipcMessage(issue);
      if (hasList()) draw();
    }).finally(() => { if (request === metadataRevision) metadataPromise = null; });
  }

  function queueRemote(delay) {
    clearTimeout(debounce);
    if (online() && hasList()) debounce = setTimeout(loadRemote, delay);
  }

  async function loadRemote() {
    if (!online() || !hasList() || browser.loading || !browser.next) return;
    const { criteria, waitingForMetadata, localOnly, skip } = bestiaryRequest(browser.filters, metadata);
    if (!criteria) {
      browser.next = !skip && !localOnly;
      browser.note = waitingForMetadata ? 'Для поиска TTG с фильтрами нужны параметры сервиса.' :
        localOnly ? 'Выбранный фильтр доступен только в локальном каталоге.' : '';
      draw();
      return;
    }
    const request = revision;
    pending = 'bestiary:list';
    browser.loading = true;
    browser.error = '';
    browser.note = '';
    content.querySelector('[data-bestiary-status]').textContent = 'Загрузка списка TTG Club…';
    try {
      const result = await reference({ type: 'list', category: 'bestiary', page: browser.remotePage,
        purpose: 'bestiary', query: browser.filters.query, source: '', criteria });
      if (!result || request !== revision) return;
      const byId = new Map(browser.remote.map(item => [item.id, item]));
      for (const item of result.entries) {
        const preview = ttgPreview(item, criteria.srdVersion);
        if (!byId.has(preview.id)) byId.set(preview.id, preview);
      }
      if (byId.size === browser.remote.length && result.hasNext) throw new Error('Получена повторяющаяся страница TTG.');
      browser.remote = [...byId.values()];
      browser.remotePage++;
      browser.next = result.hasNext;
    } catch (issue) {
      if (request === revision) browser.error = ipcMessage(issue);
    } finally {
      if (request === revision) {
        pending = undefined;
        browser.loading = false;
        draw();
      }
    }
  }

  async function detail(block, preserveScroll = false) {
    if (!block) return;
    if (!preserveScroll) listScroll = scroller().scrollTop;
    cancelPending();
    selected = block;
    const request = revision;
    title.textContent = block.name;
    scroller().scrollTop = 0;
    title.focus({ preventScroll: true });
    if (block.slug && block.preview) {
      pending = 'bestiary:detail';
      content.innerHTML = '<button class="button" type="button" data-monster-back>К списку</button><p class="caption">Загрузка статблока…</p>';
      try {
        const result = await reference({ type: 'detail', category: 'bestiary', purpose: 'bestiary', slug: block.slug });
        if (!result || request !== revision) return;
        block = selected = result.creature;
        browser.remote = browser.remote.map(item => item.id === block.id ? block : item);
      } catch (issue) {
        if (request === revision) content.insertAdjacentHTML('beforeend', `<p class="inline-error">Статблок TTG Club: ${encode(ipcMessage(issue))}</p>
          <button type="button" class="button" data-monster-retry>Повторить</button>`);
        return;
      } finally { if (request === revision) pending = undefined; }
    }
    const slug = block.slug || (block.id?.startsWith('ttg:') ? block.id.slice(4) : '');
    if (block.source === 'ttg' && validSlug(slug)) selected = { ...block, slug };
    const canUse = !block.preview && hasCombatStats(block);
    content.innerHTML = `<div class="actions monster-detail-actions">
      <button class="button" type="button" data-monster-back>К списку</button>
      ${picker && canUse ? '<button class="button primary" type="button" data-monster-add>Добавить в состав</button>' : ''}
      ${block.source==='homebrew'&&!picker?generatorButton('monster',block.id):''}
      ${block.source === 'homebrew' && !picker ? '<button class="button" type="button" data-monster-edit>Редактировать</button>' : ''}
      ${canUse && context().setting && !picker ? '<button class="button" type="button" data-monster-copy>Создать копию как хоумбрю</button>' : ''}
      ${block.source === 'ttg' && validSlug(slug) && !block.marks ? `<button class="button" type="button" data-ttg-kind="bestiary" data-ttg-slug="${slug}" data-ttg-title="${encode(block.name)}">Актуальный статблок TTG</button>` : ''}
      ${block.source === 'ttg' && validSlug(slug) ? '<button class="button" type="button" data-monster-site>Открыть на TTG Club</button>' : ''}
      </div><div class="panel bestiary-stat-panel">${block.preview ? '<p class="side-note">TTG Club вернул неполные данные. Карточка доступна для чтения.</p>' : ''}
      ${statBlock(block)}</div>`;
    loadPortraits(content);
  }

  function edit(block, copy = false, draft, art) {
    const { setting } = context();
    if (!setting) return;
    const target = block && !copy && !draft ? block.id : null;
    const fields = copy ? { ...block, name: `${block.name.slice(0, 110)} (копия)` } : block;
    entry.open({
      title: copy ? 'Копия статблока' : target ? 'Редактировать статблок' : 'Новый статблок',
      context: setting.name, wideLayout: true, fields: (draft?review(draft):'')+creatureFields(fields),
      caption: 'Сохранить в сеттинге',
      leadingAction: target ? '<button class="button danger" type="button" data-monster-delete>Удалить…</button>' : '',
      submit(values) {
        if (!tags.confirm()) return;
        const fields = Object.fromEntries(values);
        const numeric = new Set([...abilityNames, 'armor', 'hp', 'initiativeMod', 'initiativeScore', 'xp']);
        for (const key of numeric) fields[key] = fields[key] === '' ? null : Number(fields[key]);
        fields.abilities = Object.fromEntries(abilityNames.map(key => [key, fields[key]]));
        fields.tags = tags.tags().join(', ');
        change({ type: 'save-creature', settingId: setting.id, id: target, fields, from: copy ? block.id : undefined }, id => {
          entry.close();
          const saved = localBestiary(getState()).find(item => item.id === id);
          if (saved && !page.hidden) {
            if (!picker && source !== 'homebrew') {
              switchSource('homebrew', true);
              listScroll = 0;
            }
            detail(saved, true);
          }
        });
      }
    });
    $('#monster-tags-host').innerHTML = tagPickerFields('monster-edit-tags', 'Теги статблока');
    const tags = setupTagPicker('monster-edit-tags', knownTags([...srd, ...localBestiary(getState())]), {
      create: true, initial: fields?.tags
    });
    loadPortraits($('#entry-form'));
    if(art){
      const button=$('#entry-form [data-generate-art]');
      button.dataset.monsterBrief=art;
      button.click();
    }
    $('[data-monster-delete]')?.addEventListener('click', () => entry.open({
      title: 'Удалить локальный статблок?', context: block.name, caption: 'Удалить статблок', danger: true,
      fields: '<p>Сохранённые энкаунтеры и бои сохранят свои копии.</p>',
      submit: () => change({ type: 'remove-creature', settingId: setting.id, id: target }, () => {
        entry.close(); showList({ focus: true });
      })
    }));
  }

  async function pick(block, button) {
    if (!picker || !block || button?.getAttribute('aria-disabled') === 'true') return;
    const request = revision;
    const caller = picker;
    const status = button?.closest('.monster-card')?.querySelector('[data-row-error]');
    if (block.preview && block.slug) {
      button?.setAttribute('aria-disabled', 'true');
      if (status) { status.textContent = 'Загрузка статблока…'; status.hidden = false; }
      try {
        const result = await reference({ type: 'detail', category: 'bestiary', purpose: 'bestiary', slug: block.slug });
        if (!result || request !== revision || picker !== caller) return;
        block = result.creature;
      } catch (issue) {
        if (status) status.textContent = `Статблок: ${ipcMessage(issue)}`;
        return;
      } finally { button?.removeAttribute('aria-disabled'); }
    }
    if (block.preview || !hasCombatStats(block)) {
      if (status) { status.textContent = 'TTG вернул неполный статблок. Для боя нужны КД, ОЗ и боевые данные.'; status.hidden = false; }
      return;
    }
    hidePage(true);
    caller.choose(block);
  }

  function updateQuery(delay = 300) {
    cancelPending();
    Object.assign(browser, { visible: displayStep, remote: [], remotePage: 0, next: true, error: '', note: '' });
    draw();
    if (online()) queueRemote(delay);
  }

  function more() {
    if (!hasList() || browser.loading || (!moreLocal && !moreRemote)) return;
    browser.visible += displayStep;
    if (moreLocal) draw();
    if (moreRemote) queueRemote(0);
  }

  function removeChip(button) {
    const key = button.dataset.filterRemove;
    if (Object.hasOwn(browser.filters.facets, key)) browser.filters.facets[key].delete(button.dataset.filterKey);
    else {
      browser.filters[key] = key === 'fit' ? false : '';
      const input = {
        query: '[data-monster-search]', min: '[name=min]', max: '[name=max]', fit: '[data-monster-fit]'
      }[key];
      const field = content.querySelector(input);
      if (key === 'fit') field.checked = false;
      else field.value = '';
    }
    updateQuery();
    const focus = [...content.querySelectorAll('[data-filter-remove]')].find(item => item.dataset.filterRemove === key);
    (focus ?? content.querySelector('[data-monster-search]')).focus({ preventScroll: true });
  }

  content.addEventListener('input', event => {
    const field = event.target;
    if (field.hasAttribute('data-monster-search')) {
      browser.filters.query = field.value;
      updateQuery();
    } else if (field.hasAttribute('data-cr-bound')) {
      browser.filters[field.name] = field.value;
      updateQuery();
    } else if (field.hasAttribute('data-facet-query')) {
      const root = field.closest('[data-facet-options]');
      const query = tagKey(field.value);
      let visible = 0;
      for (const label of root.querySelectorAll('label')) {
        label.hidden = !tagKey(label.textContent).includes(query);
        if (!label.hidden) visible++;
      }
      root.querySelector('[data-facet-empty]').hidden = visible > 0;
    }
  });

  content.addEventListener('change', event => {
    const field = event.target;
    const row = field.closest('[data-facet]');
    if (field.hasAttribute('data-bestiary-online')) {
      allowed = field.checked;
      localStorage.setItem(onlineKey, allowed ? '1' : '0');
      dropMetadataRequest();
      const { filters } = browser;
      cancelPending();
      Object.assign(browser, browserState(), { filters });
      showList();
      content.querySelector('[data-bestiary-online]').focus({ preventScroll: true });
      return;
    }
    if (field.hasAttribute('data-monster-sort')) browser.filters.sort = field.value;
    else if (field.hasAttribute('data-monster-fit')) browser.filters.fit = field.checked;
    else if (row && field.hasAttribute('data-facet-value')) {
      const keys = browser.filters.facets[row.dataset.facet];
      if (field.checked) keys.add(field.dataset.facetValue);
      else keys.delete(field.dataset.facetValue);
    } else return;
    updateQuery(150);
  });

  content.addEventListener('submit', event => {
    if (!event.target.classList.contains('monster-filters')) return;
    event.preventDefault();
    updateQuery(0);
  });

  content.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { monsterOpen, monsterPick, filterRemove, bestiarySource } = button.dataset;
    if (bestiarySource && source !== bestiarySource) switchSource(bestiarySource);
    else if (monsterOpen !== undefined) detail(matches[Number(monsterOpen)]);
    else if (monsterPick !== undefined) pick(matches[Number(monsterPick)], button);
    else if (filterRemove) removeChip(button);
    else if (button.hasAttribute('data-facets-clear')) {
      cancelPending();
      Object.assign(browser, browserState());
      showList({ focus: true });
    } else if (button.hasAttribute('data-bestiary-more')) more();
    else if (button.hasAttribute('data-bestiary-retry')) {
      if (metadataError) loadMetadata();
      if (browser.error) queueRemote(0);
    }
    else if (button.hasAttribute('data-monster-retry')) detail(selected, true);
    else if (button.hasAttribute('data-monster-back')) { cancelPending(); showList({ focus: true, restore: true }); }
    else if (button.hasAttribute('data-monster-add')) pick(selected);
    else if (button.hasAttribute('data-monster-codex')){
      const id=context().setting.id;
      monsterBrief((draft,art)=>{
        if(context().setting?.id===id)edit(draft.block,false,draft,art);
      });
    }
    else if (button.hasAttribute('data-monster-create')) edit();
    else if (button.hasAttribute('data-monster-edit')) edit(selected);
    else if (button.hasAttribute('data-monster-copy')) edit(selected, true);
    else if (button.hasAttribute('data-monster-site')) reference({ type: 'website', category: 'bestiary', slug: selected.slug })
      .catch(error => content.insertAdjacentHTML('afterbegin', `<p class="inline-error">${encode(ipcMessage(error))}</p>`));
  });

  function switchSource(value, detailOnly = false) {
    const { query } = browser.filters;
    cancelPending();
    dropMetadataRequest();
    source = value;
    localStorage.setItem(sourceKey, source);
    listScroll = 0;
    Object.assign(browser, browserState());
    browser.filters.query = query;
    scroller().scrollTop = 0;
    if (!detailOnly) {
      showList();
      content.querySelector(`[data-bestiary-source="${source}"]`).focus({ preventScroll: true });
    }
  }

  function dropMetadataRequest() {
    metadataRevision++;
    metadataPromise = null;
    metadataError = '';
    reference({ type: 'cancel', scope: 'bestiary:filters' }).catch(() => {});
  }

  function followScroll() {
    const previous = lastScroll;
    lastScroll = scroller().scrollTop;
    if (lastScroll <= previous || !hasList()) return;
    const edge = content.querySelector('.bestiary-pagination').getBoundingClientRect();
    if (edge.top < Math.min(innerHeight, surface.getBoundingClientRect().bottom) + 150) more();
  }
  surface.addEventListener('scroll', followScroll, { passive: true });
  window.addEventListener('scroll', followScroll, { passive: true });

  function open(trigger, options = {}) {
    if (!getState() || !showPage(trigger)) return false;
    cancelPending();
    const setting = context().setting?.id;
    if (settingId !== setting) { settingId = setting; regular = browserState(); }
    picker = options.choose ? options : undefined;
    browser = picker ? browserState() : regular;
    showList({ focus: true });
    return true;
  }

  $('#bestiary-open').addEventListener('click', event => open(event.currentTarget));
  back.addEventListener('click', () => hidePage(true));
  return {
    open, srd, local: () => localBestiary(getState()),
    openResult(block, trigger) { if (open(trigger)) detail(block); },
    leave() { cancelPending(); picker = undefined; }
  };
}
