import { selection } from '../features/campaigns/context.mjs';
import { choosePresets, parsePresets } from '../features/reputation/presets.mjs';
import { faerun } from '../features/reputation/faerun.mjs';
import { chooseJsonFile } from './json-file.mjs';

export function reputationFiles(window, getState) {
  let pending;
  let picking;
  return {
    async handle({ type, campaignId, previewId } = {}) {
      if (type === 'discard') {
        if (pending?.id === previewId) pending = undefined;
        return;
      }
      if (type !== 'pick' || !campaignId || getState().context.campaign !== campaignId) throw new Error('Выберите текущую кампанию.');
      const request = { id: crypto.randomUUID(), campaignId };
      picking = request;
      try {
        const text = await chooseJsonFile(window, 'Выберите локальный каталог фракций Огмы');
        if (text === null || picking !== request || getState().context.campaign !== campaignId) return null;
        const catalog = parsePresets(text);
        pending = { ...request, catalog };
        return { id: request.id, catalog };
      } finally { if (picking === request) picking = undefined; }
    },
    prepare(next, action) {
      const { campaign, setting } = selection(next);
      if (!campaign || campaign.id !== action.campaignId) throw new Error('Выберите текущую кампанию.');
      if (action.catalogKey != null) {
        if (action.catalogKey !== faerun.key || action.previewId != null || action.remember === true) {
          throw new Error('Выберите доступный встроенный каталог.');
        }
        return choosePresets(faerun, action.ids);
      }
      let catalog = setting.reputationCatalog;
      if (action.previewId != null) {
        if (pending?.id !== action.previewId || pending.campaignId !== campaign.id) throw new Error('Снова откройте каталог для текущей кампании.');
        catalog = pending.catalog;
        if (action.remember === true) setting.reputationCatalog = catalog;
      }
      return choosePresets(catalog, action.ids);
    },
    reset() { pending = picking = undefined; }
  };
}
