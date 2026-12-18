import { $, encode, icon } from '../../renderer/ui/markup.mjs';
import { loadPortraits, portraitField, portraitImage, withTtgPortrait } from '../../renderer/ui/portrait.mjs';
import { holdToConfirm } from '../../renderer/ui/hold-to-confirm.mjs';
import { creatureXp } from '../bestiary/model.mjs';
import { sourceName } from '../bestiary/view.mjs';
import { difficultyNames, encounterBudget } from './budget.mjs';
import { encounterPicker } from './encounter-picker.mjs';
import { hitDiceFormula, startEncounter } from './encounters.mjs';
import { showExperience } from './combat-dialogs.mjs';
import { openInitiative } from './initiative-dialog.mjs';

const sideOptions = [['enemy', 'Противник'], ['ally', 'Союзник'], ['player', 'Герой']];
const rollOptions = [['normal', 'Обычный'], ['advantage', 'Преимущество'], ['disadvantage', 'Помеха']];
const options = (values, active) => values.map(([value, name]) =>
  `<option value="${value}" ${value === active ? 'selected' : ''}>${name}</option>`).join('');
const levelsOf = party => party.map(member => member.level).filter(level => Number.isInteger(level) && level >= 1 && level <= 20);
const makeGroup = (block, side = 'enemy') => ({ block: structuredClone(block), quantity: 1, side,
  portraitId: block.portraitId ?? '', memberId: block.memberId, initiative: null, grouped: false, hidden: false, advantage: 'normal' });

function groupFields(group, index, inheritedPortrait) {
  const { block } = group;
  const groupName = encode(block.name);
  return `<article class="encounter-group" data-group="${index}">
    <header class="portrait-heading"><span data-enc-portrait>${portraitImage(group.portraitId || inheritedPortrait)}</span>
      <div><h3>${groupName}</h3><span class="caption">${encode(block.source ? sourceName(block) : 'Ручной участник')}
      · ${block.hp} ОЗ · КД ${block.armor}${creatureXp(block) !== null ? ` · ${creatureXp(block)} XP` : ''}</span></div></header>
    <div class="encounter-quantity">
      <button class="button icon-button" type="button" data-enc-step="-1" aria-label="Уменьшить количество: ${groupName}">−</button>
      <input name="quantity" type="number" min="1" max="40" required value="${group.quantity}" aria-label="Количество: ${groupName}">
      <button class="button icon-button" type="button" data-enc-step="1" aria-label="Увеличить количество: ${groupName}">${icon('plus')}</button>
      <button class="button icon-button" type="button" data-enc-remove-group="${index}" aria-label="Убрать ${groupName}" title="Убрать">${icon('close')}</button>
    </div>
    <details class="encounter-group-options"><summary>Параметры и портрет</summary><div class="encounter-group-fields">
      <label>Сторона<select name="side">${options(sideOptions, group.side)}</select></label>
      <label>Бросок<select name="advantage">${options(rollOptions, group.advantage)}</select></label>
      <label>Фикс. инициатива<input name="initiative" type="number" min="-99" max="99" placeholder="Бросок" value="${group.initiative ?? ''}"></label>
      <label>Как определить ОЗ<select name="hpMode">${options([['average','Средние'],['random','Бросок каждому'],['fixed','Вручную']], group.hpMode ?? 'average')}</select>
        <small class="caption">${hitDiceFormula(block.hitDice) ? encode(block.hitDice) : 'Формулы нет. При броске останутся средние.'}</small></label>
      <label>ОЗ вручную<input name="hpFixed" type="number" min="1" max="9999" value="${group.hpFixed ?? ''}"></label>
      <div class="encounter-group-toggles">
        <label><input name="grouped" type="checkbox" ${group.grouped ? 'checked' : ''}> Общий бросок</label>
        <label><input name="hidden" type="checkbox" role="switch" ${group.hidden ? 'checked' : ''}> Скрыть от игроков</label>
        ${group.side === 'player' && !group.memberId ? `<label><input name="alert" type="checkbox" role="switch" ${group.alert ? 'checked' : ''}> Бдительный</label>` : ''}
      </div>
    </div>${portraitField(group.portraitId)}</details>
  </article>`;
}

