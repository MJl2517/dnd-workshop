import { selection } from '../campaigns/context.mjs';

export const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

export function scopeStats(state, level, currentDate = today(), timing = {}) {
  const { system, setting, campaign } = selection(state);
  const worlds = state.settings.filter(item => item.systemId === system?.id);
  let campaigns = state.campaigns;
  let children = state.systems.length;
  if (level === 'system') {
    campaigns = campaigns.filter(item => worlds.some(world => world.id === item.settingId));
    children = worlds.length;
  } else if (level === 'setting') {
    campaigns = campaigns.filter(item => item.settingId === setting?.id);
    children = campaigns.length;
  } else if (level === 'campaign') {
    campaigns = campaigns.filter(item => item.id === campaign?.id);
  }

  const entries = campaigns.flatMap(({ id }) => {
    const profile = state.profiles[id];
    const previous = new Set(profile.statisticsBaseline?.sessions);
    return profile.sessions.filter(entry => !previous.has(entry.id));
  });
  const done = entries.filter(entry => entry.status === 'done');
  const plans = entries.filter(entry => entry.status === 'plan' && entry.date >= currentDate);
  const dates = done.map(entry => entry.date).sort();
  const days = dates.length > 1 ? (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / 86400000 : 0;
  const frequency = days > 0 ? (dates.length - 1) * 30.4375 / days : null;
  const minutes = key => {
    const manual = done.map(entry => entry[key]).filter(value => value !== null);
    const measured = campaigns.reduce((sum, campaign) => sum + Math.max(0, (timing[campaign.id]?.[key] ?? 0) - (state.profiles[campaign.id].statisticsBaseline?.timing[key] ?? 0)), 0);
    return manual.length || measured ? manual.reduce((sum, value) => sum + value, 0) + measured / 60_000 : null;
  };
  return {
    children: level === 'campaign' ? entries.length : children,
    completed: done.length, planned: plans.length,
    prep: minutes('prep'), play: minutes('play'), frequency
  };
}
