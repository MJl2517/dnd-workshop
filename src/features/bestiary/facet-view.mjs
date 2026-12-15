import { encode, icon } from '../../renderer/ui/markup.mjs';
import { facetLabels } from './facets.mjs';

export function bestiaryFilters(filters, fitting) {
  return `<aside class="panel bestiary-filters" aria-labelledby="bestiary-filters-title">
    <header><h2 id="bestiary-filters-title">Фильтры</h2><button class="button" type="button" data-facets-clear>Сбросить</button></header>
    <fieldset class="bestiary-cr">
      <legend>Показатель опасности</legend>
      <label>От<input type="text" name="min" data-cr-bound inputmode="text" maxlength="10" value="${encode(filters.min)}" placeholder="0"></label>
      <label>До<input type="text" name="max" data-cr-bound inputmode="text" maxlength="10" value="${encode(filters.max)}" placeholder="1/2"></label>
    </fieldset>
    <p class="inline-error" data-facets-error hidden role="status"></p>
    ${fitting != null ? `<label class="monster-budget-filter"><input data-monster-fit type="checkbox" role="switch" ${filters.fit ? 'checked' : ''}>
      В пределах ${fitting} XP</label>` : ''}
    ${Object.entries(facetLabels).filter(([key]) => key !== 'origin').map(([key, label]) => `<details data-facet="${key}" ${['type', 'habitat'].includes(key) ? 'open' : ''}>
      <summary>${label} <small data-facet-count></small></summary><div data-facet-options></div>
    </details>`).join('')}
  </aside>`;
}

export function facetFields(key, options, chosen) {
  if (!options.length) return '<p class="caption">Нет доступных значений.</p>';
  return `${options.length > 10 ? `<input type="search" data-facet-query aria-label="Поиск: ${facetLabels[key]}" placeholder="Найти значение" autocomplete="off">` : ''}
    <div class="bestiary-facet-options">${options.map(option => `<label>
      <input type="checkbox" data-facet-value="${encode(option.key)}" ${chosen.has(option.key) ? 'checked' : ''}>
      <span>${encode(option.label)}</span></label>`).join('')}</div>
    <p class="caption" data-facet-empty hidden>Совпадений нет.</p>`;
}

export function activeFilterChips(filters, options) {
  const chips = [];
  function add(facet, value, text) {
    chips.push(`<button class="button bestiary-chip" type="button" data-filter-remove="${facet}" data-filter-key="${encode(value)}"
      aria-label="Убрать фильтр ${encode(text)}">${encode(text)}${icon('close')}</button>`);
  }
  if (filters.query.trim()) add('query', '', `Поиск · ${filters.query.trim()}`);
  if (filters.min) add('min', '', `ПО от ${filters.min}`);
  if (filters.max) add('max', '', `ПО до ${filters.max}`);
  if (filters.fit) add('fit', '', 'В пределах бюджета');
  for (const [facet, keys] of Object.entries(filters.facets)) {
    for (const key of keys) {
      const label = options[facet].find(option => option.key === key)?.label ??
        (key === 'unknown' ? 'Не указано' : key.replace(/^value:/, ''));
      add(facet, key, `${facetLabels[facet]} · ${label}`);
    }
  }
  return chips.join('');
}
