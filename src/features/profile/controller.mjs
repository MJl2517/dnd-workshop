import { $, encode, ipcMessage } from '../../renderer/ui/markup.mjs';

export function setupProfile({ entry, change, render, api, getCampaign, runExclusive }) {
  const dialog = $('#profile');
  const nameForm = $('#profile-name-form');
  const sheetForm = $('#profile-sheet-form');
  const list = $('#profile-sheet-links');
  const feedback = $('#profile-feedback');
  const errorNote = $('#profile-error');
  let campaignId;

  function renderLinks(links) {
    $('#profile-empty-links').hidden = links.length > 0;
    list.innerHTML = links.map(({ id, name }) => `
      <li><span>${encode(name)}</span>
        <button class="button" type="button" data-sheet-link="${id}" aria-label="Открыть лист: ${encode(name)}">Открыть в браузере</button>
        <button class="button" type="button" data-delete-sheet="${id}" aria-label="Удалить ссылку ${encode(name)}">Удалить…</button>
      </li>`).join('');
  }

  function perform(work) {
    return runExclusive(async () => {
      feedback.textContent = '';
      errorNote.hidden = true;
      try {
        await work();
      } catch (error) {
        errorNote.textContent = ipcMessage(error);
        errorNote.hidden = false;
        errorNote.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  $('#profile-open').addEventListener('click', () => {
    const campaign = getCampaign();
    if (campaign === undefined) return;
    perform(async () => {
      campaignId = campaign?.id ?? null;
      $('#profile-campaign').textContent = campaign
        ? `Кампания «${campaign.name}»`
        : 'Выберите кампанию на главной, чтобы добавить ссылки на листы.';
      $('#profile-campaign-links').hidden = !campaign;
      sheetForm.reset();
      $('#profile-name').value = '';
      renderLinks([]);
      dialog.showModal();
      dialog.scrollTop = 0;
      const { name, links } = await api({ type: 'read', campaignId });
      $('#profile-name').value = name;
      renderLinks(links);
    });
  });

  nameForm.addEventListener('submit', event => {
    event.preventDefault();
    perform(async () => {
      const name = $('#profile-name').value.trim();
      await api({ type: 'save-name', name });
      feedback.textContent = 'Имя сохранено на этом компьютере.';
    });
  });

  sheetForm.addEventListener('submit', event => {
    event.preventDefault();
    perform(async () => {
      const name = $('#profile-sheet-name').value;
      const url = $('#profile-sheet-url').value;
      renderLinks(await api({ type: 'save-link', campaignId, name, url }));
      sheetForm.reset();
      feedback.textContent = 'Ссылка сохранена в этой кампании.';
    });
  });

  list.addEventListener('click', event => {
    const remove=event.target.closest('[data-delete-sheet]');
    if(remove) {
      const id=Number(remove.dataset.deleteSheet);
      entry.open({title:'Удалить ссылку на лист?',context:remove.closest('li').querySelector('span').textContent,
        fields:'<p>Привязка к персонажу будет снята. Карточка героя и лист на сайте сохранятся.</p>',
        caption:'Удалить',danger:true,submit:()=>change({type:'remove-link',campaignId,id},()=>{
          entry.close();
          remove.closest('li').remove();
          $('#profile-empty-links').hidden=Boolean(list.children.length);
          feedback.textContent='Ссылка удалена.';
          if(document.querySelector('[data-party-member]')) render();
        })});
      return;
    }
    const button = event.target.closest('button[data-sheet-link]');
    if (button) perform(() => api({ type: 'open-link', campaignId, id: Number(button.dataset.sheetLink) }));
  });
  $('#profile-ttg-open').addEventListener('click', () => perform(() => api({ type: 'open-ttg' })));
  $('#profile-backgrounds').addEventListener('click', () => {
    dialog.close();
    $('#background-settings-open').click();
  });
}
