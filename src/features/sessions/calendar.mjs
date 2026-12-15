import { $, encode, icon } from '../../renderer/ui/markup.mjs';
import { calendarSessions, localDateKey, monthGrid, reminderKey, reminderPreferences, upcomingSessions } from './calendar-model.mjs';

const settingsKey = 'workshop.chronicle.reminders';
const snoozesKey = 'workshop.chronicle.dismissed';
const monthFormat = new Intl.DateTimeFormat('ru-RU',{ month:'long',year:'numeric' });
const weekdayNames = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const plural = new Intl.PluralRules('ru');
const dayLabel = days => days === 0 ? 'Сегодня' : days === 1 ? 'Завтра' :
  `Через ${days} ${{one:'день',few:'дня',many:'дней',other:'дня'}[plural.select(days)]}`;
const load = key => {
  try { return JSON.parse(localStorage.getItem(key)) ?? {}; }
  catch { return {}; }
};

export function setupCalendar({ getState, openSession, isBusy }) {
  const dialog = $('#session-calendar');
  const panel = $('#session-calendar-content');
  const reminder = $('#session-reminder');
  const settings = $('#session-reminder-settings');
  let date = new Date();
  let selected;
  let campaignOnly = false;
  let currentReminder;
  let preferences = reminderPreferences(load(settingsKey));
  let dismissed = load(snoozesKey);
  let resume;
  let calendarOpener;
  const displayName = item => item.number == null ? item.title : `#${item.number} · ${item.title}`;
  const rows = () => calendarSessions(getState(), campaignOnly ? getState().context.campaign : null);

  function showDay() {
    const list = panel.querySelector('[data-calendar-day-list]');
    for (const cell of panel.querySelectorAll('[data-calendar-day]')) cell.setAttribute('aria-pressed',String(cell.dataset.calendarDay === selected));
    if (!selected) {
      list.innerHTML = '<p class="caption">Выберите день с записью.</p>';
      return;
    }
    const sessions = rows().filter(row => row.date === selected);
    list.innerHTML = `<h3>${new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'}).format(new Date(selected))}</h3>
      ${sessions.map(row => `<button class="result" type="button" data-calendar-session="${encode(row.id)}" data-calendar-campaign="${encode(row.campaignId)}">
        <strong>${encode(displayName(row))}</strong><small>${encode(row.campaign)} · ${row.status === 'plan' ? 'В планах' : 'Проведена'}</small>
        ${row.campaignId !== getState().context.campaign ? '<small>Перейти в эту кампанию</small>' : ''}
      </button>`).join('') || '<p class="caption">На этот день записей нет.</p>'}`;
  }

  function draw() {
    const months = new Map();
    for (const row of rows()) {
      if (!months.has(row.date)) months.set(row.date,[]);
      months.get(row.date).push(row);
    }
    const today = localDateKey(new Date());
    panel.innerHTML = `<div class="chronicle-toolbar">
      <label class="combat-temp"><input type="checkbox" role="switch" data-calendar-scope ${campaignOnly ? 'checked' : ''} ${getState().context.campaign ? '' : 'disabled'}> Текущая кампания</label>
      <button class="button" type="button" data-calendar-settings>Напоминания…</button>
      </div>
      <div class="chronicle-calendar-nav">
        <button class="button icon-button" type="button" data-calendar-month="-1" aria-label="Предыдущий месяц">‹</button>
        <strong aria-live="polite">${monthFormat.format(date)}</strong>
        <button class="button icon-button" type="button" data-calendar-month="1" aria-label="Следующий месяц">›</button>
        <button class="button" type="button" data-calendar-today>Сегодня</button>
      </div>
      <div class="chronicle-calendar-grid" aria-label="Дни месяца">
        ${weekdayNames.map(name=>`<span class="caption">${name}</span>`).join('')}
        ${monthGrid(date.getFullYear(),date.getMonth()).map(key => {
          if (!key) return '<span aria-hidden="true"></span>';
          const events = months.get(key) ?? [];
          const plan = events.filter(row=>row.status === 'plan').length;
          const done = events.length - plan;
          return `<button class="button calendar-day" type="button" data-calendar-day="${key}" aria-label="${key}${plan ? ', в планах ' + plan : ''}${done ? ', проведено ' + done : ''}"
            ${key === today ? 'aria-current="date"' : ''}>
            ${Number(key.slice(-2))}
            ${done ? `<small class="calendar-done" aria-hidden="true">● ${done}</small>` : ''}
            ${plan ? `<small class="calendar-plan" aria-hidden="true">◆ ${plan}</small>` : ''}
          </button>`;
        }).join('')}
      </div>
      <p class="caption"><span class="calendar-done">● Проведена</span> · <span class="calendar-plan">◆ В планах</span></p>
      <section data-calendar-day-list aria-label="Сессии выбранного дня"></section>`;
    showDay();
  }

  function refresh() {
    if (!getState()) return;
    if (dialog.open) draw();
    const now = new Date();
    const filtered = Object.fromEntries(Object.entries(dismissed).filter(([,until]) => Number.isFinite(until) && until > now.getTime()));
    if (Object.keys(filtered).length !== Object.keys(dismissed).length) {
      dismissed = filtered;
      try { localStorage.setItem(snoozesKey,JSON.stringify(dismissed)); } catch {}
    }
    const [item,...rest] = upcomingSessions(calendarSessions(getState()), preferences,dismissed,now);
    currentReminder = item;
    reminder.hidden = !item;
    const markup = item ? `<div><strong>Скоро игра</strong> <span>${dayLabel(item.daysUntil)} · ${encode(item.campaign)} · ${encode(displayName(item))}</span>
      ${rest.length ? ` <small class="caption">Ещё запланировано: ${rest.length}</small>` : ''}</div>
      <div class="actions"><button class="button" type="button" data-reminder="open">Открыть сессию</button>
      <button class="button" type="button" data-reminder="hide">Скрыть</button>
      <button class="button" type="button" data-reminder="tomorrow">До завтра</button></div>` : '';
    if (reminder.innerHTML !== markup) reminder.innerHTML = markup;
  }

  function show(from, local) {
    if (!getState() || isBusy()) return;
    campaignOnly = local && Boolean(getState().context.campaign);
    calendarOpener = from;
    date = new Date();
    selected = localDateKey(date);
    draw();
    dialog.showModal();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-session-calendar-open]');
    if (button) show(button,button.dataset.sessionCalendarOpen === 'campaign');
  });
  dialog.addEventListener('close', () => {
    if (resume) return;
    (calendarOpener?.isConnected ? calendarOpener : $('#global-calendar-open'))?.focus({preventScroll:true});
  });
  dialog.addEventListener('change', event => {
    if (event.target.hasAttribute('data-calendar-scope')) {
      campaignOnly = event.target.checked;
      draw();
      panel.querySelector('[data-calendar-scope]').focus();
    }
  });
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || isBusy()) return;
    const { calendarMonth, calendarDay, calendarCampaign, calendarSession } = button.dataset;
    if (calendarMonth) {
      date = new Date(date.getFullYear(),date.getMonth()+Number(calendarMonth),1);
      selected = null;
      draw();
      panel.querySelector(`[data-calendar-month="${calendarMonth}"]`).focus();
    } else if (button.hasAttribute('data-calendar-today')) {
      date = new Date();
      selected = localDateKey(date);
      draw();
      panel.querySelector('[data-calendar-today]').focus();
    } else if (calendarDay) {
      selected = calendarDay;
      showDay();
    } else if (calendarSession) {
      const active = $('#chronicle-dialog');
      resume = () => {
        resume = undefined;
        // Keep the month, date and scope from the original calendar entry point.
        draw();
        dialog.showModal();
        panel.querySelector('[data-calendar-day][aria-pressed=true]')?.focus({preventScroll:true});
      };
      active.addEventListener('close',resume,{once:true});
      dialog.close();
      openSession(calendarCampaign,calendarSession,calendarOpener,() => {
        if (resume) { active.removeEventListener('close',resume); resume(); }
      });
    } else if (button.hasAttribute('data-calendar-settings')) {
      const form = settings.querySelector('form');
      form.enabled.checked = preferences.enabled;
      form.days.value = preferences.days;
      form.interval.value = preferences.interval;
      form.querySelector('p[role=status]').textContent = '';
      settings.showModal();
    }
  });
  settings.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    const form = new FormData(event.target);
    const value = reminderPreferences({ enabled:form.has('enabled'), days:Number(form.get('days')), interval:Number(form.get('interval')) });
    try { localStorage.setItem(settingsKey,JSON.stringify(value)); }
    catch {
      event.target.querySelector('p[role=status]').textContent = 'Не удалось сохранить настройки.';
      return;
    }
    preferences = value;
    settings.close();
    refresh();
  });
  reminder.addEventListener('click', event => {
    const choice = event.target.closest('[data-reminder]')?.dataset.reminder;
    const item = currentReminder;
    if (!choice || !item || isBusy()) return;
    if (choice === 'open') {
      openSession(item.campaignId,item.id,event.target);
      return;
    }
    const now = new Date();
    const until = choice === 'tomorrow' ? new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).getTime() :
      now.getTime() + preferences.interval*3_600_000;
    dismissed[reminderKey(item)] = until;
    try { localStorage.setItem(snoozesKey,JSON.stringify(dismissed)); } catch {}
    refresh();
  });
  window.addEventListener('focus',refresh);
  setInterval(refresh,60_000);
  return { refresh };
}
