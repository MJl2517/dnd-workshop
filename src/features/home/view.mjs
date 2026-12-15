import { btn, encode as escape, icon as glyph } from '../../renderer/ui/markup.mjs';

function portals(campaign, profile, artwork, btn) {
  const battle = profile?.battle;
  const active = battle?.order[battle.turn];
  const scene = campaign?.scene ?? 'Текущая сцена';
  const encounter = campaign?.encounter ?? 'Бой';
  const liveContext = battle
    ? `${escape(encounter)} · Раунд ${battle.round} · Ходит ${escape(active.name)}`
    : escape(scene);
  return `<div class="portals">
    <section class="portal warm" aria-labelledby="play-title">
      ${artwork('play')}<span class="sigil">${glyph('swords')}</span>
      <div class="portal-copy">
        <div class="eyebrow">${campaign ? escape(campaign.name) : 'Ведение игры'}</div>
        <h2 id="play-title">На игре</h2>
        <p>Ведите сцену и бой, меняйте очки здоровья и записывайте события встречи.</p>
        <div class="actions">
          ${campaign ? btn(profile.page ? 'Продолжить сеанс' : 'Начать сеанс', 'continue', 'primary', 'arrow') : '<button type="button" class="button" disabled>Выберите кампанию</button>'}
          ${campaign ? btn(battle ? 'К текущему бою' : 'К инициативе', 'battle', '', 'swords') : ''}
        </div>
      </div>
    </section>
    <section class="portal cool" aria-labelledby="prep-title">
      ${artwork('workshop')}<span class="sigil">${glyph('book')}</span>
      <div class="portal-copy">
        <div class="eyebrow">Между встречами</div>
        <h2 id="prep-title">Мастерская</h2>
        <p>Подготовьте сцены, сверьтесь с хроникой и держите NPC и иллюстрации под рукой.</p>
        <div class="actions">${campaign ? btn('Открыть мастерскую', 'prep', 'primary', 'arrow') : '<button type="button" class="button" disabled>Выберите кампанию</button>'}</div>
      </div>
    </section>
  </div>
  ${campaign ? `<section class="session-strip" aria-label="Текущая встреча">
    <div class="session-copy">${glyph(battle ? 'swords' : 'pin')}<div><small>${battle ? 'Бой в процессе' : 'Ближайшая сцена'}</small><strong>${liveContext}</strong></div></div>
    <button class="plain" data-go="scene">Открыть сцену ${glyph('chevron')}</button>
  </section>` : ''}`;
}

export function renderHome({ campaign, profile, artwork, context, stats, campaigns, journal, timerNote }) {
  return `<section class="masthead home-masthead">
    <h1 tabindex="-1">Стол мастера</h1>
    <div class="actions">
      <button type="button" class="button" data-jump="stats-title">${glyph('chart')} Статистика</button>
      <button type="button" class="button" id="global-calendar-open" data-session-calendar-open="all">${glyph('calendar')} Календарь игр</button>
      <button type="button" class="button" data-jump="campaigns-title">${glyph('book')} Кампании</button>
    </div>
  </section>` + context + portals(campaign, profile, artwork, btn) +
    (timerNote ? `<p class="caption timer-paused">${escape(timerNote)}</p>` : '') +
    `<div class="home-details">${stats}${campaigns}</div>` + journal;
}
