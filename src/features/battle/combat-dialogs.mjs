import { $, encode } from '../../renderer/ui/markup.mjs';
import { battleExperience } from './experience.mjs';
import { battleDisplayOptions, timerDefaults } from './turns.mjs';

const xpOptions = form => ({
  defeatedXp: form.has('defeated'), escapedXp: form.get('escaped'), pool: form.get('pool') === '' ? null : Number(form.get('pool')),
  adjustment: Number(form.get('adjustment')), allies: form.getAll('ally').map(Number)
});

const displayFields = [['enemyNames', 'Имена противников'], ['playerHp', 'ОЗ героев'],
  ['armor', 'КД участников'], ['speeds', 'Скорости участников']];

export function displaySettingsFields(profile) {
  const defaults = battleDisplayOptions(profile);
  return `<p class="caption">Настройки действуют на экран игроков в этой кампании и сохраняются для следующих боёв. Скрытых участников видит только мастер.</p>
    ${displayFields.map(([key, title]) => `<label class="combat-temp"><input type="checkbox" name="${key}" role="switch" ${defaults[key] ? 'checked' : ''}> ${title}</label>`).join('')}`;
}

export const displaySettingsValues = values => Object.fromEntries(displayFields.map(([key]) => [key, values.has(key)]));

export function clockSettings(entry, profile, save) {
  const timer = profile.combatTimer ?? timerDefaults;
  entry.open({ title: 'Таймер хода', caption: 'Сохранить',
    fields: `<label class="combat-temp"><input type="checkbox" name="enabled" role="switch" ${timer.enabled ? 'checked' : ''}> Включить таймер хода</label>
      <label class="monster-field">Секунд на ход<input name="seconds" type="number" min="5" max="900" required value="${timer.seconds}"></label>
      <label class="combat-temp"><input type="checkbox" name="skipNpc" role="switch" ${timer.skipNpc ? 'checked' : ''}> Без ограничения для NPC и логова</label>`,
    submit: form => save({ enabled: form.has('enabled'), seconds: Number(form.get('seconds')), skipNpc: form.has('skipNpc') })
  });
}

function xpCopy(xp) {
  return `${xp.total} XP суммарно · ${xp.share == null ? 'нет получателей' : `${xp.share} XP на получателя`}
    · героев: ${xp.players}, союзников: ${xp.allyCount}${xp.unknown ? ` · XP неизвестен для ${xp.unknown} противников` : ''}`;
}

export function finishBattle(entry, battle, save) {
  const allies = battle.order.filter(fighter => fighter.side === 'ally' && fighter.ownerId == null);
  entry.open({ title: 'Завершить бой', context: battle.title ?? '', caption: 'Завершить и записать XP',
    fields: `<div class="portrait-fields">
      <label class="combat-temp"><input type="checkbox" name="defeated" role="switch" checked> Начислить за побеждённых</label>
      <label class="monster-field">Опыт за сбежавших<select name="escaped"><option value="none">Не начислять</option><option value="half">Половина</option><option value="full">Полностью</option></select></label>
      <div class="monster-edit-grid">
        <label class="monster-field">Своя сумма XP<input name="pool" type="number" min="0" max="2000000" placeholder="Из участников"></label>
        <label class="monster-field">Поправка XP<input name="adjustment" type="number" min="-2000000" max="2000000" value="0"></label>
      </div>
      ${allies.length ? `<details><summary>Разделить с союзниками</summary><div class="rep-choice-items">${allies.map(fighter =>
    `<label class="combat-temp"><input type="checkbox" name="ally" value="${fighter.id}">${encode(fighter.name)}</label>`).join('')}</div></details>` : ''}
      <p class="caption" id="combat-xp-preview" role="status"></p></div>`,
    submit: form => save(xpOptions(form))
  });
  const view = $('#combat-xp-preview');
  const form = $('#entry-form');
  const update = () => {
    try { view.textContent = xpCopy(battleExperience(battle, xpOptions(new FormData(form)))); }
    catch (issue) { view.textContent = issue.message; }
  };
  view.closest('.portrait-fields').addEventListener('input', update);
  update();
}

export function showExperience(entry, xp) {
  entry.open({ title: 'Опыт за бой', caption: 'Готово',
    fields: `<p>${encode(xpCopy(xp))}</p><p class="caption">Побеждено: ${xp.defeated} · сбежало: ${xp.escaped}</p>`,
    submit: () => entry.close()
  });
}

export function exchangeInitiative(entry, battle, source, save) {
  const candidates = battle.order.filter(item => item !== source && item.ownerId == null && ['ally', 'player'].includes(item.side) &&
    !item.defeated && !item.escaped && !item.effects?.some(effect => effect.status === 'Недееспособный'));
  entry.open({ title: 'Обмен инициативой', context: source.name, caption: 'Поменяться',
    fields: candidates.length ? `<div class="rep-choice-items">${candidates.map(item => `<label class="combat-temp">
      <input type="radio" name="ally" value="${item.id}" required> ${encode(item.name)} · ${item.initiative}</label>`).join('')}</div>` :
      '<p class="caption">В этом бою нет доступных союзников для обмена.</p>',
    submit: form => { if (form.has('ally')) save(Number(form.get('ally'))); }
  });
}
