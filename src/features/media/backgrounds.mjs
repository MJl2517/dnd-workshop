import { $, encode, ipcMessage } from '../../renderer/ui/markup.mjs';

export function setupBackgrounds({ view, changeArt, runExclusive }) {
  const settings = $('#background-settings');
  const errorNote = $('#art-error');
  const options = $('#art-options');
  let art;

  function renderOptions() {
    options.innerHTML = Object.entries(art).map(([slot, image]) => `<section class="panel">
      <h3>${slot === 'play' ? 'На игре' : 'Мастерская'}</h3>
      <p class="caption">${image.source}${image.name ? ` · ${encode(image.name)}` : ''}${image.unavailable ? ' · исходный файл недоступен' : ''}</p>
      <div class="actions"><button class="button" data-slot="${slot}" data-op="pick">Выбрать файл…</button>
        <button class="button" data-slot="${slot}" data-op="fallback">Встроенный фон</button>
        ${image.previewAvailable ? `<button class="button" data-slot="${slot}" data-op="preview">Фон Огмы</button>` : ''}</div>
    </section>`).join('');
  }

  $('#background-settings-open').addEventListener('click', () => {
    if (!art) return;
    errorNote.hidden = true;
    renderOptions();
    settings.showModal();
  });
  settings.addEventListener('click', event => {
    const button = event.target.closest('[data-slot]');
    if (!button) return;
    runExclusive(async () => {
      errorNote.hidden = true;
      const { slot, op } = button.dataset;
      try {
        art[slot] = await changeArt(slot, op);
        renderOptions();
        settings.querySelector(`[data-slot="${slot}"][data-op="${op}"]`)?.focus();
        // Replace imagery in place so unsaved edits and scroll position survive.
        for (const image of view.querySelectorAll('.portal .art, .banner .art')) {
          const currentSlot = image.parentElement.classList.contains('warm') ? 'play' : 'workshop';
          if (currentSlot !== slot) continue;
          image.src = art[slot].url ?? `assets/${slot}.png`;
          image.dataset.local = Boolean(art[slot].url);
        }
      } catch (error) {
        errorNote.textContent = ipcMessage(error);
        errorNote.hidden = false;
      }
    });
  });

  return {
    setArt: initialArt => { art = initialArt; },
    artwork(slot) {
      const image = art[slot];
      return `<img class="art" alt="" data-local="${Boolean(image.url)}" src="${image.url ?? `assets/${slot}.png`}">`;
    }
  };
}
