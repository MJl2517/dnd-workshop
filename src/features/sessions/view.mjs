import { encode as escape, icon as glyph } from '../../renderer/ui/markup.mjs';
import { levels, selection, systemLabel } from '../campaigns/context.mjs';
import { scopeStats, today } from './statistics.mjs';

const titles = { all: 'Вся мастерская', system: 'Система', setting: 'Сеттинг', campaign: 'Кампания' };
const countLabels = { all: 'Системы', system: 'Сеттинги', setting: 'Кампании', campaign: 'Записи сессий' };
const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const decimals = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const selected = (value, option) => value === option ? ' selected' : '';
function minutesLabel(minutes) {
  if (minutes === null) return '—';
  const seconds = Math.floor(minutes * 60 + 1e-8);
  if (!seconds) return minutes > 0 ? '&lt; 1 с' : '0 мин';
  const parts = [[Math.floor(seconds / 3600), 'ч'], [Math.floor(seconds / 60) % 60, 'мин'], [seconds % 60, 'с']];
  return parts.filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}`).join(' ');
}

export function statsPanel(state, level, timing) {
  const active = selection(state);
  const stats = scopeStats(state, level, undefined, timing);
  const games = stats.completed + stats.planned;
  const part = games ? stats.completed * 100 / games : 0;
  const duration = (stats.prep ?? 0) + (stats.play ?? 0);
  const values = [
    [countLabels[level], stats.children, 'book'],
    ['Проведено игр', stats.completed, 'check'],
    ['Запланировано', stats.planned, 'plus'],
    ['Частота', stats.frequency === null ? '—' : decimals.format(stats.frequency), 'calendar', 'игр в месяц'],
    ['Подготовка', minutesLabel(stats.prep), 'clock'],
    ['За игрой', minutesLabel(stats.play), 'swords']
  ];
  const statsName = key => key === 'system' ? systemLabel(active.system) : active[key].name;
  const restarted = level === 'campaign' && state.profiles[active.campaign?.id]?.statisticsBaseline;
  return `<section class="panel home-panel stats-panel" id="stats" aria-labelledby="stats-title">
    <header class="home-panel-heading">
      <div><h2 id="stats-title" tabindex="-1">Ритм приключений</h2><p class="caption">${restarted ? 'Статистика с новой точки отсчёта.' : 'По записям журнала сессий и таймерам.'}</p></div>
      <div class="panel-filter"><label for="stats-scope">Уровень статистики</label><select id="stats-scope">
        <option value="all"${selected(level, 'all')}>${titles.all}</option>
        ${levels.filter(key => active[key]).map(key => `<option value="${key}"${selected(level, key)}>${titles[key]} · ${escape(statsName(key))}</option>`).join('')}
      </select></div>
    </header>
    <div class="stats-layout">
      <div class="stats-visual">
        <div class="stats-game">
          <div class="stats-ring" role="img" aria-label="Всего игр ${games}, проведено ${stats.completed}, в планах ${stats.planned}">
            <svg viewBox="0 0 124 124" aria-hidden="true">
              <circle class="ring-base" cx="62" cy="62" r="52" pathLength="100"/>
              ${games ? `<circle class="ring-plans" cx="62" cy="62" r="52" pathLength="100"/>
                ${part ? `<circle class="ring-done" cx="62" cy="62" r="52" pathLength="100" stroke-dasharray="${part} ${100 - part}" transform="rotate(-90 62 62)"/>` : ''}` : ''}
            </svg>
            <div aria-hidden="true"><small>Всего игр</small><strong>${games}</strong></div>
          </div>
          <div class="ring-key">
            <span><i></i> Проведено <b>${stats.completed}</b></span>
            <span><i></i> В планах <b>${stats.planned}</b></span>
          </div>
        </div>
        <div class="stats-time">
          <p class="caption">Записанное время</p>
          <strong>${minutesLabel(stats.prep === null && stats.play === null ? null : duration)}</strong>
          ${[['Подготовка', stats.prep], ['За игрой', stats.play]].map(([label, value], index) => `<div class="time-row ${index ? 'played' : ''}">
            <span>${label}</span><progress aria-label="${label}" value="${value ?? 0}" max="${duration || 1}"></progress><b>${minutesLabel(value)}</b>
          </div>`).join('')}
        </div>
      </div>
      <div class="stats-values">
        ${values.map(([label, value, icon, detail], index) => `<article class="stat-tile tile-${index}">
          <span class="stat-icon">${glyph(icon)}</span><div><h3>${label}</h3><strong>${value}</strong>${detail ? `<small>${detail}</small>` : ''}</div>
        </article>`).join('')}
      </div>
    </div>
    ${stats.frequency === null ? '<p class="stats-foot caption">Для частоты нужны проведённые сессии хотя бы в два разных дня.</p>' : ''}
  </section>`;
}

export function sessionPanel(campaign, profile) {
  if (!campaign) return '';
  const rows = [...profile.sessions].sort((a, b) => b.date.localeCompare(a.date));
  const currentDate = today();
  return `<section class="panel home-panel" id="session-register" aria-labelledby="sessions-title">
    <header class="home-panel-heading">
        <div><h2 id="sessions-title" tabindex="-1">Журнал сессий</h2><p class="caption">${escape(campaign.name)}</p><p class="caption">Указывайте вручную только время вне замера таймером.</p></div>
      <div class="actions">
        <button type="button" class="button" data-entry="plan">${glyph('calendar')} Запланировать</button>
        <button type="button" class="button primary" data-entry="done">${glyph('plus')} Записать проведённую</button>
      </div>
    </header>
    ${rows.length ? `<div class="session-rows">${rows.map(entry => {
      const status = entry.status === 'done' ? 'Проведена' : entry.date < currentDate ? 'Дата прошла' : 'В планах';
      const durations = entry.status === 'done' && (entry.prep !== null || entry.play !== null)
        ? ` · Подготовка ${minutesLabel(entry.prep)} · Игра ${minutesLabel(entry.play)}` : '';
      return `<article class="session-row">
        <div><span class="session-status ${entry.status}">${status}</span> <strong>${escape(entry.title)}</strong>
          <p class="caption">${dates.format(new Date(entry.date))}${durations}</p></div>
        <div class="actions">
          ${entry.status === 'plan' ? `<button type="button" class="button" data-entry="complete" data-entry-id="${entry.id}">Отметить проведённой</button>` : ''}
          <button type="button" class="button" data-entry="edit" data-entry-id="${entry.id}" aria-label="Изменить: ${escape(entry.title)}">Изменить</button>
          <button type="button" class="button icon-button" data-entry="remove" data-entry-id="${entry.id}" title="Удалить сессию" aria-label="Удалить сессию ${escape(entry.title)}">${glyph('trash')}</button>
        </div>
      </article>`;
    }).join('')}</div>` : '<p class="caption">Записей пока нет. Добавьте план или внесите прошедшую встречу и её длительность.</p>'}
  </section>`;
}
