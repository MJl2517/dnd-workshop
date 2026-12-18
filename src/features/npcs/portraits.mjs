import { coverPreview, cropCover, imageDataUrl, pickCover } from '../context-cards/local-cover.mjs';
import { npcCatalog } from './model.mjs';

export function npcPortraits(window, database, getState, display) {
  let pending;
  let picking;
  const inContext = (campaignId, id) => {
    const state = getState();
    return Boolean(campaignId && campaignId === state.context.campaign &&
      (id === null || npcCatalog(state).some(npc => npc.id === id)));
  };

  function discard(previewId) {
    if (pending?.previewId === previewId) pending = undefined;
  }

  return {
    async handle({ type, campaignId, id, thumbnail, previewId, withDescription, artToken } = {}) {
      if (type === 'discard') return discard(previewId);
      if (!inContext(campaignId, id) || (type !== 'pick' && id === null)) throw new Error('Портрет недоступен в этой кампании.');
      if (type === 'read') return imageDataUrl(database.readNpcPortrait(id, thumbnail === true));
      if (type === 'toggle-display') {
        const npc=npcCatalog(getState()).find(row=>row.id===id);
        return display.toggle('npc',id,database.readNpcPortrait(id,false),npc.name,withDescription===true?npc.description:'');
      }
      if (type !== 'pick') throw new Error('Неизвестное действие с портретом.');
      const request = { campaignId, id, previewId: crypto.randomUUID() };
      picking = request;
      try {
        const bytes = await pickCover(window, 'Выберите портрет NPC', artToken);
        if (!bytes || picking !== request || !inContext(campaignId, id)) return null;
        pending = { ...request, bytes };
        return { previewId: request.previewId, ...coverPreview(bytes) };
      } finally { if (picking === request) picking = undefined; }
    },
    change({ type, campaignId, id, portrait, crop }) {
      if (type === 'remove-npc') return { bytes: null };
      if (type !== 'save-npc') return undefined;
      if (portrait === 'remove') return { bytes: null };
      if (portrait == null) return undefined;
      if (!pending?.bytes || pending.previewId !== portrait || pending.campaignId !== campaignId || pending.id !== id) {
        throw new Error('Снова выберите портрет для этой карточки.');
      }
      return { previewId: pending.previewId, bytes: cropCover(pending.bytes, crop) };
    },
    discard,
    reset() { pending = picking = undefined; }
  };
}
