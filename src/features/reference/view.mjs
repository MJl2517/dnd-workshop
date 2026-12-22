import { renderCopy } from './inline.mjs';
import { encode } from '../../renderer/ui/markup.mjs';
import { categories, defaultSources } from './catalog.mjs';

export function sourceOptions(select, entries) {
  const selected = select.value;
  const sources = [...new Set([...defaultSources, selected, ...entries.map(item => item.source)])].filter(Boolean);
  select.innerHTML = '<option value="">Все источники</option>' +
    sources.map(source => `<option value="${encode(source)}">${encode(source)}</option>`).join('');
  select.value = selected;
}

export function entryButtons(entries, kind) {
  return entries.map((item, index) => `<button class="result" type="button" data-${kind}="${index}">
    <strong>${encode(item.title)}</strong>
    ${item.english ? `<span>${encode(item.english)}</span>` : ''}
    <small>${[categories[item.type], item.source].filter(Boolean).map(encode).join(' · ')}</small>
  </button>`).join('');
}

export function renderEntry(item) {
  return `${item.facts.length ? `<dl class="reference-facts">${item.facts.map(([label, value]) =>
    `<div><dt>${encode(label)}</dt><dd>${encode(value)}</dd></div>`).join('')}</dl>` : ''}
    ${item.sections.map(section => `<section class="reference-section"><h3>${encode(section.title)}</h3>
      ${section.copy ? renderCopy(section, encode) : section.actions.map(action =>
        `<div class="reference-action">${action.name ? `<h4>${encode(action.name)}</h4>` : ''}${renderCopy(action, encode)}</div>`).join('')}
    </section>`).join('')}`;
}
