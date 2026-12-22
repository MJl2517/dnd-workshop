import { followsOwner } from './pet-order.mjs';
import { loadPortraits, portraitImage } from '../../renderer/ui/portrait.mjs';
import { $, encode, icon } from '../../renderer/ui/markup.mjs';
import { applyInitiativeExchanges, canExchange, initiativeModes, initiativeRoll } from './initiative.mjs';

export function initiativeDiceMarkup(roll, bonus) {
  const active = roll.dice.indexOf(roll.selected);
  return `<span class="initiative-dice">
    <span>к20</span>${roll.dice.map((die, index) => `<span class="initiative-die${index !== active ? '' : roll.repeated === null ? ' used' : ' selected'}"
      ${index === active ? 'aria-label="' + (roll.repeated === null ? 'Применённый кубик: ' : 'Кубик до переброса: ') + die + '"' : ''}>${die}</span>`).join('')}
    ${roll.repeated !== null ? `<span>Переброс</span><span class="initiative-die used" aria-label="Применённый кубик: ${roll.repeated}">${roll.repeated}</span>` : ''}
    <strong>Применён ${roll.applied} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)} = ${roll.total}</strong>
  </span>`;
}

export function openInitiative(entry, name, lineup, launch, { monsterHp = false, campaign } = {}) {
  const rows = lineup.filter(row => !followsOwner(row)).map(row => ({
    ...row, value: String(row.initiative), mode: row.initiativeMode ?? 'normal', rolled: row.lastInitiativeRoll
  }));
  const pets = lineup.filter(followsOwner);
  const exchanges = [];
  let choosing = null;
  let filter = '';
  const rowFor = id => rows.find(row => row.id === Number(id));
  const affected = id => exchanges.some(pair => pair.source === id || pair.target === id);
  const total = row => row.value === '' ? null : Number(row.value);
  const valid = row => !row.needsRoll && Number.isInteger(total(row)) && total(row) >= -99 && total(row) <= 99;
  const projected = () => {
    const ordered = rows.map(row => ({ ...row, initiative: total(row) }));
    applyInitiativeExchanges(ordered, exchanges);
    return ordered.sort((a, b) => (b.initiative ?? -100) - (a.initiative ?? -100) ||
      (b.bonus ?? 0) - (a.bonus ?? 0) || a.id - b.id);
  };

  const eligible=row=>row.side==='player'&&row.memberId&&!row.hidden&&
    rows.filter(other=>other.memberId===row.memberId).length===1;
  const phase=crypto.randomUUID();
  const connected=campaign&&rows.some(eligible)&&$('#room-live')?.hidden===false;
  const handled=new Set();
  let unlistenExchange,unlistenRoll,enabled=false,closing=false,published=false;
  function applyPhoneExchange(pair){
    if(pair.phase!==phase||handled.has(pair.id))return;
    handled.add(pair.id);
    const from=rowFor(pair.source),to=rowFor(pair.target);
    if(!from||!to||affected(from.id)||affected(to.id)||!canExchange(from,to)||
       total(from)!==pair.sourceTotal||total(to)!==pair.targetTotal||!valid(from)||!valid(to))return;
    exchanges.push({source:from.id,target:to.id});
    choosing=null;
  }
  function broadcast(){
    if(!connected||closing)return;
    published=true;
    const available=enabled?rows.filter(row=>eligible(row)&&!row.initiativeFixed&&!affected(row.id)&&!row.manual&&!row.byMaster):[];
    const candidates=rows.filter(row=>eligible(row)&&!affected(row.id)&&valid(row))
      .map(row=>({id:row.id,memberId:row.memberId,name:row.name,side:row.side,alert:row.alert,
        hp:row.hp,escaped:row.escaped,effects:row.effects,initiative:total(row)}));
    window.workshop.room({type:'initiative',campaign,phase,candidates,handled:[...handled],rows:available.map(row=>({
      memberId:row.memberId,id:row.id,bonus:row.bonus??0,mode:row.mode,alwaysReady:!!row.alwaysReady,roll:row.fromPhone?row.rolled:null
    }))}).then(ok=>{if(!ok) stopRolls();}).catch(stopRolls);
  }
  function stopRolls(){
    if(!enabled)return;
    enabled=false;
    unlistenRoll?.();
    toggle.setAttribute('aria-pressed','false');
    toggle.textContent='Разрешить броски с телефонов';
  }
  function closePhase(){
    if(!published)return Promise.resolve([]);
    published=false;
    unlistenRoll?.();
    unlistenExchange?.();
    return window.workshop.room({type:'initiative',campaign,phase}).catch(()=>[]);
  }
  entry.open({
    onClose:()=>{closing=true;closePhase();},
    title: 'Порядок инициативы', context: name, caption: 'Начать бой', wideLayout: true,
    fields: `<div class="initiative-prep">
      <div class="actions initiative-prep-tools"><button class="button" type="button" data-init-all>${icon('swords')}Бросить всем</button>
        <button class="button" type="button" hidden data-init-phone aria-pressed="false">Разрешить броски с телефонов</button>
        <button class="button" type="button" data-init-undo hidden>Отменить обмены</button></div>
      <p class="caption">Итог можно ввести вручную. Enter перестраивает порядок. Общий бросок сохраняет фиксированные и ручные значения.</p>
      ${monsterHp ? '<label class="combat-temp"><input type="checkbox" name="rollMonsters" role="switch"> Бросить хиты монстров, у которых выбраны средние</label>' : ''}
      <section data-init-exchange class="initiative-exchange" hidden>
        <div class="encounter-prep-head"><strong data-init-exchange-title></strong><button class="button" type="button" data-init-cancel>Отменить выбор</button></div>
        <input type="search" data-init-ally-search aria-label="Найти союзника" autocomplete="off">
        <p class="caption">Выберите согласного союзника.</p><div data-init-candidates class="initiative-candidates"></div>
      </section>
      <div data-init-rows class="initiative-prep-list" aria-label="Участники"></div>
    </div>`,
    async submit(values) {
      if(closing)return;
      if (choosing !== null) { entry.reportError('Завершите или отмените выбор союзника.'); return; }
      if (rows.some(row => row.needsRoll)) { entry.reportError('Бросьте инициативу после смены режима или введите итог вручную.'); return; }
      if (!rows.every(valid)) { entry.reportError('Укажите инициативу от −99 до 99 у каждого участника.'); return; }
      closing=true;
      const confirmed=await closePhase();
      if(Array.isArray(confirmed))confirmed.forEach(applyPhoneExchange);
      if(!entry.isOpen()||!form.contains(box))return;
      launch(rows.map(row => ({ id: row.id, initiative: total(row), mode: row.mode,
        ...(row.rolled ? { roll: row.rolled } : {}) })),
        exchanges, values.has('rollMonsters'));
    }
  });
  const form = $('#entry-form');
  const box = form.querySelector('[data-init-rows]');
  const choices = form.querySelector('[data-init-exchange]');
  const query = form.querySelector('[data-init-ally-search]');

  const toggle=form.querySelector('[data-init-phone]');
  if(connected){
    unlistenExchange=window.workshop.onRoomExchange(pair=>{
      applyPhoneExchange(pair);
      draw();
    });
  }
  if(connected&&rows.some(row=>eligible(row)&&!row.initiativeFixed)){
    toggle.hidden=false;
    toggle.onclick=()=>{
      if(enabled){stopRolls();broadcast();return;}
      enabled=true;
      toggle.textContent='Остановить броски с телефонов';
      toggle.setAttribute('aria-pressed','true');
      unlistenRoll=window.workshop.onRoomRoll(event=>{
        const row=rowFor(event.id);
        if(!enabled||event.phase!==phase||!row||row.mode!==event.mode||row.manual||row.byMaster||affected(row.id))return;
        row.value=String(event.roll.total);
        row.rolled=event.roll;
        row.fromPhone=true;
        row.needsRoll=false;
        draw();
      });
      broadcast();
    };
  }
  function drawChoices() {
    choices.hidden = choosing === null;
    if (choices.hidden) return;
    const queue = projected();
    const source = queue.find(row => row.id === choosing);
    choices.querySelector('[data-init-exchange-title]').textContent = source.name + ' · обмен инициативой';
    const group = queue.filter(row => canExchange(source, row) && valid(row) &&
      row.name.toLocaleLowerCase('ru').includes(filter));
    choices.querySelector('[data-init-candidates]').innerHTML = group.map(row =>
      `<button class="button" type="button" data-init-target="${row.id}">${encode(row.name)} · ${row.initiative}</button>`).join('') ||
      '<p class="caption">Подходящих союзников нет.</p>';
  }

  function draw(focus) {
    const positions=new Map([...box.children].map(card=>[card.dataset.initRow,card.offsetTop]));
    const queue = projected();
    box.innerHTML = queue.map((row, index) => {
      const locked = affected(row.id);
      const lair = row.side === 'lair';
      const hasAlly = queue.some(target => valid(target) && canExchange(row, target));
      const modes = Object.entries(initiativeModes).map(([mode, label]) =>
        `<option value="${mode}" ${mode === row.mode ? 'selected' : ''}>${label}</option>`).join('');
      return `<article data-init-row="${row.id}" class="initiative-prep-card${row.fromPhone ? ' phone-roll' : ''}${locked ? ' exchanged' : ''}">
        <strong class="initiative-rank">${index + 1}</strong>
        <div class="initiative-participant">${portraitImage(row.portraitId)}<strong>${encode(row.name)}</strong>
          <p class="caption">${encode(row.role)}${lair ? '' : ` · мод. ${row.bonus >= 0 ? '+' : ''}${row.bonus ?? 0}`}
          ${row.alwaysReady ? ' · Всегда начеку' : ''}${locked ? ' · Обмен' : ''}${row.fromPhone?'<span class="phone-credit"> · Бросок игрока</span>':''}</p>
          ${row.rolled ? initiativeDiceMarkup(row.rolled, row.bonus ?? 0) :
            row.needsRoll ? '<span class="initiative-dice">Бросьте в новом режиме.</span>' : ''}
        </div>
        <label class="monster-field">Бросок<select data-init-mode aria-label="Бросок: ${encode(row.name)}" ${lair || locked ? 'disabled' : ''}>${modes}</select></label>
        <label class="monster-field">Итог<input type="number" min="-99" max="99" name="${row.id}" data-init-total
          value="${encode(row.initiative ?? '')}" aria-label="Инициатива: ${encode(row.name)}" ${lair || locked ? 'disabled' : 'required'}></label>
        <div class="actions initiative-row-tools">
          ${lair ? '' : `<button class="button icon-button" type="button" data-init-roll aria-label="Бросить инициативу: ${encode(row.name)}" ${locked ? 'disabled' : ''}>${icon('swords')}</button>`}
          ${row.alert ? `<button class="button" type="button" data-init-swap aria-label="${encode(row.name)}: обменяться инициативой"
            ${hasAlly && valid(row) ? '' : 'disabled'}>Обмен</button>` : ''}
        </div>
        ${pets.filter(pet => pet.ownerId === row.id).map(pet => `<p class="caption initiative-pet-line">${encode(pet.name)} · сразу после хозяина</p>`).join('')}
      </article>`;
    }).join('');
    loadPortraits(box);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      for(const card of box.children){
        const dy=positions.get(card.dataset.initRow)-card.offsetTop;
        if(dy)card.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],{duration:260,easing:'ease-out'});
      }
    }
    form.querySelector('[data-init-undo]').hidden = !exchanges.length;
    drawChoices();
    broadcast();
    if (focus) box.querySelector(focus)?.focus({ preventScroll: true });
  }

  function throwFor(row, shared) {
    const rolled = shared ?? initiativeRoll(row.bonus ?? 0, row.mode, row.alwaysReady);
    row.value = String(rolled.total);
    row.fromPhone=false;row.byMaster=true;
    row.rolled = rolled;
    row.manual = false;
    row.needsRoll = false;
    return rolled;
  }

  query.addEventListener('input', () => { filter = query.value.trim().toLocaleLowerCase('ru'); drawChoices(); });
  box.addEventListener('input', ({ target }) => {
    const row = rowFor(target.closest('[data-init-row]').dataset.initRow);
    if (target.matches('[data-init-total]')) {
      row.value = target.value;
      row.manual = true;row.fromPhone=false;
      const card=target.closest('[data-init-row]');
      card.classList.remove('phone-roll');
      card.querySelector('.phone-credit')?.remove();
      broadcast();
      row.needsRoll = false;
      delete row.rolled;
      target.closest('[data-init-row]').querySelector('.initiative-dice')?.remove();
    } else if (target.matches('[data-init-mode]') && row.mode !== target.value) {
      row.mode = target.value;row.fromPhone=false;row.byMaster=false;
      row.needsRoll = !row.initiativeFixed && !row.manual;
      if (row.needsRoll) {
        delete row.rolled;
        draw(`[data-init-row="${row.id}"] [data-init-mode]`);
      }
    }
  });

  box.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !event.target.matches('[data-init-total]')) return;
    event.preventDefault();
    draw(`[name="${event.target.name}"]`);
  });
  box.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const row = rowFor(button.closest('[data-init-row]').dataset.initRow);
    if (button.hasAttribute('data-init-roll')) {
      throwFor(row);
      draw(`[data-init-row="${row.id}"] [data-init-roll]`);
    } else if (button.hasAttribute('data-init-swap')) {
      choosing = row.id;
      filter = query.value = '';
      drawChoices();
      query.focus();
    }
  });
  form.querySelector('[data-init-all]').addEventListener('click', () => {
    const shared = new Map();
    // Roll in template order, independently of the random preview ranking.
    for (const row of [...rows].sort((a,b)=>a.id-b.id)) {
      if (row.side === 'lair' || row.initiativeFixed || row.manual || row.fromPhone || affected(row.id)) continue;
      const key = row.initiativeGroup && row.initiativeGroup + ':' + row.mode;
      const result = throwFor(row, shared.get(key));
      if (key) shared.set(key, result);
    }
    draw();
  });
  form.querySelector('[data-init-undo]').addEventListener('click', () => { exchanges.length = 0; choosing = null; draw(); });
  form.querySelector('[data-init-cancel]').addEventListener('click', () => { choosing = null; draw(); });
  choices.addEventListener('click', event => {
    const button = event.target.closest('[data-init-target]');
    if (!button || choosing === null) return;
    exchanges.push({ source: choosing, target: Number(button.dataset.initTarget) });
    choosing = null;
    draw();
    form.querySelector('[data-init-undo]').focus();
  });
  draw();
}
