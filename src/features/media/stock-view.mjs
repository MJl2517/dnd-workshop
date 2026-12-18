import { chooseArt } from '../../renderer/ui/card-art.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { setupTagPicker, tagPickerFields } from '../../renderer/ui/tag-picker.mjs';
import { cropFields, setupCropEditor } from '../../renderer/ui/crop-editor.mjs';
import { scopeFields } from '../../renderer/ui/scope-fields.mjs';
import { knownTags, tagKey } from '../../state/tags.mjs';
import { selection } from '../campaigns/context.mjs';
import { stockCategories as categories } from './stock-categories.mjs';

const options = active => Object.entries(categories).map(([key, label]) =>
  `<option value="${key}" ${key === active ? 'selected' : ''}>${label}</option>`).join('');

export function setupStock({ api, onDisplay, getState, entry }) {
  const dialog = $('#stock-dialog');
  const detail = $('#stock-content');
  let campaign;
  let items;
  let request;
  let query = '';
  let category = '';
  let tags = [];
  let page = 0;
  let opened;
  let busy = false;
  let displayed = null;
  let displayPending = false;
  const campaignId = () => getState().context.campaign;
  const root = () => $('[data-gallery][open] #stock-prep');
  const ask = action => api({ campaignId: campaignId(), ...action });

  function imageInto(image, id, thumbnail) {
    ask({ type: 'read', id, thumbnail }).then(source => {
      if (source && image.isConnected) image.src = source;
    }).catch(() => {});
  }

  function paintDisplay() {
    const button = detail.querySelector('[data-stock-action="toggle-display"]');
    if (!button) return;
    const active = displayed === opened;
    button.disabled = displayPending;
    button.classList.toggle('primary', !active);
    button.innerHTML = active ? `${icon('unpresent')}Скрыть от игроков` : `${icon('present')}Показать игрокам`;
  }
  onDisplay(image => { displayed = image?.kind === 'stock' ? image.id : null; paintDisplay(); });

  function open(id, trigger, linkedItem) {
    const item = linkedItem ?? items?.find(row => row.id === id);
    if (!item) return false;
    opened = item.id;
    $('#stock-title').textContent = item.name;
    detail.innerHTML = `<div class="stock-stage"><img class="stock-preview" alt=""></div>
      <p class="caption">${categories[item.category]}${item.tags.length ? ` · ${encode(item.tags.join(' · '))}` : ''}</p>
      <div class="actions">
        ${trigger?.dataset.artScene?`<label class="combat-temp"><input type="checkbox" role="switch" checked data-share-scene="${encode(trigger.dataset.artScene)}">С описанием сцены</label>`:''}
        <button class="button" type="button" data-stock-action="toggle-display"></button>
        <button class="button" type="button" data-stock-action="edit">${icon('edit')}Изменить</button>
        <button class="button icon-button" type="button" data-stock-action="remove" aria-label="Удалить изображение…" title="Удалить изображение">${icon('trash')}</button>
      </div><p class="caption art-status" id="stock-display-status" role="status"></p>`;
    paintDisplay();
    if (!dialog.open) dialog.showModal();
    if (trigger) dialog.addEventListener('close', () => trigger.isConnected && trigger.focus(), { once: true });
    $('#stock-title').focus();
    imageInto(detail.querySelector('img'), id, false);
    return true;
  }

  function mount(panel) {
    if (!panel) return;
    if (!items) { panel.textContent = 'Загрузка изображений…'; return; }
    panel.innerHTML = `<div class="npc-toolbar stock-toolbar">
      <label>Поиск изображений<input type="search" data-stock-query maxlength="120" value="${encode(query)}"></label>
      <label>Категория<select data-stock-category><option value="">Все категории</option>${options(category)}</select></label>
      <button type="button" class="button primary" data-stock-import>${icon('upload')}Импортировать изображение</button>
    </div>${tagPickerFields('stock-filter-tags', 'Фильтр по тегам')}<div data-stock-results></div>`;
    const results = panel.querySelector('[data-stock-results]');
    const search = panel.querySelector('[data-stock-query]');
    const select = panel.querySelector('[data-stock-category]');
    setupTagPicker('stock-filter-tags', knownTags(items), { initial: tags, change: chosen => { tags = chosen; reset(); } });

    function render() {
      const words = tagKey(query).split(' ').filter(Boolean);
      const wanted = tags.map(tagKey);
      const matches = items.filter(item => {
        const keys = item.tags.map(tagKey);
        const text = `${tagKey(item.name)} ${keys.join(' ')}`;
        return (!category || category === item.category) && wanted.every(tag => keys.includes(tag)) &&
          words.every(word => text.includes(word));
      });
      const size = 18;
      const pages = Math.max(1, Math.ceil(matches.length / size));
      page = Math.max(0, Math.min(page, pages - 1));
      const shown = matches.slice(page * size, (page + 1) * size);
      results.innerHTML = shown.length ? `<div class="npc-grid stock-grid">${shown.map(item => `
        <button class="npc-tile" type="button" data-stock-open="${encode(item.id)}" aria-label="Открыть изображение ${encode(item.name)}">
          <div class="npc-portrait npc-thumb"><img alt="" data-stock-img="${encode(item.id)}"></div>
          <span class="npc-tile-caption"><strong>${encode(item.name)}</strong>
            <small>${categories[item.category]} · ${item.scope === 'setting' ? 'Сеттинг' : 'Кампания'}</small>
            ${item.tags.length ? `<small>${encode(item.tags.join(' · '))}</small>` : ''}</span>
        </button>`).join('')}</div>
        ${pages > 1 ? `<nav class="npc-page" aria-label="Страницы изображений">
          <button type="button" class="button" data-stock-page="-1" ${page === 0 ? 'disabled' : ''}>Назад</button>
          <span class="caption" role="status">${page + 1} / ${pages}</span>
          <button type="button" class="button" data-stock-page="1" ${page + 1 === pages ? 'disabled' : ''}>Дальше</button>
        </nav>` : ''}` : `<p class="muted">${items.length ? 'Совпадений нет.' : 'Галерея пуста. Импортируйте карту, арт или раздатку.'}</p>`;
      results.querySelectorAll('[data-stock-img]').forEach(image => imageInto(image, image.dataset.stockImg, true));
    }

    function reset() { page = 0; render(); }
    search.addEventListener('input', () => { query = search.value; reset(); });
    select.addEventListener('change', () => { category = select.value; reset(); });
    panel.querySelector('[data-stock-import]').addEventListener('click', () => edit());
    results.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button?.dataset.stockOpen) open(button.dataset.stockOpen, button);
      if (button?.dataset.stockPage) {
        const delta = Number(button.dataset.stockPage);
        page += delta;
        render();
        (results.querySelector(`[data-stock-page="${delta}"]:not(:disabled)`) ?? results.querySelector('[data-stock-page]:not(:disabled)'))?.focus();
      }
    });
    render();
  }

  function sync() {
    const selected = campaignId();
    if (campaign !== selected) {
      campaign = selected;
      items = request = undefined;
      query = category = '';
      tags = [];
      page = 0;
    }
    if (!root()) return;
    mount(root());
    if (items || request) return;
    const load = ask({ type: 'list' });
    request = load;
    load.then(data => {
      if (request !== load) return;
      items = data;
      mount(root());
    }).catch(error => {
      if (root() && request === load) root().textContent = ipcMessage(error);
    }).finally(() => { if (request === load) request = undefined; });
  }

  async function save(action, item) {
    if (busy) return;
    busy = true;
    try {
      items = await ask(action);
      entry.close();
      mount(root());
      if (action.type === 'remove') dialog.close();
      if (action.type !== 'remove' && item) open(item.id);
      else $('[data-stock-import]')?.focus();
    } catch (error) { entry.reportError(ipcMessage(error)); }
    finally { busy = false; }
  }

  function edit(item) {
    const context = selection(getState());
    let preview;
    let waiting = false;
    let tagPicker;
    let crop;
    function discard(token) { if (token) ask({ type: 'discard', previewId: token }).catch(() => {}); }
    entry.open({
      title: item ? 'Изменить изображение' : 'Импорт изображения', context: context.campaign.name, caption: item ? 'Сохранить' : 'Импортировать',
      imageLayout: true,
      fields: `<div class="image-editor">
        <section class="image-editor-side" aria-label="Изображение">
          ${item ? '<img class="stock-preview" alt="Сохранённое изображение">' : `
            <p class="caption image-editor-placeholder">Выберите файл для предпросмотра</p>
            ${cropFields('Предпросмотр изображения')}
            <button class="button" type="button" data-stock-pick>Выбрать JPEG или PNG…</button>`}
        </section>
        <div class="image-editor-fields">
          <label for="stock-name">Название</label><input id="stock-name" data-entry-initial name="name" maxlength="120" required value="${encode(item?.name ?? '')}">
          <label for="stock-category">Категория</label><select id="stock-category" name="category">${options(item?.category)}</select>
          ${tagPickerFields('stock-edit-tags', 'Теги изображения')}
          ${item ? '' : scopeFields(context)}
        </div>
      </div>`,
      submit(form) {
        if (waiting || !tagPicker.confirm()) return;
        if (!item && !preview) { entry.reportError('Выберите изображение для импорта.'); return; }
        save({ type: 'save', campaignId: context.campaign.id, id: item?.id ?? null, previewId: preview?.previewId, crop: crop?.value(),
          fields: { ...Object.fromEntries(form), tags: tagPicker.tags().join(', ') } }, item);
      },
      onClose: () => discard(preview?.previewId)
    });
    tagPicker = setupTagPicker('stock-edit-tags', knownTags(items), { create: true, initial: item?.tags });
    if (item) imageInto($('#entry-form .stock-preview'), item.id, false);
    else crop = setupCropEditor($('#entry-form .image-editor-side'));
    const pick = $('[data-stock-pick]');
    chooseArt(pick, 'art', ['name'], async artToken => {
      waiting = pick.disabled = true;
      entry.clearError();
      try {
        const staged = await ask({ type: 'pick', artToken, campaignId: context.campaign.id });
        if (!staged) return;
        if (!pick.isConnected) { discard(staged.previewId); return; }
        preview = staged;
        $('#entry-form .image-editor-placeholder').hidden = true;
        crop.show(staged);
      } catch (error) {
        if (pick.isConnected) entry.reportError(ipcMessage(error));
      } finally { waiting = pick.disabled = false; }
    });
  }

  detail.addEventListener('click', event => {
    const type = event.target.closest('[data-stock-action]')?.dataset.stockAction;
    if (!type || busy) return;
    const item = items.find(row => row.id === opened);
    if (type === 'edit') edit(item);
    else if (type === 'remove') entry.open({
      title: 'Удалить изображение?', context: item.name, caption: 'Удалить изображение', danger: true,
      submit: () => save({ type: 'remove', id: item.id })
    });
    else if (type === 'toggle-display' && !displayPending) {
      const status = $('#stock-display-status');
      status.textContent = '';
      displayPending = true;
      paintDisplay();
      ask({ type, id: item.id, sceneId:detail.querySelector('[data-share-scene]:checked')?.dataset.shareScene }).catch(error => { status.textContent = ipcMessage(error); }).finally(() => {
        displayPending = false;
        paintDisplay();
      });
    }
  });
  return {
    sync,ask,imageInto,
    invalidate() {items=request=undefined;},
    async openLinked(id, trigger) {
      const campaignIdAtOpen = campaignId();
      const catalog = await ask({ type: 'list' });
      if (campaignId() !== campaignIdAtOpen || !trigger.isConnected) return false;
      const item = catalog.find(row => row.id === id);
      if (!item) return false;
      items = catalog;
      return open(id, trigger, item);
    }
  };
}
