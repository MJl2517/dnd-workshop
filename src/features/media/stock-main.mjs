import { chronicleRecords } from '../sessions/chronicle-records.mjs';
import { selection } from '../campaigns/context.mjs';
import { coverPreview, cropCover, imageDataUrl, pickCover } from '../context-cards/local-cover.mjs';
import { knownTags, readTags } from '../../state/tags.mjs';
import { nonemptyText } from '../../state/validation.mjs';
import { stockCategories } from './stock-categories.mjs';

export function setupStockMain(owner, database, getState, display) {
  const staged=new Map();
  let pending;
  let picking;
  function reset() { staged.clear(); pending = picking = undefined; }
  owner.on('closed', reset);

  function context(campaignId) {
    const { setting, campaign } = selection(getState());
    if (!campaign || campaign.id !== campaignId) throw new Error('Выберите текущую кампанию.');
    return { setting, campaign };
  }

  async function handle({ type, campaignId, id, fields, previewId, thumbnail, crop, sceneId, artToken } = {}) {
    if (type === 'discard') {
      staged.delete(previewId);
      if (pending?.previewId === previewId) pending = undefined;
      return;
    }
    const { setting, campaign } = context(campaignId);
    if (type === 'list') return database.stockItems(setting.id, campaign.id);
    if (type === 'pick'||type==='pick-record') {
      if(type==='pick-record'&&staged.size>=8) throw new Error('Сохраните карточку перед загрузкой следующих изображений.');
      const request = { campaignId, previewId: crypto.randomUUID() };
      picking = request;
      try {
        const bytes = await pickCover(owner, 'Выберите изображение', artToken);
        if (!bytes || picking !== request || getState().context.campaign !== campaignId) return null;
        if(type==='pick-record') staged.set(request.previewId,{...request,bytes});
        else pending = { ...request, bytes };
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
      // Один арт может принадлежать разным сценам. Только явно открытая сцена задаёт подпись.
      const scene=sceneId?getState().profiles[campaignId].scenes?.find(row=>row.id===sceneId&&row.artIds?.includes(id)):null;
      if(sceneId&&!scene) throw new Error('Сцена недоступна.');
      await display.toggle('stock', id, database.stockImage(id, false),scene?.title,scene?.text);
      return;
    }
    if (type === 'remove') {
      const state=getState();
      if(Object.values(state.profiles).some(profile=>[...(profile.scenes??[]),...(profile.items??[])].some(card=>card.artIds?.includes(id))||
          chronicleRecords(profile).some(session=>session.links?.includes('stock-'+id)))||
        state.settings.some(setting=>setting.travelScenes?.some(map=>map.background===id||
          [map,...map.nodes,...map.regions,...map.routes].some(row=>row.assets?.some(ref=>ref.kind==='stock'&&ref.id===id)))))
        throw new Error('Изображение используется. Сначала отвяжите его от карточек, записей или карт.');
      database.removeStock(id);
      display.close('stock',id)?.catch(()=>{});
      return database.stockItems(setting.id, campaign.id);
    }
    throw new Error('Неизвестное действие с изображением.');
  }
  function prepareRecord(action,row) {
    const {campaign,setting}=context(action.campaignId);
    const uploads=action.fields.uploads??[];
    if(!Array.isArray(uploads)||uploads.length>8||new Set(uploads.map(file=>file.previewId)).size!==uploads.length)
      throw new Error('Проверьте выбранные файлы.');
    for(const id of row.artIds) {
      if(!database.stockItem(id,setting.id,campaign.id)) throw new Error('Арт недоступен в этой кампании.');
    }
    const additions=uploads.map(({previewId,crop},index)=>{
      const file=staged.get(previewId);
      if(!file||file.campaignId!==campaign.id) throw new Error('Выберите файл заново.');
      return {id:crypto.randomUUID(),previewId,scope:'campaign',owner:campaign.id,
        name:row.title.slice(0,100)+' · '+(row.artIds.length+index+1),tags:row.tags,
        category:action.kind==='scenes'?'scene':'art',...cropCover(file.bytes,crop)};
    });
    row.artIds.push(...additions.map(item=>item.id));
    if(row.artIds.length>30) throw new Error('На карточке можно разместить до 30 артов.');
    return additions;
  }
  return {handle,reset,prepareRecord,committed:files=>files.forEach(file=>staged.delete(file.previewId))};
}
