import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { holdToConfirm } from '../../renderer/ui/hold-to-confirm.mjs';
import { setupTagPicker } from '../../renderer/ui/tag-picker.mjs';
import { knownTags, tagKey } from '../../state/tags.mjs';
import { selection } from '../campaigns/context.mjs';
import { npcCatalog } from '../npcs/model.mjs';
import { choiceFields, mountChoices } from './choices.mjs';
import { factionsFor, factionText, ladder, presetConflict } from './model.mjs';
import { catalogEntries, maxPresetSelection } from './presets.mjs';
import { faerun } from './faerun.mjs';
import { factionDetails, factionFields, rankFields, reputationCards, reputationFields } from './view.mjs';
import { renderProse } from './prose.mjs';

export function setupReputation({ getState, entry, change, fileApi, isBusy, openNpc, refreshNpc }) {
  const dialog = $('#reputation-dialog');
  const title = $('#reputation-title');
  const content = $('#reputation-content');
  const form = $('#entry-form');
  const all = () => factionsFor(getState(), true);
  const context = () => selection(getState());
  const find = id => all().find(item => item.id === id);
  const campaignId = () => getState().context.campaign;
  let campaign;
  let filters = {};
  let origin;
  let current;
  let fromList;
  let listNotice = '';
  const hold = holdToConfirm({
    duration: 1100, canStart: () => dialog.open && current && !entry.isOpen() && !isBusy(),
    confirm() {
      const type = document.activeElement?.dataset.repHold;
      const faction = find(current);
      if (type && faction) commit(type, faction);
    }
  });

  function mount(root, kind) {
    if (!root) return;
    const filter = filters[kind] ??= { query: '', tags: [], page: 0, archived: false };
    const items = all();
    root.innerHTML = reputationFields(`reputation-${kind}`, filter);
    const results = root.querySelector('[data-rep-results]');
    const search = root.querySelector('[data-rep-query]');
    setupTagPicker(`reputation-${kind}-tags`, knownTags(items), { initial: filter.tags, change: chosen => {
      filter.tags = chosen;
      resetPage();
    } });
    function draw() {
      const inTab = items.filter(item => Boolean(item.archivedAt) === filter.archived);
      const words = tagKey(filter.query).split(' ').filter(Boolean);
      const tags = filter.tags.map(tagKey);
      const matches = inTab.filter(item => words.every(word => tagKey(factionText(item)).includes(word)) &&
        tags.every(tag => item.tags.map(tagKey).includes(tag)));
      const size = 18;
      const pages = Math.max(1, Math.ceil(matches.length / size));
      filter.page = Math.max(0, Math.min(filter.page, pages - 1));
      results.innerHTML = reputationCards(matches.slice(filter.page * size, (filter.page + 1) * size),
        filter, pages, matches.length, inTab.length);
    }
    function resetPage() { filter.page = 0; draw(); }
    search.addEventListener('input', () => { filter.query = search.value; resetPage(); });
    root.querySelector('.rep-tabs').addEventListener('click', event => {
      const control = event.target.closest('[data-rep-tab]');
      if (!control) return;
      filter.archived = control.dataset.repTab === 'archive';
      for (const button of control.parentElement.children) button.setAttribute('aria-pressed', String(button === control));
      resetPage();
    });
    results.addEventListener('click', event => {
      const delta = Number(event.target.closest('button')?.dataset.repPage);
      if (delta) {
        filter.page += delta;
        draw();
        (results.querySelector(`[data-rep-page="${delta}"]:not(:disabled)`) ?? results.querySelector('[data-rep-page]:not(:disabled)'))?.focus();
      }
    });
    if (listNotice) root.insertAdjacentHTML('afterbegin', `<p class="caption" role="status">${encode(listNotice)}</p>`);
    draw();
  }

  function journal() {
    const root = $('#journal-faction-references');
    const text = $('#note-text');
    if (!root || !text) return;
    function update() {
      const note = text.value;
      root.innerHTML = note.includes('[[') ? renderProse(note, all()) : '';
      root.hidden = !root.innerHTML;
    }
    text.oninput = update;
    update();
  }

  function sync() {
    const selected = campaignId();
    if (campaign !== selected) {
      campaign = selected;
      filters = {};
      listNotice = '';
    }
    mount($('#reputation-prep'), 'prep');
    journal();
  }

  function showList(trigger, focusId) {
    if (!campaignId()) return;
    if (!dialog.open) origin = trigger;
    current = undefined;
    title.textContent = 'Репутация';
    dialog.classList.remove('fitted-dialog');
    mount(content, 'quick');
    if (!dialog.open) dialog.showModal();
    (focusId && content.querySelector(`[data-faction-open="${CSS.escape(focusId)}"]`) || content.querySelector('[data-rep-query]'))?.focus();
  }

  function open(id, trigger) {
    const faction = find(id);
    if (!faction) return;
    if (!dialog.open) { origin = trigger; fromList = false; }
    else if (current === undefined) fromList = true;
    current = id;
    hold.cancel();
    title.textContent = faction.name;
    dialog.classList.add('fitted-dialog');
    const members = npcCatalog(getState()).filter(npc => faction.memberIds.includes(npc.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    content.innerHTML = factionDetails(faction, members, all(), fromList);
    for (const button of content.querySelectorAll('[data-rep-hold]')) hold.bind(button);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    title.focus();
  }

  function refresh(id, result) {
    entry.close();
    if (result) listNotice = `Добавлено: ${result.installed}. Уже были: ${result.skipped}.`;
    sync();
    if (dialog.open) {
      if (current && find(current)) open(current);
      else showList(undefined, id);
    }
  }

  function commit(type, faction, extras = {}) {
    change({ type, campaignId: campaignId(), id: faction?.id ?? null, revision: faction?.revision, ...extras },
      result => {
        refresh(faction?.id, result);
        if (type === 'npc-factions') refreshNpc();
      });
  }

  function edit(faction) {
    const actor = campaignId();
    let tagPicker;
    entry.open({
      title: faction ? 'Редактировать фракцию' : 'Новая фракция', context: context().campaign.name,
      wideLayout: true, fields: factionFields(faction), caption: 'Сохранить фракцию',
      submit(values) {
        if (!tagPicker.confirm()) return;
        const [ids, thresholds, titles, benefits] = ['rank_id', 'rank_threshold', 'rank_title', 'rank_benefits'].map(name => values.getAll(name));
        const ranks = ids.map((id, index) => ({ id, threshold: Number(thresholds[index]), title: titles[index], benefits: benefits[index] }));
        commit('save-faction', faction, { campaignId: actor, fields: { ...Object.fromEntries(values), ranks, tags: tagPicker.tags().join(', ') } });
      }
    });
    tagPicker = setupTagPicker('rep-form-tags', knownTags(all()), { initial: faction?.tags, create: true });
    const list = $('[data-rep-ranks]');
    const warning = $('[data-rank-warning]');
    const addRow = () => {
      list.insertAdjacentHTML('beforeend', rankFields());
      return list.lastElementChild;
    };
    const standardize = () => {
      while (list.children.length < ladder.length) addRow();
      while (list.children.length > ladder.length) list.lastElementChild.remove();
      [...list.children].forEach((row, index) => { row.querySelector('[name="rank_threshold"]').value = ladder[index]; });
      warning.hidden = true;
      ([...list.querySelectorAll('[name="rank_title"]')].find(field => !field.value.trim()) ?? list.querySelector('[name="rank_title"]')).focus();
    };
    form.querySelector('.rep-rank-editor').addEventListener('click', event => {
      const control = event.target.closest('button');
      if (control?.hasAttribute('data-rank-add')) addRow().querySelector('[name="rank_threshold"]').focus();
      else if (control?.hasAttribute('data-rank-remove')) {
        control.closest('[data-rep-rank]').remove();
        form.querySelector('[data-rank-add]').focus();
      } else if (control?.hasAttribute('data-rank-apply')) standardize();
      else if (control?.hasAttribute('data-rank-cancel')) { warning.hidden = true; form.querySelector('[data-rank-standard]').focus(); }
      else if (control?.hasAttribute('data-rank-standard')) {
        const existing = [...list.querySelectorAll('[name="rank_threshold"]')];
        if (existing.some((input, index) => index >= ladder.length || input.value && Number(input.value) !== ladder[index])) {
          warning.hidden = false;
          warning.querySelector('[data-rank-cancel]').focus();
        } else standardize();
      }
    });
  }

  function renown(faction, step) {
    const actor = campaignId();
    entry.open({
      title: 'Изменить репутацию', context: `${faction.name} · слава ${faction.score}`, caption: 'Записать изменение',
      fields: `<label for="rep-delta">Изменение</label><input id="rep-delta" name="delta" type="number" step="1" min="${-faction.score}" required value="${step}">
        <label for="rep-reason">Причина</label><textarea id="rep-reason" name="reason" maxlength="1000" rows="3" required ${step ? 'data-entry-initial' : ''}></textarea>`,
      submit: values => commit('change-renown', faction, { campaignId: actor, delta: Number(values.get('delta')), reason: values.get('reason') })
    });
  }

  function confirm(type, faction) {
    const deleting = type === 'remove-faction';
    const actor = campaignId();
    entry.open({
      title: deleting ? 'Удалить архивную фракцию?' : 'Архивировать фракцию?', context: faction.name, danger: true,
      fields: deleting ? '<p>Будут удалены ранги, состав и журнал славы этой фракции.</p>' : '<p>Слава, ранги и история сохранятся. Фракцию можно вернуть из архива.</p>',
      caption: deleting ? 'Удалить фракцию' : 'Архивировать фракцию', submit: () => commit(type, faction, { campaignId: actor })
    });
    form.querySelector('[data-close]').focus();
  }

  function members(faction, npc) {
    const actor = campaignId();
    const candidates = faction ? npcCatalog(getState()) : factionsFor(getState());
    const checked = faction ? faction.memberIds : candidates.filter(item => item.memberIds.includes(npc.id)).map(item => item.id);
    let picker;
    entry.open({
      title: faction ? 'Состав фракции' : 'Фракции NPC', context: faction?.name ?? npc.name, caption: 'Сохранить связи',
      fields: choiceFields(faction ? 'Поиск NPC по имени и тегам' : 'Поиск фракций по названию и тегам'),
      submit: () => commit(faction ? 'faction-members' : 'npc-factions', faction, {
        campaignId: actor, id: faction?.id ?? npc.id, ids: picker.selected()
      })
    });
    picker = mountChoices(form, candidates, { checked: checked.filter(id => candidates.some(item => item.id === id)) });
  }

  function library() {
    const actor = campaignId();
    const { setting, campaign } = context();
    const stored = setting.reputationCatalog;
    let mode = 'faerun';
    let preview;
    let picker;
    let reading = false;
    entry.open({
      title: 'Подгрузить фракции', context: `${setting.name} → ${campaign.name}`, caption: 'Добавить выбранные',
      fields: `<p class="caption">Выбранные фракции добавятся в эту кампанию со славой 0.</p>
        <div class="rep-catalog-sources" role="group" aria-label="Источник фракций">
          <button class="button" type="button" data-rep-catalog="faerun" aria-pressed="true">${icon('book')}${faerun.title}</button>
          <button class="button" type="button" data-rep-catalog="json" aria-pressed="false" ${stored ? '' : 'hidden'}>Локальный JSON</button>
          <button class="button" type="button" data-rep-pick>${icon('upload')}Открыть JSON-каталог Огмы…</button>
        </div>
        <div class="rep-catalog-list"></div>
        <label class="rep-remember" hidden><input name="remember" type="checkbox" role="switch"> Запомнить каталог для сеттинга</label>`,
      submit: values => {
        if (!picker || reading) return;
        const ids = picker.selected();
        if (!ids.length) return;
        const source = mode === 'faerun' ? { catalogKey: faerun.key } :
          { previewId: preview?.id, remember: values.has('remember') };
        commit('add-faction-presets', null, { campaignId: actor, ids, ...source });
      },
      onClose: () => {
        if (preview) fileApi({ type: 'discard', previewId: preview.id }).catch(() => {});
      }
    });
    const pick = form.querySelector('[data-rep-pick]');
    const sources = [...form.querySelectorAll('[data-rep-catalog]')];
    const results = form.querySelector('.rep-catalog-list');
    const remember = form.querySelector('.rep-remember');
    const submit = form.querySelector('button[type="submit"]');

    function selectionCount(count = picker?.selected().length ?? 0) {
      submit.disabled = reading || !count;
      const label = count ? `Добавить выбранные (${count})` : 'Добавить выбранные';
      if (submit.textContent !== label) submit.textContent = label;
    }

    function showCatalog(nextMode) {
      mode = nextMode;
      const catalog = mode === 'faerun' ? faerun : preview?.catalog ?? stored;
      entry.clearError();
      for (const control of sources) control.setAttribute('aria-pressed', String(mode === control.dataset.repCatalog));
      sources[1].hidden = !preview && !stored;
      remember.hidden = mode !== 'json' || !preview;
      remember.querySelector('input').disabled = remember.hidden;
      const bundled = mode === 'faerun';
      results.classList.toggle('rep-bundled-catalog', bundled);
      results.innerHTML = bundled ? `<p class="caption">Пять фракций · пороги славы ${ladder.join(' / ')}</p>${choiceFields()}` :
        `<h3>${encode(catalog.title)}</h3>${choiceFields('Поиск по каталогу')}`;
      const items = all();
      picker = mountChoices(results, catalogEntries(catalog).map(item => {
        const match = presetConflict(items, item);
        const status = match?.archivedAt ? 'В архиве' : match ? 'Уже есть в кампании' : '';
        const linkedName = match && tagKey(match.name) !== tagKey(item.name) ? ` · ${match.name}` : '';
        const rankCount = bundled ? '' : `Рангов: ${item.ranks.length}`;
        return { ...item, disabled: Boolean(match), meta: [status && status + linkedName, rankCount].filter(Boolean).join(' · ') };
      }), {
        limit: maxPresetSelection, onLimit: () => entry.reportError('Выберите не больше двадцати фракций.'),
        onChange: selectionCount
      });
      selectionCount(0);
    }

    for (const source of sources) source.addEventListener('click', () => {
      if (!reading && source.dataset.repCatalog !== mode) showCatalog(source.dataset.repCatalog);
    });
    pick.addEventListener('click', async () => {
      reading = pick.disabled = true;
      selectionCount();
      try {
        const result = await fileApi({ type: 'pick', campaignId: actor });
        if (!result) return;
        if (!pick.isConnected || !entry.isOpen()) { await fileApi({ type: 'discard', previewId: result.id }); return; }
        preview = result;
        remember.querySelector('input').checked = false;
        showCatalog('json');
        results.querySelector('input[type="search"]').focus();
      } catch (error) {
        if (pick.isConnected) entry.reportError(ipcMessage(error));
      } finally {
        reading = pick.disabled = false;
        selectionCount();
      }
    });
    showCatalog(mode);
    sources[0].focus();
  }

  function insertJournalLink() {
    const field = $('#note-text');
    const items = all().map(item => ({ ...item, summary: item.archivedAt ? 'В архиве' : '' }));
    entry.open({ title: 'Ссылка на фракцию', context: context().campaign.name, fields: choiceFields('Поиск фракции'),
      caption: 'Закрыть', submit: () => entry.close() });
    mountChoices(form, items, { single(faction) {
      const label = faction.name.replace(/[\[\]|\r\n]/gu, ' ');
      field.setRangeText(`[[faction:${faction.id}|${label}]]`, field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input'));
      entry.close();
      field.focus();
    } });
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !getState() || isBusy()) return;
    const { factionOpen, renown: delta, repConfirm, repNpc, npcFactions } = button.dataset;
    if (factionOpen) { open(factionOpen, button); return; }
    if (button.hasAttribute('data-reputation-open')) { showList(button); return; }
    if (button.hasAttribute('data-rep-create')) { edit(); return; }
    if (button.hasAttribute('data-rep-library')) { library(); return; }
    if (button.hasAttribute('data-journal-new-faction-link')) { insertJournalLink(); return; }
    if (npcFactions) {
      const npc = npcCatalog(getState()).find(item => item.id === npcFactions);
      if (npc) members(null, npc);
      return;
    }
    if (repNpc) { dialog.close(); openNpc(repNpc, origin); return; }
    const faction = find(button.closest('[data-faction]')?.dataset.faction);
    if (!faction) return;
    if(button.dataset.renownDelete) {
      const row=faction.events.find(item=>item.id===button.dataset.renownDelete);
      entry.open({title:'Удалить изменение славы?',context:row.reason,caption:'Удалить',danger:true,
        fields:'<p>Слава фракции и последующие итоги будут пересчитаны.</p>',
        submit:()=>commit('remove-renown',faction,{eventId:row.id})});
    }
    else if (delta !== undefined) renown(faction, delta);
    else if (repConfirm) confirm(repConfirm, faction);
    else if (button.hasAttribute('data-rep-restore')) commit('restore-faction', faction);
    else if (button.hasAttribute('data-rep-edit')) edit(faction);
    else if (button.hasAttribute('data-rep-members')) members(faction);
    else if (button.hasAttribute('data-rep-back')) showList(undefined, faction.id);
  });
  dialog.addEventListener('close', () => {
    hold.cancel();
    current = undefined;
    origin?.focus?.({ preventScroll: true });
    origin = undefined;
  });
  return { sync, open };
}
