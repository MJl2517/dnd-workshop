import { $, encode, icon } from '../../renderer/ui/markup.mjs';
import {holdToConfirm} from '../../renderer/ui/hold-to-confirm.mjs';
import {gameTime, readingAt} from '../game-calendar/model.mjs';
import {deadlineFor, maxTasks, questProgress, questsOf, questTiming} from './model.mjs';
import {questMeters} from './progress.mjs';

export function questsPage(profile) {
  const quests=questsOf(profile);
  const now=gameTime(profile);
  return `<section class="panel quest-page">
    <header class="quest-page-head"><div><h2>Квесты</h2><p class="caption">${quests.length} в кампании · ${quests.filter(row=>row.published).length} показано игрокам</p></div>
      <button class="button primary" type="button" data-quest-new>${icon('plus')}Новый квест</button></header>
    ${quests.length ? `<div class="quest-cards">${quests.map(quest=>`<article class="quest-card" data-quest="${encode(quest.id)}">
      <header><span class="quest-visibility" data-published="${quest.published}">${quest.published?'Виден игрокам':'Скрыт от игроков'}</span>
        <h3>${encode(quest.title)}</h3></header>
      ${quest.description?`<p class="quest-copy">${encode(quest.description)}</p>`:''}
      ${questMeters({progress:questProgress(quest),timing:questTiming(quest,now)})}
      ${quest.tasks.length?`<fieldset class="quest-tasks"><legend>Пункты</legend>${quest.tasks.map(task=>`
        <label><input type="checkbox" data-quest-check="${encode(task.id)}" ${task.done?'checked':''}><span>${encode(task.description)}</span></label>`).join('')}</fieldset>`:''}
      ${quest.notes?`<details class="quest-notes"><summary>Заметки мастера</summary><p class="quest-copy">${encode(quest.notes)}</p></details>`:''}
      <footer class="actions">
        <button class="button ${quest.published?'':'primary'}" data-quest-publish type="button">${quest.published?'Скрыть от игроков':'Показать игрокам'}</button>
        <button class="button" data-quest-edit type="button">${icon('edit')}Изменить</button>
        <button class="button icon-button" data-quest-delete type="button" aria-label="Удалить квест" title="Удалить квест">${icon('trash')}</button>
      </footer></article>`).join('')}</div>` : '<p class="caption">В этой кампании пока нет квестов. Новый квест будет скрыт, пока вы его не покажете.</p>'}
  </section>`;
}

function row(task={}) {
  return `<li data-task="${encode(task.id ?? '')}">
    <input type="checkbox" data-task-done ${task.done?'checked':''} aria-label="Пункт выполнен">
    <input type="text" data-task-text aria-label="Описание пункта" maxlength="400" value="${encode(task.description ?? '')}" required>
    <div class="quest-row-buttons">
      <button class="button icon-button" type="button" data-task-action="up" aria-label="Поднять пункт" title="Поднять пункт">↑</button>
      <button class="button icon-button" type="button" data-task-action="down" aria-label="Опустить пункт" title="Опустить пункт">↓</button>
      <button class="button icon-button" type="button" data-task-action="remove" aria-label="Убрать пункт" title="Убрать пункт">${icon('close')}</button>
    </div></li>`;
}

function deadlineValues(data) {
  return {mode:data.get('mode'),date:data.get('due-date'),time:data.get('due-time'),
    amount:Number(data.get('amount')),unit:data.get('unit')};
}

function deadlineFields(profile, quest) {
  const now=gameTime(profile);
  const due=readingAt(quest?.deadline?.due);
  return `<fieldset class="quest-deadline"><legend>Срок</legend>
    <p class="caption">${now ? `Сейчас в мире ${encode(now.label)} · ${encode(now.time)}` : 'Для нового срока сначала задайте игровое время в Мастерской.'}</p>
    <label class="monster-field">Способ задания<select name="mode">
      ${due?'<option value="keep">Оставить текущий срок</option>':''}
      <option value="none">Без срока</option>
      <option value="date" ${now?'':'disabled'}>Дата и время</option>
      <option value="duration" ${now?'':'disabled'}>Через указанную длительность</option></select></label>
    <div class="quest-deadline-inputs" data-quest-due="date" hidden>
      <label class="monster-field">Дата срока<input name="due-date" type="date" min="0001-01-01" max="9999-12-31" value="${due?.date ?? now?.date ?? ''}"></label>
      <label class="monster-field">Время срока<input name="due-time" type="time" step="60" value="${due?.time ?? now?.time ?? ''}"></label>
    </div>
    <div class="quest-deadline-inputs" data-quest-due="duration" hidden>
      <label class="monster-field">Длительность<input name="amount" type="number" min="1" max="10000" value="1"></label>
      <label class="monster-field">Единица<select name="unit"><option value="hours">Часы</option><option value="days">Дни</option><option value="weeks">Недели</option></select></label>
    </div>
    <output class="caption" data-quest-preview></output>
  </fieldset>`;
}

