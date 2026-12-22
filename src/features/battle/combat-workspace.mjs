import { followsOwner } from './pet-order.mjs';
import { btn, encode, icon } from '../../renderer/ui/markup.mjs';
import { portraitImage } from '../../renderer/ui/portrait.mjs';
import { statusIcons, statusRules } from './effects.mjs';
import { effectTiming, isDefeated } from './turns.mjs';
import { conditions } from './encounters.mjs';
import { initiativeDiceMarkup } from './initiative-dialog.mjs';

const button = (label, marker, style = '', glyph = '') =>
  `<button type="button" class="button ${style}" ${marker}>${glyph ? icon(glyph) : ''}${label}</button>`;
const statusImage = status => Object.hasOwn(statusIcons, status) ?
  `<img class="status-icon" src="../features/battle/statuses/${statusIcons[status]}.svg" alt="">` : '';

function effectChip(battle, effect) {
  const timing = effectTiming(battle, effect);
  const status = effect.status ?? effect.label;
  const rules = Object.hasOwn(statusRules, status) ? statusRules[status] : '';
  const description = [timing && `Истекает: ${timing.end}.`, rules].filter(Boolean).join(' ');
  const help = `effect-tip-${encode(effect.id)}`;
  return `<span class="fighter-effect ${timing ? 'timed' : ''}">
    ${statusImage(status)}
    <span ${description ? `tabindex="0" aria-describedby="${help}"` : ''}>${encode(effect.label)}${timing ? ` · ${timing.remaining} р.` : ''}${effect.visible ? '' : ' · мастер'}</span>
    ${description ? `<span id="${help}" class="combat-tooltip" role="tooltip">${encode(description)}</span>` : ''}
    ${button('', `data-effect-remove="${encode(effect.id)}" aria-label="Снять ${encode(effect.label)}"`, 'icon-button', 'close')}
  </span>`;
}

