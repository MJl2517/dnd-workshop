import { selection } from '../campaigns/context.mjs';
import { coverPreview, cropCover, imageDataUrl, pickCover } from '../context-cards/local-cover.mjs';
import { knownTags, readTags } from '../../state/tags.mjs';
import { nonemptyText } from '../../state/validation.mjs';
import { stockCategories } from './stock-categories.mjs';

export function setupStockMain(owner, database, getState, display) {
  let pending;
  let picking;
  function reset() { pending = picking = undefined; }
  owner.on('closed', reset);

  function context(campaignId) {
    const { setting, campaign } = selection(getState());
    if (!campaign || campaign.id !== campaignId) throw new Error('Выберите текущую кампанию.');
    return { setting, campaign };
  }

  async function handle({ type, campaignId, id, fields, previewId, thumbnail, crop } = {}) {
    if (type === 'discard') {
      if (pending?.previewId === previewId) pending = undefined;
      return;
    }
    const { setting, campaign } = context(campaignId);
    if (type === 'list') return database.stockItems(setting.id, campaign.id);
    if (type === 'pick') {
      const request = { campaignId, previewId: crypto.randomUUID() };
      picking = request;
      try {
        const bytes = await pickCover(owner, 'Выберите изображение для склада');
        if (!bytes || picking !== request || getState().context.campaign !== campaignId) return null;
        pending = { ...request, bytes };
        return { previewId: request.previewId, ...coverPreview(bytes) };
      } finally { if (picking === request) picking = undefined; }
    }
    const item = typeof id === 'string' ? database.stockItem(id, setting.id, campaign.id) : undefined;
    if (type === 'save') {
      const scope = item?.scope ?? fields?.scope;
      if (id !== null && !item) throw new Error('Изображение недоступно в этой кампании.');
      if (!['setting', 'campaign'].includes(scope) || !Object.hasOwn(stockCategories, fields?.category)) {
        throw new Error('Проверьте область и категорию.');
      }
      const name = nonemptyText(fields.name, 120, true);
      const tags = readTags(fields.tags, knownTags(database.stockItems(setting.id, campaign.id)));
      if (item) database.updateStock(id, name, fields.category, tags);
      else {
        if (!pending?.bytes || pending.previewId !== previewId || pending.campaignId !== campaignId) {
          throw new Error('Выберите изображение для импорта.');
        }
        database.addStock({ id: crypto.randomUUID(), scope, owner: scope === 'setting' ? setting.id : campaign.id,
          name, category: fields.category, tags, ...cropCover(pending.bytes, crop) });
        pending = undefined;
      }
      return database.stockItems(setting.id, campaign.id);
    }
    if (!item) throw new Error('Изображение недоступно в этой кампании.');
    if (type === 'read') return imageDataUrl(database.stockImage(id, thumbnail === true));
    if (type === 'toggle-display') {
      await display.toggle('stock', id, database.stockImage(id, false));
      return;
    }
    if (type === 'remove') {
      database.removeStock(id);
      display.close('stock',id)?.catch(()=>{});
      return database.stockItems(setting.id, campaign.id);
    }
    throw new Error('Неизвестное действие со складом.');
  }
  return { handle, reset };
}