export function setupQuests({view,getProfile,getCampaign,entry,change,render,isBusy}) {
  let deleting;
  const hold=holdToConfirm({duration:1100,canStart:()=>Boolean(deleting)&&!isBusy()&&entry.isOpen(),confirm:()=>deleting?.()});
  const focusFor=(id,field)=>`[data-quest="${CSS.escape(id)}"] [${field}]`;

  function editor(quest) {
    const campaign=getCampaign();
    const profile=getProfile();
    entry.open({title:quest?'Изменить квест':'Новый квест',context:campaign.name,wideLayout:true,caption:'Сохранить квест',
      fields:`<div class="quest-editor">
        <section class="quest-editor-details">
          <label class="monster-field">Название<input name="title" maxlength="180" value="${encode(quest?.title ?? '')}" required></label>
          <label class="monster-field">Описание для игроков<textarea name="description" rows="4" maxlength="4000">${encode(quest?.description ?? '')}</textarea></label>
          <label class="monster-field">Заметки мастера<textarea name="notes" rows="3" maxlength="4000">${encode(quest?.notes ?? '')}</textarea></label>
        </section>
        <section class="quest-editor-right">
          <div class="quest-page-head"><h3>Пункты квеста</h3><button class="button" type="button" data-task-add>${icon('plus')}Добавить пункт</button></div>
          <ol class="quest-edit-list" data-quest-task-list>${(quest?.tasks ?? []).map(row).join('')}</ol>
          ${deadlineFields(profile,quest)}
        </section>
      </div>`,
      submit:data=>{
        const tasks=[...$('#entry-form [data-quest-task-list]').children].map(item=>({
          id:item.dataset.task,description:item.querySelector('[data-task-text]').value,done:item.querySelector('[data-task-done]').checked
        }));
        const fields={title:data.get('title'),description:data.get('description'),notes:data.get('notes'),
          tasks,deadline:deadlineValues(data)};
        change({type:'save-quest',id:quest?.id,campaignId:campaign.id,fields},id=>{
          entry.close();
          render(focusFor(id,'data-quest-edit'));
        },message=>entry.reportError(message));
      }
    });
    const form=$('#entry-form');
    const editorRoot=form.querySelector('.quest-editor');
    const list=editorRoot.querySelector('[data-quest-task-list]');
    const add=editorRoot.querySelector('[data-task-add]');
    function controls() {
      add.disabled=list.children.length>=maxTasks;
      [...list.children].forEach((item,index)=>{
        item.querySelector('[data-task-text]').setAttribute('aria-label',`Описание пункта ${index+1}`);
        item.querySelector('[data-task-done]').setAttribute('aria-label',`Пункт ${index+1} выполнен`);
        item.querySelector('[data-task-action=up]').disabled=index===0;
        item.querySelector('[data-task-action=down]').disabled=index===list.children.length-1;
      });
    }
    function preview() {
      const deadline=deadlineValues(new FormData(form));
      for(const group of editorRoot.querySelectorAll('[data-quest-due]')) {
        group.hidden=group.dataset.questDue!==deadline.mode;
        for(const input of group.querySelectorAll('input,select')) input.disabled=group.hidden;
      }
      const output=editorRoot.querySelector('[data-quest-preview]');
      try {
        const due=readingAt(deadlineFor(profile,deadlineValues(new FormData(form)),quest?.deadline)?.due);
        output.textContent=due?`Срок · ${due.label} · ${due.time}`:'';
      } catch(error) { output.textContent=error.message; }
    }
    editorRoot.addEventListener('input',event=>{if(event.target.closest('.quest-deadline')) preview();});
    editorRoot.addEventListener('click',event=>{
      if(event.target.closest('[data-task-add]')) {
        list.insertAdjacentHTML('beforeend',row());
        controls();
        list.lastElementChild.querySelector('[data-task-text]').focus();
        return;
      }
      const button=event.target.closest('[data-task-action]');
      if(!button) return;
      const item=button.closest('li');
      if(button.dataset.taskAction==='remove') {
        const next=item.nextElementSibling ?? item.previousElementSibling;
        item.remove();
        controls();
        (next?.querySelector('[data-task-text]') ?? add).focus();
        return;
      }
      if(button.dataset.taskAction==='up') item.previousElementSibling.before(item);
      else item.nextElementSibling.after(item);
      controls();
      (button.disabled?item.querySelector('[data-task-text]'):button).focus();
    });
    controls();
    preview();
  }

  view.addEventListener('change',event=>{
    const checkbox=event.target.closest('[data-quest-check]');
    if(!checkbox) return;
    if(isBusy()) { checkbox.checked=!checkbox.checked;return; }
    const id=checkbox.closest('[data-quest]').dataset.quest;
    const taskId=checkbox.dataset.questCheck;
    change({type:'check-quest-task',id,taskId,done:checkbox.checked},
      ()=>render(focusFor(id,`data-quest-check="${CSS.escape(taskId)}"`)),
      ()=>{checkbox.checked=!checkbox.checked;});
  });
  view.addEventListener('click',event=>{
    if(isBusy()) return;
    if(event.target.closest('[data-quest-new]')) return editor();
    const action=event.target.closest('[data-quest-edit],[data-quest-delete],[data-quest-publish]');
    if(!action) return;
    const id=action.closest('[data-quest]').dataset.quest;
    const quest=questsOf(getProfile()).find(row=>row.id===id);
    if(!quest) return;
    if(action.hasAttribute('data-quest-edit')) return editor(quest);
    if(action.hasAttribute('data-quest-publish')) {
      return change({type:'publish-quest',id,published:!quest.published},()=>render(focusFor(id,'data-quest-publish')));
    }
    const campaignId=getCampaign().id;
    deleting=()=>change({type:'remove-quest',id,campaignId},()=>{entry.close();render('[data-quest-new]');},message=>entry.reportError(message));
    entry.open({title:'Удалить квест?',context:getCampaign().name,danger:true,caption:'Удалить',
      fields:`<p>${encode(quest.title)}</p><label class="monster-field">Без удержания введите УДАЛИТЬ<input name="word" autocomplete="off"></label>`,
      leadingAction:'<button class="button danger hold" type="button" data-quest-hold><span>Удерживайте для удаления</span></button>',
      onClose:()=>{deleting=undefined; hold.cancel();},
      submit:data=>data.get('word').trim()==='УДАЛИТЬ' ? deleting() : entry.reportError('Введите УДАЛИТЬ или удерживайте кнопку.')});
    hold.bind($('[data-quest-hold]'));
  });
}
