import { chooseArt } from '../../renderer/ui/card-art.mjs';
import { $, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { setupTagPicker } from '../../renderer/ui/tag-picker.mjs';
import { setupCropEditor } from '../../renderer/ui/crop-editor.mjs';
import { knownTags, tagKey } from '../../state/tags.mjs';
import { selection } from '../campaigns/context.mjs';
import { factionsFor } from '../reputation/model.mjs';
import { npcCatalog, npcText } from './model.mjs';
import { catalogFields, npcDetails, npcForm, npcTiles } from './view.mjs';

const blankFilter = () => ({ query: '', scope: 'all', meeting: 'all', included: [], excluded: [], page: 0 });
const pageSize = 18;

export function setupNpcs({ getState, entry, change, portraitApi, onDisplay, isBusy }) {
  const quick = $('#quick-npcs');
  const dialog = $('#npc-dialog');
  const title = $('#npc-title');
  const content = $('#npc-content');
  let campaign;
  let filters = {};
  let returnTo;
  let opened;
  let fromCatalog;
  let displayed;
  let displayPending = false;
  function paintDisplay() {
    const button = content.querySelector('[data-npc-display]');
    if (!button) return;
    const active = displayed === opened;
    button.disabled = displayPending;
    button.title = active ? 'Завершить текущий показ. Закреплённые NPC останутся в комнате.' : 'Показать на экране игроков и в веб-комнате';
    button.classList.toggle('primary', !active);
    button.innerHTML = active ? `${icon('unpresent')}Скрыть от игроков` : `${icon('present')}Показать игрокам`;
  }
  onDisplay(image => { displayed = image?.kind === 'npc' ? image.id : undefined; paintDisplay(); });
  const catalog = () => npcCatalog(getState());
  const campaignId = () => getState().context.campaign;

  function fetchImage(image) {
    const request = { type: 'read', id: image.dataset.npcImage, campaignId: campaignId(), thumbnail: image.hasAttribute('data-thumbnail') };
    return portraitApi(request).then(source => {
      if (!source || !image.isConnected || request.campaignId !== campaignId()) return;
      image.src = source;
      image.hidden = false;
    }).catch(() => {});
  }

  function loadImages(root) {
    root.querySelectorAll('[data-npc-image]').forEach(fetchImage);
  }

  function mount(root, kind) {
    if (!root) return;
    const filter = filters[kind] ??= blankFilter();
    const characters = catalog();
    const tags = knownTags(characters);
    root.innerHTML = catalogFields(`npc-${kind}`, filter);
    const search = root.querySelector('[data-npc-query]');
    const results = root.querySelector('[data-npc-results]');
    setupTagPicker(`npc-${kind}-has`, tags, { initial: filter.included, change: values => {
      filter.included = values;
      resetPage();
    } });
    setupTagPicker(`npc-${kind}-without`, tags, { initial: filter.excluded, change: values => {
      filter.excluded = values;
      resetPage();
    } });

    function renderResults() {
      const words = tagKey(filter.query).split(' ').filter(Boolean);
      const included = filter.included.map(tagKey);
      const excluded = filter.excluded.map(tagKey);
      const matches = characters.filter(npc => {
        if (filter.scope === 'favorite' ? !npc.favorite : filter.scope !== 'all' && npc.scope !== filter.scope) return false;
        if (filter.meeting !== 'all' && npc.encountered !== (filter.meeting === 'yes')) return false;
        const keys = npc.tags.map(tagKey);
        const text = tagKey(npcText(npc));
        return words.every(word => text.includes(word)) && included.every(tag => keys.includes(tag)) &&
          excluded.every(tag => !keys.includes(tag));
      }).sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'ru'));
      const pages = Math.max(1, Math.ceil(matches.length / pageSize));
      filter.page = Math.max(0, Math.min(filter.page, pages - 1));
      const offset = filter.page * pageSize;
      results.innerHTML = npcTiles(matches.slice(offset, offset + pageSize), filter.page, pages, matches.length, characters.length);
      loadImages(results);
    }

    function resetPage() { filter.page = 0; renderResults(); }
    search.addEventListener('input', () => { filter.query = search.value; resetPage(); });
    root.querySelector('.npc-tools').addEventListener('click', event => {
      const button = event.target.closest('[data-npc-scope], [data-npc-encounters]');
      if (!button) return;
      if (button.dataset.npcScope) filter.scope = button.dataset.npcScope;
      else filter.meeting = button.dataset.npcEncounters;
      for (const item of button.parentElement.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
      resetPage();
    });
    root.querySelector('[data-npc-add]').addEventListener('click', () => {
      if (!isBusy()) edit(undefined, kind);
    });
    results.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || isBusy()) return;
      if (button.dataset.openNpc) {
        if (kind === 'prep') open(button.dataset.openNpc, button);
        else renderDetail(button.dataset.openNpc, true);
      } else if (button.dataset.npcPage) {
        const delta = Number(button.dataset.npcPage);
        filter.page += delta;
        renderResults();
        (results.querySelector(`[data-npc-page="${delta}"]:not(:disabled)`) ?? results.querySelector('[data-npc-page]:not(:disabled)'))?.focus();
      }
    });
    renderResults();
  }

  function sync() {
    const selected = campaignId();
    if (campaign !== selected) {
      campaign = selected;
      filters = {};
    }
    quick.disabled = !campaign;
    mount($('#npc-prep'), 'prep');
  }

  function showList(focusId) {
    opened = null;
    dialog.classList.remove('fitted-dialog');
    title.textContent = 'Неигровые персонажи';
    mount(content, 'quick');
    if (!dialog.open) dialog.showModal();
    (focusId && content.querySelector(`[data-open-npc="${CSS.escape(focusId)}"]`) || content.querySelector('[data-npc-query]')).focus();
  }

  function renderDetail(id, hasCatalog) {
    const npc = catalog().find(item => item.id === id);
    if (!npc) return;
    opened = npc.id;
    fromCatalog = hasCatalog;
    title.textContent = npc.name;
    dialog.classList.add('fitted-dialog');
    const factions = factionsFor(getState()).filter(faction => faction.memberIds.includes(npc.id));
    content.innerHTML = npcDetails(npc, hasCatalog, factions);
    paintDisplay();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    title.focus();
    loadImages(content);
  }

  function open(id, trigger) {
    if (!catalog().some(item => item.id === id)) return false;
    returnTo = trigger;
    renderDetail(id, false);
    return true;
  }

  function afterSave(kind, npc) {
    entry.close();
    sync();
    if (opened && npc) renderDetail(npc.id, fromCatalog);
    else if (kind === 'quick') showList();
    else $('#npc-prep [data-npc-query]')?.focus();
  }

  function edit(npc, kind) {
    const id = npc?.id ?? null;
    const context = selection(getState());
    const originalCampaign = campaignId();
    let tagPicker;
    let crop;
    let preview;
    let remove = false;
    let picking = false;
    const discard = token => {
      if (token) portraitApi({ type: 'discard', previewId: token }).catch(() => {});
    };
    entry.open({
      title: npc ? 'Редактировать NPC' : 'Новый NPC', context: context.campaign.name, caption: 'Сохранить NPC',
      imageLayout: true,
      fields: npcForm(npc, context, filters[kind]?.scope),
      submit(form) {
        if (!tagPicker.confirm() || picking) return;
        const portrait = remove ? 'remove' : preview?.previewId;
        change({ type: 'save-npc', campaignId: originalCampaign, id, portrait, crop: crop.value(), fields: {
          ...Object.fromEntries(form), moveTo: npc ? form.get('scope') : undefined, tags: tagPicker.tags().join(', ')
        } }, () => afterSave(kind, npc));
      },
      onClose: () => discard(preview?.previewId)
    });
    if (npc) {
      const warning = $('[data-npc-move-warning]');
      warning.textContent = npc.scope === 'setting'
        ? 'После сохранения NPC останется только в этой кампании. В соседних кампаниях ссылки станут недоступны, закрепления будут сняты.'
        : 'После сохранения мастеру будут доступны карточка и заметки во всех кампаниях этого сеттинга. Закрепление останется в текущей кампании.';
      for (const input of document.querySelectorAll('#entry-form [name=scope]'))
        input.onchange = () => { warning.hidden = input.value === npc.scope; };
    }
    tagPicker = setupTagPicker('npc-form-tags', knownTags(catalog()), { initial: npc?.tags, create: true });
    const portraitBox = $('.npc-form-portrait');
    crop = setupCropEditor(portraitBox, 'portrait');
    const savedImage = portraitBox.querySelector('.npc-portrait');
    const clear = $('[data-npc-clear]');
    const pick = $('[data-npc-pick]');
    loadImages(portraitBox);
    chooseArt(pick, 'npc', ['name','role','race','age','gender','description'], async artToken => {
      if (picking) return;
      pick.disabled = picking = true;
      entry.clearError();
      try {
        const chosen = await portraitApi({ type: 'pick', artToken, campaignId: originalCampaign, id });
        if (!chosen) return;
        if (!portraitBox.isConnected || campaignId() !== originalCampaign) { discard(chosen.previewId); return; }
        preview = chosen;
        remove = false;
        savedImage.hidden = true;
        crop.show(chosen);
        clear.hidden = false;
      } catch (error) {
        if (portraitBox.isConnected) entry.reportError(ipcMessage(error));
      } finally { pick.disabled = picking = false; }
    });
    clear.addEventListener('click', () => {
      discard(preview?.previewId);
      preview = undefined;
      remove = true;
      crop.clear();
      savedImage.querySelector('img')?.remove();
      savedImage.hidden = false;
      clear.hidden = true;
    });
    $('[data-npc-delete]')?.addEventListener('click', () => {
      discard(preview?.previewId);
      preview = undefined;
      entry.open({
        title: 'Удалить NPC?', context: `${npc.name} · ${npc.origin}`, danger: true, caption: 'Удалить NPC',
        fields: npc.scope === 'setting' ? '<p>Персонаж исчезнет из списка всех кампаний этого сеттинга.</p>' : '',
        submit: () => change({ type: 'remove-npc', id, campaignId: originalCampaign }, () => {
          entry.close();
          sync();
          if (fromCatalog) showList();
          else dialog.close();
        })
      });
      $('#entry-form [data-close]').focus();
    });
  }

  dialog.addEventListener('change', event => {
    const field = event.target;
    const pin = field.matches('[data-npc-pinned]');
    if ((!pin && !field.matches('[data-npc-encountered]')) || !opened) return;
    if (isBusy()) {field.checked = !field.checked; return;}
    const id = opened;
    change({ type: pin ? 'pin-npc' : 'encountered-npc', id, fields: { [pin?'pinned':'encountered']: field.checked } }, () => {
      sync();
      if (opened === id) {
        renderDetail(id, fromCatalog);
        content.querySelector(pin?'[data-npc-pinned]':'[data-npc-encountered]').focus();
      }
    }, message => {
      field.checked = !field.checked;
      content.querySelector('[data-npc-display-status]').textContent = message;
    });
  });
  dialog.addEventListener('click', event => {
    if (isBusy()) return;
    const npc = opened && catalog().find(item => item.id === opened);
    if (!npc) return;
    if (event.target.closest('[data-faction-open]')) {
      const trigger = returnTo;
      dialog.close();
      document.querySelector('#reputation-dialog').addEventListener('close', () => trigger?.focus({ preventScroll: true }), { once: true });
    } else if (event.target.closest('[data-npc-display]') && !displayPending) {
      const status = content.querySelector('[data-npc-display-status]');
      status.textContent = '';
      displayPending = true;
      paintDisplay();
      portraitApi({ type: 'toggle-display', id: npc.id, withDescription: content.querySelector('[data-share-description]')?.checked, campaignId: campaignId() }).catch(error => {
        status.textContent = ipcMessage(error);
      }).finally(() => {
        displayPending = false;
        paintDisplay();
      });
    } else if (event.target.closest('[data-npc-back]')) showList(npc.id);
    else if (event.target.closest('[data-npc-edit]')) edit(npc, fromCatalog ? 'quick' : 'prep');
    else if (event.target.closest('[data-npc-favorite]')) change({ type: 'favorite-npc', id: npc.id }, () => {
      sync();
      renderDetail(npc.id, fromCatalog);
      $('[data-npc-favorite]').focus();
    });
  });
  quick.addEventListener('click', () => {
    if (!campaignId() || isBusy()) return;
    returnTo = quick;
    showList();
  });
  dialog.addEventListener('close', () => {
    opened = null;
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    else if (returnTo?.closest('#npc-prep')) $('#npc-prep [data-npc-query]')?.focus({ preventScroll: true });
    returnTo = undefined;
  });
  return { sync, open, refreshOpen() { if (dialog.open && opened) renderDetail(opened, fromCatalog); } };
}
