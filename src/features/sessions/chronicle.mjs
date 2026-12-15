import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { knownTags, tagKey } from '../../state/tags.mjs';
import { setupTagPicker, tagPickerFields } from '../../renderer/ui/tag-picker.mjs';
import { holdToConfirm } from '../../renderer/ui/hold-to-confirm.mjs';
import { renderProse } from '../reputation/prose.mjs';
import { chronicleKey, chronicleRecords, chronicleTags } from './chronicle-records.mjs';
import { scopeStats, today } from './statistics.mjs';
import { chronicleDraft } from './chronicle-draft.mjs';
import { setupChronicleTags } from './chronicle-tags.mjs';

const link = item => `<a href="#${encode(chronicleKey(item))}" data-chronicle-ref>${encode(item.title)}</a>`;
const preview = item => item.happened || item.planned || '';
const label = item => item.number === 0 ? 'Нулевая сессия' : item.number == null ? 'Сессия' : '#' + item.number;
const statusNames = { plan: 'В планах', done: 'Проведена' };
const findText = item => tagKey([item.title, item.number, item.date, item.planned, item.happened, ...(item.tags ?? [])].join(' '));
const freshFilters = () => ({ query:'', status:'', from:'', to:'', include:[], exclude:[], material:'' });
const eventList = items => items.length ? `<ul class="chronicle-events">${items.map(item => `<li>${link(item)}
  ${item.happened ? `<small>${encode(item.happened.slice(0, 130))}</small>` : ''}</li>`).join('')}</ul>` : '';
const bySession = (a, b) => a.number != null && b.number != null ? b.number - a.number :
  a.number != null ? -1 : b.number != null ? 1 : (b.date ?? '').localeCompare(a.date ?? '');

