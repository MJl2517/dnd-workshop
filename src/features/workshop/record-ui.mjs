import {generatorButton} from '../generators/button.mjs';
import {artFields,setupRecordArt,recordImages,mountImages} from './record-art.mjs';
import {encode,icon} from '../../renderer/ui/markup.mjs';
import {tagPickerFields,setupTagPicker} from '../../renderer/ui/tag-picker.mjs';
import {holdToConfirm} from '../../renderer/ui/hold-to-confirm.mjs';
import {knownTags,tagKey} from '../../state/tags.mjs';
import {records,currentScene} from './records.mjs';

export function setupRecords({view,stock,getProfile,getCampaign,entry,change}) {
  let remove;
  const hold=holdToConfirm({duration:1100,canStart:()=>Boolean(remove)&&entry.isOpen(),confirm:()=>remove?.()});
  return function mount() {
    const host=view.querySelector('[data-records]');
    if(!host) return mountImages(view,stock);
    const kind=host.dataset.records,scene=kind==='scenes';
    const campaign=getCampaign(),campaignId=campaign.id;
    const list=()=>records(campaign,getProfile(),kind);
    const add=scene?'Новая сцена':'Новый предмет';
    let selected=[],limit=20;
    host.innerHTML=`<header class="pc-head"><h2>${scene?'Сцены':'Предметы'}</h2>
      <button class="button primary" data-new-record>${icon('plus')}${add}</button></header>
      <details data-gallery><summary>Галерея изображений</summary><div id="stock-prep"></div></details>
      <div class="record-filters"><label class="monster-field">Поиск<input type="search" placeholder="Название, описание или тег"></label>
      ${tagPickerFields('record-filter','Теги')}</div><div class="record-list"></div>`;
    host.querySelector('[data-gallery]').ontoggle=()=>stock.sync();
    const search=host.querySelector('input[type=search]');
    const grid=host.querySelector('.record-list');
    setupTagPicker('record-filter',knownTags(list()),{change:values=>{selected=values;reset();}});
    function reset(){limit=20;draw();}
    function draw() {
      const current=currentScene(campaign,getProfile());
      const rows=list().filter(row=>selected.every(tag=>row.tags.includes(tag))&&
        tagKey([row.title,row.text,row.owner,row.notes,...row.tags].join(' ')).includes(tagKey(search.value)));
      grid.innerHTML=rows.slice(0,limit).map(row=>`<article data-record="${encode(row.id)}">
        ${recordImages(row.artIds,scene?row.id:null)}
        <div class="actions">${row.tags.map(tag=>`<span class="material-badge">${encode(tag)}</span>`).join('')}
        ${scene?(row.id===current?.id?'<span class="material-badge amber">На игре</span>':''):
          `<span class="material-badge amber">× ${row.count}</span> ${encode(row.owner)}`}</div>
        <h3>${encode(row.title)}</h3><div class="pc-text">${encode(row.text)}</div>
        ${row.notes?`<details><summary>Заметки мастера</summary><div class="pc-text">${encode(row.notes)}</div></details>`:''}
        <div class="actions">${scene&&row.id!==current?.id?'<button class="button" data-op="use">Сделать текущей</button>':''}
        ${generatorButton(kind,row.id)}
      <button class="button" data-op="edit">${icon('edit')}Изменить</button>
        <button class="button" data-op="delete" title="Удалить" aria-label="Удалить">${icon('trash')}</button></div>
        </article>`).join('') || `<p class="muted">${list().length?'Совпадений нет.':scene?'Добавьте первую сцену кампании.':'Добавьте первый предмет кампании.'}</p>`;
      mountImages(grid,stock);
      if(rows.length>limit) grid.insertAdjacentHTML('beforeend','<button class="button" data-op="more">Ещё…</button>');
    }
    function commit(op,row,fields) {
      change({type:'workshop-record',campaignId,kind,op,id:row?.id??null,fields},()=>{
        if(op==='save') stock.invalidate();
        entry.close();
        if(host.isConnected) {
          if(op==='use') draw();
          else {mount();host.querySelector('[data-new-record]').focus({preventScroll:true});}
        }
      });
    }
    function edit(row) {
      let picker,art;
      entry.open({title:row?(scene?'Изменить сцену':'Изменить предмет'):add,context:campaign.name,imageLayout:true,onClose:()=>art?.discard(),
        fields:`<div class="image-editor">${artFields()}<div class="image-editor-fields">
        <label class="monster-field">Название<input data-entry-initial name="title" maxlength="180" required value="${encode(row?.title??'')}"></label>
        ${scene?'':`<div class="pc-columns"><label class="monster-field">У кого или где<input name="owner" maxlength="180" value="${encode(row?.owner??'')}"></label>
        <label class="monster-field">Количество<input type="number" name="count" required min="0" max="999999" value="${row?.count??1}"></label></div>`}
        <div class="pc-columns"><label class="monster-field">Описание<textarea name="text" rows="6" maxlength="24000">${encode(row?.text??'')}</textarea></label>
        <label class="monster-field">Заметки мастера<textarea name="notes" rows="6" maxlength="24000">${encode(row?.notes??'')}</textarea></label></div>
        ${tagPickerFields('record-tags','Теги')}</div></div>`,caption:'Сохранить',
        submit(data) {
          if(picker.confirm()) commit('save',row,{...art.value(),...Object.fromEntries(data),count:Number(data.get('count')),tags:picker.tags().join(',')});
        }});
      art=setupRecordArt(stock,entry,row?.artIds,scene);
      picker=setupTagPicker('record-tags',knownTags(list()),{initial:row?.tags,create:true});
    }
    host.querySelector('[data-new-record]').onclick=()=>edit();
    search.oninput=reset;
    grid.onclick=event=>{
      const button=event.target.closest('[data-op]');
      if(!button) return;
      const op=button.dataset.op;
      if(op==='more') {limit+=20;draw();return;}
      const row=list().find(item=>item.id===button.closest('article').dataset.record);
      if(op==='edit') return edit(row);
      if(op==='use') return commit(op,row);
      remove=()=>commit('delete',row);
      entry.open({title:scene?'Удалить сцену?':'Удалить предмет?',context:row.title,danger:true,caption:'Удалить',
        fields:'<label class="monster-field">Для удаления без удержания введите УДАЛИТЬ<input name="word"></label>',
        leadingAction:'<button class="button hold danger" type="button" data-record-hold><span>Удерживайте для удаления</span></button>',
        submit:data=>data.get('word').trim()==='УДАЛИТЬ'?remove():entry.reportError('Введите УДАЛИТЬ или удерживайте кнопку.'),
        onClose:()=>{hold.cancel();remove=null;}});
      hold.bind(document.querySelector('[data-record-hold]'));
    };
    draw();
  };
}
