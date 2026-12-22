import { $, encode, ipcMessage } from '../../renderer/ui/markup.mjs';
import { tagKey } from '../../state/tags.mjs';
import { localRules, searchPriority } from '../search/preferences.mjs';
import { categories, validSlug } from './catalog.mjs';
import { entryButtons, renderEntry, sourceOptions } from './view.mjs';

export function setupReference(api, getState) {
  const dialog = $('#reference');
  const list = $('#reference-list');
  const detail = $('#reference-detail');
  const filters = $('#reference-filters');
  const queryInput = $('#reference-query');
  const sources = $('#reference-source');
  const results = $('#reference-results');
  const categoryNav = $('#reference-categories');
  const listStatus = $('#reference-list-status');
  const listRetry = $('#reference-list-retry');
  const detailStatus = $('#reference-detail-status');
  const detailRetry = $('#reference-detail-retry');
  const pageNumber = $('#reference-page');
  const back = $('#reference-back');
  const previous = $('#reference-previous');
  const next = $('#reference-next');
  const remote = $('#reference-remote');
  const rules = $('#reference-local-rules');
  const networkLabel = $('#reference-rules-network');
  const network = networkLabel.querySelector('input');
  let category = 'magic-items';
  let query = '';
  let page = 0;
  let entries = [];
  let loaded = false;
  let listRevision = 0;
  let detailRevision = 0;
  let active;
  let returnToList;
  let scrollAtEntry;
  let fromSearch;
  const trail = [];
  const body = $('#reference-detail-body');
  const source = $('#reference-detail-source');
  const heading = $('#reference-detail-title');

  categoryNav.innerHTML = Object.entries(categories).map(([key, label]) =>
    `<button type="button" class="button" data-reference-category="${key}">${label}</button>`).join('');
  sourceOptions(sources, []);

  function cancel(scope) {
    api({ type: 'cancel', scope }).catch(() => {});
  }

  function drawLocalRules() {
    const active = category === 'glossary';
    networkLabel.hidden = !active;
    rules.hidden = !active;
    remote.hidden = active && !network.checked;
    sources.disabled = remote.hidden;
    if (!active || !getState()) return;
    const preferred = searchPriority('rules') === 'local';
    if (preferred) remote.before(rules);
    else remote.after(rules);
    const term = tagKey(query);
    const list = localRules(getState()).filter(rule => tagKey(rule.name + ' ' + rule.text).includes(term));
    rules.innerHTML = `<h3>${preferred ? 'Локальные правила' : 'Локальные правила · дополнительный источник'}</h3>
      ${list.slice(0, 20).map(rule => `<details class="chronicle-card"><summary>${encode(rule.name)} · ${encode(rule.source)}</summary>
        <p class="chronicle-text">${encode(rule.text)}</p></details>`).join('') || '<p class="caption">Подходящих правил сеттинга и кампании пока нет.</p>'}
      ${list.length > 20 ? '<p class="caption">Уточните запрос, чтобы увидеть больше совпадений.</p>' : ''}`;
  }

  async function loadList() {
    const revision = ++listRevision;
    loaded = false;
    listStatus.textContent = 'Загрузка списка…';
    listRetry.hidden = true;
    for (const button of categoryNav.querySelectorAll('button')) {
      if (button.dataset.referenceCategory === category) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    results.innerHTML = '';
    pageNumber.textContent = `Страница ${page + 1}`;
    previous.disabled = page === 0;
    next.disabled = true;
    drawLocalRules();
    if (remote.hidden) {
      cancel('list');
      listStatus.textContent = '';
      return;
    }
    try {
      const answer = await api({ type: 'list', category, page, source: sources.value, query });
      if (revision !== listRevision || !answer) return;
      entries = answer.entries;
      results.innerHTML = entryButtons(entries, 'reference-result');
      results.scrollTop = 0;
      sourceOptions(sources, entries);
      next.disabled = !answer.hasNext;
      listStatus.textContent = entries.length ? '' : 'На этой странице ничего не найдено.';
      loaded = true;
    } catch (error) {
      if (revision !== listRevision) return;
      listStatus.textContent = ipcMessage(error);
      listRetry.hidden = false;
    }
  }

  function changePage(value) {
    page = value;
    loadList();
  }

  categoryNav.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.dataset.referenceCategory === category) return;
    category = button.dataset.referenceCategory;
    changePage(0);
  });
  filters.addEventListener('submit', event => {
    event.preventDefault();
    query = queryInput.value.trim();
    changePage(0);
  });
  sources.addEventListener('change', () => changePage(0));
  previous.addEventListener('click', () => changePage(page - 1));
  next.addEventListener('click', () => changePage(page + 1));
  listRetry.addEventListener('click', loadList);
  network.addEventListener('change', () => changePage(0));

  function showList() {
    active = null;
    ++detailRevision;
    cancel('detail');
    detail.hidden = true;
    list.hidden = false;
  }

  $('#reference-open').addEventListener('click', () => {
    fromSearch = null;
    showList();
    dialog.showModal();
    if (!loaded) loadList();
    else drawLocalRules();
    queryInput.focus();
  });

  async function loadDetail() {
    const item = active;
    const revision = ++detailRevision;
    detailRetry.hidden = true;
    detailStatus.textContent = 'Загрузка карточки…';
    body.innerHTML = '';
    try {
      const response = await api({ type: 'detail', category: item.type, slug: item.slug });
      if (revision !== detailRevision || !response) return;
      detailStatus.textContent = '';
      heading.textContent = response.title;
      source.textContent = [response.english, response.source, response.sourceTitle].filter(Boolean).join(' · ');
      body.innerHTML = renderEntry(response);
    } catch (error) {
      if (revision !== detailRevision) return;
      detailStatus.textContent = ipcMessage(error);
      detailRetry.hidden = false;
    }
  }

  function openDetail(item, trigger) {
    if (!item) return;
    trail.length = 0;
    fromSearch = dialog.open ? null : trigger;
    returnToList = dialog.open ? trigger : null;
    scrollAtEntry = { results: results.scrollTop, dialog: dialog.scrollTop };
    active = item;
    list.hidden = true;
    detail.hidden = false;
    back.hidden = !returnToList;
    back.textContent = 'К списку';
    heading.textContent = item.title;
    source.textContent = [item.english, item.source, item.sourceTitle].filter(Boolean).join(' · ');
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    heading.focus();
    loadDetail();
  }

  results.addEventListener('click', event => {
    const button = event.target.closest('[data-reference-result]');
    if (button) openDetail(entries[button.dataset.referenceResult], button);
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-ttg-kind]');
    if (!link) return;
    const {ttgKind:type, ttgSlug:slug} = link.dataset;
    if (!['spells','glossary','bestiary'].includes(type) || !validSlug(slug)) return;
    const item = { type, slug, title: link.dataset.ttgTitle || link.textContent };
    if (!dialog.open) return openDetail(item, link);
    if (!active) return;
    trail.push({active, link, nodes: [...body.childNodes], title: heading.textContent,
      source: source.textContent, scroll: dialog.scrollTop});
    if (trail.length > 12) trail.shift();
    active = item;
    back.hidden = false;
    back.textContent = 'Назад';
    heading.textContent = item.title;
    source.textContent = '';
    dialog.scrollTop = 0;
    heading.focus();
    loadDetail();
  });
  function goBack() {
    if (trail.length) {
      ++detailRevision;
      cancel('detail');
      const prev = trail.pop();
      active = prev.active;
      heading.textContent = prev.title;
      source.textContent = prev.source;
      body.replaceChildren(...prev.nodes);
      detailStatus.textContent = '';
      detailRetry.hidden = true;
      back.hidden = !trail.length && !returnToList;
      back.textContent = trail.length ? 'Назад' : 'К списку';
      dialog.scrollTop = prev.scroll;
      prev.link.focus({preventScroll:true});
      return;
    }
    const trigger = returnToList;
    showList();
    dialog.scrollTop = scrollAtEntry.dialog;
    results.scrollTop = scrollAtEntry.results;
    returnToList = null;
    trigger?.focus({ preventScroll: true });
  }
  back.addEventListener('click', goBack);
  dialog.addEventListener('cancel', event => {
    if (!active || (!returnToList && !trail.length)) return;
    event.preventDefault();
    goBack();
  });
  dialog.addEventListener('close', () => {
    ++listRevision;
    trail.length = 0;
    cancel('list');
    showList();
    fromSearch?.focus({ preventScroll: true });
    fromSearch = null;
    returnToList = null;
  });
  detailRetry.addEventListener('click', loadDetail);
  $('#reference-site').addEventListener('click', async () => {
    if (!active) return;
    try {
      await api({ type: 'website', category: active.type, slug: active.slug });
    } catch (error) {
      if (active) detailStatus.textContent = ipcMessage(error);
    }
  });
  return openDetail;
}
