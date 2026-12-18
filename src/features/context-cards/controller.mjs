import { requestArt } from '../../renderer/ui/card-art.mjs';
import { $, encode, ipcMessage } from '../../renderer/ui/markup.mjs';
import { resolveCard } from './context.mjs';
import { contextEditFields, renderContextCard, ruleEditFields } from './view.mjs';

export function setupContextCards({ view, getState, entry, change, coverApi, refreshHome, isBusy }) {
  const dialog = $('#context-card');
  const heading = $('#context-card-title');
  const content = $('#context-card-content');
  const back = $('#context-card-back');
  const errorNote = $('#context-card-error');
  const quickButton = $('#quick-context-rules');
  const trail = [];
  let current;
  let origin;
  let revision = 0;
  let thumbnailRevision = 0;
  let choosing = false;

  function report(message = '') {
    errorNote.textContent = message;
    errorNote.hidden = !message;
  }

  function draw(focus = heading) {
    const state = getState();
    const { level, id, quick, jump } = current;
    const card = resolveCard(state, level, id);
    if (!card) return;
    const pass = ++revision;
    heading.textContent = quick ? 'Особые правила' : card.entity.name;
    $('#context-card-label').textContent = quick ? '' : level === 'setting' ? 'Сеттинг' : 'Кампания';
    back.hidden = trail.length === 0;
    content.innerHTML = renderContextCard(state, card, quick);
    report();
    const target = jump ? content.querySelector('#context-rules-own h3') : focus;
    if (jump) target?.scrollIntoView({ block: 'nearest' });
    target?.focus({ preventScroll: true });

    if (!quick) {
      coverApi({ type: 'read', level, id }).then(url => {
        if (pass !== revision || !url) return;
        const image = $('#context-card-image');
        image.src = url;
        image.dataset.custom = 'true';
        content.querySelector('[data-card-action="remove-cover"]').hidden = false;
      }).catch(error => { if (pass === revision) report(ipcMessage(error)); });
    }
  }

  function open(target, trigger) {
    if (!resolveCard(getState(), target.level, target.id)) return;
    if (dialog.open) trail.push({ target: current, scroll: dialog.scrollTop });
    else {
      origin = trigger;
      dialog.showModal();
    }
    current = target;
    dialog.scrollTop = 0;
    draw();
  }

  function openFrom(button) {
    open({ level: button.dataset.contextCard, id: button.dataset.cardId, jump: button.hasAttribute('data-rules-target') }, button);
  }

  view.addEventListener('click', event => {
    const button = event.target.closest('button[data-context-card]');
    if (button && !isBusy()) openFrom(button);
  });
  quickButton.addEventListener('click', () => {
    const id = getState()?.context.campaign;
    if (id && !isBusy()) open({ level: 'campaign', id, quick: true }, quickButton);
  });
  back.addEventListener('click', () => {
    const previous = trail.pop();
    if (!previous) return;
    current = { ...previous.target, jump: false };
    draw();
    dialog.scrollTop = previous.scroll;
  });
  dialog.addEventListener('close', () => {
    ++revision;
    current = null;
    trail.length = 0;
    if (origin && !origin.isConnected) {
      const { contextCard, cardId } = origin.dataset;
      view.querySelector(`[data-context-card="${CSS.escape(contextCard)}"][data-card-id="${CSS.escape(cardId)}"]`)
        ?.focus({ preventScroll: true });
    }
    origin = null;
  });

  function thumbnails() {
    const pass = ++thumbnailRevision;
    for (const image of view.querySelectorAll('img[data-campaign-cover]')) {
      coverApi({ type: 'read', level: 'campaign', id: image.dataset.campaignCover, thumbnail: true }).then(url => {
        if (pass !== thumbnailRevision || !image.isConnected) return;
        image.src = url ?? image.dataset.fallback;
        image.dataset.custom = Boolean(url);
      }).catch(() => {});
    }
  }

  content.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || isBusy() || choosing || !current) return;
    if (button.dataset.contextCard) return openFrom(button);
    if (current.quick) return;
    const { level, id } = current;
    const { entity } = resolveCard(getState(), level, id);
    const action = button.dataset.cardAction;
    const ruleId = button.closest('[data-context-rule]')?.dataset.contextRule;
    const rule = entity.specialRules?.find(item => item.id === ruleId);

    function save(type, fields = {}) {
      change({ type, level, id, ...fields }, () => {
        entry.close();
        if (type === 'edit-context-card') refreshHome();
        draw();
      });
    }

    async function updateCover(type, previewId) {
      if (choosing) return;
      choosing = true;
      entry.clearError();
      try {
        await coverApi({ type, level, id, previewId });
        entry.close();
        thumbnails();
        draw();
      } catch (error) {
        entry.reportError(ipcMessage(error));
      } finally {
        choosing = false;
      }
    }

    if (action === 'edit-card') {
      entry.open({
        title: 'Редактировать карточку', context: entity.name, fields: contextEditFields(entity),
        caption: 'Сохранить карточку', submit: fields => save('edit-context-card', Object.fromEntries(fields))
      });
    } else if (action === 'add-rule' || (action === 'edit-rule' && rule)) {
      entry.open({
        title: rule ? 'Редактировать правило' : 'Новое особое правило',
        context: entity.name, fields: ruleEditFields(rule), caption: 'Сохранить правило',
        submit: fields => save('save-context-rule', { ...Object.fromEntries(fields), ruleId: rule?.id ?? null })
      });
    } else if (action === 'remove-rule' && rule) {
      entry.open({
        title: 'Удалить правило?', context: `«${rule.name}» · ${entity.name}`,
        fields: level === 'setting' ? '<p class="caption">Правило исчезнет из всех кампаний этого сеттинга.</p>' : '',
        caption: 'Удалить правило', danger: true, submit: () => save('remove-context-rule', { ruleId })
      });
    } else if (action === 'remove-cover') {
      entry.open({
        title: 'Удалить обложку?', context: entity.name,
        caption: 'Удалить обложку', danger: true, submit: () => updateCover('remove')
      });
    } else if (action === 'pick-cover' || action === 'generate-cover') {
      choosing = true;
      const pass = revision;
      report();
      try {
        const artToken = action === 'generate-cover' ? await requestArt('cover',[entity.name,entity.description].filter(Boolean).join('\n')) : undefined;
        if (action === 'generate-cover' && (!artToken || pass !== revision)) return;
        const preview = await coverApi({ type: 'pick', level, id, artToken });
        if (!preview) return;
        const discard = () => { coverApi({ type: 'discard', previewId: preview.previewId }).catch(() => {}); };
        if (revision !== pass) return discard();
        entry.open({
          title: 'Предпросмотр обложки', context: entity.name, caption: 'Сохранить обложку',
          fields: `<img class="context-cover-preview" src="${encode(preview.url)}" alt="Предпросмотр выбранной обложки">`,
          submit: () => updateCover('save', preview.previewId), onClose: discard
        });
      } catch (error) {
        if (revision === pass) report(ipcMessage(error));
      } finally {
        choosing = false;
      }
    }
  });
  return { thumbnails, enableQuick: enabled => { quickButton.disabled = !enabled; } };
}
