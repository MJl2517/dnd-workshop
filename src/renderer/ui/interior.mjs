import { encode, icon } from './markup.mjs';

export function banner(eyebrow, title, mode, description, page, artwork) {
  const nav = [['scene','Сцена','scene'], ['battle','Бой','swords'], ['journal','Журнал','journal'], ['travel','Путешествие','pin']];
  return `<section class="banner ${mode === 'live' ? 'warm' : 'cool'}">
    ${artwork(mode === 'live' ? 'play' : 'workshop')}
    <div><div class="eyebrow">${encode(eyebrow)}</div>
      <h1 tabindex="-1">${encode(title)}</h1><p>${encode(description)}</p></div>
    ${mode === 'live' && ['battle','travel'].includes(page) ? `<nav class="mode-links" aria-label="Разделы встречи">${nav.map(([target, label, glyph]) =>
      `<button class="button" data-go="${target}" ${page === target ? 'aria-current="page"' : ''}>${icon(glyph)}${label}</button>`).join('')}<button class="button" type="button" data-reputation-open>${icon('shield')}Репутация</button></nav>` : ''}
  </section>`;
}

export function noteForm(area, value, index = '') {
  const label = area === 'journal' ? 'Заметки встречи' : 'Заметки к сцене';
  return `<form class="note" data-note="${area}" data-index="${index}">
    <label for="note-text">${label}</label>
    <textarea id="note-text" maxlength="12000">${encode(value)}</textarea>
    <button class="button" type="submit">Сохранить заметку</button>
  </form>`;
}
