import { encode } from '../../renderer/ui/markup.mjs';
import { tagKey } from '../../state/tags.mjs';

export function choiceFields(label) {
  return `${label ? `<label class="rep-choice-search">${label}<input type="search" data-rep-choice-search autocomplete="off"></label>` : ''}
    <div class="rep-choice-items" data-choice-list></div>
    <div class="npc-page" data-choice-pages hidden>
      <button class="button" type="button" data-choice-step="-1">Назад</button>
      <span class="caption" role="status"></span>
      <button class="button" type="button" data-choice-step="1">Дальше</button>
    </div>`;
}

export function mountChoices(root, items, { checked = [], single, limit = Infinity, onLimit = () => {}, onChange } = {}) {
  const search = root.querySelector('[data-rep-choice-search]');
  const list = root.querySelector('[data-choice-list]');
  const pages = root.querySelector('[data-choice-pages]');
  const selected = new Set(checked);
  const size = 16;
  let page = 0;
  function draw() {
    const words = tagKey(search?.value ?? '').split(' ').filter(Boolean);
    const matching = items.filter(item => {
      const text = tagKey([item.name, item.summary, ...(item.tags ?? [])].join(' '));
      return words.every(word => text.includes(word));
    });
    const count = Math.max(1, Math.ceil(matching.length / size));
    page = Math.max(0, Math.min(page, count - 1));
    list.innerHTML = matching.slice(page * size, (page + 1) * size).map(item => {
      const caption = item.summary || item.tags?.join(' · ');
      const info = `<span>${item.meta !== undefined ? `<strong>${encode(item.name)}</strong>` : encode(item.name)}
        ${caption ? `<small>${encode(caption)}</small>` : ''}${item.meta ? `<small class="rep-choice-meta">${encode(item.meta)}</small>` : ''}</span>`;
      return single ? `<button class="button" type="button" data-choice-id="${encode(item.id)}">${info}</button>` :
        `<label><input type="checkbox" data-choice-id="${encode(item.id)}" ${selected.has(item.id) || item.disabled ? 'checked' : ''}
          ${item.disabled ? 'disabled' : ''}>${info}</label>`;
    }).join('') || '<p class="caption">Совпадений нет.</p>';
    pages.hidden = count === 1;
    pages.querySelector('span').textContent = `${page + 1} / ${count}`;
    pages.querySelector('[data-choice-step="-1"]').disabled = page === 0;
    pages.querySelector('[data-choice-step="1"]').disabled = page === count - 1;
  }
  search?.addEventListener('input', () => { page = 0; draw(); });
  search?.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); });
  pages.addEventListener('click', event => {
    const delta = Number(event.target.closest('button')?.dataset.choiceStep);
    if (delta) { page += delta; draw(); }
  });
  list.addEventListener('change', event => {
    const id = event.target.dataset.choiceId;
    if (!id) return;
    if (!event.target.checked) selected.delete(id);
    else if (selected.size < limit) selected.add(id);
    else { event.target.checked = false; onLimit(); }
    onChange?.(selected.size);
  });
  if (single) list.addEventListener('click', event => {
    const id = event.target.closest('button')?.dataset.choiceId;
    if (id) single(items.find(item => item.id === id));
  });
  draw();
  return { selected: () => [...selected] };
}
