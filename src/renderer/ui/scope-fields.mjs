import { encode } from './markup.mjs';

export function scopeFields(context, selected = 'campaign') {
  return `<fieldset class="choice-group"><legend>Область хранения</legend>
    ${['campaign', 'setting'].map(level => `<label>
      <input type="radio" name="scope" value="${level}" ${level === (selected === 'setting' ? 'setting' : 'campaign') ? 'checked' : ''}>
      <span>${level === 'setting' ? 'Сеттинг' : 'Кампания'} · ${encode(context[level].name)}</span>
    </label>`).join('')}
  </fieldset>`;
}
