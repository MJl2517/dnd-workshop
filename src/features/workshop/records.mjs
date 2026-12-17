import { nonemptyText,integer } from '../../state/validation.mjs';
import { knownTags,readTags } from '../../state/tags.mjs';

// Read old notes in place until the first deliberate edit in this campaign.
export function records(campaign,profile,kind) {
  if(profile[kind]) return profile[kind];
  if(kind==='items') return [];
  return campaign.materials.flatMap(([type,title,text,secretTitle,secret],index)=>{
    const note=profile.notes.scenes[index]??'';
    if(type!=='scenes'||(!campaign.preset&&!note)) return [];
    return [{id:'old-'+index,title,text:campaign.preset?text:note,tags:[],
      notes:[secret&&secretTitle+' · '+secret,campaign.preset&&note].filter(Boolean).join('\n')}];
  });
}
export function currentScene(campaign,profile) {
  const list=records(campaign,profile,'scenes');
  return list.find(item=>item.id===profile.currentScene)??list[0];
}
export function updateRecord(campaign,profile,{kind,id,op,fields}) {
  if(!['scenes','items'].includes(kind)) throw new Error('Неизвестный каталог.');
  const rows=records(campaign,profile,kind);
  const old=rows.find(item=>item.id===id);
  if(!old&&(op!=='save'||id!==null)) throw new Error('Карточка недоступна.');
  if(op==='use'&&kind==='scenes') {profile.currentScene=id;return;}
  if(op==='delete') {
    profile[kind]=rows.filter(row=>row!==old);
    if(kind==='scenes'&&profile.currentScene===id) delete profile.currentScene;
    return;
  }
  if(op!=='save') throw new Error('Неизвестное действие.');
  const ids=fields.artIds??old?.artIds??[];
  if(!Array.isArray(ids)||ids.length>30||ids.some(id=>typeof id!=='string'||!id||id.length>100))
    throw new Error('Проверьте список изображений.');
  const row={artIds:[...new Set(ids)],id:old?.id??crypto.randomUUID(),title:nonemptyText(fields.title,180,true),
    text:nonemptyText(fields.text,24000),notes:nonemptyText(fields.notes,24000),
    tags:readTags(fields.tags,knownTags(rows))};
  if(kind==='items') {
    if(!integer(fields.count,0,999999)) throw new Error('Проверьте количество.');
    row.count=fields.count;
    row.owner=nonemptyText(fields.owner,180);
  }
  profile[kind]=old?rows.map(item=>item===old?row:item):[row,...rows];
  if(kind==='scenes'&&!old&&!profile.currentScene) profile.currentScene=rows[0]?.id??row.id;
  return row.id;
}
