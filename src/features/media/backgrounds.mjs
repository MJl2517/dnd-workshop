import { $, encode, ipcMessage } from '../../renderer/ui/markup.mjs';

export function setupBackgrounds({ view, changeArt, runExclusive }) {
  const settings = $('#background-settings');
  const errorNote = $('#art-error');
  const options = $('#art-options');
  let art;

  let slot = 'play';
  let group = 0;
  let revision = 0;

  async function renderOptions() {
    const current = ++revision;
    const image = art[slot];
    options.innerHTML = `<div class="art-targets">${['play','workshop'].map(key=>{
      const item=art[key];
      return `<button type="button" data-target="${key}" aria-pressed="${key===slot}">
        <img alt="" src="${item.url ?? 'assets/'+key+'.png'}">
        <span>${key==='play'?'На игре':'Мастерская'}<small>${encode(item.source)}${item.name?' · '+encode(item.name):''}</small></span>
      </button>`;
    }).join('')}</div>
      ${image.unavailable?'<p class="caption">Исходный файл недоступен</p>':''}
      <div class="actions">${image.themes.map((name,index)=>
        `<button class="button" data-group="${index}" aria-pressed="${group===index}">${encode(name)}</button>`).join('')}</div>
      <div class="art-grid" aria-live="polite">${image.themes.length?'Загрузка иллюстраций…':''}</div>
      <div class="actions"><button class="button" data-slot="${slot}" data-op="pick">Выбрать файл…</button>
        <button class="button" data-slot="${slot}" data-op="fallback">Встроенный фон</button>
        ${image.previewAvailable ? `<button class="button" data-slot="${slot}" data-op="preview">Фон Огмы</button>` : ''}</div>`;
    if (!image.themes.length) return;
    try {
      const images = await changeArt(slot,'gallery:'+group);
      if (current!==revision) return;
      options.querySelector('.art-grid').innerHTML=images.map((url,i)=>`<button type="button" data-slot="${slot}"
        data-op="apply:${group}:${i}" aria-pressed="${group===image.group&&i===image.index}"
        aria-label="${encode(image.themes[group])} № ${i+1}" ${url?'':'disabled'}>
        ${url?`<img alt="" src="${url}">`:'Недоступно'}</button>`).join('');
    } catch (error) {
      if(current===revision) options.querySelector('.art-grid').textContent=ipcMessage(error);
    }
  }

  $('#background-settings-open').addEventListener('click', () => {
    if (!art) return;
    errorNote.hidden = true;
    group=art[slot].group??0;
    renderOptions();
    settings.showModal();
  });
  settings.addEventListener('click', event => {
    const button = event.target.closest('button');
    if(button?.dataset.target || button?.hasAttribute('data-group')) {
      if(button.dataset.target) {
        slot = button.dataset.target;
        group = art[slot].group ?? group;
      } else group = Number(button.dataset.group);
      errorNote.hidden=true;
      const focus = button.dataset.target ? '[data-target="'+slot+'"]' : '[data-group="'+group+'"]';
      renderOptions();
      options.querySelector(focus)?.focus();
      return;
    }
    if (!button?.dataset.slot) return;
    runExclusive(async () => {
      errorNote.hidden = true;
      const { slot, op } = button.dataset;
      try {
        art[slot] = await changeArt(slot, op);
        await renderOptions();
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
