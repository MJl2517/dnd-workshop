const dayMs = 86_400_000;
export const reminderDefaults = { enabled:true, days:3, interval:12 };
const whole = (value,min,max,fallback) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;
export function reminderPreferences(value) {
  return {
    enabled: typeof value?.enabled === 'boolean' ? value.enabled : reminderDefaults.enabled,
    days: whole(value?.days,0,30,reminderDefaults.days),
    interval: whole(value?.interval,1,168,reminderDefaults.interval)
  };
}
export const localDateKey = date => [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),
  String(date.getDate()).padStart(2,'0')].join('-');
export function sessionDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === value ? timestamp : null;
}

export function calendarSessions(state, campaignId) {
  return state.campaigns.filter(item => !campaignId || item.id === campaignId).flatMap(campaign => {
    const profile = state.profiles[campaign.id];
    return profile.sessions.filter(item => sessionDate(item.date) !== null).map(item => ({
      ...item, campaignId:campaign.id, campaign:campaign.name, number:profile.sessionDetails?.[item.id]?.number
    }));
  });
}

export const reminderKey = session => [session.campaignId, session.id, session.date].join(':');

export function upcomingSessions(sessions, preferences, dismissed, now = new Date()) {
  if (!preferences.enabled) return [];
  const today = sessionDate(localDateKey(now));
  return sessions.filter(item => item.status === 'plan' && !(dismissed[reminderKey(item)] > now.getTime())).map(item => ({
    ...item, daysUntil:(sessionDate(item.date) - today) / dayMs
  })).filter(item => item.daysUntil >= 0 && item.daysUntil <= preferences.days)
    .sort((a,b) => a.daysUntil - b.daysUntil || a.campaign.localeCompare(b.campaign,'ru') || a.title.localeCompare(b.title,'ru'));
}

export function monthGrid(year, month) {
  const first = new Date(year,month,1);
  const offset = (first.getDay()+6) % 7;
  const days = new Date(year,month+1,0).getDate();
  return [...Array(offset).fill(null), ...Array.from({ length:days }, (_,i) => localDateKey(new Date(year,month,i+1)))];
}
