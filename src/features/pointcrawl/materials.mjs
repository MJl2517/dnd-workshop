import { encode } from '../../renderer/ui/markup.mjs';
import { tagKey } from '../../state/tags.mjs';

export function attachFields(id,label,placeholder) {
  return `<section class="pc-attachments" id="${id}">
    <label class="monster-field">${label}<input type="search" data-pc-filter autocomplete="off" placeholder="${placeholder}"></label>
    <div class="actions" data-pc-chosen></div><div class="pc-asset-results" data-pc-options></div>
  </section>`;
}

export function setupAttachments(id,options,initial,max=30) {
  const root=document.getElementById(id);
  const search=root.querySelector('[data-pc-filter]');
  const chosen=root.querySelector('[data-pc-chosen]');
  const results=root.querySelector('[data-pc-options]');
  let catalog=options;
  const keys=new Set(initial);
  const label=item=>encode(item.title)+(item.category?' · '+encode(item.category):'');
  function draw() {
    if(!root.isConnected) return;
    chosen.innerHTML=[...keys].map(key=>{
      const item=catalog.find(row=>row.id===key);
      return `<button class="button" type="button" data-pc-remove="${encode(key)}">× ${item?label(item):'Недоступная привязка'}</button>`;
    }).join('');
    const query=tagKey(search.value);
    const matches=catalog.filter(item=>!keys.has(item.id)&&
      tagKey([item.title,item.category,...(item.tags ?? [])].join(' ')).includes(query));
    results.innerHTML=matches.slice(0,8).map(item=>`<button class="button" type="button" data-pc-add="${encode(item.id)}">+ ${label(item)}</button>`).join('')||
      (query?'<p class="caption">Подходящих записей нет.</p>':'');
    if(matches.length>8) results.insertAdjacentHTML('beforeend','<small class="caption">Уточните запрос.</small>');
  }
  function select(key) {
    if(max===1) keys.clear();
    if(keys.size<max) keys.add(key);
    draw();
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(button?.dataset.pcAdd) select(button.dataset.pcAdd);
    else if(button?.dataset.pcRemove) {keys.delete(button.dataset.pcRemove);draw();}
    else return;
    search.focus();
  });
  search.addEventListener('input',draw);
  search.addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();results.querySelector('button')?.click();}
  });
  draw();
  return {values:()=>[...keys],catalog(items){catalog=items;draw();},select};
}
