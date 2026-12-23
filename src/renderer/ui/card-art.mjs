import { ipcMessage } from './markup.mjs';

export const artButton = '<button type="button" class="button" data-generate-art>✦ Сгенерировать арт</button>';

// Only explicitly named visual fields may enter a prompt. Never serialize the form.
export function visualText(button, names) {
  const root = button.closest('[data-group-index], article, form, dialog');
  return names.map(name => root?.querySelector('[name="'+name+'"]')?.value.trim()).filter(Boolean).join('\n');
}

export function chooseArt(pick, kind, names, use) {
  if (!pick) return;
  pick.addEventListener('click', () => use());
  pick.insertAdjacentHTML('afterend', artButton);
  const generate = pick.nextElementSibling;
  generate.onclick = async () => {
    const token = await requestArt(kind, visualText(pick,names));
    if (token && pick.isConnected) use(token);
  };
}

export function requestArt(kind, description, start=false) {
  const dialog = document.createElement('dialog');
  dialog.className = 'card-art-dialog';
  dialog.setAttribute('aria-label','Сгенерировать арт');
  dialog.innerHTML = `<form>
    <div class="pc-head"><h2>Сгенерировать арт</h2><button class="button" type="button" aria-label="Закрыть">×</button></div>
    <div data-brief>
      <label class="monster-field">Описание для иллюстрации<textarea name="description" rows="5" maxlength="25000"></textarea></label>
      <label class="monster-field">Пожелания мастера<textarea name="instructions" autofocus rows="3" maxlength="3000" placeholder="Например, акварель, свет от костра, вид с высоты…"></textarea></label>
      <p class="caption">В Codex CLI уйдут эти два поля и формат изображения. Правки здесь не изменят текст карточки. Нужен вход через ChatGPT.</p>
    </div>
    <img hidden alt="Предпросмотр созданного арта">
    <p role="status" aria-live="polite"></p>
    <div class="actions"><button type="button" class="button" data-back>Отмена</button>
    <button class="button primary" type="submit">Сгенерировать</button></div>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const {description: text, instructions} = form.elements;
  text.value = description;
  const submit = form.querySelector('[type=submit]');
  const back = form.querySelector('[data-back]');
  const brief = form.querySelector('[data-brief]');
  const image = form.querySelector('img');
  const status = form.querySelector('[role=status]');
  const send = window.workshop.cardArt;
  let candidate, accepted;
  form.querySelector('[aria-label]').onclick = () => dialog.close();
  back.onclick = () => {
    if (!candidate) return dialog.close();
    candidate = null;
    send({type:'card-discard'}).catch(()=>{});
    image.hidden = true;
    image.removeAttribute('src');
    brief.hidden = false;
    status.textContent = '';
    submit.textContent = 'Сгенерировать';
    back.textContent = 'Отмена';
    instructions.focus();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (candidate) {
      accepted = candidate.token;
      return dialog.close();
    }
    if (!text.value.trim() && !instructions.value.trim()) {
      status.textContent = 'Добавьте описание или пожелания к арту.';
      return instructions.focus();
    }
    submit.disabled = text.disabled = instructions.disabled = true;
    status.textContent = 'Codex создаёт иллюстрацию… До четырёх минут.';
    try {
      candidate = await send({type:'card-generate',kind,description:text.value,instructions:instructions.value});
      if (!dialog.open) return;
      image.src = candidate.url;
      brief.hidden = true;
      image.hidden = false;
      status.textContent = 'Применить этот арт к карточке?';
      submit.textContent = 'Использовать арт';
      back.textContent = 'Изменить запрос';
    } catch (error) {
      status.textContent = ipcMessage(error);
    } finally {
      submit.disabled = text.disabled = instructions.disabled = false;
    }
  };
  return new Promise(resolve => {
    dialog.onclose = () => {
      if (submit.disabled) send({type:'art-cancel'}).catch(()=>{});
      if (!accepted) send({type:'card-discard'}).catch(()=>{});
      dialog.remove();
      resolve(accepted);
    };
    dialog.showModal();
    if(start)form.requestSubmit();
  });
}
