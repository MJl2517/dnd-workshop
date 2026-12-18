import { chooseArt } from '../../renderer/ui/card-art.mjs';
import {encode,icon,ipcMessage} from '../../renderer/ui/markup.mjs';
import {cropFields,setupCropEditor} from '../../renderer/ui/crop-editor.mjs';
import {stockCategories} from '../media/stock-categories.mjs';
import {tagKey} from '../../state/tags.mjs';

export const artFields=()=>`<section class="image-editor-side record-art">
  <div class="pc-head"><strong>Арты</strong><small class="caption" data-art-count></small></div>
  <div class="art-strip" data-art-chosen></div>
  ${cropFields('Кадрирование выбранного арта')}
  <img class="stock-preview" data-art-preview alt="Выбранный арт" hidden>
  <button type="button" class="button" data-art-drop hidden>${icon('close')}Отвязать от карточки</button>
  <button type="button" class="button" data-art-pick>${icon('upload')}Добавить арт с диска</button>
  <details data-art-library><summary>Из галереи</summary>
    <input type="search" aria-label="Поиск арта" placeholder="Название, категория или тег">
    <div class="art-strip" data-art-catalog></div>
  </details></section>`;

export function setupRecordArt(stock,entry,ids=[],scene) {
  const panel=document.querySelector('.record-art');
  const get=selector=>panel.querySelector(selector);
  const crop=setupCropEditor(panel);
  const chosen=get('[data-art-chosen]'),catalog=get('[data-art-catalog]');
  const pick=get('[data-art-pick]'),drop=get('[data-art-drop]');
  let preview=get('[data-art-preview]');
  const query=get('input[type=search]');
  const rows=ids.map(id=>({id}));
  let library=[],active,limit=12;
  const discard=row=>row?.previewId&&stock.ask({type:'discard',previewId:row.previewId}).catch(()=>{});
  function remember(){if(active?.previewId) active.crop=crop.value();}
  function thumb(row,index,selected) {
    const name=row.name??'Арт '+(index+1);
    return `<button type="button" title="${encode(name)}" aria-label="${encode(name)}" data-index="${index}" aria-pressed="${selected}"><img alt=""></button>`;
  }
  function showLibrary(){
    if(!get('[data-art-library]').open) return;
    const matches=library.filter(row=>!rows.some(item=>item.id===row.id)&&
      tagKey([row.name,stockCategories[row.category],...row.tags].join(' ')).includes(tagKey(query.value)));
    const shown=matches.slice(0,limit);
    catalog.innerHTML=shown.map((row,i)=>thumb(row,i,false)).join('')||'<small>Нет подходящих изображений</small>';
    catalog.querySelectorAll('img').forEach((img,i)=>stock.imageInto(img,shown[i].id,true));
    if(matches.length>limit) catalog.insertAdjacentHTML('beforeend','<button class="button" type="button" data-more>Ещё…</button>');
    catalog.onclick=event=>{
      if(event.target.closest('[data-more]')) {limit+=12;showLibrary();return;}
      const item=shown[event.target.closest('[data-index]')?.dataset.index];
      if(!item) return;
      if(rows.length>=30) return entry.reportError('Можно добавить до 30 артов.');
      remember();
      rows.push(item);
      select(item);
    };
  }
  function select(row) {
    active=row;
    crop.clear();
    preview.hidden=drop.hidden=!row;
    if(row?.previewId) {preview.hidden=true;crop.show(row,row.crop);}
    else if(row) {
      // Replace the element so a late read cannot overwrite the next selection.
      const image=preview.cloneNode(false);
      image.removeAttribute('src');
      preview.replaceWith(image);
      preview=image;
      stock.imageInto(preview,row.id,false);
    }
    get('[data-art-count]').textContent=rows.length+' / 30';
    chosen.innerHTML=rows.map((item,i)=>thumb(item,i,item===row)).join('');
    chosen.querySelectorAll('img').forEach((img,i)=>{
      if(rows[i].url) img.src=rows[i].url;
      else stock.imageInto(img,rows[i].id,true);
    });
    showLibrary();
  }
  chosen.onclick=event=>{
    const row=rows[event.target.closest('[data-index]')?.dataset.index];
    if(row){remember();select(row);}
  };
  drop.onclick=()=>{discard(active);rows.splice(rows.indexOf(active),1);select(rows.at(-1));};
  chooseArt(pick,scene?'scene':'item',['title','text'],async artToken=>{
    if(rows.length>=30) return entry.reportError('Можно добавить до 30 артов.');
    pick.disabled=true;
    entry.clearError();
    try {
      const file=await stock.ask({type:'pick-record',artToken});
      if(!file) return;
      if(!panel.isConnected||!entry.isOpen()) {discard(file);return;}
      remember();rows.push(file);select(file);
    } catch(error) {if(panel.isConnected) entry.reportError(ipcMessage(error));}
    finally {pick.disabled=false;}
  });
  get('[data-art-library]').ontoggle=showLibrary;
  query.oninput=()=>{limit=12;showLibrary();};
  query.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();catalog.querySelector('button')?.click();}};
  stock.ask({type:'list'}).then(items=>{library=items;showLibrary();}).catch(error=>{catalog.textContent=ipcMessage(error);});
  select(rows[0]);
  return {
    discard:()=>rows.forEach(discard),
    value(){
      remember();
      return {artIds:rows.filter(row=>row.id).map(row=>row.id),
        uploads:rows.filter(row=>row.previewId).map(({previewId,crop})=>({previewId,crop}))};
    }
  };
}

export function recordImages(ids=[],sceneId) {
  if(!ids.length) return '';
  return `<div class="record-images">${ids.map((id,i)=>`<button type="button" data-art-scene="${encode(sceneId??'')}" data-record-image="${encode(id)}" aria-label="Открыть арт ${i+1}" title="Открыть арт и показать игрокам"><img alt=""></button>`).join('')}</div>`;
}

export function mountImages(host,stock) {
  for(const button of host.querySelectorAll('[data-record-image]')) {
    const id=button.dataset.recordImage;
    stock.imageInto(button.querySelector('img'),id,true);
    button.onclick=()=>stock.openLinked(id,button);
  }
}
