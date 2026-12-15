import { $, encode } from '../../renderer/ui/markup.mjs';
import { catalogPage, drawPaging, pagingFields } from './catalog.mjs';
import { maxPlaylistTracks } from './model.mjs';
import { knownTags } from '../../state/tags.mjs';
import { setupTagPicker, tagPickerFields } from '../../renderer/ui/tag-picker.mjs';

export function playlistPickerFields() {
  return `<details class="audio-playlist-picker">
    <summary>Добавить треки</summary>
    <label for="audio-picker-search">Поиск по названию и тегам</label>
    <input id="audio-picker-search" type="search" maxlength="130" autocomplete="off">
    ${tagPickerFields('audio-picker-tags', 'Фильтр по тегам')}
    <div id="audio-picker-results" aria-label="Найденные треки"></div>
    ${pagingFields('audio-picker-pager')}
    <div class="audio-track-actions">
      <button class="button" type="button" id="audio-picker-apply" disabled>Добавить выбранные</button>
      <span class="caption" id="audio-picker-status" role="status"></span>
    </div>
  </details>`;
}

export function setupPlaylistPicker(catalog, getOrder, append) {
  const search = $('#audio-picker-search');
  const results = $('#audio-picker-results');
  const paging = $('#audio-picker-pager');
  const apply = $('#audio-picker-apply');
  const status = $('#audio-picker-status');
  const pending = new Set();
  let page = 0;
  const tagFilter = setupTagPicker('audio-picker-tags', knownTags(catalog), { change: reset });

  function showSelection(message = '') {
    const count = pending.size;
    apply.textContent = count ? `Добавить выбранные (${count})` : 'Добавить выбранные';
    apply.disabled = count === 0;
    status.textContent = message || (count ? `Выбрано: ${count}` : '');
  }

  function render() {
    const added = new Set(getOrder());
    const current = catalogPage(catalog, search.value, tagFilter.tags(), page);
    page = current.page;
    results.innerHTML = current.tracks.map(({ id, title, tags }) => {
      const already = added.has(id);
      return `<label class="audio-picker-track">
        <input type="checkbox" data-picked-track="${encode(id)}" aria-label="${encode(title)}"
          ${already || pending.has(id) ? 'checked' : ''} ${already ? 'disabled' : ''}>
        <span>${encode(title)}<small>${already ? 'В плейлисте' : encode(tags.join(' · '))}</small></span>
      </label>`;
    }).join('') || `<p class="caption">${catalog.length ? 'Совпадений нет.' : 'В аудиотеке пока нет треков.'}</p>`;
    drawPaging(paging, current);
    showSelection();
  }

  function reset() { page = 0; render(); }
  search.addEventListener('input', reset);
  search.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); });
  paging.addEventListener('click', event => {
    const delta = Number(event.target.closest('button')?.dataset.pageDelta);
    if (!delta) return;
    page += delta;
    render();
  });
  results.addEventListener('change', event => {
    const { checked, dataset } = event.target;
    if (!dataset.pickedTrack) return;
    const id = dataset.pickedTrack;
    if (!checked) pending.delete(id);
    else if (getOrder().length + pending.size < maxPlaylistTracks) pending.add(id);
    else {
      event.target.checked = false;
      showSelection(`Плейлист вмещает до ${maxPlaylistTracks} треков.`);
      return;
    }
    showSelection();
  });
  apply.addEventListener('click', () => {
    const selected = [...pending];
    pending.clear();
    append(selected);
    search.focus();
    showSelection(`Добавлено: ${selected.length}`);
  });
  return {
    render,
    get pending() { return pending.size; },
    focus() { apply.closest('details').open = true; apply.focus(); }
  };
}
