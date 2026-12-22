import { encode } from './markup.mjs';

export function petFields(pet, inBattle = false) {
  return `<label class="monster-field">Имя питомца<input name="name" maxlength="90" value="${encode(pet?.name ?? '')}" required></label>
    <div class="monster-edit-grid">
      <label class="monster-field">Максимальные ОЗ<input name="hp" type="number" min="1" max="9999" value="${pet?.hp ?? ''}" required></label>
      <label class="monster-field">Скорость, футы<input name="speed" type="number" min="0" max="999" value="${pet?.speed ?? ''}" required></label>
      <label class="monster-field">КД<input name="armor" type="number" min="0" max="99" value="${pet?.armor ?? ''}" required></label>
    </div>
    <div class="pet-options">
      ${inBattle ? '' : `<label class="party-attendance"><input type="checkbox" role="switch" name="participates" ${pet?.participates === false ? '' : 'checked'}> Участвует в бою</label>`}
      <div class="pet-turn">
        <label class="party-attendance"><input type="checkbox" role="switch" name="independent" ${pet?.independent ? 'checked' : ''}> Своя инициатива</label>
        <small class="caption">Ходит сразу после хозяина</small>
        <label class="monster-field">Бонус инициативы<input name="petBonus" type="number" min="-20" max="20" value="${pet?.bonus ?? 0}"></label>
      </div>
    </div>`;
}

export const petValues = form => ({
  participates: form.has('participates'), independent: form.has('independent'), bonus: Number(form.get('petBonus')),
  name: form.get('name'), hp: Number(form.get('hp')), speed: Number(form.get('speed')), armor: Number(form.get('armor'))
});