function fighterCard(battle, item, index, state) {
  const id = encode(item.id);
  const name = encode(item.name);
  const isCurrent = index === battle.turn;
  const defeated = isDefeated(item);
  const outcome = item.escaped ? 'Сбежал' : defeated ? 'Повержен' : '';
  const lair = item.side === 'lair';
  const owner = item.ownerId == null ? null : battle.order.find(row => row.id === item.ownerId);
  const collapsed = state.collapsed.get(item.id) ?? Boolean(outcome || owner);
  const previous = followsOwner(item) ? undefined : battle.order.slice(0, index).findLast(row => !followsOwner(row));
  const next = followsOwner(item) ? undefined : battle.order.slice(index + 1).find(row => !followsOwner(row));
  const tags = [
    !owner && item.side === 'ally' && 'Союзник', (item.hidden || owner?.hidden) && 'Скрыт от игроков',
    !lair && !outcome && item.hp * 2 <= item.max && 'Окровавлен'
  ].filter(Boolean);
  const active = `data-set-active aria-label="Сделать активным: ${name}" ${isCurrent ? 'aria-current="step"' : ''} ${outcome ? 'disabled' : ''}`;
  const shownName = item.publicName || battle.publicOptions?.enemyNames !== false;
  const speeds = item.speeds ?? item.block?.speeds;
  const action = (label, marker, glyph, style) => button(label, marker, style, glyph);
  const stat = (label, value, glyph) => `<button type="button" class="button stat-pill stat-pill-button fighter-stat" data-fighter-edit title="Изменить параметры">${icon(glyph)}${label ? label + ' ' : ''}<strong>${value}</strong>${icon('edit')}</button>`;
  const quickHp = delta => button(delta > 0 ? `+${delta}` : `−${-delta}`,
    `data-hp-step="${delta}" aria-label="${delta > 0 ? 'Лечение' : 'Урон'} ${Math.abs(delta)}: ${name}"`, delta < 0 ? 'damage-step' : 'heal-step');
  const hpControls = () => `<form class="hp-form hp-actions">
        ${[-1, -5, -10].map(quickHp).join('')}
        <input class="damage-input" data-hp-amount type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="+/− хиты"
          aria-label="Изменить ОЗ: ${name}" value="${encode(state.amounts.get(item.id) ?? '')}">
        ${[1, 5, 10].map(quickHp).join('')}
      </form>`;
  const effects = item.effects ?? [];
  const concentrates = effects.some(effect => effect.status === 'Концентрация');
  const restore = defeated
    ? action('Вернуть в бой', 'data-fighter-defeated', 'skull')
    : item.escaped ? action('Вернуть сбежавшего', 'data-fighter-escaped', 'logout') : '';
  return `<article id="combatant-${id}" data-combatant="${id}" aria-label="${name}"
    class="combat-unit combat-card ${isCurrent ? 'acting active' : ''} ${item.side === 'ally' ? 'ally' : ''}
      ${item.escaped ? 'resolved escaped' : defeated ? 'resolved defeated' : !lair && item.hp * 2 <= item.max ? 'bloodied' : ''}
      ${owner ? 'combat-pet' : ''} ${collapsed ? 'collapsed' : ''} ${concentrates ? 'concentrating' : ''}">
    ${button(index + 1, active, 'combat-position turn-index')}
    <div class="combat-unit-content combat-main">
      <header class="combat-unit-head combat-heading">
        <div class="portrait-heading">${portraitImage(item.portraitId)}<div>
          <div class="combat-name-row"><h3><button class="fighter" data-fighter="${id}" aria-pressed="${state.selected === item.id}">${name}</button></h3>
          ${!item.hidden && item.side === 'enemy' && battle.publicOptions?.enemyNames === false ? action(shownName ? 'Имя открыто' : 'Имя скрыто', `data-public-name aria-label="${shownName ? 'Скрыть имя' : 'Открыть имя'}" aria-pressed="${shownName}"`, shownName ? 'eye' : 'eye-off', 'name-visibility-button') : ''}</div>
          <p class="caption">${owner ? `Питомец · ${encode(owner.name)}${item.independent ? ` · Иниц. ${item.initiative}` : ''}` : `Иниц. ${item.initiative} · ${encode(item.role)}`}${speeds ? ' · ' + encode(speeds) : ''}</p>
          ${item.lastInitiativeRoll ? initiativeDiceMarkup(item.lastInitiativeRoll, item.bonus ?? 0) : ''}
          ${outcome || tags.length ? `<div class="fighter-tags">
            ${outcome ? `<span class="outcome-tag">${icon(item.escaped ? 'logout' : 'skull')}${outcome}</span>` : ''}
            ${tags.map(tag => `<span>${tag}</span>`).join('')}</div>` : ''}
        </div></div>
        <div class="actions unit-tools combat-stats">
          ${lair ? '' : `${stat('КД', item.armor, 'shield')}
          <span class="hp-value">${stat('', `${item.hp} / ${item.max} ОЗ${item.temp ? ' · +' + item.temp + ' врем.' : ''}`, 'heart')}</span>`}
          ${collapsed ? restore : ''}
        </div>
        <div class="combat-card-utility-buttons">
          ${!defeated ? action(statusImage('Концентрация'), `data-fighter-concentration aria-label="Концентрация: ${name}" aria-pressed="${concentrates}" title="Концентрация"`, '', 'concentration-button') : ''}
          ${action('', `data-fighter-collapse aria-expanded="${!collapsed}" aria-label="${collapsed ? 'Раскрыть' : 'Свернуть'} карточку: ${name}"`, collapsed ? 'down' : 'up', 'card-collapse-button')}
        </div>
      </header>
      ${[true, false].map(timed => {
        const group = effects.filter(effect => Boolean(effectTiming(battle, effect)) === timed);
        return group.length ? `<div class="fighter-effects" aria-label="${timed ? 'Временные эффекты' : 'Долговременные состояния'}">
          <small>${timed ? 'До истечения' : 'До снятия'}</small>${group.map(effect => effectChip(battle, effect)).join('')}</div>` : '';
      }).join('')}
      ${collapsed ? (owner && !outcome ? `<div class="combat-pet-quick">${hpControls()}</div>` : '') : `<div class="unit-controls combat-controls">
        ${lair ? `<div><p class="combat-lair-notes">${encode(item.notes || 'Действия логова не заданы.')}</p></div>` : `<section aria-label="Управление ОЗ" class="combat-action-group">
          <h4>ОЗ <small title="Shift меняет временные ОЗ. Можно включить переключатель.">Shift · временные</small></h4>
          ${hpControls()}
          <label class="combat-temp"><input type="checkbox" role="switch" data-hp-temp ${state.temporary.has(item.id) ? 'checked' : ''}> Временные ОЗ</label>
        </section>`}
        <section class="combat-action-group" aria-label="Состояния и эффекты">
          <h4>Состояния и эффекты</h4>
          <div class="actions">
            <select data-standard-effect aria-label="Быстрое состояние: ${name}">
              <option value="">Выберите состояние</option>${conditions.map(label => `<option value="${label}">${label}</option>`).join('')}
            </select>${action('Состояние', 'data-fighter-effect', 'plus')}${action('', 'data-fighter-timed aria-label="Таймер эффекта" title="Таймер эффекта"', 'clock', 'icon-button')}
          </div>
          <form class="combat-custom"><input name="effect" maxlength="80" autocomplete="off" placeholder="Свой эффект" aria-label="Свой эффект: ${name}" required>
            <button type="submit" class="button icon-button" aria-label="Добавить свой эффект: ${name}">${icon('plus')}</button>
          </form>
        </section>
        <section class="combat-action-group" aria-label="Действия карточки">
          <h4>Участие в бою</h4><div class="actions">
            ${action(item.hidden ? 'Раскрыть' : 'Скрыть', 'data-fighter-visible', item.hidden ? 'eye' : 'eye-off')}
            ${restore || (lair ? '' : action('Повержен', 'data-fighter-defeated', 'skull') + action('Сбежал', 'data-fighter-escaped', 'logout'))}
            ${owner ? action('Снять с боя…', 'data-pet-remove') : action('Убрать из боя…','data-fighter-remove','trash')}
          </div>
          <h4 class="combat-reference-label">Карточка участника</h4><div class="actions">
            ${action('Параметры', 'data-fighter-edit', 'edit')}
            ${item.block ? action('Статблок', 'data-fighter-stat', 'book') : ''}
            ${item.side === 'player' ? action('Добавить питомца', 'data-fighter-pet', 'plus') : ''}
            ${!item.portraitId && item.block?.source === 'ttg' && item.block.id?.startsWith('ttg:') ?
              action('Загрузить портрет TTG', 'data-fighter-ttg', 'npc') : ''}
            ${!speeds && item.block?.source === 'ttg' && item.block.id?.startsWith('ttg:') ?
              action('Загрузить скорости TTG', 'data-fighter-ttg-speed', 'book') : ''}
          </div>
        </section>
        ${followsOwner(item) ? '' : `<details class="combat-order-tools" ${state.orderTools.has(item.id) ? 'open' : ''}><summary>Инициатива и порядок</summary>
          <div class="actions">
            ${lair ? '' : action('Бросить инициативу', 'data-fighter-roll', 'swords')}
            ${item.initiativeGroup ? action('Бросить за группу', 'data-fighter-group', 'group') : ''}
            ${item.alert && !item.alertUsed && !battle.initiativePrepared && battle.round === 1 ? action('Обмен (Бдительный)', 'data-fighter-exchange') : ''}
            ${previous ? action(previous.initiative === item.initiative ? 'Выше при ничьей' : 'Поднять в порядке', 'data-fighter-move="-1"', 'up') : ''}
            ${next ? action(next.initiative === item.initiative ? 'Ниже при ничьей' : 'Опустить в порядке', 'data-fighter-move="1"', 'down') : ''}
          </div>
        </details>`}
      </div>`}
    </div>
  </article>`;
}