export function setupEncounters({ getProfile, getCampaign, change, render, entry, bestiary, reference, isBusy }) {
  const dialog = $('#encounter-dialog');
  const battleList = $('#encounter-content');
  const prep = () => $('#encounters-prep');
  const editorRoot = () => dialog.open ? battleList : prep();
  const search = encounterPicker(bestiary, reference, addCreature, () => draft, isBusy);
  let draft;
  let origin;
  let replacement;
  let browsing = false;
  const hold = holdToConfirm({ canStart: () => !isBusy(), confirm: () => replaceCombat(), duration: 1100 });
  const party = () => {
    const profile = getProfile();
    return (profile.party ?? []).filter(member => profile.partyDetails?.[member.id]?.present !== false);
  };
  const memberPortrait = group => group.memberId && getProfile().partyDetails?.[group.memberId]?.portraitId;

  function templateRows(items, live = false) {
    return items.length ? `<ul class="encounter-list">${items.map(item => `<li data-enc-template>
      <div><strong>${encode(item.name)}</strong><p class="caption">Участников ${item.groups.reduce((n, group) => n + group.quantity, 0)}</p></div>
      <div class="actions">${live ?
        `<button class="button" type="button" data-enc-edit="${item.id}">Изменить</button>
        ${getProfile().battle && item.groups.some(group => group.side !== 'player') ? `<button class="button" type="button" data-enc-reinforce="${item.id}">Добавить как подкрепление</button>` : ''}
        <button class="button primary" type="button" data-enc-launch="${item.id}" ${item.groups.length ? '' : 'disabled'}>Начать бой</button>` :
        `<button class="button" type="button" data-enc-edit="${item.id}">Изменить</button>
        <button class="button icon-button" type="button" data-enc-delete="${item.id}" aria-label="Удалить шаблон ${encode(item.name)}">${icon('trash')}</button>`
      }</div></li>`).join('')}</ul>` : '<p class="muted">Шаблонов пока нет.</p>';
  }

  function showTemplates(focus = false) {
    draft = null;
    search.reset();
    const root = prep();
    if (!root) return;
    root.innerHTML = `<div class="encounter-prep-head">
      <h2>Шаблоны боёв</h2><button class="button primary" type="button" data-enc-new>${icon('plus')}Новый энкаунтер</button></div>
      <p class="inline-error" data-enc-error hidden role="alert"></p>
      ${templateRows(getProfile().encounters ?? [])}`;
    if (focus) root.querySelector('[data-enc-new]').focus();
  }

  function showBattleList(trigger) {
    if (!getProfile()) return;
    if (!dialog.open) origin = trigger;
    draft = null;
    search.reset();
    dialog.classList.remove('editing-encounter');
    const profile = getProfile();
    battleList.innerHTML = `<p class="inline-error" data-enc-error hidden role="alert"></p>
      ${profile.battle ? '<div class="actions"><button class="button" type="button" data-enc-archive>Сохранить текущий бой</button></div>' : ''}
      <section><div class="encounter-prep-head"><h3>Заготовки</h3>
        <button class="button primary" type="button" data-enc-new>${icon('plus')}Новый энкаунтер</button></div>
        ${profile.battle && profile.encounters?.length ? '<p class="caption">При запуске текущий бой появится в сохранённых.</p>' : ''}
        ${profile.encounters?.length ? '<label class="monster-field">Найти заготовку<input type="search" data-enc-find autocomplete="off"></label>' : ''}
        ${templateRows(profile.encounters ?? [], true)}
        <p class="caption" data-enc-no-match hidden>Совпадений нет.</p>
      </section>
      <section><h3>Сохранённые бои</h3>
      ${profile.savedFights?.length ? `<ul class="encounter-list">${profile.savedFights.map(fight => `<li>
        <div><strong>${encode(fight.title)}</strong><p class="caption">Раунд ${fight.round} · ${encode(fight.order[fight.turn]?.name ?? '')}</p></div>
        <div class="actions"><button class="button primary" type="button" data-enc-resume="${fight.id}">Продолжить</button>
          <button class="button icon-button" type="button" data-fight-delete="${fight.id}" aria-label="Удалить бой ${encode(fight.title)}">${icon('trash')}</button></div>
      </li>`).join('')}</ul>` : '<p class="muted">Сохранённых боёв пока нет.</p>'}</section>
      ${profile.completedFights?.length ? `<section><h3>Завершённые бои</h3><ul class="encounter-list">${profile.completedFights.slice().reverse().map(fight => `<li>
        <div><strong>${encode(fight.title)}</strong><p class="caption">${fight.xp.total} XP · раунд ${fight.round}</p></div>
        <button type="button" class="button" data-fight-xp="${encode(fight.id)}">Результат</button>
        <button type="button" class="button icon-button" data-completed-delete="${encode(fight.id)}" aria-label="Удалить результат ${encode(fight.title)}" title="Удалить результат">${icon('trash')}</button></li>`).join('')}</ul></section>` : ''}`;
    if (!dialog.open) dialog.showModal();
    (battleList.querySelector('[data-enc-find]') ?? dialog.querySelector('[data-close]')).focus();
  }

  function showEditor(saved) {
    search.reset();
    draft = saved ? structuredClone(saved) : { name: '', notes: '', levels: levelsOf(party()), difficulty: 1, groups: [] };
    draft.levelText = draft.levels.join(', ');
    draft.lair ??= { name: '', notes: '', initiative: 20, visible: false };
    drawEditor(true);
  }

  function drawEditor(focus = false) {
    const body = editorRoot();
    if (!body) return;
    if (dialog.open) dialog.classList.add('editing-encounter');
    body.innerHTML = `<form id="encounter-editor"><h2>${draft.id ? 'Редактировать энкаунтер' : 'Новый энкаунтер'}</h2>
      <div class="encounter-builder">
        <section>
          <label class="monster-field">Название<input name="name" maxlength="120" value="${encode(draft.name)}" required></label>
          <div data-enc-budget role="status"></div>
          <h3>Состав</h3>
          <div data-enc-groups></div>
          <div class="actions encounter-picks">
            <button type="button" class="button" data-enc-manual>${icon('plus')}Вручную</button>
            ${party().length ? '<button type="button" class="button" data-enc-party>Добавить героев из группы</button>' : ''}
          </div>
          <details class="encounter-settings"><summary>Уровни группы, бюджет и заметки</summary>
          <label class="monster-field">Уровни героев <input name="levels" maxlength="150" value="${encode(draft.levelText)}" placeholder="Например, 3, 3, 4" aria-describedby="enc-level-help"></label>
          <p id="enc-level-help" class="caption">Один уровень на каждого участника группы.</p>
          ${party().length ? '<button type="button" class="button" data-enc-levels>Взять уровни из Группы</button>' : ''}
          <label class="monster-field">Целевая сложность<select name="difficulty">${options(difficultyNames.map((name, index) => [index, name]), draft.difficulty)}</select></label>
          <label class="monster-field">Заметки мастера<textarea name="notes" rows="3" maxlength="12000">${encode(draft.notes)}</textarea></label>
          </details>
          <details class="encounter-settings"><summary>Логово</summary>
            <label class="monster-field">Название логова<input name="lairName" maxlength="120" value="${encode(draft.lair.name)}" placeholder="Пустое название отключает логово"></label>
            <label class="monster-field">Инициатива логова<input name="lairInitiative" type="number" min="-99" max="99" value="${draft.lair.initiative ?? ''}"></label>
            <label class="monster-field">Действия логова<textarea name="lairNotes" maxlength="12000" rows="3">${encode(draft.lair.notes)}</textarea></label>
            <label class="combat-temp"><input name="lairVisible" type="checkbox" role="switch" ${draft.lair.visible ? 'checked' : ''}> Показывать логово игрокам</label>
          </details>
        </section>
        <aside class="encounter-search" data-enc-search>${search.fields()}</aside>
      </div>
      <p class="inline-error" data-enc-error hidden role="alert"></p>
      <div class="actions encounter-footer"><button type="button" class="button" data-enc-back>К списку</button>
        <button type="submit" class="button primary">Сохранить</button></div>
    </form>`;
    drawGroups();
    search.mount(body.querySelector('[data-enc-search]'));
    if (focus) body.querySelector('[name=name]').focus();
  }

  function readLevels(value) {
    const tokens = value.trim().split(/[\s,;]+/).filter(Boolean);
    if (tokens.length > 40 || tokens.some(value => !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 20)) {
      throw new Error('Введите до 40 уровней от 1 до 20.');
    }
    return tokens.map(Number);
  }

  function budget() {
    const form = $('#encounter-editor');
    const levels = readLevels(form.elements.levels.value);
    return encounterBudget(levels, draft.groups.map(group => ({ ...group, quantity: group.quantity || 0 })));
  }

  function drawBudget() {
    const root = editorRoot()?.querySelector('[data-enc-budget]');
    if (!root) return;
    search.refreshCounts();
    try {
      const { xp, budgets, difficulty, unknown } = budget();
      const remainder = budgets[Number($('#encounter-editor').elements.difficulty.value)] - xp;
      const incomplete = unknown ? xp ? `${xp}+ XP` : 'XP неизвестен' : `${xp} XP`;
      root.innerHTML = `<p><strong>${incomplete}</strong> · ${unknown ? 'Оценка неполная' : difficulty}</p>
        <p class="caption">${budgets[0] ? budgets.map((value, index) => `${difficultyNames[index]} ${value} XP`).join(' · ') : 'Укажите уровни группы.'}
        ${budgets[0] && !unknown ? ` · ${remainder >= 0 ? 'Остаток' : 'Превышение'} ${Math.abs(remainder)} XP` : ''}
        ${unknown ? ` · Противников без XP: ${unknown}` : ''}</p>`;
    } catch (issue) { root.textContent = issue.message; }
  }

  function drawGroups() {
    const root = editorRoot().querySelector('[data-enc-groups]');
    root.innerHTML = draft.groups.map((group, index) => groupFields(group, index, memberPortrait(group))).join('') ||
      '<p class="muted">Добавьте участников из бестиария или вручную.</p>';
    loadPortraits(root);
    drawBudget();
  }

  function addCreature(block) {
    const groups = draft.groups;
    const index = groups.findIndex(group => group.side === 'enemy' && group.block.id === block.id);
    if (groups.reduce((sum, group) => sum + (group.quantity ?? 0), 0) >= 100) throw new Error('В бою может быть до 100 участников.');
    if (index < 0) {
      groups.push(makeGroup(block));
      const root = editorRoot().querySelector('[data-enc-groups]');
      root.querySelector(':scope > .muted')?.remove();
      root.insertAdjacentHTML('beforeend', groupFields(groups.at(-1), groups.length - 1));
      loadPortraits(root.lastElementChild);
    } else {
      if (groups[index].quantity === 40) throw new Error('В одной группе может быть до 40 экземпляров.');
      setQuantity(index, (groups[index].quantity ?? 0) + 1);
    }
    drawBudget();
  }

  function setQuantity(index, quantity) {
    const group = draft.groups[index];
    group.quantity = Math.max(1, Math.min(40, quantity));
    editorRoot().querySelector(`[data-group="${index}"] [name=quantity]`).value = group.quantity;
  }

  function manual() {
    entry.open({
      title: 'Добавить участника вручную', context: getCampaign().name, caption: 'Добавить в состав',
      fields: `<label class="monster-field">Имя участника<input name="name" maxlength="120" required></label>
        <label class="monster-field">Сторона<select name="side">${options(sideOptions, 'enemy')}</select></label>
        <div class="monster-edit-grid">
          <label class="monster-field">Макс. ОЗ<input name="hp" type="number" min="1" max="9999" required></label>
          <label class="monster-field">КД<input name="armor" type="number" min="0" max="99" required></label>
          <label class="monster-field">Модификатор инициативы<input name="initiativeMod" type="number" min="-30" max="50"></label>
          <label class="monster-field">XP<input name="xp" type="number" min="0" max="2000000"></label>
          <label class="monster-field">Формула хитов<input name="hitDice" maxlength="80" placeholder="Например, 3к8 + 6"></label>
        </div><label class="monster-field">Скорости<input name="speeds" maxlength="1200"></label>`,
      submit(values) {
        const fields = Object.fromEntries(values);
        for (const key of ['hp', 'armor', 'initiativeMod', 'xp']) fields[key] = fields[key] === '' ? null : Number(fields[key]);
        draft.groups.push(makeGroup(fields, fields.side));
        entry.close(); drawGroups();
      }
    });
  }

  function addParty() {
    const members = party().filter(member => member.maxHp != null && member.armorClass != null);
    const current = new Set(draft.groups.filter(group => group.side === 'player').map(group => group.block.name));
    entry.open({
      title: 'Добавить героев из группы', context: getCampaign().name, caption: 'Добавить выбранных',
      fields: `<p class="caption">Выберите героев с заполненными КД и максимальными ОЗ.</p>
        <div class="rep-choice-items">${members.map((member, index) => `<label><input type="checkbox" name="hero" value="${index}" ${current.has(member.name) ? 'disabled' : ''}>
          <span>${encode(member.name)} · КД ${member.armorClass} · ${member.maxHp} ОЗ</span></label>`).join('') ||
          '<p class="muted">Заполните КД и максимальные ОЗ в карточках группы.</p>'}</div>`,
      submit(values) {
        const chosen = values.getAll('hero').map(index => members[Number(index)]);
        if (!chosen.length) { entry.reportError('Выберите хотя бы одного героя.'); return; }
        for (const member of chosen) {
          const info = getProfile().partyDetails?.[member.id];
          const dexterity = info?.stats?.abilities?.dexterity;
          draft.groups.push(makeGroup({
            name: member.name, hp: member.maxHp, armor: member.armorClass, memberId: member.id,
            initiativeMod: info?.initiative?.modifier ?? info?.initiative?.sourceModifier ?? dexterity?.modifier ?? null,
            abilities: { dex: dexterity?.score ?? null }
          }, 'player'));
        }
        entry.close(); drawGroups();
      }
    });
  }

  function submit(action, live = false) {
    change(action, () => {
      if (entry.isOpen()) entry.close();
      if (live) {
        if (['launch-encounter', 'resume-fight', 'save-encounter', 'reinforce-encounter'].includes(action.type)) dialog.close();
        render(action.type === 'save-encounter' || action.type === 'reinforce-encounter' ? '[data-encounters-open]' : 'heading');
        if (dialog.open) showBattleList();
      } else {
        draft = null;
        render('[data-enc-new]');
      }
    }, message => {
      if (entry.reportError(message)) return;
      const root = live ? battleList : prep();
      const error = root?.querySelector('[data-enc-error]');
      if (error) { error.textContent = message; error.hidden = false; }
    });
  }

  document.addEventListener('input', event => {
    const field = event.target;
    if (!draft || !field.closest('#encounter-editor')) return;
    const group = field.closest('[data-group]');
    const key = field.name;
    if (group && key === 'portraitId') {
      const current = draft.groups[Number(group.dataset.group)];
      current.portraitId = field.value;
      const slot = group.querySelector('[data-enc-portrait]');
      slot.innerHTML = portraitImage(field.value || memberPortrait(current));
      loadPortraits(slot);
    } else if (group && ['quantity', 'side', 'initiative', 'grouped', 'hidden', 'advantage', 'hpMode', 'hpFixed', 'alert'].includes(key)) {
      draft.groups[Number(group.dataset.group)][key] = field.type === 'checkbox' ? field.checked :
        field.type === 'number' ? (field.value === '' ? null : field.valueAsNumber) : field.value;
    } else if (key === 'lairName') draft.lair.name = field.value;
    else if (key === 'lairNotes') draft.lair.notes = field.value;
    else if (key === 'lairInitiative') draft.lair.initiative = field.value === '' ? null : field.valueAsNumber;
    else if (key === 'lairVisible') draft.lair.visible = field.checked;
    else if (['name', 'notes'].includes(key)) draft[key] = field.value;
    else if (key === 'levels') draft.levelText = field.value;
    else if (key === 'difficulty') draft.difficulty = Number(field.value);
    drawBudget();
  });
  document.addEventListener('submit', event => {
    if (event.target.id !== 'encounter-editor') return;
    event.preventDefault();
    const elements = event.target.elements;
    const error = editorRoot().querySelector('[data-enc-error]');
    error.hidden = true;
    try {
      const fields = { groups: draft.groups, name: elements.name.value, notes: elements.notes.value,
        levels: readLevels(elements.levels.value), difficulty: Number(elements.difficulty.value), lair: draft.lair };
      submit({ type: 'save-encounter', id: draft.id ?? null, fields }, dialog.open);
    } catch (issue) { error.textContent = issue.message; error.hidden = false; }
  });
  function remove(type, id, live) {
    entry.open({ title: type==='remove-completed'?'Удалить результат боя и запись XP?':live ? 'Удалить сохранённый бой?' : 'Удалить шаблон?', context: getCampaign().name,
      caption: 'Удалить', danger: true, submit: () => submit({ type, id }, live) });
    $('#entry-form [data-close]').focus();
  }

  function prepareInitiative(template) {
    let listing;
    try { listing = startEncounter(template, undefined, undefined, getProfile(), { preview: true }).order; }
    catch (issue) {
      const error = battleList.querySelector('[data-enc-error]');
      error.textContent = issue.message;
      error.hidden = false;
      return;
    }
    openInitiative(entry, template.name, listing, (entries, exchanges, rollMonsters) =>
      guardLaunch({ type: 'launch-encounter', id: template.id, entries, exchanges, rollMonsters }), { monsterHp: true, campaign:getCampaign().id });
  }
  function replaceCombat() {
    if (!replacement || !entry.isOpen() || !dialog.open || isBusy()) return;
    submit(replacement, true);
  }

  function guardLaunch(action) {
    if (!getProfile().battle) { submit(action, true); return; }
    replacement = action;
    entry.open({ title: 'Переключить активный бой?', context: getCampaign().name, danger: true, caption: 'Подтвердить',
      fields: '<p>Текущий бой будет сохранён с текущим ходом, хитами и эффектами.</p><label>Для подтверждения без удержания введите ДА<input name="confirmReplace" autocomplete="off"></label>',
      leadingAction: '<button class="button danger hold" type="button" data-hold-launch><span>Удержать для переключения</span></button>',
      onClose: () => { hold.cancel(); replacement = undefined; },
      submit: values => {
        if (values.get('confirmReplace').trim().toUpperCase() === 'ДА') replaceCombat();
        else entry.reportError('Удержите кнопку или введите ДА.');
      } });
    hold.bind($('#entry-form [data-hold-launch]'));
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('#encounters-prep button, #encounter-content button');
    if (!button || isBusy()) return;
    const { encEdit, encDelete, encRemoveGroup, encStep } = button.dataset;
    const flagged = key => button.hasAttribute(key);
    if (flagged('data-enc-new')) showEditor();
    else if (encEdit) showEditor(getProfile().encounters.find(item => item.id === encEdit));
    else if (flagged('data-enc-back')) { if (dialog.open) showBattleList(); else showTemplates(true); }
    else if (encDelete) remove('remove-encounter', encDelete, false);
    else if (flagged('data-enc-manual')) manual();
    else if (flagged('data-enc-party')) addParty();
    else if (flagged('data-enc-levels')) {
      draft.levelText = levelsOf(party()).join(', ');
      $('#encounter-editor').elements.levels.value = draft.levelText;
      drawBudget();
    } else if (flagged('data-enc-bestiary')) {
      let remaining;
      try {
        const { budgets, xp } = budget();
        const limit = budgets[draft.difficulty];
        if (limit > 0) remaining = Math.max(0, limit - xp);
      } catch {}
      const before = draft;
      bestiary.open(button, { remaining, returnLabel: 'Вернуться к энкаунтеру', choose: async block => {
        const creature = await withTtgPortrait(block);
        if (draft !== before) return;
        try { addCreature(creature); } catch (issue) {
          const error = editorRoot().querySelector('[data-enc-error]');
          error.textContent = issue.message;
          error.hidden = false;
        }
      } });
    } else if (encStep) {
      const index = Number(button.closest('[data-group]').dataset.group);
      setQuantity(index, (draft.groups[index].quantity ?? 1) + Number(encStep));
      drawBudget();
    } else if (encRemoveGroup !== undefined) {
      draft.groups.splice(Number(encRemoveGroup), 1); drawGroups();
    }
  });
  battleList.addEventListener('input', event => {
    if (!event.target.hasAttribute('data-enc-find')) return;
    const query = event.target.value.trim().toLocaleLowerCase('ru');
    let shown = 0;
    for (const row of battleList.querySelectorAll('[data-enc-template]')) {
      row.hidden = !row.querySelector('strong').textContent.toLocaleLowerCase('ru').includes(query);
      if (!row.hidden) shown++;
    }
    battleList.querySelector('[data-enc-no-match]').hidden = shown > 0;
  });
  battleList.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || isBusy()) return;
    const { encLaunch, encResume, encReinforce, fightDelete, fightXp } = button.dataset;
    if (encLaunch) prepareInitiative(getProfile().encounters.find(item => item.id === encLaunch));
    else if (encResume) guardLaunch({ type: 'resume-fight', id: encResume });
    else if (encReinforce) submit({ type: 'reinforce-encounter', id: encReinforce }, true);
    else if (button.hasAttribute('data-enc-archive')) submit({ type: 'archive-fight' }, true);
    else if (button.dataset.completedDelete) remove('remove-completed',button.dataset.completedDelete,true);
    else if (fightDelete) remove('remove-fight', fightDelete, true);
    else if (fightXp) showExperience(entry, getProfile().completedFights.find(item => item.id === fightXp).xp);
  });
  dialog.addEventListener('close', () => {
    if (browsing) return;
    draft = null;
    search.reset();
    dialog.classList.remove('editing-encounter');
    if (origin?.isConnected) origin.focus({ preventScroll: true });
  });
  return {
    open: showBattleList,
    suspendForBestiary(trigger) {
      if (!dialog.open || !dialog.contains(trigger)) return;
      browsing = true;
      dialog.close();
      return restore => {
        browsing = false;
        if (restore) dialog.showModal();
        else { draft = null; search.reset(); }
      };
    },
    mount() { if (prep()) { if (draft) drawEditor(); else showTemplates(); } },
    reset() { draft = null; search.reset(); }
  };
}
