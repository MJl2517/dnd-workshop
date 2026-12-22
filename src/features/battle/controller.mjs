import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { loadPortraits, portraitField, withTtgPortrait } from '../../renderer/ui/portrait.mjs';
import { holdToConfirm } from '../../renderer/ui/hold-to-confirm.mjs';
import { conditions, hitDiceFormula } from './encounters.mjs';
import { renderBattle } from './view.mjs';
import { clockSettings, displaySettingsFields, displaySettingsValues, exchangeInitiative, finishBattle, showExperience } from './combat-dialogs.mjs';
import { turnClockLabel } from './combat-workspace.mjs';
import { statusIcons, statusRules } from './effects.mjs';
import { isDefeated } from './turns.mjs';
import { followsOwner } from './pet-order.mjs';
import { petFields, petValues } from '../../renderer/ui/pet-form.mjs';
import { openInitiative } from './initiative-dialog.mjs';

const rosterFields = `<label for="fighter-name">Имя участника</label><input id="fighter-name" name="name" maxlength="60" required>
  <label for="fighter-side">Сторона</label><select id="fighter-side" name="side"><option value="ally">Союзник</option><option value="enemy">Противник</option></select>
  <div class="roster-fields">
    <label>Инициатива <input type="number" name="initiative" min="-99" max="99" value="10" required></label>
    <label>Максимум ОЗ <input type="number" name="max" min="1" max="9999" value="10" required></label>
    <label>КД <input type="number" name="armor" min="0" max="99" value="10" required></label>
  </div>`;

