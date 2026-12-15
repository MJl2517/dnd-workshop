import { encode } from '../../renderer/ui/markup.mjs';
import { tagKey } from '../../state/tags.mjs';

export const locationLinks=map=>map.nodes.map(({id,title})=>({kind:'location',id,title,category:'Локация',canShow:false}));

export function materialBadge(category) {
  const tone=({NPC:'rose','Трек':'violet','Плейлист':'violet','Карты':'amber','Регион':'amber','Локация':'amber','Раздатка':'blue','Предмет':'blue'})[category]??'jade';
  return category?`<small class="material-badge ${tone}">${encode(category)}</small>`:'';
}

export function attachFields(id,label,placeholder) {
  return `<section class="pc-attachments" id="${id}">
    <label class="monster-field">${label}<input type="search" data-pc-filter autocomplete="off" placeholder="${placeholder}"></label>
    <div class="pc-filters" data-types></div><div class="actions" data-pc-chosen></div><div class="pc-asset-results" data-pc-options></div>
  </section>`;
}

export function setupAttachments(id,options,initial,max=30) {
  const root=document.getElementById(id);
  const search=root.querySelector('[data-pc-filter]');
  const chosen=root.querySelector('[data-pc-chosen]');
  const results=root.querySelector('[data-pc-options]');
  let catalog=options;
  const keys=new Set(initial);
  const filters=root.querySelector('[data-types]');
  let category='',limit=8;
  const label=item=>materialBadge(item.category)+'<span>'+encode(item.title)+'</span>';
  function draw() {
    if(!root.isConnected) return;
    const types=[...new Set(catalog.map(row=>row.category).filter(Boolean))];
    filters.innerHTML=types.length<2?'':['',...types].map(type=>
      `<button class="button" type="button" data-type="${encode(type)}" aria-pressed="${category===type}">${encode(type||'Все')}</button>`).join('');
    chosen.innerHTML=[...keys].map(key=>{
      const item=catalog.find(row=>row.id===key);
      return `<button class="button" type="button" data-pc-remove="${encode(key)}">× ${item?label(item):'Недоступная привязка'}</button>`;
    }).join('');
    const query=tagKey(search.value);
    const matches=catalog.filter(item=>(!category||category===item.category)&&!keys.has(item.id)&&
      tagKey([item.title,item.category,...(item.tags ?? [])].join(' ')).includes(query));
    results.innerHTML=matches.slice(0,limit).map(item=>`<button class="button" type="button" data-pc-add="${encode(item.id)}">+ ${label(item)}</button>`).join('')||
      (query||category?'<p class="caption">Подходящих записей нет.</p>':'');
    if(matches.length>limit) results.insertAdjacentHTML('beforeend','<button class="button" type="button" data-more>Ещё…</button>');
    const summary=root.closest('details')?.querySelector('summary');
    if(summary&&summary.textContent.includes(' · ')&&id!=='pc-parent') summary.textContent=summary.textContent.split(' · ')[0]+' · '+keys.size;
  }
  function select(key) {
    if(max===1) keys.clear();
    if(keys.size<max) keys.add(key);
    draw();
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(button?.hasAttribute('data-type')) {
      category=button.dataset.type;limit=8;draw();search.focus();return;
    }
    if(button?.hasAttribute('data-more')) {limit+=8;draw();return;}
    if(button?.dataset.pcAdd) select(button.dataset.pcAdd);
    else if(button?.dataset.pcRemove) {keys.delete(button.dataset.pcRemove);draw();}
    else return;
    search.focus();
  });
  search.addEventListener('input',()=>{limit=8;draw();results.scrollTop=0;});
  search.addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();results.querySelector('button')?.click();}
  });
  draw();
  return {values:()=>[...keys],catalog(items){catalog=items;draw();},select};
}
