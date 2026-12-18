import {activeCampaign} from '../features/campaigns/content.mjs';
import {updateRecord} from '../features/workshop/records.mjs';
import demo from '../demo/campaigns.mjs';
import { selection } from '../features/campaigns/context.mjs';
import { removeContext, createContext, selectContext, toggleFavorite } from '../features/campaigns/model.mjs';
import { saveSession } from '../features/sessions/model.mjs';
import { applyChronicle } from '../features/sessions/chronicle-model.mjs';
import { applyBattleAction } from '../features/battle/model.mjs';
import { applyPetAction } from '../features/workshop/pets.mjs';
import { applyPartyAction } from '../features/workshop/party-model.mjs';
import { changeCard } from '../features/context-cards/model.mjs';

function emptyProfile() {
  return { page: null, battle: null, notes: { scenes: {}, journal: '' }, sessions: [] };
}

export function initialState(legacy) {
  const system = { id: 'dnd', name: 'D&D', edition: '2024' };
  const setting = { id: 'ilmaren', systemId: system.id, name: demo.world, description: '' };
  const campaigns = demo.campaigns.map(({ id, name, region }) => ({
    id, settingId: setting.id, name, description: region, preset: id
  }));
  if (legacy && (!legacy.profiles || !campaigns.some(item => item.id === legacy.active) ||
      campaigns.some(item => !legacy.profiles[item.id]?.notes))) {
    throw new Error('Профиль версии 0.1.0 не распознан. Исходная база сохранена.');
  }
  return {
    systems: [system], settings: [setting], campaigns,
    context: { system: system.id, setting: setting.id, campaign: legacy?.active ?? campaigns[0].id },
    favorites: {},
    profiles: Object.fromEntries(campaigns.map(({ id }) => [id, {
      ...emptyProfile(), ...legacy?.profiles[id], sessions: []
    }]))
  };
}

function saveNote(campaign, profile, { text, area, index }) {
  if (typeof text !== 'string' || text.length > 12000) return false;
  if (area === 'journal') {
    profile.notes.journal = text;
    return true;
  }
  const preset = demo.campaigns.find(item => item.id === campaign.preset);
  if (area === 'scenes' && Number.isInteger(index) &&
      (campaign.preset ? preset.materials[index]?.[0] === 'scenes' : index === 0)) {
    profile.notes.scenes[index] = text;
    return true;
  }
  return false;
}

export function handleAction(state, action, sheetExists = () => false) {
  if (typeof action !== 'object' || action === null) throw new Error('Некорректное действие');
  if (action.type === 'remove-context') return removeContext(state,action);
  if (action.type === 'select') return selectContext(state, action.level, action.id);
  if (action.type === 'select-campaign-path') {
    const campaign = state.campaigns.find(item => item.id === action.id);
    const setting = state.settings.find(item => item.id === campaign?.settingId);
    const system = state.systems.find(item => item.id === setting?.systemId);
    if (!system) throw new Error('Эта кампания недоступна.');
    selectContext(state, 'system', system.id);
    selectContext(state, 'setting', setting.id);
    selectContext(state, 'campaign', campaign.id);
    return;
  }
  if (action.type === 'create') {
    const entry = createContext(state, action);
    if (action.level === 'campaign') state.profiles[entry.id] = emptyProfile();
    return;
  }
  if (action.type === 'favorite') return toggleFavorite(state, action.id);
  if (['edit-context-card', 'save-context-rule', 'remove-context-rule'].includes(action.type)) return changeCard(state, action);

  // A stale form may refer to a different campaign after the user switches context.
  const { campaign } = selection(state);
  if (!campaign || action.campaignId !== campaign.id) throw new Error('Выберите кампанию');
  const profile = state.profiles[campaign.id];
  if(action.type==='workshop-record') return updateRecord(activeCampaign(state,demo),profile,action);
  if (action.type === 'visit' && ['scene', 'battle', 'journal'].includes(action.page)) {
    profile.page = action.page;
    return;
  }
  if (action.type === 'save-session') return saveSession(profile, action);
  if (['save-chronicle', 'remove-chronicle'].includes(action.type)) return applyChronicle(profile, action);
  if (['save-party-member', 'remove-party-member', 'party-presence'].includes(action.type)) {
    return applyPartyAction(profile, action, sheetExists);
  }
  if (['save-party-pet', 'remove-party-pet'].includes(action.type)) return applyPetAction(profile, action);
  if (action.type === 'note' && saveNote(campaign, profile, action)) return;
  if (applyBattleAction(campaign, profile, action)) return;
  throw new Error('Действие недоступно для текущего состояния');
}