export function setupBattle({ view, getCampaign, getProfile, change, render, entry, artwork, isBusy, onWindowBlur,
  encounters, bestiary, showPlayers, onDisplay, showError }) {
  const resetDialog = $('#reset-dialog');
  const cards = { selected: undefined, amounts: new Map(), collapsed: new Map(), temporary: new Set(), orderTools: new Set() };
  let boardId;
  let interval;
  let displayed;
  let lastBoard;
  let changes;
  const isDisplaying = () => displayed?.kind === 'combat' && displayed.id === getCampaign()?.id;
  const fromCard = node => {
    const id = node.closest('[data-combatant]')?.dataset.combatant;
    return id === undefined ? undefined : getProfile()?.battle?.order.find(item => String(item.id) === id);
  };
  const focusIn = (item, control) => `#combatant-${item.id} ${control}`;
  onDisplay(image => {
    displayed = image;
    const control = view.querySelector('[data-battle-display]');
    if (control) {
      const active = isDisplaying();
      control.innerHTML = `${icon(active ? 'unpresent' : 'present')}${active ? 'Скрыть от игроков' : 'Показать игрокам'}`;
    }
  });

  function resetSelection() {
    cards.selected = undefined;
    cards.amounts.clear();
    cards.collapsed.clear();
    cards.temporary.clear();
    cards.orderTools.clear();
    boardId = undefined;
    lastBoard = undefined;
    changes = undefined;
  }

  function resetBattle() {
    change({ type: 'reset' }, () => {
      if (resetDialog.open) resetDialog.close();
      resetSelection();
      render('heading');
    });
  }

  const hold = holdToConfirm({ canStart: () => !isBusy(), confirm: resetBattle, duration: 1100 });
  onWindowBlur(hold.cancel);
  $('#confirm-reset').addEventListener('click', resetBattle);

  function openRoster() {
    entry.open({
      title: 'Добавить участника', context: getCampaign().name, fields: rosterFields, caption: 'Добавить в бой',
      submit: fields => change({
        type: 'roster-add', name: fields.get('name'), side: fields.get('side'),
        initiative: Number(fields.get('initiative')), max: Number(fields.get('max')), armor: Number(fields.get('armor'))
      }, () => {
        entry.close();
        render('#roster-open');
      })
    });
  }

  function commit(action, focus, editing = false) {
    change(action, () => {
      if (editing) entry.close();
      render(focus);
    });
  }

  function editFighter(item) {
    const lair = item.side === 'lair';
    const number = (key, label, min, max, value = item[key]) =>
      `<label class="monster-field">${label}<input type="number" name="${key}" min="${min}" max="${max}" value="${value}" required></label>`;
    entry.open({
      title: 'Параметры участника', context: item.name, caption: 'Сохранить параметры',
      fields: `<div class="portrait-layout">${portraitField(item.portraitId)}<div class="portrait-fields">
        <label class="monster-field">Имя участника<input name="name" maxlength="120" value="${encode(item.name)}" required></label>
        <div class="monster-edit-grid">
          ${lair ? '' : `${number('hp', 'Текущие ОЗ', 0, 9999)}${number('max', 'Максимальные ОЗ', 1, 9999)}
          ${number('temp', 'Временные ОЗ', 0, 9999, item.temp ?? 0)}${number('armor', 'КД', 0, 99)}`}
          ${!followsOwner(item) ? number('initiative', 'Инициатива', -99, 99) : ''}
        </div>${lair ? '' : `<label class="monster-field">Скорости<input name="speeds" maxlength="1200" value="${encode(item.speeds ?? item.block?.speeds ?? '')}"></label>`}
        ${item.side === 'player' ? `<label class="combat-temp"><input type="checkbox" role="switch" name="alert" ${item.alert ? 'checked' : ''}> Бдительный · разрешить обмен инициативой</label>` : ''}
        </div></div>`,
      submit(values) {
        const fields = Object.fromEntries(values);
        for (const key of ['hp', 'max', 'temp', 'armor', 'initiative']) if (values.has(key)) fields[key] = Number(fields[key]);
        if (item.side === 'player') fields.alert = values.has('alert');
        commit({ type: 'update-fighter', id: item.id, fields }, focusIn(item, '[data-fighter-edit]'), true);
      }
    });
    loadPortraits($('#entry-form'));
  }

  function editEffects(item, timed) {
    entry.open({
      title: timed ? 'Таймер эффекта' : 'Состояние участника', context: item.name, caption: 'Добавить состояние',
      fields: `<div class="condition-editor">
        <section><label class="monster-field">Найти стандартное состояние<input type="search" data-condition-search data-entry-initial maxlength="80" autocomplete="off"></label>
          <div class="conditions-picker" role="group" aria-label="Стандартные состояния">${conditions.map(label =>
            `<button class="button" type="button" data-condition-choice="${label}" aria-pressed="false"><img src="../features/battle/statuses/${statusIcons[label]}.svg" alt="">${label}</button>`).join('')}</div>
          <p class="caption" data-condition-empty hidden>Совпадений нет. Можно ввести своё название.</p>
        </section><section>
          <label class="monster-field">Название состояния<input name="label" maxlength="80" required></label>
          <p class="caption condition-description" data-condition-description aria-live="polite">Выберите состояние или введите собственное.</p>
          <label class="monster-field">Срок, в раундах или ходах<input type="number" min="1" max="100" name="rounds" placeholder="До снятия вручную" ${timed ? 'required value="1"' : ''}></label>
          <div class="condition-timing" ${timed ? '' : 'hidden'}>
          <label class="monster-field">Момент истечения<select name="boundary"><option value="round">Начало раунда</option><option value="start">Начало хода</option><option value="end">Конец хода</option></select></label>
          <label class="monster-field">Чей ход<select name="anchor"><option value="${item.id}">Цель эффекта</option>
            ${getProfile().battle.order[getProfile().battle.turn].id !== item.id ? `<option value="${getProfile().battle.order[getProfile().battle.turn].id}">Активный участник</option>` : ''}</select></label>
          </div>
          <label class="combat-temp"><input type="checkbox" name="visible" role="switch"> Показать состояние игрокам</label>
        </section></div>`,
      wideLayout: true,
      submit: values => commit({ type: 'add-fighter-effect', id: item.id, label: values.get('label'),
        standard: conditions.includes(values.get('label')), rounds: values.get('rounds') ? Number(values.get('rounds')) : null,
        boundary: values.get('boundary'), anchorId: Number(values.get('anchor')), visible: values.has('visible') },
      focusIn(item, '[data-fighter-effect]'), true)
    });
    const form = $('#entry-form');
    const choices = [...form.querySelectorAll('[data-condition-choice]')];
    function selectLabel() {
      const label = form.elements.label.value;
      for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.conditionChoice === label));
      form.querySelector('[data-condition-description]').textContent = Object.hasOwn(statusRules, label) ? statusRules[label] :
        (label.trim() ? 'Свой эффект.' : 'Выберите состояние или введите собственное.');
    }
    form.querySelector('.conditions-picker').addEventListener('click', event => {
      const choice = event.target.closest('[data-condition-choice]');
      if (choice) { form.elements.label.value = choice.dataset.conditionChoice; selectLabel(); }
    });
    const search = form.querySelector('[data-condition-search]');
    search.addEventListener('input', ({ target }) => {
      const query = target.value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
      for (const choice of choices) choice.hidden = !choice.textContent.toLocaleLowerCase('ru').replaceAll('ё', 'е').includes(query);
      form.querySelector('[data-condition-empty]').hidden = choices.some(choice => !choice.hidden);
    });
    search.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      choices.find(choice => !choice.hidden)?.focus();
    });
    form.elements.label.addEventListener('input', selectLabel);
    form.elements.rounds.addEventListener('input', () => { form.querySelector('.condition-timing').hidden = !form.elements.rounds.value; });
  }

  function editDisplay() {
    entry.open({
      title: 'Что видят игроки', context: getCampaign().name, caption: 'Сохранить настройки показа',
      fields: displaySettingsFields(getProfile()),
      submit: values => commit({ type: 'battle-display-options',
        fields: displaySettingsValues(values) }, '[data-battle-display]', true)
    });
  }

  function rollInitiative(item, grouped) {
    entry.open({ title: grouped ? 'Бросок за группу' : 'Бросок инициативы', context: item.name, caption: 'Бросить',
      fields: `<label class="monster-field">Условия броска<select name="mode">
        ${[['normal','Обычный'],['advantage','Преимущество'],['disadvantage','Помеха']].map(([mode, label]) =>
          `<option value="${mode}" ${mode === item.initiativeMode ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`,
      submit: values => commit({ type: grouped ? 'reroll-fighter-group' : 'reroll-fighter', id: item.id, mode: values.get('mode') },
        focusIn(item, grouped ? '[data-fighter-group]' : '[data-fighter-roll]'), true)
    });
  }

  function reinforcements(trigger) {
    bestiary.open(trigger, { returnLabel: 'Вернуться к бою', async choose(block) {
      block = await withTtgPortrait(block);
      entry.open({
        title: 'Подкрепление', context: block.name, caption: 'Добавить в бой',
        fields: `<label class="monster-field">Количество<input type="number" name="quantity" min="1" max="40" value="1" required></label>
          <label class="monster-field">Сторона<select name="side"><option value="enemy">Противник</option><option value="ally">Союзник</option></select></label>
          <label class="monster-field">Фиксированная инициатива<input name="initiative" type="number" min="-99" max="99" placeholder="Бросок"></label>
          <label class="combat-temp"><input type="checkbox" name="grouped" role="switch"> Бросить инициативу за группу</label>
          <label class="monster-field">Условия броска<select name="advantage"><option value="normal">Обычный</option><option value="advantage">Преимущество</option><option value="disadvantage">Помеха</option></select></label>
          <label class="monster-field">ОЗ группы<select name="hpMode"><option value="average">Средние</option><option value="random">Бросить каждому</option><option value="fixed">Ввести вручную</option></select>
            <small class="caption">${hitDiceFormula(block.hitDice) ? encode(block.hitDice) : 'Формулы нет. При броске останутся средние.'}</small></label>
          <label class="monster-field">ОЗ при ручном вводе<input name="hpFixed" type="number" min="1" max="9999"></label>
          <label class="combat-temp"><input type="checkbox" name="hidden" role="switch"> Скрыть от игроков</label>`,
        submit: values => commit({ type: 'add-fight-group', group: {
          block, portraitId: block.portraitId, side: values.get('side'), quantity: Number(values.get('quantity')),
          initiative: values.get('initiative') === '' ? null : Number(values.get('initiative')), hidden: values.has('hidden'),
          grouped: values.has('grouped'), advantage: values.get('advantage'),
          hpMode: values.get('hpMode'), hpFixed: Number(values.get('hpFixed'))
        } }, '[data-battle-reinforce]', true)
      });
    } });
  }

  function navigate(action, focus) {
    change(action, () => {
      cards.selected = undefined;
      render(focus);
      view.querySelector('.combat-unit.acting')?.scrollIntoView({ block: 'nearest' });
    });
  }

  function bumpHp(item, delta, temporary, focus) {
    if (!Number.isInteger(delta) || !delta || Math.abs(delta) > 999) return;
    change({ type: 'hp', id: item.id, delta, temporary }, () => {
      cards.amounts.delete(item.id);
      render(focus);
    });
  }

  async function restoreTtgField(item, button, speed = false) {
    const campaignId = getCampaign().id;
    const battleId = getProfile().battle.id ?? null;
    button.disabled = true;
    try {
      const { creature } = await window.workshop.reference({
        type: 'detail', category: 'bestiary', slug: item.block.id.slice(4), purpose: 'encounter'
      });
      if (!creature) return;
      const { portraitId, speeds } = speed ? creature : await withTtgPortrait(creature);
      if (speed ? !speeds : !portraitId) throw new Error(speed ? 'TTG Club не указал скорость.' :
        'В TTG Club нет доступного портрета. Можно выбрать локальный файл в параметрах.');
      if (campaignId === getCampaign()?.id && battleId === (getProfile()?.battle?.id ?? null)) {
        const type = speed ? 'battle-ttg-speed' : 'battle-ttg-portrait';
        await commit({ type, battleId, id: item.id, fields: speed ? { speeds } : { portraitId } }, focusIn(item, '[data-fighter]'));
      }
    } catch (issue) { showError(ipcMessage(issue)); }
    finally { button.disabled = false; }
  }

  view.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || isBusy()) return;
    const { fighter, removeFighter } = button.dataset;
    if (button.id === 'roster-open') openRoster();
    if (button.id === 'reset-open') resetDialog.showModal();
    if (removeFighter !== undefined) {
      change({ type: 'roster-remove', index: Number(removeFighter) }, () => render('#roster-open'));
    }
    if (fighter !== undefined) {
      cards.selected = fromCard(button)?.id;
      render(`[data-fighter="${fighter}"]`);
      return;
    }
    if (['advance', 'retreat', 'end-round'].includes(button.id)) return navigate({ type: button.id }, '#' + button.id);
    if (button.hasAttribute('data-encounters-open')) encounters.open(button);
    const battle = getProfile()?.battle;
    if (!battle) return;
    if (button.hasAttribute('data-battle-display')) showPlayers(getCampaign().id).catch(error => showError(ipcMessage(error)));
    else if (button.hasAttribute('data-battle-options')) editDisplay();
    else if (button.hasAttribute('data-battle-reinforce')) reinforcements(button);
    else if (button.hasAttribute('data-clock-settings')) clockSettings(entry, getProfile(), fields =>
      commit({ type: 'battle-timer-settings', fields }, '[data-clock-settings]', true));
    else if (button.hasAttribute('data-clock-toggle')) commit({ type: 'battle-clock-toggle' }, '[data-clock-toggle]');
    else if (button.hasAttribute('data-combat-finish')) finishBattle(entry, battle, fields =>
      change({ type: 'complete-fight', fields }, xp => {
        entry.close();
        render('heading');
        showExperience(entry, xp);
      }));
    const item = fromCard(button);
    if (!item) return;
    const is = attr => button.hasAttribute('data-' + attr);
    if (is('hp-step')) bumpHp(item, Number(button.dataset.hpStep), event.shiftKey || cards.temporary.has(item.id),
      focusIn(item, `[data-hp-step="${button.dataset.hpStep}"]`));
    else if (is('set-active')) navigate({ type: 'battle-set-active', id: item.id }, focusIn(item, '[data-set-active]'));
    else if (is('fighter-collapse')) {
      cards.collapsed.set(item.id, button.getAttribute('aria-expanded') === 'true');
      render(focusIn(item, '[data-fighter-collapse]'));
    } else if (is('fighter-edit')) editFighter(item);
    else if (is('fighter-stat')) bestiary.openResult({ ...item.block, portraitId: item.portraitId }, button);
    else if (is('fighter-ttg') || is('fighter-ttg-speed')) restoreTtgField(item, button, is('fighter-ttg-speed'));
    else if (is('fighter-effect') || is('fighter-timed')) editEffects(item, is('fighter-timed'));
    else if (is('fighter-visible')) commit({ type: 'update-fighter', id: item.id,
      fields: { hidden: !item.hidden } }, focusIn(item, '[data-fighter-visible]'));
    else if (is('public-name')) commit({ type: 'update-fighter', id: item.id,
      fields: { publicName: !item.publicName } }, focusIn(item, '[data-public-name]'));
    else if (is('fighter-roll') || is('fighter-group')) rollInitiative(item, is('fighter-group'));
    else if (is('fighter-exchange')) exchangeInitiative(entry, battle, item, otherId =>
      commit({ type: 'battle-exchange', id: item.id, otherId }, focusIn(item, '[data-fighter]'), true));
    else if (is('fighter-pet')) entry.open({ title: 'Добавить питомца в бой', context: item.name, caption: 'Добавить питомца',
      fields: petFields(null, true),
      submit: form => commit({ type: 'add-battle-pet', id: item.id, fields: petValues(form) }, focusIn(item, '[data-fighter]'), true)
    });
    else if (is('fighter-remove')) entry.open({title:'Убрать участника из боя?',context:item.name,danger:true,caption:'Убрать из боя',
      fields:'<p>Участник и его питомцы покинут только этот бой. Связанные с ними сроки эффектов снимаются. Шаблон и группа сохранятся.</p>',
      submit:()=>commit({type:'remove-combatant',id:item.id,battleId:battle.id??null},'[data-battle-reinforce]',true)
    });
    else if (is('pet-remove')) entry.open({ title: 'Снять питомца с боя?', context: item.name, caption: 'Снять с боя', danger: true,
      fields: '<p>Питомец будет снят с текущего боя.</p>',
      submit: () => commit({ type: 'remove-battle-pet', id: item.id }, `#combatant-${item.ownerId} [data-fighter]`, true)
    });
    else if (is('fighter-move')) commit({ type: 'battle-reorder', id: item.id,
      direction: Number(button.dataset.fighterMove) }, focusIn(item, '[data-fighter]'));
    else if (is('fighter-defeated') || is('fighter-escaped')) {
      const state = is('fighter-defeated') ? 'defeated' : 'escaped';
      cards.collapsed.delete(item.id);
      const marked = state === 'defeated' ? isDefeated(item) : item.escaped;
      commit({ type: 'battle-fighter-outcome', id: item.id, value: marked ? 'active' : state }, focusIn(item, '[data-fighter]'));
    } else if (is('fighter-concentration')) {
      const old = item.effects?.find(effect => effect.status === 'Концентрация');
      commit(old ? { type: 'remove-fighter-effect', id: item.id, effectId: old.id } :
        { type: 'add-fighter-effect', id: item.id, label: 'Концентрация', standard: true, visible: true },
      focusIn(item, '[data-fighter-concentration]'));
    } else if (is('effect-remove')) commit({ type: 'remove-fighter-effect', id: item.id,
      effectId: button.dataset.effectRemove }, focusIn(item, '[data-fighter]'));
  });

  view.addEventListener('input', event => {
    const field = event.target;
    const item = fromCard(field);
    if (!item) return;
    if (field.hasAttribute('data-hp-amount')) cards.amounts.set(item.id, field.value);
    if (field.hasAttribute('data-hp-temp')) {
      if (field.checked) cards.temporary.add(item.id);
      else cards.temporary.delete(item.id);
    }
  });
  function fitEffectTip(event) {
    const chip = event.target.closest('.fighter-effect');
    const tip = chip?.querySelector('.combat-tooltip');
    if (!tip) return;
    tip.style.left = '0';
    tip.style.top = 'auto';
    tip.style.bottom = 'calc(100% + 4px)';
    const bounds = tip.getBoundingClientRect();
    if (!bounds.width) return;
    tip.style.left = Math.max(10 - bounds.left, Math.min(0, innerWidth - 10 - bounds.right)) + 'px';
    if (bounds.top < 10) { tip.style.bottom = 'auto'; tip.style.top = 'calc(100% + 4px)'; }
  }
  view.addEventListener('focusin', fitEffectTip);
  view.addEventListener('pointerover', fitEffectTip);
  view.addEventListener('change', event => {
    const select = event.target;
    if (!select.hasAttribute('data-standard-effect') || !select.value || isBusy()) return;
    const item = fromCard(select);
    const label = select.value;
    select.value = '';
    commit({ type: 'add-fighter-effect', id: item.id, label, standard: true, visible: true },
      focusIn(item, '[data-standard-effect]'));
  });
  view.addEventListener('toggle', event => {
    const element = event.target;
    if (!element.classList.contains('combat-order-tools')) return;
    const item = fromCard(element);
    if (!item) return;
    if (element.open) cards.orderTools.add(item.id);
    else cards.orderTools.delete(item.id);
  }, true);
  view.addEventListener('wheel', event => {
    const field = event.target.closest('[data-hp-amount]');
    if (!field || field !== document.activeElement) return;
    event.preventDefault();
    const value = Math.max(-999, Math.min(999, (Number(field.value) || 0) + (event.deltaY < 0 ? 1 : -1)));
    field.value = value > 0 ? '+' + value : String(value);
    cards.amounts.set(fromCard(field).id, field.value);
  }, { passive: false });
  view.addEventListener('submit', event => {
    const form = event.target;
    if (form.id === 'initiative') {
      event.preventDefault();
      const roster = getCampaign().creatures;
      const listing = [...form.querySelectorAll('input')].map((input, id) => {
        const [name, role, , , , side] = roster[id];
        return { id, name, role, side, bonus: 0, initiative: input.valueAsNumber };
      });
      openInitiative(entry, getCampaign().name, listing, entries => {
        change({ type: 'start', initiative: entries.map(row => row.initiative) }, () => { entry.close(); render('#advance'); });
      });
    } else if (form.classList.contains('hp-form')) {
      event.preventDefault();
      const item = fromCard(form);
      bumpHp(item, Number(form.querySelector('[data-hp-amount]').value.replace('−', '-')),
        cards.temporary.has(item.id), focusIn(item, '[data-hp-amount]'));
    } else if (form.classList.contains('combat-custom')) {
      event.preventDefault();
      const item = fromCard(form);
      commit({ type: 'add-fighter-effect', id: item.id, label: new FormData(form).get('effect') },
        focusIn(item, 'input[name=effect]'));
    }
  });

  document.addEventListener('keydown', event => {
    const board = view.querySelector('.combat-workspace');
    if (!board || view.hidden || event.defaultPrevented || event.repeat || isBusy() || document.querySelector('dialog[open]') ||
        event.target.closest?.('input, textarea, select, [contenteditable], [role=tooltip]')) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      navigate({ type: event.shiftKey ? 'battle-round' : direction > 0 ? 'advance' : 'retreat', direction });
    } else if (event.code === 'Space' && !event.target.closest?.('button, a, summary')) {
      const clock = getProfile().battle.clock;
      if (clock && !clock.unlimited) {
        event.preventDefault();
        commit({ type: 'battle-clock-toggle' });
      }
    }
  });
  view.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.shiftKey && event.target.hasAttribute('data-hp-amount')) {
      event.preventDefault();
      const item = fromCard(event.target);
      bumpHp(item, Number(event.target.value.replace('−', '-')), true, focusIn(item, '[data-hp-amount]'));
    }
  });

  return {
    page(campaign, profile) {
      const current = profile.battle;
      const id = current ? `${campaign.id}:${current.id ?? 'legacy'}` : undefined;
      if (id !== boardId) { resetSelection(); boardId = id; }
      if (current) {
        const roster = new Map(current.order.map(item => [item.id, {
          outcome: item.escaped ? 'escaped' : isDefeated(item) ? 'defeated' : '',
          vital: item.hp + (item.temp ?? 0)
        }]));
        const acting = current.order[current.turn]?.id;
        changes = lastBoard && {
          active: acting !== lastBoard.acting ? acting : undefined,
          fighters: [...roster].map(([key, value]) => {
            const old = lastBoard.roster.get(key);
            if (old && old.outcome !== value.outcome) cards.collapsed.delete(key);
            return { key, delta: old ? value.vital - old.vital : 0, outcome: old && old.outcome !== value.outcome && value.outcome };
          }).filter(row => row.delta || row.outcome)
        };
        lastBoard = { roster, acting };
      }
      return renderBattle(campaign, profile, artwork, cards, isDisplaying());
    },
    resetSelection,
    selectCurrent: () => { cards.selected = undefined; },
    beforeRender() { hold.cancel(); clearInterval(interval); },
    afterRender() {
      const button = $('#hold-reset');
      if (button) hold.bind(button);
      const clock = $('[data-turn-clock]');
      if (clock && getProfile().battle.clock.deadline) {
        interval = setInterval(() => { clock.textContent = turnClockLabel(getProfile().battle.clock); }, 250);
      }
      const board = view.querySelector('.tracker-combat');
      if (board) board.style.setProperty('--combat-scroll-offset', (board.querySelector('.combat-sticky-header').offsetHeight + 10) + 'px');
      if (!board || !changes || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      for (const { key, delta, outcome } of changes.fighters) {
        const card = view.querySelector(`#combatant-${key}`);
        if (card && outcome) card.classList.add('outcome-change');
        else if (card && delta) card.classList.add(delta < 0 ? 'health-damage' : 'health-healing');
      }
      if (changes.active !== undefined) view.querySelector(`#combatant-${changes.active}`)?.classList.add('turn-change');
      changes = undefined;
    }
  };
}
