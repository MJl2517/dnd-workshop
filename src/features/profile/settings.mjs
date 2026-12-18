import { $, encode } from '../../renderer/ui/markup.mjs';
import { holdToConfirm } from '../../renderer/ui/hold-to-confirm.mjs';
import { displaySettingsFields, displaySettingsValues } from '../battle/combat-dialogs.mjs';
import { priorities, saveSearchPriority, searchPriority } from '../search/preferences.mjs';
import { hubLayout, layoutFields } from '../game-calendar/hub-layout.mjs';

export function setupSettings({ getCampaign, getProfile, change, render, isBusy }) {
  const dialog = $('#settings');
  const sections = $('#settings-body');
  const confirmDialog = $('#statistics-confirm');
  let section = 'battle';
  let target;
  const hold = holdToConfirm({
    duration: 1100, canStart: () => !isBusy() && confirmDialog.open,
    confirm: () => updateStatistics('reset-statistics', target)
  });
  hold.bind($('#statistics-hold'));
  confirmDialog.addEventListener('close', hold.cancel);

  function draw() {
    const campaign = getCampaign();
    const profile = getProfile();
    for (const button of dialog.querySelectorAll('[data-settings-section]')) {
      button.setAttribute('aria-pressed', String(button.dataset.settingsSection === section));
    }
    if (section === 'search') {
      sections.innerHTML = `<form class="entry-form" data-search-settings>
        ${Object.entries(priorities).map(([domain, labels]) => `<label class="monster-field">${domain === 'monsters' ? 'Монстры' : 'Правила'} · приоритет
          <select name="${domain}">${Object.entries(labels).map(([key, title]) =>
            `<option value="${key}" ${key === searchPriority(domain) ? 'selected' : ''}>${title}</option>`).join('')}</select></label>`).join('')}
        <p class="caption">Поиск показывает приоритетный источник первым, когда он доступен. Для TTG Club используйте разрешение в самом поиске. Источник страницы «Бестиарий» выбирается отдельно.</p>
        <button class="button primary" type="submit">Сохранить приоритеты</button><p class="caption" role="status" data-settings-status></p>
      </form>`;
    } else if (!campaign) sections.innerHTML = '<p class="caption">Выберите кампанию на главной.</p>';
    else if (section === 'battle') {
      sections.innerHTML = `<form class="entry-form" data-battle-settings>
        <p class="eyebrow">${encode(campaign.name)}</p>${displaySettingsFields(profile)}
        <button class="button primary" type="submit">Сохранить настройки показа</button><p class="caption" role="status" data-settings-status></p>
      </form>`;
    } else if(section==='hub') {
      sections.innerHTML=`<form class="entry-form" data-hub-settings>
        <p class="eyebrow">${encode(campaign.name)}</p>${layoutFields(hubLayout(profile.hubLayout))}
        <div class="actions"><button class="button" type="button" data-hub-reset>Сбросить раскладку</button>
          <button class="button primary" type="submit">Сохранить раскладку</button></div>
        <p class="caption" role="status" data-settings-status></p>
      </form>`;
    } else sections.innerHTML = `<h3>${encode(campaign.name)}</h3>
      <p class="caption">Сброс устанавливает новую точку отсчёта для числа записей, проведённых и запланированных игр, частоты встреч и времени игры и подготовки. Журнал и ход боёв сохраняются.</p>
      ${profile.statisticsBaseline ? '<p class="caption">Действует новая точка отсчёта.</p>' : ''}
      <div class="actions"><button type="button" class="button danger" data-statistics-reset>Сбросить счётчики…</button>
      ${profile.statisticsBaseline ? '<button type="button" class="button" data-statistics-restore>Вернуть полную статистику</button>' : ''}</div>
      <p class="caption" role="status" data-settings-status></p>`;
  }

  function updateStatistics(type, campaignId) {
    change({ type, campaignId }, () => {
      if (confirmDialog.open) confirmDialog.close();
      render();
      draw();
      sections.querySelector('[data-settings-status]').textContent = type === 'reset-statistics' ? 'Начат новый отсчёт.' : 'Полная статистика восстановлена.';
      sections.querySelector('[data-statistics-reset]').focus();
    }, message => {
      (confirmDialog.open ? $('#statistics-error') : sections.querySelector('[data-settings-status]')).textContent = message;
    });
  }
  function saveHub(fields) {
    const status=sections.querySelector('[data-settings-status]');
    change({type:'hub-layout',fields},()=>{
      if(fields===null) { draw();sections.querySelector('[data-hub-reset]').focus(); }
      sections.querySelector('[data-settings-status]').textContent=fields===null?'Раскладка сброшена.':'Раскладка сохранена.';
    },message=>{status.textContent=message;});
  }
  $('#settings-open').addEventListener('click', () => {
    draw();
    dialog.showModal();
  });
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || isBusy()) return;
    if (button.dataset.settingsSection) { section = button.dataset.settingsSection; draw(); }
    else if(button.hasAttribute('data-hub-reset')) saveHub(null);
    else if (button.hasAttribute('data-statistics-reset')) {
      const campaign = getCampaign();
      target = campaign.id;
      $('#statistics-reset-campaign').textContent = campaign.name;
      $('#statistics-word').value = '';
      $('#statistics-explicit').disabled = true;
      $('#statistics-error').textContent = '';
      confirmDialog.showModal();
    } else if (button.hasAttribute('data-statistics-restore')) updateStatistics('restore-statistics', getCampaign().id);
  });
  $('#statistics-word').addEventListener('input', event => {
    $('#statistics-explicit').disabled = event.target.value.trim() !== 'СБРОС';
  });
  $('#statistics-explicit').addEventListener('click', () => {
    if ($('#statistics-word').value.trim() === 'СБРОС') updateStatistics('reset-statistics', target);
  });
  sections.addEventListener('submit', event => {
    event.preventDefault();
    const values = new FormData(event.target);
    const status = sections.querySelector('[data-settings-status]');
    if (event.target.hasAttribute('data-search-settings')) {
      for (const [domain, value] of values) saveSearchPriority(domain, value);
      status.textContent = 'Приоритеты сохранены.';
    } else if(event.target.hasAttribute('data-hub-settings')) {
      saveHub({...Object.fromEntries(values),showQuests:values.has('showQuests'),showClock:values.has('showClock'),showCalendar:values.has('showCalendar'),motion:values.has('motion')});
    } else change({ type: 'battle-display-options', fields: displaySettingsValues(values) }, () => {
      render();
      status.textContent = 'Настройки показа сохранены.';
    }, message => { status.textContent = message; });
  });
}