export function turnClockLabel(clock) {
  if (!clock) return '';
  if (clock.unlimited) return 'Без лимита';
  const seconds = Math.ceil(Math.max(0, clock.paused ?? clock.deadline - Date.now()) / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function renderCombatWorkspace(campaign, profile, state, displaying) {
  const battle = profile.battle;
  const active = battle.order[battle.turn];
  return `<div class="combat-workspace combat-layout tracker-combat">
    <header class="combat-top combat-sticky-header">
      <div class="actions combat-context">
        ${btn('Сцена', 'scene', '', 'scene')}${btn('Журнал', 'journal', '', 'journal')}${btn('Путешествие', 'travel', '', 'pin')}
        ${button('Репутация', 'data-reputation-open', '', 'shield')}
        <span class="caption">${encode(campaign.name)} · ${encode(battle.title ?? campaign.encounter)}</span>
        ${button('Заготовки и бои', 'data-encounters-open', '', 'book')}
        ${button(displaying ? 'Скрыть от игроков' : 'Показать игрокам', 'data-battle-display', '', displaying ? 'unpresent' : 'present')}
        ${button('Настройки показа', 'data-battle-options')}
      </div>
      <div class="combat-toolbar">
        <div class="combat-heading">
          <p class="eyebrow">Раунд ${battle.round}</p><h1 tabindex="-1">Боевой порядок</h1>
          ${button('Добавить существо', 'data-battle-reinforce aria-label="Подкрепление"', 'combat-add-button', 'group')}
        </div>
        <div class="combat-counters" aria-label="Счётчики боя">
          <div><strong>${battle.round}</strong><span>Раунд</span></div>
          <div><strong>${battle.turn + 1}/${battle.order.length}</strong><span>Ход</span></div>
          <div><strong>${(battle.round - 1) * battle.order.length + battle.turn + 1}</strong><span>Всего ходов</span></div>
          ${battle.clock ? `<button class="button combat-clock" type="button" data-clock-toggle ${battle.clock.unlimited ? 'disabled' : ''} aria-label="${battle.clock.paused != null ? 'Продолжить' : 'Приостановить'} таймер хода">
            ${icon('clock')}<span role="timer" data-turn-clock>${turnClockLabel(battle.clock)}</span></button>` : ''}
          ${button('', 'data-clock-settings aria-label="Настроить таймер хода" title="Настроить таймер хода"', 'icon-button', 'clock')}
        </div>
      </div>
      <div class="combat-navigation toolbar-actions">
        ${button('Ход назад', 'id="retreat"', '', 'previous')}${button('Следующий ход', 'id="advance"', '', 'next')}
        ${button('Завершить раунд', 'id="end-round"', '', 'down')}${button('Завершить бой', 'data-combat-finish', 'danger', 'skull')}
      </div>
      <div class="turn-card combat-active-bar"><p class="combat-active-turn"><span>Сейчас ходит</span> <strong class="turn-name">${encode(active.name)}</strong></p>
        <p class="combat-hotkeys" aria-label="Горячие клавиши боя">${icon('keyboard')} <span class="eyebrow">Раунд ${battle.round}</span>
          <span><kbd>←</kbd>/<kbd>→</kbd> ход</span><span><kbd>Shift</kbd> + стрелка раунд</span>
          <span><kbd>Enter</kbd> применить ± ОЗ</span>${battle.clock ? ' <span><kbd>Пробел</kbd> таймер</span>' : ''}</p>
      </div>
    </header>
    <div class="combat-cards combat-list">${battle.order.map((fighter, index) => fighterCard(battle, fighter, index, state)).join('')}</div>
    <div class="combat-actions">
      <button class="button danger hold" type="button" id="hold-reset" aria-describedby="reset-help"><span>Удержать для сброса</span></button>
      <button class="plain confirm-link" type="button" id="reset-open">Подтвердить без удержания</button>
      <p class="caption" id="reset-help">Сброс удалит текущий прогресс боя.</p>
    </div>
  </div>`;
}
