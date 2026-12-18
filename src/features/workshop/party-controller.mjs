import { $, ipcMessage } from '../../renderer/ui/markup.mjs';
import { loadPortraits } from '../../renderer/ui/portrait.mjs';
import { petFields, petValues } from '../../renderer/ui/pet-form.mjs';
import { petsFor } from './pets.mjs';
import { partyNumbers } from './party-model.mjs';
import { statFields } from './party-stats.mjs';
import { memberFields, ttgPreviewFields } from './party-view.mjs';

export function setupParty({ view, getCampaign, getProfile, change, render, entry, profileApi, partyFile, runExclusive, isBusy, showError }) {
  const addButton = '[data-party-action="add"]';

  view.addEventListener('click', event => {
    const button = event.target.closest('button[data-party-action]');
    if (!button || isBusy()) return;
    const campaign = getCampaign();
    const party = getProfile().party ?? [];
    const member = party.find(item => item.id === button.dataset.memberId);
    const action = button.dataset.partyAction;
    if (!member && !['add', 'import-json', 'import-ttg'].includes(action)) return;

    function save(type, payload = {}) {
      change({ type, campaignId: campaign.id, id: member?.id ?? null, ...payload }, () => {
        entry.close();
        render(member && type !== 'remove-party-member'
          ? `[data-party-action="edit"][data-member-id="${CSS.escape(member.id)}"]` : addButton);
      });
    }

    if (action === 'presence') {
      const present = getProfile().partyDetails?.[member.id]?.present === false;
      change({type:'party-presence', campaignId:campaign.id, id:member.id, fields:{present}},
        () => render(`[data-party-action="presence"][data-member-id="${CSS.escape(member.id)}"]`));
      return;
    }
    if (['add-pet', 'edit-pet'].includes(action)) {
      const pet = petsFor(getProfile(), member.id).find(item => item.id === button.dataset.petId);
      if (action === 'edit-pet' && !pet) return;
      entry.open({ title: pet ? 'Редактировать питомца' : 'Добавить питомца', context: member.name, caption: 'Сохранить питомца',
        fields: petFields(pet),
        leadingAction: pet ? '<button class="button danger" type="button" data-remove-party-pet>Снять питомца…</button>' : '',
        submit: form => save('save-party-pet', { petId: pet?.id ?? null, fields: petValues(form) })
      });
      $('[data-remove-party-pet]')?.addEventListener('click', () => entry.open({
        title: 'Снять питомца с карточки героя?', context: pet.name, danger: true, caption: 'Снять питомца',
        fields: '<p>Изменение применяется при следующем запуске боя.</p>',
        submit: () => save('remove-party-pet', { petId: pet.id })
      }));
      return;
    }

    function discard(previewId) {
      partyFile({ discard: previewId }).catch(() => {});
    }

    function showPreview(preview, remote = false) {
      const source = remote ? 'TTG' : 'JSON';
      entry.open({
        title: member ? `Проверка обновления из ${source}` : `Проверка импорта из ${source}`,
        context: `${campaign.name} · ${member?.name ?? preview.name}`,
        caption: member ? 'Применить изменения' : 'Импортировать персонажа',
        fields: ttgPreviewFields(preview, Boolean(member), remote),
        submit: () => save('apply-party-json', { previewId: preview.previewId }),
        onClose: () => discard(preview.previewId)
      });
      $('#entry-form button[data-close]').focus();
    }

    if (action === 'import-ttg' || action === 'update-ttg') {
      let reading = false;
      let closed = false;
      async function readShared(link) {
        if (reading) return;
        reading = true;
        entry.clearError();
        $('#party-ttg-load-status').textContent = 'Загрузка листа из TTG Club…';
        try {
          const preview = await partyFile({ source: 'shared', campaignId: campaign.id, id: member?.id ?? null, link });
          if (!preview) return;
          if (closed || !entry.isOpen()) discard(preview.previewId);
          else showPreview(preview, true);
        } catch (error) {
          if (!closed && entry.isOpen()) entry.reportError(ipcMessage(error));
        } finally {
          reading = false;
          const status = $('#party-ttg-load-status');
          if (status && !closed) status.textContent = '';
        }
      }

      entry.open({
        title: member ? 'Обновление из TTG' : 'Импорт по ссылке TTG',
        context: `${campaign.name}${member ? ` · ${member.name}` : ''}`,
        caption: member ? 'Повторить запрос' : 'Загрузить для проверки',
        fields: `${member ? '' : '<label for="party-ttg-url">Ссылка «Поделиться»</label><input id="party-ttg-url" name="link" type="url" required autocomplete="off" spellcheck="false" maxlength="2000">'}
          <p class="caption">Лист доступен любому, у кого есть эта ссылка. Запрос отправляется только в TTG Club.</p>
          <p id="party-ttg-load-status" class="caption" role="status"></p>`,
        submit: form => readShared(form.get('link')),
        onClose: () => { closed = true; }
      });
      if (member) readShared();
      return;
    }

    if (action === 'remove') {
      entry.open({
        title: 'Удалить персонажа из группы?',
        context: `«${member.name}» будет удалён из группы кампании «${campaign.name}».`,
        caption: 'Удалить персонажа',
        danger: true,
        submit: () => save('remove-party-member')
      });
      return;
    }

    runExclusive(async () => {
      try {
        if (action === 'import-json' || action === 'update-json') {
          showError('');
          const preview = await partyFile({ campaignId: campaign.id, id: member?.id ?? null });
          if (!preview) return;
          showPreview(preview);
          return;
        }
        if (action === 'open-link') {
          await profileApi({ type: 'open-link', campaignId: campaign.id, id: member.ttgLinkId });
          return;
        }
        const { links } = await profileApi({ type: 'read', campaignId: campaign.id });
        const used = new Set(party.filter(item => item !== member).map(item => item.ttgLinkId));
        const original=JSON.stringify([member,getProfile().partyDetails?.[member?.id]]);
        entry.open({
          title: member ? 'Редактировать персонажа' : 'Добавить персонажа',
          context: campaign.name,
          caption: 'Сохранить персонажа',
          wideLayout: true,
          fields: memberFields(member, links.filter(link => !used.has(link.id)), getProfile().partyDetails?.[member?.id]),
          submit(form) {
            if(member){
              const p=getProfile();
              if(original!==JSON.stringify([p.party.find(x=>x.id===member.id),p.partyDetails?.[member.id]])){
                entry.reportError('Игрок обновил лист. Скопируйте нужные правки и откройте карточку заново.');
                return;
              }
            }
            const fields = Object.fromEntries(form);
            for (const [key] of partyNumbers) fields[key] = fields[key] === '' ? null : Number(fields[key]);
            fields.ttgLinkId = fields.ttgLinkId === '' ? null : Number(fields.ttgLinkId);
            fields.present = form.has('present');
            fields.initiative = { modifier: fields.initiativeModifier === '' ? null : Number(fields.initiativeModifier),
              alert: form.has('initiativeAlert'), alwaysReady: form.has('initiativeReady') };
            delete fields.initiativeModifier;
            delete fields.initiativeAlert;
            delete fields.initiativeReady;
            fields.stats = Object.fromEntries(statFields.map(([path]) => {
              const name = `stat.${path}`;
              const value = fields[name];
              delete fields[name];
              return [path, value === '' ? null : Number(value)];
            }));
            save('save-party-member', { fields });
          }
        });
        loadPortraits($('#entry-form'));
      } catch (error) {
        showError(ipcMessage(error));
      }
    });
  });
}
