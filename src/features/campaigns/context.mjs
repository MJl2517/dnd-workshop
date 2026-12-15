export const levels = ['system', 'setting', 'campaign'];
export const collections = { system: 'systems', setting: 'settings', campaign: 'campaigns' };
export const systemLabel = system => [system.name, system.edition].filter(Boolean).join(' · ');
export const contextNameKey = item => (item.name + '\n' + (item.edition ?? '')).toLowerCase();

export function choices(state, level) {
  const items = state[collections[level]];
  if (level === 'setting') return items.filter(item => item.systemId === state.context.system);
  if (level === 'campaign') return items.filter(item => item.settingId === state.context.setting);
  return items;
}

export function selection(state) {
  return Object.fromEntries(levels.map(level => [
    level, choices(state, level).find(item => item.id === state.context[level])
  ]));
}
