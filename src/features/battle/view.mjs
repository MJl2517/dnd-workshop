import { encode, icon } from '../../renderer/ui/markup.mjs';
import { banner } from '../../renderer/ui/interior.mjs';
import { renderCombatWorkspace } from './combat-workspace.mjs';

const encounterButton = `<button class="button" type="button" data-encounters-open>${icon('book')}Заготовки и бои</button>`;

export function renderBattle(campaign, profile, artwork, state, displaying = false) {
  const battle = profile.battle;
  if (!battle) {
    return banner(campaign.name, campaign.encounter, 'live', 'Подготовка инициативы', 'battle', artwork) +
      `<div class="layout warm"><section class="panel"><h2>Инициатива</h2>
        <form id="initiative" class="initiative-form">
          ${campaign.creatures.map(([name, role, initiative], index) => `<div class="draft-row"><label><span><strong>${encode(name)}</strong> <small class="muted">· ${role}</small></span><input type="number" min="-99" max="99" step="1" name="initiative" value="${initiative}" required aria-label="Инициатива: ${encode(name)}"></label><button type="button" class="button icon-button remove-fighter" data-remove-fighter="${index}" aria-label="Убрать из состава: ${encode(name)}">${icon('close')}</button></div>`).join('')}
          ${campaign.creatures.length ? `<button type="submit" class="button primary">${icon('swords')} Начать бой</button>` : '<p class="muted">Участников пока нет.</p>'}
        </form>
        <div class="actions">${encounterButton}<button type="button" class="button" id="roster-open" ${campaign.creatures.length >= 40 ? 'disabled' : ''}>${icon('plus')} Добавить участника</button></div>
      </section><aside class="panel"><h2>${encode(campaign.scene)}</h2><p class="muted">Проверьте значения инициативы перед началом. При равных бросках сохраняется порядок списка.</p></aside></div>`;
  }
  return renderCombatWorkspace(campaign, profile, state, displaying);
}
