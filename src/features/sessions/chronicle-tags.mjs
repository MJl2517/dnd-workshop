import { $, encode } from '../../renderer/ui/markup.mjs';
import { tagKey, tagLimits } from '../../state/tags.mjs';
import { chronicleTags } from './chronicle-records.mjs';

export function setupChronicleTags({ getProfile, change, entry, onChange, isBusy }) {
  const dialog = $('#chronicle-tags');
  const body = $('#chronicle-tags-body');
  const search = $('#chronicle-tags-query');
  const count = $('#chronicle-tags-count');

  function draw() {
    const tags = chronicleTags(getProfile());
    const visible = tags.map((tag,index)=>({tag,index})).filter(({tag})=>tagKey(tag).includes(tagKey(search.value)));
    body.innerHTML = visible.slice(0,30).map(({tag,index}) => `<li><strong>${encode(tag)}</strong><div class="actions">
      <button class="button icon-button" type="button" data-tag-op="up" data-tag-index="${index}" aria-label="Выше: ${encode(tag)}" ${index ? '' : 'disabled'}>↑</button>
      <button class="button icon-button" type="button" data-tag-op="down" data-tag-index="${index}" aria-label="Ниже: ${encode(tag)}" ${index+1<tags.length ? '' : 'disabled'}>↓</button>
      <button class="button" type="button" data-tag-op="rename" data-tag-index="${index}">Переименовать</button>
      <button class="button" type="button" data-tag-op="remove" data-tag-index="${index}">Удалить…</button>
      </div></li>`).join('');
    count.textContent = visible.length > 30 ? 'Первые 30. Уточните поиск.' : visible.length === 0 ? 'Теги не найдены.' : '';
  }
  function apply(action, close = false) {
    change({ type:'set-chronicle-tags', ...action }, () => {
      if (close) entry.close();
      onChange();
      draw();
      search.focus({preventScroll:true});
    }, message => {
      if (!entry.reportError(message)) count.textContent = message;
    });
  }
  search.addEventListener('input',draw);
  dialog.addEventListener('click', event => {
    const field = event.target.closest('[data-tag-op]');
    if (!field || isBusy()) return;
    const operation = field.dataset.tagOp;
    const oldName = chronicleTags(getProfile())[Number(field.dataset.tagIndex)];
    if (['up','down'].includes(operation)) {
      apply({operation:'move',oldName,direction:operation==='up' ? -1 : 1});
      return;
    }
    if (operation === 'remove') {
      entry.open({ title:'Удалить тег?', context:oldName, danger:true, caption:'Удалить тег',
        fields:'<p>Тег исчезнет со всех записей этой кампании.</p>',
        submit:()=>apply({operation,oldName},true) });
      return;
    }
    entry.open({title:operation==='add' ? 'Новый тег хроники' : 'Переименовать тег', caption:'Сохранить тег',
      fields:`<label class="monster-field">Имя тега<input name="name" maxlength="${tagLimits.length}" value="${encode(oldName ?? '')}" required></label>`,
      submit:values=>apply({operation,oldName,name:values.get('name')},true)});
  });
  return function open() {
    search.value = '';
    draw();
    dialog.showModal();
    search.focus();
  };
}
