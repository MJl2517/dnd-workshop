import { selection } from './context.mjs';

export const materialLabels = { scenes: 'Сцены', npc: 'NPC', chronicle: 'Хроника', media: 'Медиа', rules: 'Подсказка' };
export const currentProfile = state => state.profiles[state.context.campaign];

export function rosterFor(demo, campaign, profile) {
  return profile.roster ?? demo.campaigns.find(item => item.id === campaign.preset)?.creatures ?? [];
}

export function activeCampaign(state, demo) {
  const { campaign } = selection(state);
  if (!campaign) return null;
  const preset = demo.campaigns.find(item => item.id === campaign.preset);
  return {
    scene: 'Текущая сцена', encounter: 'Бой', quick: [],
    materials: [['scenes', 'Текущая сцена', 'Здесь можно подготовить текст и заметку к текущей сцене.']],
    ...preset, ...campaign, creatures: rosterFor(demo, campaign, currentProfile(state))
  };
}
