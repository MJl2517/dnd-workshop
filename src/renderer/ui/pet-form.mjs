import { encode } from './markup.mjs';

export function petFields(pet) {
  return `<label class="monster-field">Имя питомца<input name="name" maxlength="90" value="${encode(pet?.name ?? '')}" required></label>
    <div class="monster-edit-grid">
      <label class="monster-field">Максимальные ОЗ<input name="hp" type="number" min="1" max="9999" value="${pet?.hp ?? ''}" required></label>
      <label class="monster-field">Скорость, футы<input name="speed" type="number" min="0" max="999" value="${pet?.speed ?? ''}" required></label>
      <label class="monster-field">КД<input name="armor" type="number" min="0" max="99" value="${pet?.armor ?? ''}" required></label>
    </div>`;
}

export const petValues = form => ({
  name: form.get('name'), hp: Number(form.get('hp')), speed: Number(form.get('speed')), armor: Number(form.get('armor'))
});
