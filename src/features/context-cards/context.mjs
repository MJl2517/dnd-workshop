export function resolveCard(state, level, id) {
  if (!state || typeof id !== 'string' || !['setting', 'campaign'].includes(level)) return null;
  const campaign = level === 'campaign' ? state.campaigns.find(item => item.id === id) : null;
  const settingId = level === 'setting' ? id : campaign?.settingId;
  const setting = state.settings.find(item => item.id === settingId);
  const system = setting && state.systems.find(item => item.id === setting.systemId);
  if (!setting || !system) return null;
  return {
    entity: campaign ?? setting,
    system,
    setting,
    campaign,
    children: campaign ? [] : state.campaigns.filter(item => item.settingId === setting.id)
  };
}

export function campaignCoverAsset(state, campaign) {
  return `assets/${state.campaigns.indexOf(campaign) % 2 === 0 ? 'play' : 'workshop'}.png`;
}
