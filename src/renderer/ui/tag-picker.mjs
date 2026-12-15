import { encode } from './markup.mjs';
import { cleanTag, tagKey, tagLimits } from '../../state/tags.mjs';

export function tagPickerFields(id, label) {
  return `<div class="tag-picker" id="${id}-picker">
    <label for="${id}">${label}</label>
    <div class="tag-picker-chips"></div>
    <input id="${id}" type="text" maxlength="${tagLimits.length}" autocomplete="off" role="combobox"
      aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-suggestions">
    <ul class="tag-picker-suggestions" id="${id}-suggestions" role="listbox" aria-label="Подсказки тегов" hidden></ul>
    <p class="caption tag-picker-status" role="status"></p>
  </div>`;
}

export function setupTagPicker(id, catalog, { initial = [], create = false, change = () => {}, ordered = false } = {}) {
  const input = document.getElementById(id);
  const root = input.closest('.tag-picker');
  const chips = root.querySelector('.tag-picker-chips');
  const suggestions = root.querySelector('.tag-picker-suggestions');
  const status = root.querySelector('.tag-picker-status');
  const chosen = new Map(initial.map(tag => [tagKey(tag), catalog.get(tagKey(tag)) ?? cleanTag(tag)]));
  const tags = [...catalog.entries()];
  if (!ordered) tags.sort((a, b) => a[1].localeCompare(b[1], 'ru', { sensitivity: 'base' }));
  let options = [];
  let active = -1;

  function drawChips() {
    chips.innerHTML = [...chosen.values()].map((tag, index) =>
      `<button class="button tag-picker-chip" type="button" data-chip="${index}" aria-label="Убрать тег ${encode(tag)}">${encode(tag)} <span aria-hidden="true">×</span></button>`
    ).join('');
  }

  function highlight(index) {
    active = index;
    for (const [optionIndex, option] of [...suggestions.querySelectorAll('button')].entries()) {
      option.setAttribute('aria-selected', String(optionIndex === active));
    }
    if (active >= 0) input.setAttribute('aria-activedescendant', `${id}-option-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function drawOptions(hide = false) {
    const raw = cleanTag(input.value);
    const query = tagKey(raw);
    const validNew = create && raw && !/[,;]/u.test(raw) && !catalog.has(query) && !chosen.has(query);
    options = hide || (create && !query) ? [] : tags
      .filter(([key]) => key.includes(query) && !chosen.has(key))
      .sort(([a], [b]) => Number(b.startsWith(query)) - Number(a.startsWith(query)))
      .slice(0, 8).map(([, tag]) => ({ tag, label: tag }));
    if (validNew && !hide) options.push({ tag: raw, label: `Создать тег «${raw}»` });
    suggestions.innerHTML = options.map(({ label }, index) => `<li role="presentation"><button type="button"
      tabindex="-1" id="${id}-option-${index}" role="option" aria-selected="false" data-option="${index}">${encode(label)}</button></li>`).join('');
    suggestions.hidden = options.length === 0;
    input.setAttribute('aria-expanded', String(!suggestions.hidden));
    highlight(-1);
    status.textContent = hide || !query || options.length ? '' :
      chosen.has(query) ? 'Тег уже выбран.' : create ? 'Введите один тег без запятой.' : 'Теги не найдены.';
  }

  function choose(index) {
    const option = options[index];
    if (!option) return;
    const { tag } = option;
    if (create && (chosen.size >= tagLimits.count || [...chosen.values(), tag].join(', ').length > tagLimits.total)) {
      status.textContent = 'Достигнут предел тегов для трека.';
      return;
    }
    chosen.set(tagKey(tag), tag);
    input.value = '';
    drawChips();
    input.focus();
    drawOptions(true);
    change([...chosen.values()]);
  }

  input.addEventListener('focus', () => drawOptions());
  input.addEventListener('input', () => drawOptions());
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (options.length) choose(active < 0 ? 0 : active);
      else if (chosen.has(tagKey(input.value))) { input.value = ''; drawOptions(); }
    } else if (event.key === 'Escape' && !suggestions.hidden) {
      event.preventDefault();
      drawOptions(true);
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      if (suggestions.hidden) drawOptions();
      if (!options.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight(active < 0 && step < 0 ? options.length - 1 : (active + step + options.length) % options.length);
      document.getElementById(`${id}-option-${active}`).scrollIntoView({ block: 'nearest' });
    }
  });
  root.addEventListener('focusout', event => { if (!root.contains(event.relatedTarget)) drawOptions(true); });
  suggestions.addEventListener('pointerdown', event => { if (event.target.closest('button')) event.preventDefault(); });
  suggestions.addEventListener('click', event => {
    const option = event.target.closest('[data-option]');
    if (option) choose(Number(option.dataset.option));
  });
  chips.addEventListener('click', event => {
    const chip = event.target.closest('[data-chip]');
    if (!chip) return;
    chosen.delete([...chosen.keys()][Number(chip.dataset.chip)]);
    drawChips();
    input.focus();
    drawOptions(true);
    change([...chosen.values()]);
  });
  drawChips();
  return {
    tags: () => [...chosen.values()],
    confirm() {
      if (!cleanTag(input.value)) return true;
      input.focus();
      status.textContent = 'Выберите подсказку или очистите поле.';
      return false;
    }
  };
}