export function setupChronicle({ view, getState, getCampaign, getProfile, getTiming, change, entry, isBusy, render, loadMaterials, openMaterial }) {
  const dialog = $('#chronicle-dialog');
  const detail = $('#chronicle-detail');
  const heading = $('#chronicle-title');
  const records = () => chronicleRecords(getProfile());
  let trail = [];
  let returnTo;
  let filters = freshFilters();
  let focusedKey;
  let bulk = false;
  const marked = new Set();
  let deleting;
  let materials = [];
  let materialCampaign;
  let materialRevision = 0;
  let materialFailed = false;
  const decimal = new Intl.NumberFormat('ru-RU',{ maximumFractionDigits:1 });
  const openTagManager = setupChronicleTags({ getProfile, change, entry, isBusy, onChange() {
    const known = new Set(chronicleTags(getProfile()).map(tagKey));
    filters.include = filters.include.filter(tag=>known.has(tagKey(tag)));
    filters.exclude = filters.exclude.filter(tag=>known.has(tagKey(tag)));
    render();
  } });
  const hold = holdToConfirm({duration:1100, canStart:()=>Boolean(deleting) && !isBusy() && entry.isOpen(),
    confirm:()=>deleting?.()});

  async function refreshMaterials() {
    const campaign = getCampaign()?.id;
    if (!campaign) return;
    const revision = ++materialRevision;
    if (materialCampaign !== campaign) {
      materials = [];
      materialCampaign = campaign;
    }
    try {
      const result = await loadMaterials(campaign);
      if (revision !== materialRevision || getCampaign()?.id !== campaign) return;
      materials = result;
      materialFailed = false;
    } catch {
      if (revision !== materialRevision || getCampaign()?.id !== campaign) return;
      materialFailed = true;
    }
    return materials;
  }

  function draw() {
    const root = view.querySelector('[data-chronicle-list]');
    if (!root) return;
    const items = records();
    const query = tagKey(filters.query);
    const matches = item => {
      const tags = new Set((item.tags ?? []).map(tagKey));
      return findText(item).includes(query) && filters.include.every(tag=>tags.has(tagKey(tag))) &&
        filters.exclude.every(tag=>!tags.has(tagKey(tag))) && (!filters.material ||
        item.links?.some(key=>materials.some(row=>chronicleKey(row)===key && row.category===filters.material)));
    };
    const sessions = items.filter(item => item.kind === 'session').sort(bySession);
    const events = items.filter(item => item.kind === 'event');
    const sessionIds = new Set(sessions.map(item => item.id));
    const rows = sessions.filter(item => (!filters.status || item.status === filters.status) &&
      (!filters.from || item.date && item.date >= filters.from) && (!filters.to || item.date && item.date <= filters.to)).map(item => {
      const children = events.filter(event => event.sessionId === item.id);
      if (!matches(item) && !children.some(matches)) return '';
      return `<article class="chronicle-card" id="${encode(chronicleKey(item))}">
        ${bulk ? `<label class="combat-temp"><input type="checkbox" data-chronicle-mark="${encode(item.id)}"
          ${marked.has(item.id) ? 'checked' : ''}> Выбрать: ${encode(item.title)}</label>` : ''}
        <p class="caption"><strong>${label(item)}</strong> · ${statusNames[item.status]} ${item.date ? ' · ' + encode(item.date) : ''}</p>
        <h3>${link(item)}</h3>
        ${item.tags?.length ? `<p class="caption">${encode(item.tags.join(' · '))}</p>` : ''}
        ${preview(item) ? `<p class="chronicle-text">${encode(preview(item).slice(0, 220))}</p>` : ''}
        ${eventList(matches(item) ? children : children.filter(matches))}
      </article>`;
    }).filter(Boolean);
    const unfiled = !filters.status && !filters.from && !filters.to ? events.filter(item => !sessionIds.has(item.sessionId) && matches(item)) : [];
    const profile = getProfile();
    const legacy = !Object.values(filters).some(value=>value.length) &&
      [profile.notes?.journal, ...(getCampaign().materials.filter(row => row[0] === 'chronicle').map(row => row[1]))].some(Boolean);
    root.innerHTML = rows.join('') + (unfiled.length || legacy ? `<section class="chronicle-card">
      <h3>Без сессии</h3>${eventList(unfiled)}
      ${legacy ? `<details><summary>Прежние записи</summary>
        ${profile.notes?.journal ? `<p class="chronicle-text">${encode(profile.notes.journal)}</p>` : ''}
        ${getCampaign().materials.filter(row => row[0] === 'chronicle').map(([, title, body]) =>
          `<h4>${encode(title)}</h4><p class="chronicle-text">${encode(body)}</p>`).join('')}
      </details>` : ''}
    </section>` : '');
    if (!root.childElementCount) root.textContent = 'Записей по этим условиям пока нет.';
    view.querySelector('[data-chronicle-count]').textContent = `Сессии: ${rows.length} из ${sessions.length}`;
    const bulkButton = view.querySelector('[data-chronicle-remove="marked"]');
    bulkButton.disabled = !marked.size;
    bulkButton.textContent = marked.size ? `Удалить выбранные (${marked.size})…` : 'Удалить выбранные…';
    const tagFilter = view.querySelector('[data-chronicle-tags-filter]');
    if (!tagFilter.dataset.ready) {
      tagFilter.dataset.ready = 'true';
      const catalog = knownTags([{ tags:chronicleTags(profile) }]);
      for (const kind of ['include','exclude']) setupTagPicker('chronicle-'+kind,catalog,{
        initial:filters[kind], change:tags=>{ filters[kind]=tags; draw(); }, ordered:true
      });
    }
  }

  function renderDetail() {
    const key = trail.at(-1);
    const items = records();
    const item = items.find(row => chronicleKey(row) === key);
    if (!item) return;
    heading.textContent = item.title;
    const parent = items.find(row => row.kind === 'session' && row.id === item.sessionId);
    const children = item.kind === 'session' ? items.filter(row => row.sessionId === item.id) : [];
    const linked = items.filter(row => item.links?.includes(chronicleKey(row)));
    const backlinks = items.filter(row => row.links?.includes(key));
    const assets = materials.filter(row => item.links?.includes(chronicleKey(row)));
    const missing = (item.links?.filter(link => /^(npc|stock)-/.test(link)).length ?? 0) - assets.length;
    detail.innerHTML = `<p class="caption">${item.kind === 'session' ?
      [label(item), statusNames[item.status], encode(item.date ?? '')].filter(Boolean).join(' · ') :
      parent ? 'Сессия · ' + link(parent) : 'Событие без сессии'}</p>
      ${item.tags?.length ? `<p class="caption">${encode(item.tags.join(' · '))}</p>` : ''}
      ${item.kind === 'session' && (item.prep != null || item.play != null) ? `<p class="caption">Подготовка ${item.prep ?? '—'} мин · Игра ${item.play ?? '—'} мин</p>` : ''}
      ${[['Запланировано', item.planned], [item.kind === 'session' ? 'Произошло' : 'Событие', item.happened]]
        .filter(([, text]) => text).map(([title, text]) => `<section><h3>${title}</h3><div class="chronicle-prose">${renderProse(text)}</div></section>`).join('')}
      ${children.length ? `<section><h3>События сессии</h3>${eventList(children)}</section>` : ''}
      ${linked.length ? `<section><h3>Связанные записи</h3>${eventList(linked)}</section>` : ''}
      ${backlinks.length ? `<section><h3>Ссылаются сюда</h3>${eventList(backlinks)}</section>` : ''}
      ${assets.length || missing ? `<section><h3>Связанные материалы</h3><div class="actions">
        ${assets.map(row => `<button class="button" type="button" data-chronicle-material="${encode(chronicleKey(row))}">${icon(row.kind === 'npc' ? 'npc' : 'cover')}${encode(row.title)} · ${encode(row.category)}</button>`).join('')}
        </div>${missing ? `<p class="caption">Недоступных материалов: ${missing}</p>` : ''}<p class="caption" data-material-status role="status"></p></section>` : ''}
      <div class="actions">
        ${trail.length > 1 ? '<button class="button" type="button" data-chronicle-back>Назад</button>' : ''}
        ${item.kind === 'session' ? '<button class="button" type="button" data-chronicle-child>Добавить событие</button>' : ''}
        <button class="button primary" type="button" data-chronicle-edit>${icon('edit')}Изменить</button>
      </div>`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }

  function open(key, trigger) {
    if (!getCampaign() || !records().some(item => chronicleKey(item) === key)) return false;
    if (!dialog.open) {
      trail = [];
      returnTo = trigger;
      focusedKey = key;
    }
    if (trail.at(-1) !== key) trail.push(key);
    renderDetail();
    refreshMaterials().then(result => {
      if (!result || !dialog.open || trail.at(-1) !== key) return;
      if (entry.isOpen()) return;
      if (records().find(item => chronicleKey(item) === key)?.links?.some(link => /^(npc|stock)-/.test(link))) renderDetail();
    });
    return true;
  }

  function editor(kind, item, parent = item?.sessionId) {
    const savedCampaign = getCampaign().id;
    const items = records();
    const isSession = kind === 'session';
    const selected = new Set(item?.links);
    const sessions = items.filter(row => row.kind === 'session');
    let sessionId = sessions.some(row => row.id === parent) ? parent : null;
    const number = Math.max(0, ...sessions.map(row => row.number ?? 0)) + 1;
    const from = document.activeElement;
    let draft;
    let knownMaterials = materialCampaign === savedCampaign ? materials : [];
    let materialReady = false;
    entry.open({
      title: (item ? 'Изменить ' : 'Добавить ') + (isSession ? 'сессию' : 'событие'),
      context: getCampaign().name, caption: 'Сохранить', wideLayout: true,
      fields: `<div class="chronicle-editor">
        <div class="chronicle-columns">
          <label class="monster-field">Название<input name="title" maxlength="90" value="${encode(item?.title ?? '')}" required></label>
          <label class="monster-field">Теги через запятую<input name="tags" maxlength="320" value="${encode(item?.tags?.join(', ') ?? '')}"></label>
        </div>
        ${isSession ? `<div class="chronicle-columns">
          <label class="monster-field">Номер<input name="number" type="number" min="0" max="99999" value="${item?.number ?? number}" required></label>
          <label class="monster-field">Дата встречи<input name="date" type="date" value="${encode(item?.date ?? today())}" required></label>
          <label class="monster-field">Статус<select name="status"><option value="plan">В планах</option><option value="done" ${item?.status === 'done' ? 'selected' : ''}>Проведена</option></select></label>
          </div><div class="chronicle-columns">
          <label class="monster-field">Подготовка, мин<input name="prep" type="number" min="0" max="10080" value="${item?.prep ?? ''}"></label>
          <label class="monster-field">Игра, мин<input name="play" type="number" min="0" max="10080" value="${item?.play ?? ''}"></label></div>` :
          `<div class="chronicle-picker" data-parent-picker>
            <label class="monster-field">Сессия<input type="search" data-chronicle-find autocomplete="off"></label>
            <div class="actions" data-chronicle-picked></div><div class="actions" data-chronicle-options></div>
          </div>`}
        <div class="chronicle-columns">
          ${isSession ? `<label class="monster-field">Запланировано<textarea name="planned" rows="4" maxlength="12000">${encode(item?.planned ?? '')}</textarea></label>` : ''}
          <label class="monster-field">${isSession ? 'Произошло' : 'Текст события'}<textarea name="happened" rows="4" maxlength="12000">${encode(item?.happened ?? '')}</textarea></label>
        </div>
        <div class="chronicle-picker" data-links-picker>
          <label class="monster-field">Ссылки на записи и материалы<input type="search" data-chronicle-find autocomplete="off" placeholder="Сессия, событие, NPC или материал Склада"></label>
          <div class="actions" data-chronicle-picked></div><div class="actions" data-chronicle-options></div>
          <p class="caption" data-chronicle-material-read role="status"></p>
        </div>
        <div class="actions"><span class="caption" data-draft-status role="status">Изменения сохраняются в черновик</span>
          <button type="button" class="button" data-draft-recover hidden>Восстановить черновик</button>
          <button type="button" class="button" data-draft-discard hidden>Удалить черновик</button></div>
        </div>`,
      onClose: () => draft?.close(),
      leadingAction: item ? '<button class="button danger" type="button" data-chronicle-delete>Удалить…</button>' : '',
      submit(values) {
        const fields = Object.fromEntries(values);
        for (const key of ['prep', 'play']) fields[key] = fields[key] ? Number(fields[key]) : null;
        fields.number = Number(fields.number);
        fields.sessionId = sessionId;
        const catalog = new Set([...items, ...knownMaterials].map(chronicleKey));
        if ([...selected].some(key => /^(npc|stock)-/.test(key)) && !materialReady) {
          entry.reportError('Дождитесь загрузки связанных материалов.');
          return;
        }
        fields.links = [...selected].filter(key => catalog.has(key));
        change({ type: 'save-chronicle', campaignId: savedCampaign, kind, id: item?.id ?? null, fields }, (key) => {
          draft.saved();
          entry.close();
          draw();
          open(key, from);
        });
      }
    });
    const form = $('#entry-form');
    function picker(root, optionsFor, picked, choose, unset, caption, emptyVisible) {
      if (!root) return () => {};
      const search = root.querySelector('[data-chronicle-find]');
      const options = root.querySelector('[data-chronicle-options]');
      const current = root.querySelector('[data-chronicle-picked]');
      const button = (row, selected) => `<button class="button" type="button" data-choose="${encode(chronicleKey(row))}" ${selected ? 'data-unset' : ''}>${selected ? '× ' : '+ '}${encode(row.title)}${row.category ? ' · ' + encode(row.category) : ''}</button>`;
      function update() {
        const choices = optionsFor();
        const term = tagKey(search.value);
        current.innerHTML = choices.filter(picked).map(row => button(row, true)).join('') || caption;
        options.innerHTML = term || emptyVisible ? choices.filter(row => !picked(row) &&
          tagKey([row.title,row.category,...(row.tags ?? [])].join(' ')).includes(term))
          .slice(0, 8).map(row => button(row, false)).join('') : '';
      }
      search.addEventListener('input', update);
      search.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); options.querySelector('button')?.click(); } });
      root.addEventListener('click', event => {
        const field = event.target.closest('[data-choose]');
        if (!field) return;
        const row = optionsFor().find(item => chronicleKey(item) === field.dataset.choose);
        if (!row) return;
        if (field.hasAttribute('data-unset')) unset(row);
        else choose(row);
        draft?.dirty();
        update();
        search.focus();
      });
      update();
      return update;
    }
    const updateParent = picker(form.querySelector('[data-parent-picker]'), () => sessions, row => row.id === sessionId,
      row => { sessionId = row.id; }, () => { sessionId = null; }, '<small>Без сессии</small>', true);
    const updateLinks = picker(form.querySelector('[data-links-picker]'), () => [...knownMaterials,...items].filter(row => row.id !== item?.id),
      row => selected.has(chronicleKey(row)), row => { if (selected.size < 30) selected.add(chronicleKey(row)); },
      row => selected.delete(chronicleKey(row)), '', false);
    draft = chronicleDraft({
      form, key:[savedCampaign,kind,item?.id ?? parent ?? 'new'].join('.'), existing:Boolean(item),
      getValues:() => ({ fields:Object.fromEntries(new FormData(form)), links:[...selected], sessionId }),
      restore(values) {
        for (const [name,value] of Object.entries(values.fields)) {
          const field = form.elements.namedItem(name);
          if (field && typeof value === 'string') field.value = value;
        }
        selected.clear();
        for (const key of values.links ?? []) selected.add(key);
        sessionId = sessions.some(row => row.id === values.sessionId) ? values.sessionId : null;
        updateParent();
        updateLinks();
      }
    });
    const materialStatus = form.querySelector('[data-chronicle-material-read]');
    refreshMaterials().then(result => {
      if (!materialStatus.isConnected) return;
      materialReady = Boolean(result) && !materialFailed;
      if (materialReady) {
        knownMaterials = result;
        for (const key of selected) {
          if (/^(npc|stock)-/.test(key) && !knownMaterials.some(item => chronicleKey(item) === key)) selected.delete(key);
        }
        updateLinks();
      }
      materialStatus.textContent = materialFailed ? 'Не удалось загрузить каталог материалов.' : '';
    });
    form.querySelector('[data-chronicle-delete]')?.addEventListener('click', () => {
      draft.close();
      entry.open({
        title: isSession ? 'Удалить сессию?' : 'Удалить событие?', context: item.title,
        caption: 'Удалить', danger: true,
        fields: isSession ? '<p>События этой сессии останутся в разделе «Без сессии».</p>' : '',
        submit: () => change({ type: 'remove-chronicle', campaignId: savedCampaign, kind, id: item.id }, () => {
          draft.saved();
          entry.close();
          draw();
          if (dialog.open) dialog.close();
        })
      });
    });
  }

  function follow(event) {
    const anchor = event.target.closest('[data-chronicle-ref]');
    if (!anchor) return false;
    event.preventDefault();
    if (!isBusy()) open(anchor.hash.slice(1), anchor);
    return true;
  }
  view.addEventListener('click', event => {
    if (follow(event) || isBusy()) return;
    const button = event.target.closest('[data-chronicle-new]');
    if (button) editor(button.dataset.chronicleNew);
    else if (event.target.closest('[data-chronicle-tag-manager]')) openTagManager();
    else if (event.target.closest('[data-chronicle-reset]')) { filters = freshFilters(); render('[data-chronicle-query]'); }
    else if (event.target.closest('[data-chronicle-bulk]')) {
      bulk = !bulk;
      if (!bulk) marked.clear();
      render('[data-chronicle-bulk]');
    } else {
      const operation = event.target.closest('[data-chronicle-remove]')?.dataset.chronicleRemove;
      if (!operation) return;
      const campaign = getCampaign();
      const ids = operation === 'all' ? getProfile().sessions.map(row=>row.id) : [...marked];
      if (!ids.length) return;
      deleting = () => change({type:'remove-chronicles',campaignId:campaign.id,ids},() => {
        entry.close();
        marked.clear();
        render('[data-chronicle-bulk]');
      });
      entry.open({ title:operation === 'all' ? 'Удалить все сессии кампании?' : 'Удалить выбранные сессии?',
        context:campaign.name, danger:true, caption:'Удалить',
        leadingAction:'<button class="button danger hold" type="button" data-chronicle-hold><span>Удерживайте для удаления</span></button>',
        fields:`<p>Сессий будет удалено: ${ids.length}. Их события останутся в разделе «Без сессии».</p>
          <label class="monster-field">Без удержания введите УДАЛИТЬ<input name="word" autocomplete="off"></label>`,
        onClose:()=>{ deleting = undefined; hold.cancel(); },
        submit:values=>{ if (values.get('word').trim() === 'УДАЛИТЬ') deleting(); else entry.reportError('Введите УДАЛИТЬ или удерживайте кнопку.'); }
      });
      hold.bind($('[data-chronicle-hold]'));
    }
  });
  for (const eventName of ['input', 'change']) view.addEventListener(eventName, event => {
    const field = event.target;
    if (field.hasAttribute('data-chronicle-query')) filters.query = field.value;
    else if (field.hasAttribute('data-chronicle-status')) filters.status = field.value;
    else if (field.dataset.chronicleBound) filters[field.dataset.chronicleBound] = field.value;
    else if (field.hasAttribute('data-chronicle-material-filter')) {
      filters.material = field.value;
      if (field.value) refreshMaterials().then(result => { if (result) draw(); });
    } else if (field.dataset.chronicleMark) {
      if (eventName !== 'change') return;
      if (field.checked) marked.add(field.dataset.chronicleMark);
      else marked.delete(field.dataset.chronicleMark);
      const bulkButton = view.querySelector('[data-chronicle-remove="marked"]');
      bulkButton.disabled = !marked.size;
      bulkButton.textContent = marked.size ? `Удалить выбранные (${marked.size})…` : 'Удалить выбранные…';
      return;
    }
    else return;
    draw();
  });
  dialog.addEventListener('click', event => {
    if (follow(event) || isBusy()) return;
    const item = records().find(row => chronicleKey(row) === trail.at(-1));
    if (!item) return;
    const material = event.target.closest('[data-chronicle-material]');
    if (material) {
      const row = materials.find(item => chronicleKey(item) === material.dataset.chronicleMaterial);
      const status = detail.querySelector('[data-material-status]');
      if (row) Promise.resolve(openMaterial(row, material)).then(opened => {
        if (opened === false) status.textContent = 'Материал больше недоступен в этой кампании.';
      }).catch(error => { status.textContent = ipcMessage(error); });
    } else if (event.target.closest('[data-chronicle-back]')) { trail.pop(); renderDetail(); }
    else if (event.target.closest('[data-chronicle-edit]')) editor(item.kind, item);
    else if (event.target.closest('[data-chronicle-child]')) editor('event', undefined, item.id);
  });
  dialog.addEventListener('close', () => {
    const anchor = returnTo?.isConnected ? returnTo : view.querySelector(`a[href="#${CSS.escape(focusedKey)}"]`);
    (anchor ?? view.querySelector('[data-chronicle-query]'))?.focus({ preventScroll: true });
    trail = [];
  });

  return {
    open, draw,
    reset() { filters = freshFilters(); bulk = false; marked.clear(); materials = []; materialCampaign = undefined; materialRevision++; },
    fields: () => {
      const stats = scopeStats(getState(),'campaign',undefined,getTiming());
      const time = minutes => minutes == null ? '—' : decimal.format(minutes/60) + ' ч';
      return `<section class="panel chronicle">
      <header class="chronicle-toolbar"><h2>Хроника сессий</h2><div class="actions">
        <button class="button" type="button" data-session-calendar-open="campaign">${icon('calendar')}Календарь игр</button>
        <button class="button" type="button" data-chronicle-new="event">${icon('plus')}Событие</button>
        <button class="button primary" type="button" data-chronicle-new="session">${icon('plus')}Сессия</button>
      </div></header>
      <div class="chronicle-overview">
        <span>Проведено <strong>${stats.completed}</strong></span><span>В планах <strong>${stats.planned}</strong></span>
        <span>Подготовка <strong>${time(stats.prep)}</strong></span><span>Игра <strong>${time(stats.play)}</strong></span>
        <span>Игр в месяц <strong>${stats.frequency == null ? '—' : decimal.format(stats.frequency)}</strong></span>
      </div>
      <div class="chronicle-columns"><label class="monster-field">Поиск по хронике<input type="search" data-chronicle-query value="${encode(filters.query)}" autocomplete="off"></label>
        <label class="monster-field">Статус<select data-chronicle-status>
          <option value="">Любой</option>${Object.entries(statusNames).map(([key, title]) =>
            `<option value="${key}" ${filters.status === key ? 'selected' : ''}>${title}</option>`).join('')}</select></label></div>
      <details ${filters.from || filters.to || filters.material || filters.include.length || filters.exclude.length ? 'open' : ''}>
        <summary>Период, теги и материалы</summary>
        <div class="chronicle-columns">
          <label class="monster-field">Дата от<input type="date" data-chronicle-bound="from" value="${encode(filters.from)}"></label>
          <label class="monster-field">Дата до<input type="date" data-chronicle-bound="to" value="${encode(filters.to)}"></label>
          <label class="monster-field">Тип материала<select data-chronicle-material-filter><option value="">Любой</option>
           ${['NPC','Карты','Сцены','Арты','Раздатка'].map(name=>`<option ${filters.material===name ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
        </div>
        <div class="chronicle-columns" data-chronicle-tags-filter>
          ${tagPickerFields('chronicle-include','Включая теги')}${tagPickerFields('chronicle-exclude','Исключая теги')}
        </div>
        <div class="actions"><button type="button" class="button" data-chronicle-tag-manager>Управление тегами</button></div>
      </details>
      <div class="chronicle-toolbar">
        <p class="caption" data-chronicle-count role="status"></p>
        <div class="actions">
          <button type="button" class="button" data-chronicle-reset>Сбросить фильтры</button>
          <button type="button" class="button" data-chronicle-bulk aria-pressed="${bulk}">Выбрать сессии</button>
          <button type="button" class="button danger" data-chronicle-remove="marked" ${bulk ? '' : 'hidden'} disabled>Удалить выбранные…</button>
          <button type="button" class="button danger" data-chronicle-remove="all" ${bulk ? '' : 'hidden'} ${getProfile().sessions.length ? '' : 'disabled'}>Удалить все сессии…</button>
        </div>
      </div>
      <div class="chronicle-timeline" data-chronicle-list></div></section>`;
    }
  };
}
