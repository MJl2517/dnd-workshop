import { npcCatalog } from '../npcs/model.mjs';
import { stockCategories } from '../media/stock-categories.mjs';

export function chronicleMaterials(state, stock = []) {
  return [
    ...npcCatalog(state).map(item => ({ kind:'npc', id:item.id, title:item.name, category:'NPC', tags:item.tags })),
    ...stock.map(item => ({ kind:'stock', id:item.id, title:item.name, category:stockCategories[item.category], tags:item.tags }))
  ];
}
