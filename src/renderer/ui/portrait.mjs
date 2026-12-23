import { artButton, requestArt, visualText } from './card-art.mjs';
import { encode, icon, ipcMessage } from './markup.mjs';

export const portraitImage = id => id ? `<img class="combat-portrait" data-portrait="${encode(id)}" alt="" hidden>` : '';

export async function withTtgPortrait(block) {
  if (block.source !== 'ttg' || block.portraitId) return block;
  const paths = [block.image, ...(block.gallery ?? [])].filter(Boolean).slice(0, 4);
  if (!paths.length) return block;
  const portrait = await window.workshop.combatPortrait({ type: 'ttg', paths }).catch(() => null);
  return portrait ? { ...block, portraitId: portrait.id } : block;
}

export function portraitField(id = '') {
  return `<div class="portrait-field" data-portrait-field>
    <input type="hidden" name="portraitId" value="${encode(id)}">
    <div class="portrait-preview">${icon('npc')}<img class="combat-portrait" data-portrait="${encode(id)}" alt="" hidden></div>
    <div class="portrait-commands">
      <button type="button" class="button" data-portrait-pick>${id ? 'Заменить портрет…' : 'Выбрать портрет…'}</button>
      ${artButton}
      <button type="button" class="button" data-portrait-clear ${id ? '' : 'hidden'}>Снять портрет</button>
    </div>
    <p class="caption" role="status" data-portrait-status></p>
  </div>`;
}

export function loadPortraits(root) {
  const refs = new Map();
  for (const image of root.querySelectorAll('img[data-portrait]:not([src])')) {
    const id = image.dataset.portrait;
    if (!id) continue;
    if (!refs.has(id)) refs.set(id, []);
    refs.get(id).push(image);
  }
  const ids = [...refs.keys()];
  for (let offset = 0; offset < ids.length; offset += 128) {
    window.workshop.combatPortrait({ type: 'read', ids: ids.slice(offset, offset + 128) }).then(result => {
      for (const [id, url] of Object.entries(result)) {
        if (!url) continue;
        for (const image of refs.get(id)) {
          if (!image.isConnected || image.dataset.portrait !== id) continue;
          image.src = url;
          image.hidden = false;
        }
      }
    }).catch(() => {});
  }
}

export function setupPortraitFields() {
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-portrait-pick], [data-portrait-clear], [data-portrait-field] [data-generate-art]');
    if (!button) return;
    const field = button.closest('[data-portrait-field]');
    const status = field.querySelector('[data-portrait-status]');
    status.textContent = '';
    try {
      let selected;
      if (!button.hasAttribute('data-portrait-clear')) {
        button.disabled = true;
        let artToken;
        if (button.hasAttribute('data-generate-art')) {
          const text = visualText(button,['name','characterClass','description','creatureType','size']) || button.closest('.encounter-group')?.querySelector('h3')?.textContent || '';
          const brief=button.dataset.monsterBrief;
          delete button.dataset.monsterBrief;
          artToken = await requestArt('portrait',brief?[brief,text,visualText(button,['type'])].join('\n'):text,Boolean(brief));
          if (!artToken || !field.isConnected) return;
        }
        selected = await window.workshop.combatPortrait({ type: 'pick', artToken });
        if (!selected || !field.isConnected || field.closest('dialog:not([open])')) return;
      }
      const input = field.querySelector('input');
      const preview = field.querySelector('img');
      input.value = preview.dataset.portrait = selected?.id ?? '';
      preview.hidden = !selected;
      if (selected) preview.src = selected.url;
      else preview.removeAttribute('src');
      field.querySelector('[data-portrait-pick]').textContent = selected ? 'Заменить портрет…' : 'Выбрать портрет…';
      field.querySelector('[data-portrait-clear]').hidden = !selected;
      if (!selected) field.querySelector('[data-portrait-pick]').focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (issue) { status.textContent = ipcMessage(issue); }
    finally { button.disabled = false; }
  });
}
