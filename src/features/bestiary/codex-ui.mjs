import {encode as e,ipcMessage} from '../../renderer/ui/markup.mjs';
import {examples,ratings} from './codex.mjs';

function comparison(cr){
  return examples(cr).map(b=>`<li>${e(b.name)} · ПО ${b.cr} · КД ${b.armor} · ${b.hp} ОЗ</li>`).join('');
}

export function review({block,warnings}){
  return `<details class="monster-review" open><summary>Проверка черновика · ПО ${block.cr} · КД ${block.armor} · ${block.hp} ОЗ</summary>
    <p>${e(warnings.join(' '))} Сравнение при генерации, до ручных правок. Проверьте тактику и урон в заметках мастера.</p>
    <ul>${comparison(block.cr)}</ul></details>`;
}

export function monsterBrief(edit){
  const dialog=document.createElement('dialog');
  dialog.className='gen-dialog';
  dialog.setAttribute('aria-label','Создать монстра через Codex');
  dialog.innerHTML=`<header class="dialog-header"><h2>Монстр через Codex</h2><button class="button" aria-label="Закрыть">×</button></header>
    <form class="gen-body" id="monster-brief">
      <fieldset class="monster-brief-grid">
        <label class="monster-field">Желаемый ПО<input name="cr" value="3" required maxlength="3" placeholder="0, 1/8, 1/4, 1/2 или 1–30"></label>
        <label class="monster-field">Роль в бою<input name="role" maxlength="2000" placeholder="Например, контролёр или застрельщик"></label>
        <label class="monster-field">Описание и внешность<textarea autofocus required name="description" rows="3" maxlength="2000" placeholder="Кто это, где обитает, как выглядит и ведёт себя…"></textarea></label>
        <label class="monster-field">Особые атаки<textarea name="attacks" rows="2" maxlength="2000" placeholder="Например, притягивает цепью"></textarea></label>
        <label class="monster-field">Заклинания и ограничения<textarea name="spells" rows="2" maxlength="2000" placeholder="Укажите заклинания или «без магии»"></textarea></label>
        <label class="gen-toggle"><input type="checkbox" name="art" role="switch">Сгенерировать арт монстра</label>
      </fieldset>
      <details class="monster-review"><summary>Примеры для сравнения · SRD 5.2.1</summary><ul></ul></details>
      <p class="caption">В Codex CLI через ChatGPT уйдут эти поля и примеры SRD. Арт — отдельная генерация по описанию и облику монстра. Сохранение после проверки в редакторе.</p>
    </form>
    <footer class="gen-foot"><span role="status"></span><div class="actions"><button type="button" class="button">Отмена</button>
    <button class="button primary" type="submit" form="monster-brief">Создать черновик</button></div></footer>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),submit=dialog.querySelector('[type=submit]'),status=dialog.querySelector('[role=status]');
  const cr=form.elements.cr;
  cr.oninput=()=>{
    const valid=ratings.includes(cr.value.trim());
    cr.setCustomValidity(valid?'':'ПО от 0 до 30, включая 1/8, 1/4 и 1/2.');
    dialog.querySelector('ul').innerHTML=valid?comparison(cr.value.trim()):'';
  };
  cr.oninput();
  let pending=false;
  dialog.querySelector('header button').onclick=dialog.querySelector('footer button').onclick=()=>dialog.close();
  dialog.onclose=()=>{
    if(pending)window.workshop.generator({op:'cancel'}).catch(()=>{});
    dialog.remove();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(pending)return;
    const data=Object.fromEntries(new FormData(form));
    data.cr=data.cr.trim();
    pending=submit.disabled=form.querySelector('fieldset').disabled=true;
    status.textContent='Codex готовит статблок и сравнивает его с SRD…';
    try{
      const draft=await window.workshop.generator({op:'monster',...data});
      if(!dialog.open)return;
      pending=false;
      dialog.close();
      edit(draft,data.art?data.description:'');
    }catch(err){
      status.textContent=ipcMessage(err);
      pending=submit.disabled=form.querySelector('fieldset').disabled=false;
    }
  };
  dialog.showModal();
}
