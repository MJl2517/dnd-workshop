import { tagKey } from '../../state/tags.mjs';

const pageSize = 24;

export function catalogPage(tracks, query, tags, requested, size = pageSize) {
  const words = tagKey(query).split(' ').filter(Boolean);
  const wanted = tags.map(tagKey);
  // Keep the search over the entire local catalog and render only the current page.
  const matches = tracks.filter(track => {
    const keys = track.tags.map(tagKey);
    const text = [tagKey(track.title), ...keys].join(' ');
    return wanted.every(tag => keys.includes(tag)) && words.every(word => text.includes(word));
  });
  const count = matches.length;
  const pages = Math.max(1, Math.ceil(count / size));
  const page = Math.max(0, Math.min(requested, pages - 1));
  return { page, pages, count, tracks: matches.slice(page * size, (page + 1) * size) };
}

export function pagingFields(id) {
  return `<nav id="${id}" class="audio-catalog-pages" aria-label="Страницы треков" hidden>
    <button class="button" type="button" data-page-delta="-1">Назад</button>
    <span class="caption" role="status"></span>
    <button class="button" type="button" data-page-delta="1">Дальше</button>
  </nav>`;
}

export function drawPaging(paging, { page, pages, count }) {
  paging.hidden = pages === 1;
  paging.querySelector('span').textContent = `${page + 1} / ${pages} · ${count} треков`;
  const previous = paging.querySelector('[data-page-delta="-1"]');
  const next = paging.querySelector('[data-page-delta="1"]');
  previous.disabled = page === 0;
  next.disabled = page + 1 === pages;
  if (document.activeElement?.disabled && paging.contains(document.activeElement)) {
    if (!next.disabled) next.focus();
    else if (!previous.disabled) previous.focus();
  }
}
